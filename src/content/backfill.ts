/**
 * History backfill: the ONLY exception to the read-only rule. The first time a chat without a
 * card is opened, scroll the message panel up so older messages render and get read, until the
 * goal (2 sessions back, 80 messages, or 7 days) is met, then restore the scroll position.
 *
 * Stops immediately on any user input (wheel, touch, key, pointer) or when abort() is called
 * (chat switch, tab hidden). After a user-initiated stop the position is NOT restored: the user
 * has taken over scrolling.
 */
import { CONFIG } from '@/lib/config';
import type { Message } from '@/lib/schemas';
import { backfillGoalReached } from '@/lib/sessions';

export interface Scroller {
  scrollTop: number;
  readonly scrollHeight: number;
  readonly clientHeight: number;
  getBoundingClientRect(): DOMRect;
}

export interface BackfillDeps {
  scroller: Scroller;
  /** Message rows currently in the DOM, with a stable id (data-id). */
  rows(): { id: string; el: { getBoundingClientRect(): DOMRect } }[];
  /** Messages read so far for this chat (grows as rows render). */
  getMessages(): Message[];
  /** Force an immediate read of the page. */
  readNow(): void;
  /** Where user input is listened for (document). */
  inputTarget: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  config?: typeof CONFIG.backfill;
  sessionGapMs?: number;
}

export type BackfillOutcome = 'goal' | 'top' | 'timeout' | 'aborted';

export interface BackfillResult {
  outcome: BackfillOutcome;
  abortReason: string | null;
  restored: boolean;
  steps: number;
}

const USER_INPUT_EVENTS = ['wheel', 'touchstart', 'keydown', 'pointerdown', 'mousedown'] as const;
const STEP_FRACTION = 0.8;
const POLL_MS = 150;

interface Position {
  atBottom: boolean;
  scrollTop: number;
  scrollHeight: number;
  anchorId: string | null;
  anchorOffset: number;
}

export class HistoryBackfill {
  private abortReason: string | null = null;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly cfg: typeof CONFIG.backfill;
  private readonly onUserInput = (e: Event) => this.abort(`user ${e.type}`);

  constructor(private readonly deps: BackfillDeps) {
    this.now = deps.now ?? Date.now;
    this.sleep = deps.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.cfg = deps.config ?? CONFIG.backfill;
  }

  get aborted(): boolean {
    return this.abortReason !== null;
  }

  abort(reason: string): void {
    this.abortReason ??= reason;
  }

  async run(): Promise<BackfillResult> {
    const { scroller, inputTarget } = this.deps;
    for (const t of USER_INPUT_EVENTS) inputTarget.addEventListener(t, this.onUserInput, { capture: true, passive: true });
    const saved = this.capture();
    const started = this.now();
    let steps = 0;
    let outcome: BackfillOutcome;

    try {
      for (;;) {
        this.deps.readNow();
        if (this.aborted) {
          outcome = 'aborted';
          break;
        }
        if (backfillGoalReached(this.deps.getMessages(), this.now(), this.cfg, this.deps.sessionGapMs)) {
          outcome = 'goal';
          break;
        }
        if (this.now() - started > this.cfg.timeoutMs) {
          outcome = 'timeout';
          break;
        }

        const wasAtTop = scroller.scrollTop <= 0;
        const heightBefore = scroller.scrollHeight;
        if (!wasAtTop) {
          scroller.scrollTop = Math.max(0, scroller.scrollTop - scroller.clientHeight * STEP_FRACTION);
          steps++;
          await this.sleep(this.cfg.stepWaitMs);
          continue;
        }

        // At the top of what is loaded: wait for WhatsApp to load older messages.
        const deadline = this.now() + this.cfg.loadWaitMs;
        while (!this.aborted && scroller.scrollHeight <= heightBefore && this.now() < deadline) {
          await this.sleep(POLL_MS);
        }
        if (this.aborted) continue;
        if (scroller.scrollHeight <= heightBefore) {
          outcome = 'top'; // start of the chat
          break;
        }
      }
    } finally {
      for (const t of USER_INPUT_EVENTS) inputTarget.removeEventListener(t, this.onUserInput, { capture: true });
    }

    let restored = false;
    if (outcome! !== 'aborted') {
      await this.restore(saved);
      restored = true;
    }
    this.deps.readNow();
    return { outcome: outcome!, abortReason: this.abortReason, restored, steps };
  }

  private capture(): Position {
    const { scroller } = this.deps;
    const panelTop = scroller.getBoundingClientRect().top;
    const visible = this.deps.rows().find((r) => r.el.getBoundingClientRect().bottom > panelTop);
    return {
      atBottom: scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 4,
      scrollTop: scroller.scrollTop,
      scrollHeight: scroller.scrollHeight,
      anchorId: visible?.id ?? null,
      anchorOffset: visible ? visible.el.getBoundingClientRect().top - panelTop : 0,
    };
  }

  /** Put the view back exactly: same bottom, or the same message at the same offset. */
  private async restore(p: Position): Promise<void> {
    const { scroller } = this.deps;
    for (let pass = 0; pass < 2; pass++) {
      if (p.atBottom) {
        scroller.scrollTop = scroller.scrollHeight;
      } else {
        const anchor = p.anchorId ? this.deps.rows().find((r) => r.id === p.anchorId) : undefined;
        if (anchor) {
          const offset = anchor.el.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
          scroller.scrollTop += offset - p.anchorOffset;
        } else {
          scroller.scrollTop = p.scrollTop + (scroller.scrollHeight - p.scrollHeight);
        }
      }
      if (pass === 0) await this.sleep(POLL_MS); // let late layout settle, then correct once more
    }
  }
}
