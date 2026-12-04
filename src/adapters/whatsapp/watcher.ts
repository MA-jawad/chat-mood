/**
 * Watches WhatsApp Web for chat switches and new messages. Read-only: it observes
 * mutations and reads the DOM, but never scrolls, clicks or changes the page.
 */
import type { Message } from '@/lib/schemas';
import { MessageCache } from '@/lib/message-cache';
import { checkSelectorHealth, readHeader, readItems, type HealthIssue } from './dom';
import {
  buildMessages,
  chatIdFor,
  DEFAULT_DATE_ORDER,
  emptySkipped,
  parseMessageId,
  type DateOrder,
  type SkipReason,
} from './parse';

export interface OpenChat {
  chatId: string;
  contactName: string;
}

export interface ChatSnapshot {
  chat: OpenChat;
  messages: Message[];
  skipped: Record<SkipReason, number>;
  dateOrder: DateOrder;
}

export interface WatcherCallbacks {
  /** Fired once per chat open, after the DOM settles, with every message read so far. */
  onChatOpen(snapshot: ChatSnapshot): void;
  /** Fired for messages first seen after the chat was announced (new, or older ones scrolled into view). */
  onMessages(chat: OpenChat, messages: Message[], previousLatest: number | null): void;
  /** Fired once per broken selector key per page session. */
  onHealthIssue(issue: HealthIssue): void;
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

  start(): void {
    if (this.observer) return;
    this.observer = new MutationObserver(() => this.scheduleScan());
    this.observer.observe(this.doc.body, { childList: true, subtree: true, characterData: true });
    this.scheduleScan();
  }

  stop(): void {
    this.observer?.disconnect();
    this.observer = null;
    if (this.scanTimer) clearTimeout(this.scanTimer);
    if (this.state?.settleTimer) clearTimeout(this.state.settleTimer);
    this.scanTimer = null;
    this.state = null;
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

  private scan(): void {
    const header = readHeader(this.doc);
    if (!header?.contactName) {
      if (this.state?.settleTimer) clearTimeout(this.state.settleTimer);
      this.state = null;
      // A chat panel without a readable name for a while means the header selector broke.
      if (!header) this.nameMissingSince = null;
      else if (this.nameMissingSince === null) this.nameMissingSince = Date.now();
      else if (Date.now() - this.nameMissingSince > NAME_MISSING_WARN_MS) this.reportHealth();
      return;
    }
    this.nameMissingSince = null;

    const key = `${this.mainId(header.main)}|${header.contactName}`;
    if (this.state?.key !== key) {
      if (this.state?.settleTimer) clearTimeout(this.state.settleTimer);
      const state: ChatState = {
        key,
        chat: { chatId: '', contactName: header.contactName },
        cache: new MessageCache(),
        announced: false,
        settleTimer: null,
        lastSkipped: null,
      };
      state.settleTimer = setTimeout(() => this.announce(state), SETTLE_MS);
      this.state = state;
    }

    const state = this.state;
    const items = readItems(header.main);
    const legacyJid = items.map((i) => (i.kind === 'row' ? parseMessageId(i.dataId).chatJid : null)).find(Boolean) ?? null;
    state.chat.chatId = chatIdFor(header.contactName, legacyJid);

    const result = buildMessages(items, {
      chatId: state.chat.chatId,
      contactName: header.contactName,
      now: Date.now(),
      dateOrder: this.learnedDateOrder,
    });
    if (result.dateOrderFromData) this.learnedDateOrder = result.dateOrder;
    state.lastSkipped = result.skipped;

    const previousLatest = state.cache.latestTimestamp;
    const added = state.cache.addAll(result.messages);
    if (state.announced && added.length) this.callbacks.onMessages(state.chat, added, previousLatest);
  }

  private announce(state: ChatState): void {
    if (this.state !== state) return;
    state.settleTimer = null;
    state.announced = true;
    this.reportHealth();
    this.callbacks.onChatOpen({
      chat: state.chat,
      messages: state.cache.all(),
      skipped: state.lastSkipped ?? emptySkipped(),
      dateOrder: this.learnedDateOrder ?? DEFAULT_DATE_ORDER,
    });
  }

  private reportHealth(): void {
    for (const issue of checkSelectorHealth(this.doc)) {
      if (this.reportedIssues.has(issue.key)) continue;
      this.reportedIssues.add(issue.key);
      this.callbacks.onHealthIssue(issue);
    }
  }
}
