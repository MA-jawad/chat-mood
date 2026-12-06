/**
 * Badge states and the pure mapping from a state to what the badge shows.
 */
import type { Card, Sender } from '@/lib/schemas';
import { formatRelative } from '@/lib/format';

export type BadgeState =
  | { kind: 'loading'; chatId: string }
  /** First open of a chat without a card: scrolling up to read recent history. */
  | { kind: 'backfill'; chatId: string }
  | {
      kind: 'placeholder';
      chatId: string;
      messagesSeen: number;
      lastMessage: { sender: Sender; timestamp: number } | null;
      /** When the badge data last changed (epoch ms). */
      updatedAt: number;
    }
  /** The on-device model is analysing a chat that has no card yet. */
  | { kind: 'analysing'; chatId: string }
  /**
   * A stored card, plus how many messages arrived since it was made, whether a new analysis is
   * running, and the last analysis error (the card shown is then the previous one).
   */
  | { kind: 'card'; card: Card; pendingCount: number; analysing?: boolean; analysisError?: string | null }
  | { kind: 'error'; chatId: string; message: string };

export type Theme = 'light' | 'dark';

export function chatIdOf(state: BadgeState): string {
  return state.kind === 'card' ? state.card.chatId : state.chatId;
}

export interface BadgeView {
  emoji: string;
  oneLiner: string;
  /** Whether clicking opens the detail panel. */
  expandable: boolean;
  mood: string;
  summary: string;
  updatedAt: number | null;
  /** Visual tone for the collapsed pill. */
  tone: 'neutral' | 'error';
  /** Messages newer than the card (card state only). */
  pendingCount: number;
  /** The analyzer wasn't sure: show a subtle "?". */
  lowConfidence: boolean;
  /** Something pending to follow up on (expanded view). */
  openLoop: string | null;
  /** Show "Re-analyse" in the expanded view. */
  canReanalyse: boolean;
  /** Extra line in the expanded view (e.g. why the last analysis failed). */
  notice: string | null;
  /** Show 👍/👎 (a real card, not while analysing). */
  canRate: boolean;
  /** My rating of this card, if any. */
  rating: 'up' | 'down' | null;
}

export const ANALYSING_EMOJI = '🧠';
export const ANALYSING_TEXT = 'Analysing…';
export const ANALYSIS_FAILED_TEXT = 'Analysis failed · previous card kept';

export function pendingText(n: number): string {
  return `${n} new since last analysis`;
}

export const PLACEHOLDER_EMOJI = '⏳';

export function placeholderOneLiner(
  messagesSeen: number,
  lastMessage: { sender: Sender; timestamp: number } | null,
  now: number,
): string {
  const seen = `${messagesSeen} message${messagesSeen === 1 ? '' : 's'} seen`;
  const last = lastMessage
    ? `last message from ${lastMessage.sender === 'me' ? 'me' : 'them'}, ${formatRelative(lastMessage.timestamp, now)}`
    : 'no messages read yet';
  return `Not analysed yet · ${seen} · ${last}`;
}

const SIMPLE = {
  expandable: false,
  mood: '',
  summary: '',
  updatedAt: null,
  tone: 'neutral',
  pendingCount: 0,
  lowConfidence: false,
  openLoop: null,
  canReanalyse: false,
  notice: null,
  canRate: false,
  rating: null,
} as const;

export function badgeView(state: BadgeState, now: number): BadgeView {
  switch (state.kind) {
    case 'loading':
      return { ...SIMPLE, emoji: '💬', oneLiner: 'Reading this chat…' };
    case 'backfill':
      return { ...SIMPLE, emoji: '📖', oneLiner: 'Reading history…' };
    case 'analysing':
      return { ...SIMPLE, emoji: ANALYSING_EMOJI, oneLiner: ANALYSING_TEXT };
    case 'placeholder':
      return {
        emoji: PLACEHOLDER_EMOJI,
        oneLiner: placeholderOneLiner(state.messagesSeen, state.lastMessage, now),
        expandable: true,
        mood: 'Not analysed yet',
        summary:
          `Chat Mood has read ${state.messagesSeen} message${state.messagesSeen === 1 ? '' : 's'} in this chat on this device. ` +
          'A summary appears after you leave the chat, after 15 new messages, or after 2 quiet minutes.',
        updatedAt: state.updatedAt,
        tone: 'neutral',
        pendingCount: 0,
        lowConfidence: false,
        openLoop: null,
        canReanalyse: false,
        notice: null,
        canRate: false,
        rating: null,
      };
    case 'card': {
      const failed = !state.analysing && !!state.analysisError;
      return {
        emoji: state.analysing ? ANALYSING_EMOJI : failed ? '⚠️' : state.card.emoji,
        oneLiner: state.analysing ? ANALYSING_TEXT : failed ? ANALYSIS_FAILED_TEXT : state.card.oneLiner,
        expandable: true,
        mood: state.card.mood,
        summary: state.card.summary,
        updatedAt: state.card.updatedAt,
        tone: 'neutral',
        pendingCount: state.analysing ? 0 : state.pendingCount,
        lowConfidence: state.card.confidence === 'low' && !state.analysing && !failed,
        openLoop: state.card.openLoop ?? null,
        canReanalyse: !state.analysing,
        notice: failed ? state.analysisError! : null,
        canRate: !state.analysing,
        rating: state.card.rating ?? null,
      };
    }
    case 'error':
      return { ...SIMPLE, emoji: '⚠️', oneLiner: state.message, tone: 'error' };
  }
}
