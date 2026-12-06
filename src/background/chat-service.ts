/**
 * Background logic: buffers unanalysed messages per chat (chrome.storage.session), decides when
 * to analyse, runs the analyzer, and writes cards (chrome.storage.local).
 *
 * Raw messages go to the session buffer only, plus IndexedDB when debug mode is on.
 * chrome.storage.local only ever receives StoredCard objects.
 */
import type { Analyzer } from '@/analysis/analyzer';
import { CONFIG } from '@/lib/config';
import { anonymiseInput, anonymiserFor, senderNamesOf } from '@/lib/anonymise';
import {
  emptyBuffer,
  getBuffer,
  getFeedbackContext,
  getTabChats,
  saveBuffer,
  saveFeedbackContext,
  setTabChat,
  type ChatBuffer,
} from '@/lib/buffer-store';
import type { Correction, FeedbackRecord, Rating } from '@/lib/feedback';
import { languageTag } from '@/lib/language';
import { getStoredCard, listStoredCards, saveStoredCard } from '@/lib/card-store';
import type { ChatLeftReason, ChatStatus, ReanalyseStubResult } from '@/lib/protocol';
import type { ChatInfo, Message, StoredCard } from '@/lib/schemas';
import { isUnanalysed, mergeMessages, sortMessages, splitSessions } from '@/lib/sessions';
import type { Settings } from '@/lib/settings';
import type { DebugRun } from '@/lib/debug-db';
import { decideTrigger, nextTimerAt, type TriggerReason } from './triggers';

export interface Scheduler {
  /** Fire `ChatService.timerFired(chatId)` at `at` (replaces any timer for the chat). */
  schedule(chatId: string, at: number): Promise<void> | void;
  cancel(chatId: string): Promise<void> | void;
}

export type ChatKind = 'direct' | 'group';

/** Picks the analyzer for each run (on-device AI when ready, otherwise the stub), per chat kind. */
export interface AnalyzerSource {
  current(kind?: ChatKind): Promise<Analyzer>;
}

export const STUB_ANALYZER_NAME = 'stub';

export interface ChatServiceDeps {
  analyzer: Analyzer | AnalyzerSource;
  scheduler: Scheduler;
  getSettings(): Promise<Settings>;
  now?: () => number;
  config?: typeof CONFIG;
  /** Debug mode sinks (IndexedDB). */
  debug?: {
    saveMessages(messages: Message[], now: number): Promise<void>;
    saveRun(run: DebugRun): Promise<void>;
  };
  /** Feedback database (IndexedDB). Records arrive anonymised. */
  feedback?: { save(record: FeedbackRecord): Promise<unknown> };
  /** Push a status update to a tab's content script. */
  notifyTab?(tabId: number, status: ChatStatus): Promise<void> | void;
}

/** Serializes async work per key so read-modify-write on storage never interleaves. */
class KeyedMutex {
  private readonly tails = new Map<string, Promise<unknown>>();
  run<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.tails.get(key) ?? Promise.resolve();
    const next = prev.then(fn, fn);
    const tail = next.catch(() => undefined);
    this.tails.set(key, tail);
    void tail.then(() => {
      if (this.tails.get(key) === tail) this.tails.delete(key);
    });
    return next;
  }
}

const LEFT_TO_TRIGGER: Record<ChatLeftReason, TriggerReason> = { switch: 'left', hidden: 'hidden', closed: 'closed' };

export class ChatService {
  private readonly mutex = new KeyedMutex();
  private readonly running = new Set<string>();
  private readonly now: () => number;
  private readonly cfg: typeof CONFIG;

  constructor(private readonly deps: ChatServiceDeps) {
    this.now = deps.now ?? Date.now;
    this.cfg = deps.config ?? CONFIG;
  }

  async getStatus(chatId: string): Promise<ChatStatus> {
    const [card, buffer] = await Promise.all([getStoredCard(chatId), getBuffer(chatId)]);
    return {
      chatId,
      card,
      pendingCount: buffer?.messages.length ?? 0,
      backfilled: buffer?.backfilled ?? false,
      analysing: this.running.has(chatId),
      error: buffer?.lastError ?? null,
    };
  }

  async chatOpened(chat: ChatInfo, messages: Message[], backfilled: boolean, tabId: number | null): Promise<ChatStatus> {
    if (tabId !== null) await setTabChat(tabId, chat.chatId);
    if (!(await this.allowed(chat))) return this.getStatus(chat.chatId);
    await this.ingest(chat, messages, { backfilled });
    return this.getStatus(chat.chatId);
  }

  async newMessages(chat: ChatInfo, messages: Message[]): Promise<ChatStatus> {
    if (!(await this.allowed(chat))) return this.getStatus(chat.chatId);
    await this.ingest(chat, messages, {});
    return this.getStatus(chat.chatId);
  }

  async chatLeft(chatId: string, reason: ChatLeftReason, tabId: number | null): Promise<void> {
    if (tabId !== null && reason !== 'hidden') await setTabChat(tabId, null);
    await this.trigger(chatId, LEFT_TO_TRIGGER[reason]);
  }

  async tabClosed(tabId: number): Promise<void> {
    const chatId = (await getTabChats())[String(tabId)];
    await setTabChat(tabId, null);
    if (chatId) await this.trigger(chatId, 'closed');
  }

  /**
   * "Re-analyse" from the badge: analyse from scratch (no earlier memory) using the messages read
   * in the open chat plus anything buffered. User-initiated, so not rate-limited.
   */
  async reanalyse(chat: ChatInfo, messages: Message[], tabId: number | null): Promise<ChatStatus> {
    if (tabId !== null) await setTabChat(tabId, chat.chatId);
    if (!(await this.allowed(chat))) return this.getStatus(chat.chatId);
    await this.mutex.run(chat.chatId, async () => {
      if (!(await getBuffer(chat.chatId))) await saveBuffer(emptyBuffer(chat));
    });
    await this.analyse(chat.chatId, { extra: messages, fresh: true });
    return this.getStatus(chat.chatId);
  }

  /** Popup: flag stub cards so each is re-analysed the next time its chat is open. */
  async reanalyseStubCards(): Promise<ReanalyseStubResult> {
    const analyzer = await this.pickAnalyzer();
    if (analyzer.name === STUB_ANALYZER_NAME) return { marked: 0, aiReady: false };
    let marked = 0;
    for (const stored of await listStoredCards()) {
      if (stored.analyzer !== STUB_ANALYZER_NAME || stored.needsReanalysis) continue;
      const updated = await saveStoredCard({ ...stored, needsReanalysis: true });
      marked++;
      await this.notifyTabs(updated.card.chatId, await this.getStatus(updated.card.chatId)); // open chats act now
    }
    return { marked, aiReady: true };
  }

  /**
   * 👍/👎 on the current card: stores an anonymised feedback record (plus the anonymised
   * conversation if opted in) and marks the card as rated.
   */
  async submitFeedback(chatId: string, rating: Rating, correction: Correction | null): Promise<ChatStatus> {
    const stored = await getStoredCard(chatId);
    if (!stored) return this.getStatus(chatId);
    const { card } = stored;
    const [settings, context] = await Promise.all([this.deps.getSettings(), getFeedbackContext(chatId)]);
    const chatType = stored.chatType ?? '1:1';
    const a = anonymiserFor(card.contactName, chatType === 'group', context?.names ?? []);
    const record: FeedbackRecord = {
      at: this.now(),
      rating,
      correction:
        rating === 'down' && correction
          ? { ...correction, oneLiner: correction.oneLiner ? a.text(correction.oneLiner) : null }
          : null,
      chatType,
      language: stored.language ?? 'mixed', // unknown for cards made before Phase 5
      analyzer: stored.analyzer,
      model: stored.model ?? null,
      promptVersion: stored.promptVersion ?? null,
      card: {
        mood: card.mood,
        emoji: card.emoji,
        oneLiner: a.text(card.oneLiner),
        summary: a.text(card.summary),
        openLoop: card.openLoop ? a.text(card.openLoop) : null,
        confidence: card.confidence ?? null,
        madeAt: card.updatedAt,
      },
      conversation: settings.saveConversations ? (context?.conversation ?? null) : null,
    };
    await this.deps.feedback?.save(record);
    await this.mutex.run(chatId, async () => {
      const latest = await getStoredCard(chatId);
      if (latest && latest.card.updatedAt === card.updatedAt) await saveStoredCard({ ...latest, card: { ...latest.card, rating } });
    });
    return this.getStatus(chatId);
  }

  async timerFired(chatId: string): Promise<void> {
    await this.trigger(chatId, 'timer');
  }

  /** Group chats are skipped unless "Include group chats" is on. */
  private async allowed(chat: ChatInfo): Promise<boolean> {
    return !chat.isGroup || (await this.deps.getSettings()).includeGroups;
  }

  private async ingest(chat: ChatInfo, messages: Message[], opts: { backfilled?: boolean }): Promise<void> {
    const now = this.now();
    const result = await this.mutex.run(chat.chatId, async () => {
      const stored = await getStoredCard(chat.chatId);
      const buffer = (await getBuffer(chat.chatId)) ?? emptyBuffer(chat);
      buffer.chat = chat;
      if (opts.backfilled) buffer.backfilled = true;
      const fresh = messages.filter((m) => m.chatId === chat.chatId && isUnanalysed(m, stored?.analysedUpTo));
      const merged = mergeMessages(buffer.messages, fresh, this.cfg.bufferCap);
      buffer.messages = merged.messages;
      if (merged.added.length) buffer.lastReceivedAt = now;
      await saveBuffer(buffer);
      return { buffer, added: merged.added };
    });

    if (result.added.length && (await this.deps.getSettings()).debugMode) {
      await this.deps.debug?.saveMessages(result.added, now);
    }

    if (result.buffer.messages.length >= this.cfg.countTrigger && result.added.length) {
      await this.trigger(chat.chatId, 'count');
    } else {
      await this.scheduleTimer(result.buffer);
    }
  }

  private async scheduleTimer(buffer: ChatBuffer): Promise<void> {
    const at = buffer.messages.length ? nextTimerAt(buffer.lastReceivedAt, this.cfg.idleMs, buffer.deferredUntil) : null;
    if (at === null) await this.deps.scheduler.cancel(buffer.chat.chatId);
    else await this.deps.scheduler.schedule(buffer.chat.chatId, at);
  }

  /** Apply the trigger rules; run, defer, or skip. */
  async trigger(chatId: string, reason: TriggerReason): Promise<'run' | 'defer' | 'skip' | 'busy'> {
    if (this.running.has(chatId)) return 'busy';
    const buffer = await getBuffer(chatId);
    if (!buffer) return 'skip';
    const decision = decideTrigger({
      pendingCount: buffer.messages.length,
      lastAnalysedAt: buffer.lastAnalysedAt,
      now: this.now(),
      minIntervalMs: this.intervalFor(buffer.chat),
    });
    if (decision.action === 'skip') return 'skip';
    if (decision.action === 'defer') {
      await this.mutex.run(chatId, async () => {
        const b = await getBuffer(chatId);
        if (!b) return;
        b.deferredUntil = b.deferredUntil === null ? decision.at : Math.min(b.deferredUntil, decision.at);
        await saveBuffer(b);
        await this.scheduleTimer(b);
      });
      return 'defer';
    }
    console.debug(`[Chat Mood] analysing ${chatId} (trigger: ${reason})`);
    await this.analyse(chatId);
    return 'run';
  }

  private async pickAnalyzer(kind: ChatKind = 'direct'): Promise<Analyzer> {
    const a = this.deps.analyzer;
    return 'current' in a ? a.current(kind) : a;
  }

  /** At most one analysis per this interval: 30 s for one-to-one chats, 5 min for groups. */
  private intervalFor(chat: ChatInfo): number {
    return chat.isGroup ? this.cfg.group.minIntervalMs : this.cfg.minIntervalMs;
  }

  /**
   * Run one analysis. `extra`: more messages to include (re-analyse). `fresh`: ignore the previous
   * card's summary. On failure the previous card is kept and the error is reported to the tab.
   */
  private async analyse(chatId: string, opts: { extra?: Message[]; fresh?: boolean } = {}): Promise<void> {
    if (this.running.has(chatId)) return;
    this.running.add(chatId);
    try {
      const buffer = await getBuffer(chatId);
      if (!buffer) return;
      const pool = opts.extra
        ? mergeMessages(buffer.messages, opts.extra.filter((m) => m.chatId === chatId), this.cfg.bufferCap).messages
        : buffer.messages;
      if (!pool.length) return;

      const isGroup = buffer.chat.isGroup;
      const analyzer = await this.pickAnalyzer(isGroup ? 'group' : 'direct');
      await this.notifyTabs(chatId, await this.getStatus(chatId)); // "Analysing…"
      const previous = await getStoredCard(chatId);
      const messages = sortMessages(pool);
      const last = messages[messages.length - 1]!;
      // Busy groups: only the newest messages are analysed; older buffered ones are dropped with them.
      const analysed = isGroup ? messages.slice(-this.cfg.group.maxMessages) : messages;
      if (analysed.length < messages.length) {
        console.log(`[Chat Mood] group ${chatId}: analysing the newest ${analysed.length} of ${messages.length} messages`);
      }
      // A summary is only useful memory for the analyzer that wrote it (stub summaries are noise to the model).
      const memory = !opts.fresh && previous && previous.analyzer === analyzer.name ? previous.card : null;
      const input = {
        contactName: buffer.chat.contactName,
        previousCard: memory,
        sessions: splitSessions(analysed, this.cfg.sessionGapMs),
        isGroup,
      };
      const started = this.now();
      const output = await analyzer.analyze(input);
      const now = this.now();
      console.log(`[Chat Mood] analysis of ${chatId} by ${analyzer.name} took ${now - started} ms (${analysed.length} messages)`);

      const upTo =
        previous && previous.analysedUpTo.timestamp > last.timestamp
          ? previous.analysedUpTo // re-analysis of older messages never moves analysedUpTo back
          : {
              messageId: last.id,
              timestamp: last.timestamp,
              idsAtTimestamp: [
                ...new Set([
                  ...(previous?.analysedUpTo.timestamp === last.timestamp ? previous.analysedUpTo.idsAtTimestamp : []),
                  ...messages.filter((m) => m.timestamp === last.timestamp).map((m) => m.id),
                ]),
              ],
            };
      const stored: StoredCard = {
        card: {
          chatId,
          platform: buffer.chat.platform,
          contactName: buffer.chat.contactName,
          emoji: output.emoji,
          mood: output.mood,
          oneLiner: output.oneLiner,
          summary: output.summary,
          openLoop: output.openLoop ?? null,
          confidence: output.confidence ?? null,
          lastMessageId: upTo.messageId,
          updatedAt: now,
        },
        analysedUpTo: upTo,
        analyzer: analyzer.name,
        model: analyzer.model ?? null,
        promptVersion: analyzer.promptVersion ?? null,
        chatType: isGroup ? 'group' : '1:1',
        language: languageTag(analysed.map((m) => m.text)),
      };
      await saveStoredCard(stored);

      // For feedback on this card: names to anonymise and, if opted in, the anonymised conversation (memory only).
      const senders = senderNamesOf(input);
      const settings = await this.deps.getSettings();
      await saveFeedbackContext(chatId, {
        names: senders,
        conversation: settings.saveConversations
          ? anonymiseInput(input, anonymiserFor(input.contactName, isGroup, senders))
          : null,
      });

      const analysedIds = new Set(messages.map((m) => m.id));
      await this.mutex.run(chatId, async () => {
        const b = (await getBuffer(chatId)) ?? buffer;
        b.messages = b.messages.filter((m) => !analysedIds.has(m.id) && isUnanalysed(m, stored.analysedUpTo));
        b.lastAnalysedAt = now;
        b.deferredUntil = null;
        b.lastError = null;
        await saveBuffer(b);
        await this.scheduleTimer(b);
      });

      if ((await this.deps.getSettings()).debugMode) {
        await this.deps.debug?.saveRun({ chatId, at: now, analyzer: analyzer.name, input, output });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error('[Chat Mood] analysis failed for', chatId, error);
      await this.mutex.run(chatId, async () => {
        const b = await getBuffer(chatId);
        if (!b) return;
        b.lastError = message;
        b.lastAnalysedAt = this.now(); // back off for one interval instead of retrying in a loop
        b.deferredUntil = this.now() + this.intervalFor(b.chat);
        await saveBuffer(b);
        await this.scheduleTimer(b);
      });
    } finally {
      this.running.delete(chatId);
    }
    await this.notifyTabs(chatId, await this.getStatus(chatId));
  }

  private async notifyTabs(chatId: string, status: ChatStatus): Promise<void> {
    if (!this.deps.notifyTab) return;
    const tabs = await getTabChats();
    for (const [tabId, id] of Object.entries(tabs)) {
      if (id === chatId) await this.deps.notifyTab(Number(tabId), status);
    }
  }
}
