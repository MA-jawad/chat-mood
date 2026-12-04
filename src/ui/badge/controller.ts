/**
 * Decides what the badge shows and keeps it mounted. Site-agnostic: the adapter supplies the
 * anchor (element the badge goes after) and the page theme.
 */
import type { Message } from '@/lib/schemas';
import { BadgeMount } from './mount';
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
}

const DEFAULT_TICK_MS = 30_000;

export class BadgeController {
  private readonly mount: BadgeMount;
  private readonly now: () => number;
  private enabled = false;
  private theme: Theme;
  private chat: ChatRef | null = null;
  private state: BadgeState | null = null;
  private seen = 0;
  private last: { sender: Message['sender']; timestamp: number } | null = null;
  private ticker: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly deps: BadgeControllerDeps) {
    this.mount = deps.mount ?? new BadgeMount();
    this.now = deps.now ?? Date.now;
    this.theme = deps.readTheme();
  }

  get currentState(): BadgeState | null {
    return this.state;
  }

  /** "Show badge" setting. The badge stays hidden until this is first called with true. */
  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.sync();
  }

  /** A different chat is open (or none). Must be called synchronously on detection. */
  chatChanged(chat: ChatRef | null): void {
    this.chat = chat;
    this.seen = 0;
    this.last = null;
    this.state = chat ? { kind: 'loading', chatId: chat.chatId } : null;
    this.theme = this.deps.readTheme();
    this.sync();
  }

  /** Initial messages for the open chat are read. */
  chatOpened(chat: ChatRef, messages: Message[], problem: string | null = null): void {
    if (chat !== this.chat) return;
    if (problem) {
      this.state = { kind: 'error', chatId: chat.chatId, message: problem };
      this.sync();
      return;
    }
    this.seen = 0;
    this.last = null;
    this.addMessages(messages);
    this.state = this.placeholder(chat);
    this.sync();
  }

  /** New (or newly scrolled-in) messages for the open chat. */
  messagesAdded(chat: ChatRef, messages: Message[]): void {
    if (chat !== this.chat) return;
    this.addMessages(messages);
    if (this.state?.kind === 'placeholder') {
      this.state = this.placeholder(chat);
      this.sync();
    }
  }

  showError(chat: ChatRef, message: string): void {
    if (chat !== this.chat) return;
    this.state = { kind: 'error', chatId: chat.chatId, message };
    this.sync();
  }

  /** Page DOM changed: re-mount if the page re-rendered and dropped our host. Cheap; no re-render. */
  domChanged(): void {
    if (!this.enabled || !this.state) return;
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

  private addMessages(messages: Message[]): void {
    for (const m of messages) {
      this.seen++;
      if (!this.last || m.timestamp >= this.last.timestamp) this.last = { sender: m.sender, timestamp: m.timestamp };
    }
  }

  private placeholder(chat: ChatRef): BadgeState {
    return { kind: 'placeholder', chatId: chat.chatId, messagesSeen: this.seen, lastMessage: this.last, updatedAt: this.now() };
  }

  private sync(): void {
    const anchor = this.enabled && this.state ? this.deps.findAnchor() : null;
    if (!anchor || !this.state) {
      this.mount.detach();
      this.stopTicker();
      return;
    }
    this.mount.place(anchor);
    this.mount.render(this.state, this.theme, this.now());
    this.startTicker();
  }

  private startTicker(): void {
    if (this.ticker) return;
    this.ticker = setInterval(() => {
      if (this.state && this.mount.mounted) this.mount.render(this.state, this.theme, this.now());
    }, this.deps.tickMs ?? DEFAULT_TICK_MS);
  }

  private stopTicker(): void {
    if (this.ticker) clearInterval(this.ticker);
    this.ticker = null;
  }
}
