import { useState } from 'react';
import { formatRelative } from '@/lib/format';
import { badgeView, pendingText, type BadgeState, type Theme } from './view';

export interface BadgeProps {
  state: BadgeState;
  theme: Theme;
  /** Current time (epoch ms); passed in so "X ago" can be re-rendered on a timer and tested. */
  now: number;
  /** "Re-analyse" clicked in the expanded view. */
  onReanalyse?: () => void;
}

const capitalize = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s);

/**
 * The mood badge. Collapsed: emoji + one-liner. Click to expand: mood, summary, "updated X ago"
 * and (disabled until Phase 5) feedback buttons. Click again to collapse.
 *
 * Remount with a new `key` per chat so the expanded state never carries over between chats.
 */
export function Badge({ state, theme, now, onReanalyse }: BadgeProps) {
  const [expanded, setExpanded] = useState(false);
  const view = badgeView(state, now);
  const open = expanded && view.expandable;

  return (
    <div
      className={`${theme === 'dark' ? 'dark' : ''} font-sans text-[13px] leading-[18px]`}
      data-testid="chat-mood-badge"
      data-state={state.kind}
      data-theme={theme}
    >
      <div
        className={
          (open ? 'w-full' : 'w-fit') +
          ' max-w-full overflow-hidden rounded-[10px] border border-solid ' +
          (view.tone === 'error'
            ? 'border-[#f1c0bd] bg-[#fdecea] text-[#8a1c13] dark:border-[#5c2b29] dark:bg-[#3b2120] dark:text-[#f6b8b3]'
            : 'border-[#e9edef] bg-white text-[#111b21] dark:border-[#2a3942] dark:bg-[#202c33] dark:text-[#e9edef]')
        }
        style={{ boxShadow: '0 1px 2px rgba(11, 20, 26, 0.15)' }}
      >
        <button
          type="button"
          className={
            'flex w-full min-w-0 items-center gap-2 bg-transparent px-[10px] py-[6px] text-left text-inherit ' +
            (view.expandable ? 'cursor-pointer' : 'cursor-default')
          }
          aria-expanded={view.expandable ? open : undefined}
          aria-label={`Chat mood: ${view.oneLiner}`}
          title={view.oneLiner}
          onClick={() => view.expandable && setExpanded((e) => !e)}
          data-testid="chat-mood-toggle"
        >
          <span className="shrink-0 text-[16px] leading-none" aria-hidden="true">
            {view.emoji}
          </span>
          <span className="min-w-0 truncate" data-testid="chat-mood-oneliner">
            {view.oneLiner}
          </span>
          {view.lowConfidence && (
            <span
              className="shrink-0 text-[11px] font-semibold text-[#8696a0]"
              title="Low confidence: the AI wasn't sure about this one"
              data-testid="chat-mood-low-confidence"
            >
              ?
            </span>
          )}
          {view.pendingCount > 0 && (
            <span
              className="shrink-0 rounded-full bg-[#d9fdd3] px-[6px] text-[11px] leading-[16px] text-[#0a5c36] dark:bg-[#005c4b] dark:text-[#d9fdd3]"
              title={pendingText(view.pendingCount)}
              data-testid="chat-mood-pending-chip"
            >
              {view.pendingCount} new
            </span>
          )}
          {view.expandable && (
            <span className="shrink-0 text-[11px] text-[#667781] dark:text-[#8696a0]" aria-hidden="true">
              {open ? '▴' : '▾'}
            </span>
          )}
        </button>

        {open && (
          <div
            className="cursor-pointer border-0 border-t border-solid border-[#e9edef] px-[10px] pt-[8px] pb-[10px] dark:border-[#2a3942]"
            onClick={() => setExpanded(false)}
            data-testid="chat-mood-details"
          >
            <div className="font-semibold" data-testid="chat-mood-mood">
              {capitalize(view.mood)}
            </div>
            <p className="mt-[4px] mb-0 whitespace-pre-line" data-testid="chat-mood-summary">
              {view.summary}
            </p>
            {view.openLoop && (
              <p className="mt-[6px] mb-0 text-[12px]" data-testid="chat-mood-open-loop">
                <span className="font-semibold">Follow up:</span> {view.openLoop}
              </p>
            )}
            {view.lowConfidence && (
              <p className="mt-[6px] mb-0 text-[12px] text-[#667781] dark:text-[#8696a0]">Low confidence: the AI wasn't sure.</p>
            )}
            {view.notice && (
              <p className="mt-[6px] mb-0 text-[12px] text-[#8a1c13] dark:text-[#f6b8b3]" data-testid="chat-mood-notice">
                {view.notice}
              </p>
            )}
            {view.pendingCount > 0 && (
              <p className="mt-[6px] mb-0 text-[12px] text-[#0a5c36] dark:text-[#d9fdd3]" data-testid="chat-mood-pending">
                {pendingText(view.pendingCount)}
              </p>
            )}
            <div className="mt-[8px] flex items-center justify-between gap-2">
              <span className="text-[12px] text-[#667781] dark:text-[#8696a0]" data-testid="chat-mood-updated">
                {view.updatedAt !== null ? `Updated ${formatRelative(view.updatedAt, now)}` : ''}
              </span>
              <span className="flex gap-1" onClick={(e) => e.stopPropagation()}>
                {view.canReanalyse && onReanalyse && (
                  <button
                    type="button"
                    title="Analyse this chat again from the messages on screen"
                    onClick={onReanalyse}
                    className="cursor-pointer rounded-[6px] border border-solid border-[#e9edef] bg-transparent px-[6px] py-[2px] text-[12px] text-inherit dark:border-[#2a3942]"
                    data-testid="chat-mood-reanalyse"
                  >
                    Re-analyse
                  </button>
                )}
                <button
                  type="button"
                  disabled
                  title="Feedback arrives in a later version"
                  aria-label="Good summary (coming soon)"
                  className="cursor-not-allowed rounded-[6px] border border-solid border-[#e9edef] bg-transparent px-[6px] py-[2px] opacity-50 dark:border-[#2a3942]"
                >
                  👍
                </button>
                <button
                  type="button"
                  disabled
                  title="Feedback arrives in a later version"
                  aria-label="Bad summary (coming soon)"
                  className="cursor-not-allowed rounded-[6px] border border-solid border-[#e9edef] bg-transparent px-[6px] py-[2px] opacity-50 dark:border-[#2a3942]"
                >
                  👎
                </button>
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
