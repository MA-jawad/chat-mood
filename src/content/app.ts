/**
 * Content-side orchestration: turns adapter events (chat change/open, new messages) into
 * background events (chatOpened / newMessages / chatLeft), runs history backfill on the first
 * open of a chat without a card, and keeps the badge in sync. Site-agnostic.
 */
import type { ChatStatus, ToBackground } from '@/lib/protocol';
import { ChatStatus as ChatStatusSchema } from '@/lib/protocol';
import type { ChatInfo, Message, Platform, StoredCard } from '@/lib/schemas';
import type { Correction, Rating } from '@/lib/feedback-schema';
import { detectMentions, mergeLids, parseMyNames } from '@/lib/mentions';
import type { Settings } from '@/lib/settings';
import type { BackfillResult } from './backfill';

export interface ChatRef {
  chatId: string;
  contactName: string;
}

export interface OpenedSnapshot {
  chat: ChatRef;
  messages: Message[];
  isGroup: boolean;
  /** Non-null when the adapter can't read this chat properly. */
  problem: string | null;
}

/** The subset of BadgeController the app drives. */
export interface BadgePort {
  setEnabled(enabled: boolean): void;
  chatChanged(chat: ChatRef | null, card: StoredCard['card'] | null): void;
  chatOpened(chat: ChatRef, messages: Message[], problem: string | null): void;
  messagesAdded(chat: ChatRef, messages: Message[]): void;
  setCard(chat: ChatRef, card: StoredCard['card'] | null): void;
  setPending(chat: ChatRef, pendingCount: number): void;
  setBackfilling(chat: ChatRef, backfilling: boolean): void;
  setHidden(chat: ChatRef, hidden: boolean): void;
  setAnalysing(chat: ChatRef, analysing: boolean): void;
  setAnalysisError(chat: ChatRef, message: string | null): void;
}

export interface BackfillRun {
  run(): Promise<BackfillResult>;
  abort(reason: string): void;
}

export interface ContentAppDeps {
  platform: Platform;
  badge: BadgePort;
  send(msg: ToBackground): Promise<unknown>;
  getCard(chatId: string): StoredCard | null;
  getSettings(): Settings;
  /** A backfill for the open chat, or null if the page has no scrollable panel. */
  createBackfill(): BackfillRun | null;
  isHidden(): boolean;
  /** Save learned mention ids (settings.myLids). */
  saveMyLids?(lids: string[]): Promise<unknown> | void;
  log?(message: string, ...args: unknown[]): void;
}

interface ActiveChat {
  chat: ChatRef;
  info: ChatInfo | null;
  /** All messages read for this chat while it was open (sent with chatOpened). */
  messages: Map<string, Message>;
  /** chatOpened was sent: later events (newMessages, chatLeft) may follow. */
  sent: boolean;
  /** Group chat while "Include group chats" is off: no badge, nothing sent. */
  excluded: boolean;
  backfill: BackfillRun | null;
  /** A re-analysis was already requested for this open (avoid loops on needsReanalysis). */
  reanalyseRequested: boolean;
}

export class ContentApp {
  private active: ActiveChat | null = null;
  /** Learned lids not yet visible in settings (saving is async). */
  private readonly pendingLids: string[] = [];
  private readonly log: (message: string, ...args: unknown[]) => void;

  constructor(private readonly deps: ContentAppDeps) {
    this.log = deps.log ?? (() => undefined);
  }

  onChatChange(chat: ChatRef | null): void {
    const prev = this.active;
    if (prev) {
      prev.backfill?.abort('chat switch');
      if (prev.sent && prev.info) void this.post({ type: 'chatLeft', chatId: prev.info.chatId, reason: 'switch' });
    }
    this.active = chat
      ? { chat, info: null, messages: new Map(), sent: false, excluded: false, backfill: null, reanalyseRequested: false }
      : null;
    this.deps.badge.chatChanged(chat, chat ? (this.deps.getCard(chat.chatId)?.card ?? null) : null);
  }

  async onChatOpen(snapshot: OpenedSnapshot): Promise<void> {
    const entry = this.active;
    if (!entry || entry.chat !== snapshot.chat) return;
    const { chat } = entry;
    const info: ChatInfo = {
      chatId: chat.chatId,
      platform: this.deps.platform,
      contactName: chat.contactName,
      isGroup: snapshot.isGroup,
    };
    entry.info = info;
    for (const m of this.mark(snapshot.messages)) entry.messages.set(m.id, m);
    this.deps.badge.chatOpened(chat, snapshot.messages, snapshot.problem);

    const settings = this.deps.getSettings();
    if (snapshot.isGroup && !settings.includeGroups) {
      entry.excluded = true;
      this.deps.badge.setHidden(chat, true);
      this.log('group chat: badge hidden, not analysed (enable "Include group chats" to change)');
      return;
    }
    if (snapshot.problem) return; // don't feed a misread chat into analysis

    const status = await this.request({ type: 'getChatStatus', chatId: info.chatId });
    if (status) this.applyStatus(entry, status);

    let backfilled = false;
    const hasCard = !!(status?.card ?? this.deps.getCard(info.chatId));
    // Groups skip history backfill: busy groups have long histories, and only recent messages matter.
    if (!hasCard && !status?.backfilled && settings.readHistory && !info.isGroup && entry === this.active) {
      const backfill = this.deps.createBackfill();
      if (backfill) {
        entry.backfill = backfill;
        this.deps.badge.setBackfilling(chat, true);
        const result = await backfill.run();
        entry.backfill = null;
        this.deps.badge.setBackfilling(chat, false);
        backfilled = result.outcome !== 'aborted';
        this.log(`history backfill: ${result.outcome}${result.abortReason ? ` (${result.abortReason})` : ''}, ${entry.messages.size} messages`);
      }
    }

    const opened = await this.request({ type: 'chatOpened', chat: info, messages: [...entry.messages.values()], backfilled });
    entry.sent = true;
    if (opened) this.applyStatus(entry, opened);

    // Left while backfilling: the chat was never "left" from the background's point of view.
    if (entry !== this.active) void this.post({ type: 'chatLeft', chatId: info.chatId, reason: 'switch' });
    else if (this.deps.isHidden()) void this.post({ type: 'chatLeft', chatId: info.chatId, reason: 'hidden' });
  }

  async onMessages(chat: ChatRef, messages: Message[]): Promise<void> {
    const entry = this.active;
    if (!entry || entry.chat !== chat) return;
    const marked = this.mark(messages);
    for (const m of marked) entry.messages.set(m.id, m);
    this.deps.badge.messagesAdded(chat, marked);
    if (!entry.sent || entry.excluded || !entry.info) return; // held until chatOpened (e.g. during backfill)
    const status = await this.request({ type: 'newMessages', chat: entry.info, messages: marked });
    if (status) this.applyStatus(entry, status);
  }

  async onVisibilityChange(hidden: boolean): Promise<void> {
    const entry = this.active;
    if (!entry) return;
    if (hidden) {
      entry.backfill?.abort('tab hidden');
      if (entry.sent && entry.info) await this.post({ type: 'chatLeft', chatId: entry.info.chatId, reason: 'hidden' });
    } else if (entry.sent && entry.info && !entry.excluded) {
      const status = await this.request({ type: 'chatOpened', chat: entry.info, messages: [...entry.messages.values()], backfilled: false });
      if (status) this.applyStatus(entry, status);
    }
  }

  onPageHide(): void {
    const entry = this.active;
    entry?.backfill?.abort('page closed');
    if (entry?.sent && entry.info) void this.post({ type: 'chatLeft', chatId: entry.info.chatId, reason: 'closed' });
  }

  /** Status pushed by the background after an analysis. */
  onStatus(status: ChatStatus): void {
    const entry = this.active;
    if (entry?.info?.chatId === status.chatId) this.applyStatus(entry, status);
  }

  /** A card changed in storage (analysis finished, or data deleted). */
  onCardChanged(chatId: string, card: StoredCard | null): void {
    const entry = this.active;
    if (entry && entry.chat.chatId === chatId) {
      this.deps.badge.setCard(entry.chat, card?.card ?? null);
      if (!card) this.deps.badge.setPending(entry.chat, 0);
    }
  }

  /** 👍/👎 in the badge: the background stores anonymised feedback and marks the card rated. */
  async onFeedback(chat: ChatRef, rating: Rating, correction: Correction | null): Promise<void> {
    const entry = this.active;
    if (!entry || entry.chat !== chat) return;
    const status = await this.request({ type: 'submitFeedback', chatId: chat.chatId, rating, correction });
    if (status) this.applyStatus(entry, status);
  }

  /** "Re-analyse" in the badge, or a card flagged by "Re-analyse all stub cards". */
  async onReanalyse(chat: ChatRef): Promise<void> {
    const entry = this.active;
    if (!entry || entry.chat !== chat || !entry.sent || entry.excluded || !entry.info) return;
    entry.reanalyseRequested = true;
    this.deps.badge.setAnalysing(chat, true);
    const status = await this.request({ type: 'reanalyse', chat: entry.info, messages: [...entry.messages.values()] });
    if (status) this.applyStatus(entry, status);
    else this.deps.badge.setAnalysing(chat, false);
  }

  onSettingsChanged(settings: Settings): void {
    this.deps.badge.setEnabled(settings.showBadge);
    const entry = this.active;
    if (entry?.info?.isGroup) this.deps.badge.setHidden(entry.chat, !settings.includeGroups);
  }

  /** Flag messages that @mention me (learned lids, then names from settings); learn my lid from name matches. */
  private mark(messages: Message[]): Message[] {
    const settings = this.deps.getSettings();
    const known = [...settings.myLids, ...this.pendingLids];
    const { messages: marked, learnedLids } = detectMentions(messages, { names: parseMyNames(settings.myNames), lids: known });
    if (learnedLids.length) {
      this.pendingLids.push(...learnedLids);
      this.log(`learned ${learnedLids.length} mention id(s) for you from a name match`);
      void this.deps.saveMyLids?.(mergeLids(settings.myLids, learnedLids));
    }
    return marked;
  }

  private applyStatus(entry: ActiveChat, status: ChatStatus): void {
    if (entry !== this.active) return;
    const { chat } = entry;
    if (status.card) this.deps.badge.setCard(chat, status.card.card);
    this.deps.badge.setPending(chat, status.pendingCount);
    this.deps.badge.setAnalysing(chat, status.analysing);
    this.deps.badge.setAnalysisError(chat, status.error);
    if (status.card?.needsReanalysis && entry.sent && !entry.reanalyseRequested && !status.analysing) {
      this.log('card flagged for re-analysis: re-analysing from the messages on screen');
      void this.onReanalyse(chat);
    }
  }

  private async post(msg: ToBackground): Promise<unknown> {
    try {
      return await this.deps.send(msg);
    } catch (error) {
      this.log(`could not reach the background (${msg.type})`, error); // e.g. extension reloaded
      return null;
    }
  }

  private async request(msg: ToBackground): Promise<ChatStatus | null> {
    const parsed = ChatStatusSchema.safeParse(await this.post(msg));
    return parsed.success ? parsed.data : null;
  }
}
