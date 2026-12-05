/**
 * Background logic: buffers unanalysed messages per chat (chrome.storage.session), decides when
 * to analyse, runs the analyzer, and writes cards (chrome.storage.local).
 *
 * Raw messages go to the session buffer only, plus IndexedDB when debug mode is on.
 * chrome.storage.local only ever receives StoredCard objects.
 */
import type { Analyzer } from '@/analysis/analyzer';
import { CONFIG } from '@/lib/config';
import { emptyBuffer, getBuffer, getTabChats, saveBuffer, setTabChat, type ChatBuffer } from '@/lib/buffer-store';
import { getStoredCard, saveStoredCard } from '@/lib/card-store';
import type { ChatLeftReason, ChatStatus } from '@/lib/protocol';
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

export interface ChatServiceDeps {
  analyzer: Analyzer;
  scheduler: Scheduler;
  getSettings(): Promise<Settings>;
  now?: () => number;
  config?: typeof CONFIG;
  /** Debug mode sinks (IndexedDB). */
  debug?: {
    saveMessages(messages: Message[], now: number): Promise<void>;
    saveRun(run: DebugRun): Promise<void>;
  };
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
    return { chatId, card, pendingCount: buffer?.messages.length ?? 0, backfilled: buffer?.backfilled ?? false };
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
      minIntervalMs: this.cfg.minIntervalMs,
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

  private async analyse(chatId: string): Promise<void> {
    if (this.running.has(chatId)) return;
    this.running.add(chatId);
    try {
      const buffer = await getBuffer(chatId);
      if (!buffer || !buffer.messages.length) return;
      const previous = await getStoredCard(chatId);
      const messages = sortMessages(buffer.messages);
      const last = messages[messages.length - 1]!;
      const input = {
        contactName: buffer.chat.contactName,
        previousCard: previous?.card ?? null,
        sessions: splitSessions(messages, this.cfg.sessionGapMs),
      };
      const output = await this.deps.analyzer.analyze(input);
      const now = this.now();

      const sameMinute = messages.filter((m) => m.timestamp === last.timestamp).map((m) => m.id);
      const carried = previous?.analysedUpTo.timestamp === last.timestamp ? previous.analysedUpTo.idsAtTimestamp : [];
      const stored: StoredCard = {
        card: {
          chatId,
          platform: buffer.chat.platform,
          contactName: buffer.chat.contactName,
          emoji: output.emoji,
          mood: output.mood,
          oneLiner: output.oneLiner,
          summary: output.summary,
          lastMessageId: last.id,
          updatedAt: now,
        },
        analysedUpTo: {
          messageId: last.id,
          timestamp: last.timestamp,
          idsAtTimestamp: [...new Set([...carried, ...sameMinute])],
        },
        analyzer: this.deps.analyzer.name,
      };
      await saveStoredCard(stored);

      const analysedIds = new Set(messages.map((m) => m.id));
      const remaining = await this.mutex.run(chatId, async () => {
        const b = (await getBuffer(chatId)) ?? buffer;
        b.messages = b.messages.filter((m) => !analysedIds.has(m.id) && isUnanalysed(m, stored.analysedUpTo));
        b.lastAnalysedAt = now;
        b.deferredUntil = null;
        await saveBuffer(b);
        await this.scheduleTimer(b);
        return b;
      });

      if ((await this.deps.getSettings()).debugMode) {
        await this.deps.debug?.saveRun({ chatId, at: now, analyzer: this.deps.analyzer.name, input, output });
      }
      await this.notifyTabs(chatId, {
        chatId,
        card: await getStoredCard(chatId),
        pendingCount: remaining.messages.length,
        backfilled: remaining.backfilled,
      });
    } catch (error) {
      console.error('[Chat Mood] analysis failed for', chatId, error);
      await this.mutex.run(chatId, async () => {
        const b = await getBuffer(chatId);
        if (!b) return;
        b.lastAnalysedAt = this.now(); // back off for one interval instead of retrying in a loop
        b.deferredUntil = this.now() + this.cfg.minIntervalMs;
        await saveBuffer(b);
        await this.scheduleTimer(b);
      });
    } finally {
      this.running.delete(chatId);
    }
  }

  private async notifyTabs(chatId: string, status: ChatStatus): Promise<void> {
    if (!this.deps.notifyTab) return;
    const tabs = await getTabChats();
    for (const [tabId, id] of Object.entries(tabs)) {
      if (id === chatId) await this.deps.notifyTab(Number(tabId), status);
    }
  }
}
