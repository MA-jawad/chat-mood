/**
 * Watches WhatsApp Web for chat switches and new messages. Read-only: it observes
 * mutations and reads the DOM, but never scrolls, clicks or changes the page.
 *
 * Chat switches are detected synchronously inside the MutationObserver callback (which runs
 * before the browser paints), so listeners can swap UI without a stale frame. Message
 * scanning is throttled.
 */
import type { Message } from '@/lib/schemas';
import { MessageCache } from '@/lib/message-cache';
import { checkSelectorHealth, isGroupChat, readHeader, readItems, type ChatHeader, type HealthIssue } from './dom';
import {
  buildMessages,
  chatIdFor,
  DEFAULT_DATE_ORDER,
  emptySkipped,
  parseMessageId,
  type DateOrder,
  type SkipReason,
} from './parse';

/** The open chat. A new object is created every time a chat is opened; compare by identity. */
export interface OpenChat {
  chatId: string;
  contactName: string;
}

export interface ChatSnapshot {
  chat: OpenChat;
  messages: Message[];
  skipped: Record<SkipReason, number>;
  dateOrder: DateOrder;
  /** Selector problems present when the chat was announced (all of them, not only new ones). */
  healthIssues: HealthIssue[];
  isGroup: boolean;
}

export interface WatcherCallbacks {
  /** Synchronous, before paint: a different chat is open, or none (null). */
  onChatChange?(chat: OpenChat | null): void;
  /** Once per chat open, after the DOM settles, with every message read so far. */
  onChatOpen?(snapshot: ChatSnapshot): void;
  /** Messages first seen after the chat was announced (new, or older ones scrolled into view). */
  onMessages?(chat: OpenChat, messages: Message[], previousLatest: number | null): void;
  /** Once per broken selector key per page session. */
  onHealthIssue?(issue: HealthIssue): void;
  /** Reading the chat threw. */
  onError?(chat: OpenChat, error: unknown): void;
  /** Synchronous, on every batch of page mutations. Keep it cheap. */
  onDomChange?(): void;
  /** After every (throttled) scan. */
  onScan?(): void;
}

const SCAN_THROTTLE_MS = 250;
const SETTLE_MS = 800;
const NAME_MISSING_WARN_MS = 3000;

interface ChatState {
  key: string;
  chat: OpenChat;
  cache: MessageCache;
  announced: boolean;
  settleTimer: ReturnType<typeof setTimeout> | null;
  lastSkipped: Record<SkipReason, number> | null;
  otherSenderCount: number;
  main: Element;
}

export class WhatsAppWatcher {
  private observer: MutationObserver | null = null;
  private scanTimer: ReturnType<typeof setTimeout> | null = null;
  private state: ChatState | null = null;
  private readonly mainIds = new WeakMap<Element, number>();
  private nextMainId = 1;
  private learnedDateOrder: DateOrder | null = null;
  private readonly reportedIssues = new Set<string>();
  private nameMissingSince: number | null = null;

  constructor(
    private readonly callbacks: WatcherCallbacks,
    private readonly doc: Document = document,
  ) {}

  get currentChat(): OpenChat | null {
    return this.state?.chat ?? null;
  }

  /** Every message read so far for the open chat, oldest first. */
  currentMessages(): Message[] {
    return this.state?.cache.all() ?? [];
  }

  /** Read the page now instead of waiting for the throttled scan (used by history backfill). */
  scanNow(): void {
    this.scan();
  }

  start(): void {
    if (this.observer) return;
    this.observer = new MutationObserver(() => this.onMutations());
    this.observer.observe(this.doc.body, { childList: true, subtree: true, characterData: true });
    this.onMutations();
  }

  stop(): void {
    this.observer?.disconnect();
    this.observer = null;
    if (this.scanTimer) clearTimeout(this.scanTimer);
    if (this.state?.settleTimer) clearTimeout(this.state.settleTimer);
    this.scanTimer = null;
    this.state = null;
  }

  private onMutations(): void {
    this.syncChat();
    this.callbacks.onDomChange?.();
    this.scheduleScan();
  }

  private scheduleScan(): void {
    if (this.scanTimer) return;
    this.scanTimer = setTimeout(() => {
      this.scanTimer = null;
      this.scan();
    }, SCAN_THROTTLE_MS);
  }

  private mainId(main: Element): number {
    let id = this.mainIds.get(main);
    if (!id) {
      id = this.nextMainId++;
      this.mainIds.set(main, id);
    }
    return id;
  }

  /** Detect chat open/close/switch. Cheap enough to run on every mutation batch. */
  private syncChat(): ChatHeader | null {
    const header = readHeader(this.doc);
    if (!header?.contactName) {
      if (header) {
        if (this.nameMissingSince === null) this.nameMissingSince = Date.now();
        else if (Date.now() - this.nameMissingSince > NAME_MISSING_WARN_MS) this.reportHealth();
      } else {
        this.nameMissingSince = null;
      }
      if (this.state) {
        if (this.state.settleTimer) clearTimeout(this.state.settleTimer);
        this.state = null;
        this.callbacks.onChatChange?.(null);
      }
      return null;
    }
    this.nameMissingSince = null;

    const key = `${this.mainId(header.main)}|${header.contactName}`;
    if (this.state?.key !== key) {
      if (this.state?.settleTimer) clearTimeout(this.state.settleTimer);
      const state: ChatState = {
        key,
        chat: { chatId: chatIdFor(header.contactName), contactName: header.contactName },
        cache: new MessageCache(),
        announced: false,
        settleTimer: null,
        lastSkipped: null,
        otherSenderCount: 0,
        main: header.main,
      };
      state.settleTimer = setTimeout(() => this.announce(state), SETTLE_MS);
      this.state = state;
      this.callbacks.onChatChange?.(state.chat);
    }
    return header;
  }

  private scan(): void {
    const header = this.syncChat();
    const state = this.state;
    if (header && state) {
      try {
        this.readMessages(header, state);
      } catch (error) {
        this.callbacks.onError?.(state.chat, error);
      }
    }
    this.callbacks.onScan?.();
  }

  private readMessages(header: ChatHeader, state: ChatState): void {
    const items = readItems(header.main);
    const legacyJid = items.map((i) => (i.kind === 'row' ? parseMessageId(i.dataId).chatJid : null)).find(Boolean) ?? null;
    if (legacyJid) state.chat.chatId = chatIdFor(state.chat.contactName, legacyJid);

    const result = buildMessages(items, {
      chatId: state.chat.chatId,
      contactName: state.chat.contactName,
      now: Date.now(),
      dateOrder: this.learnedDateOrder,
    });
    if (result.dateOrderFromData) this.learnedDateOrder = result.dateOrder;
    state.lastSkipped = result.skipped;
    state.otherSenderCount = Math.max(state.otherSenderCount, result.otherSenderCount);
    state.main = header.main;

    const previousLatest = state.cache.latestTimestamp;
    const added = state.cache.addAll(result.messages);
    if (state.announced && added.length) this.callbacks.onMessages?.(state.chat, added, previousLatest);
  }

  private announce(state: ChatState): void {
    if (this.state !== state) return;
    state.settleTimer = null;
    state.announced = true;
    const healthIssues = this.reportHealth();
    this.callbacks.onChatOpen?.({
      chat: state.chat,
      messages: state.cache.all(),
      skipped: state.lastSkipped ?? emptySkipped(),
      dateOrder: this.learnedDateOrder ?? DEFAULT_DATE_ORDER,
      healthIssues,
      isGroup: isGroupChat(state.main, state.otherSenderCount),
    });
  }

  /** Check selectors; report issues not reported before. Returns all current issues. */
  private reportHealth(): HealthIssue[] {
    const issues = checkSelectorHealth(this.doc);
    for (const issue of issues) {
      if (this.reportedIssues.has(issue.key)) continue;
      this.reportedIssues.add(issue.key);
      this.callbacks.onHealthIssue?.(issue);
    }
    return issues;
  }
}
