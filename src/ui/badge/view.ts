/**
 * Badge states and the pure mapping from a state to what the badge shows.
 */
import type { Card, Sender } from '@/lib/schemas';
import { formatRelative } from '@/lib/format';

export type BadgeState =
  | { kind: 'loading'; chatId: string }
  | {
      kind: 'placeholder';
      chatId: string;
      messagesSeen: number;
      lastMessage: { sender: Sender; timestamp: number } | null;
      /** When the badge data last changed (epoch ms). */
      updatedAt: number;
    }
  | { kind: 'card'; card: Card }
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

export function badgeView(state: BadgeState, now: number): BadgeView {
  switch (state.kind) {
    case 'loading':
      return {
        emoji: '💬',
        oneLiner: 'Reading this chat…',
        expandable: false,
        mood: '',
        summary: '',
        updatedAt: null,
        tone: 'neutral',
      };
    case 'placeholder':
      return {
        emoji: PLACEHOLDER_EMOJI,
        oneLiner: placeholderOneLiner(state.messagesSeen, state.lastMessage, now),
        expandable: true,
        mood: 'Not analysed yet',
        summary:
          `Chat Mood has read ${state.messagesSeen} message${state.messagesSeen === 1 ? '' : 's'} in this chat on this device. ` +
          'On-device mood analysis arrives in a later version.',
        updatedAt: state.updatedAt,
        tone: 'neutral',
      };
    case 'card':
      return {
        emoji: state.card.emoji,
        oneLiner: state.card.oneLiner,
        expandable: true,
        mood: state.card.mood,
        summary: state.card.summary,
        updatedAt: state.card.updatedAt,
        tone: 'neutral',
      };
    case 'error':
      return {
        emoji: '⚠️',
        oneLiner: state.message,
        expandable: false,
        mood: '',
        summary: '',
        updatedAt: null,
        tone: 'error',
      };
  }
}
