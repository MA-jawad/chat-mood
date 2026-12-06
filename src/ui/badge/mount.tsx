/**
 * Mounts the badge in a closed Shadow DOM so the page's CSS can't style it, our CSS can't leak
 * out, and the page's scripts can't read its contents. The host element is the only node we
 * ever add to a chat site's DOM.
 */
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import css from './badge.css?inline';
import { Badge, type BadgeProps } from './Badge';

/** Callbacks for the badge's buttons. */
export type BadgeActions = Pick<BadgeProps, 'onReanalyse' | 'onFeedback'>;
import { chatIdOf, type BadgeState, type Theme } from './view';

export const HOST_TAG = 'chat-mood-badge';

/**
 * In normal flow, right below the chat header, aligned right: it pushes the message panel down
 * by its own height instead of covering it, and only its own box receives clicks.
 * `all: initial` first so page CSS targeting generic elements can't change it.
 */
const HOST_STYLE = [
  'all: initial',
  'display: block',
  'box-sizing: border-box',
  'position: relative',
  'z-index: 3',
  'opacity: 1',
  'flex: 0 0 auto',
  'align-self: flex-end',
  'margin: 6px 12px 0 auto',
  'width: fit-content',
  'max-width: min(440px, calc(100% - 24px))',
].join('; ');

/** Minimum gap between the badge's bottom edge and the element after it (the message panel). */
export const GAP_BELOW_PX = 6;

export class BadgeMount {
  readonly host: HTMLElement;
  /** The element React renders into (inside the closed shadow root). Exposed for tests. */
  readonly container: HTMLElement;
  private readonly root: Root;
  private readonly resizeObserver: ResizeObserver | null;
  private extraMargin = 0;

  constructor(doc: Document = document) {
    this.host = doc.createElement(HOST_TAG);
    this.host.setAttribute('style', HOST_STYLE);
    const shadow = this.host.attachShadow({ mode: 'closed' });
    const style = doc.createElement('style');
    style.textContent = css;
    this.container = doc.createElement('div');
    shadow.append(style, this.container);
    this.root = createRoot(this.container);
    const RO = doc.defaultView?.ResizeObserver;
    this.resizeObserver = RO ? new RO(() => this.reserveSpace()) : null;
    this.resizeObserver?.observe(this.host);
  }

  get mounted(): boolean {
    return this.host.isConnected;
  }

  /** Put the host right after `anchor` unless it is already there. Returns true if it moved. */
  place(anchor: Element): boolean {
    if (this.host.isConnected && this.host.previousElementSibling === anchor) {
      this.reserveSpace();
      return false;
    }
    anchor.after(this.host);
    this.reserveSpace();
    return true;
  }

  /** Render synchronously, so a chat switch never paints the previous chat's badge. */
  render(state: BadgeState, theme: Theme, now: number, actions: BadgeActions = {}): void {
    flushSync(() => {
      this.root.render(
        <Badge key={chatIdOf(state)} state={state} theme={theme} now={now} onReanalyse={actions.onReanalyse} onFeedback={actions.onFeedback} />,
      );
    });
    this.reserveSpace();
  }

  /**
   * Make sure the element after the badge (the message panel) starts fully below it.
   * Some layouts pull the panel up under the header (negative margin / overlay); in that case
   * grow the badge's bottom margin by exactly the overlap. Stable: once there is no overlap,
   * nothing changes, and collapsing/expanding moves the panel by the same amount as the badge.
   */
  reserveSpace(): void {
    if (!this.host.isConnected) return;
    const next = this.host.nextElementSibling;
    if (!next) return;
    const hostRect = this.host.getBoundingClientRect();
    if (!hostRect.height) return; // no layout (hidden tab, tests without layout)
    const overlap = hostRect.bottom + GAP_BELOW_PX - next.getBoundingClientRect().top;
    if (Math.abs(overlap) < 0.5) return;
    const extra = Math.max(0, this.extraMargin + overlap);
    if (extra === this.extraMargin) return;
    this.extraMargin = extra;
    this.host.style.marginBottom = `${extra}px`;
  }

  /** Remove from the page and clear the content (keeps the instance reusable). */
  detach(): void {
    if (this.host.isConnected) this.host.remove();
    flushSync(() => this.root.render(null));
  }

  destroy(): void {
    this.resizeObserver?.disconnect();
    this.root.unmount();
    this.host.remove();
  }
}
