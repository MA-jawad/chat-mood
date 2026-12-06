/**
 * Decides what the badge shows and keeps it mounted. Site-agnostic: the adapter supplies the
 * anchor (element the badge goes after) and the page theme.
 *
 * What is shown for the open chat, in priority order:
 * hidden (excluded group) → read error → "Reading history…" → stored card (+ N new / Analysing… /
 * analysis failed) → "Analysing…" → analysis error → loading → placeholder.
 */
import type { Correction, Rating } from '@/lib/feedback-schema';
import type { Card, Message } from '@/lib/schemas';
import { BadgeMount, type BadgeActions } from './mount';
import type { BadgeState, Theme } from './view';

/** A chat as reported by the adapter. Compared by identity: a new object means a new chat open. */
export interface ChatRef {
  chatId: string;
  contactName: string;
}

export interface BadgeControllerDeps {
  findAnchor(): Element | null;
  readTheme(): Theme;
  now?: () => number;
  mount?: BadgeMount;
  /** How often "X ago" texts refresh. */
  tickMs?: number;
  /** "Re-analyse" clicked for the open chat. */
  onReanalyse?(chat: ChatRef): void;
  /** 👍/👎 on the open chat's card. */
  onFeedback?(chat: ChatRef, rating: Rating, correction: Correction | null): void;
}

const DEFAULT_TICK_MS = 30_000;

interface ChatModel {
  chat: ChatRef;
  card: Card | null;
  pendingCount: number;
  opened: boolean;
  backfilling: boolean;
  hidden: boolean;
  error: string | null;
  analysing: boolean;
  analysisError: string | null;
  seen: number;
  last: { sender: Message['sender']; timestamp: number } | null;
  updatedAt: number;
}

export class BadgeController {
  private readonly mount: BadgeMount;
  private readonly now: () => number;
  private enabled = false;
  private theme: Theme;
  private model: ChatModel | null = null;
  private ticker: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly deps: BadgeControllerDeps) {
    this.mount = deps.mount ?? new BadgeMount();
    this.now = deps.now ?? Date.now;
    this.theme = deps.readTheme();
  }

  get currentState(): BadgeState | null {
    const m = this.model;
    if (!m || m.hidden) return null;
    const chatId = m.chat.chatId;
    if (m.error) return { kind: 'error', chatId, message: m.error };
    if (m.backfilling) return { kind: 'backfill', chatId };
    if (m.card) {
      return { kind: 'card', card: m.card, pendingCount: m.pendingCount, analysing: m.analysing, analysisError: m.analysisError };
    }
    if (m.analysing) return { kind: 'analysing', chatId };
    if (m.analysisError) return { kind: 'error', chatId, message: m.analysisError };
    if (!m.opened) return { kind: 'loading', chatId };
    return { kind: 'placeholder', chatId, messagesSeen: m.seen, lastMessage: m.last, updatedAt: m.updatedAt };
  }

  /** "Show badge" setting. The badge stays hidden until this is first called with true. */
  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.sync();
  }

  /**
   * A different chat is open (or none). Must be called synchronously on detection.
   * Pass the stored card (if any) so it shows immediately.
   */
  chatChanged(chat: ChatRef | null, card: Card | null = null): void {
    this.model = chat
      ? {
          chat,
          card,
          pendingCount: 0,
          opened: false,
          backfilling: false,
          hidden: false,
          error: null,
          analysing: false,
          analysisError: null,
          seen: 0,
          last: null,
          updatedAt: this.now(),
        }
      : null;
    this.theme = this.deps.readTheme();
    this.sync();
  }

  /** Initial messages for the open chat are read. */
  chatOpened(chat: ChatRef, messages: Message[], problem: string | null = null): void {
    this.update(chat, (m) => {
      m.opened = true;
      m.error = problem;
      m.seen = 0;
      m.last = null;
      this.addMessages(m, messages);
    });
  }

  /** New (or newly scrolled-in) messages for the open chat. */
  messagesAdded(chat: ChatRef, messages: Message[]): void {
    this.update(chat, (m) => this.addMessages(m, messages));
  }

  setCard(chat: ChatRef, card: Card | null): void {
    this.update(chat, (m) => {
      m.card = card;
    });
  }

  setPending(chat: ChatRef, pendingCount: number): void {
    this.update(chat, (m) => {
      m.pendingCount = pendingCount;
    });
  }

  setBackfilling(chat: ChatRef, backfilling: boolean): void {
    this.update(chat, (m) => {
      m.backfilling = backfilling;
    });
  }

  setAnalysing(chat: ChatRef, analysing: boolean): void {
    this.update(chat, (m) => {
      m.analysing = analysing;
    });
  }

  /** The last analysis failed (null: cleared). The stored card, if any, stays visible. */
  setAnalysisError(chat: ChatRef, message: string | null): void {
    this.update(chat, (m) => {
      m.analysisError = message;
    });
  }

  /** Hide for this chat (e.g. a group chat while "Include group chats" is off). */
  setHidden(chat: ChatRef, hidden: boolean): void {
    this.update(chat, (m) => {
      m.hidden = hidden;
    });
  }

  showError(chat: ChatRef, message: string): void {
    this.update(chat, (m) => {
      m.error = message;
    });
  }

  /** Page DOM changed: re-mount if the page re-rendered and dropped our host. Cheap; no re-render. */
  domChanged(): void {
    if (!this.enabled || !this.currentState) return;
    const anchor = this.deps.findAnchor();
    if (!anchor) return;
    if (!this.mount.mounted) {
      this.sync();
      return;
    }
    this.mount.place(anchor);
  }

  /** Re-read the page theme and re-render if it changed. */
  refreshTheme(): void {
    const theme = this.deps.readTheme();
    if (theme === this.theme) return;
    this.theme = theme;
    this.sync();
  }

  destroy(): void {
    this.stopTicker();
    this.mount.destroy();
  }

  private update(chat: ChatRef, fn: (m: ChatModel) => void): void {
    if (!this.model || this.model.chat !== chat) return; // late event for another chat
    fn(this.model);
    this.model.updatedAt = this.now();
    this.sync();
  }

  private addMessages(m: ChatModel, messages: Message[]): void {
    for (const msg of messages) {
      m.seen++;
      if (!m.last || msg.timestamp >= m.last.timestamp) m.last = { sender: msg.sender, timestamp: msg.timestamp };
    }
  }

  private sync(): void {
    const state = this.currentState;
    const anchor = this.enabled && state ? this.deps.findAnchor() : null;
    if (!anchor || !state) {
      this.mount.detach();
      this.stopTicker();
      return;
    }
    this.mount.place(anchor);
    this.mount.render(state, this.theme, this.now(), this.actions());
    this.startTicker();
  }

  private actions(): BadgeActions {
    const chat = this.model?.chat;
    if (!chat) return {};
    const { onReanalyse, onFeedback } = this.deps;
    return {
      onReanalyse: onReanalyse && (() => onReanalyse(chat)),
      onFeedback: onFeedback && ((rating, correction) => onFeedback(chat, rating, correction)),
    };
  }

  private startTicker(): void {
    if (this.ticker) return;
    this.ticker = setInterval(() => {
      const state = this.currentState;
      if (state && this.mount.mounted) this.mount.render(state, this.theme, this.now(), this.actions());
    }, this.deps.tickMs ?? DEFAULT_TICK_MS);
  }

  private stopTicker(): void {
    if (this.ticker) clearInterval(this.ticker);
    this.ticker = null;
  }
}
