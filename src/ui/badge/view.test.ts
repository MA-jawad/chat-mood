import { describe, expect, it } from 'vitest';
import { badgeView, chatIdOf, placeholderOneLiner, type BadgeState } from './view';
import type { Card } from '@/lib/schemas';

const NOW = new Date(2026, 11, 5, 12, 0).getTime();
const card: Card = {
  chatId: 'wa:name:abc',
  platform: 'whatsapp',
  contactName: 'Asha Rao',
  emoji: '😊',
  mood: 'warm',
  oneLiner: 'Friendly plans for the weekend.',
  summary: 'You agreed to meet on Sunday.',
  lastMessageId: 'AC01',
  updatedAt: NOW - 5 * 60_000,
};

describe('placeholderOneLiner', () => {
  it('matches the spec format', () => {
    expect(placeholderOneLiner(12, { sender: 'them', timestamp: NOW - 5 * 60_000 }, NOW)).toBe(
      'Not analysed yet · 12 messages seen · last message from them, 5 min ago',
    );
    expect(placeholderOneLiner(1, { sender: 'me', timestamp: NOW - 10_000 }, NOW)).toBe(
      'Not analysed yet · 1 message seen · last message from me, just now',
    );
    expect(placeholderOneLiner(0, null, NOW)).toBe('Not analysed yet · 0 messages seen · no messages read yet');
  });
});

describe('badgeView', () => {
  it('loading: not expandable', () => {
    const v = badgeView({ kind: 'loading', chatId: 'c' }, NOW);
    expect(v).toMatchObject({ emoji: '💬', oneLiner: 'Reading this chat…', expandable: false, tone: 'neutral' });
  });

  it('placeholder: ⏳ with counts', () => {
    const state: BadgeState = {
      kind: 'placeholder',
      chatId: 'c',
      messagesSeen: 3,
      lastMessage: { sender: 'me', timestamp: NOW - 2 * 3_600_000 },
      updatedAt: NOW,
    };
    expect(badgeView(state, NOW)).toMatchObject({
      emoji: '⏳',
      oneLiner: 'Not analysed yet · 3 messages seen · last message from me, 2 h ago',
      expandable: true,
      mood: 'Not analysed yet',
      updatedAt: NOW,
    });
  });

  it('card: uses the card fields', () => {
    expect(badgeView({ kind: 'card', card }, NOW)).toMatchObject({
      emoji: '😊',
      oneLiner: card.oneLiner,
      mood: 'warm',
      summary: card.summary,
      updatedAt: card.updatedAt,
      expandable: true,
    });
  });

  it('error: warning tone, not expandable', () => {
    expect(badgeView({ kind: 'error', chatId: 'c', message: 'Oops' }, NOW)).toMatchObject({
      emoji: '⚠️',
      oneLiner: 'Oops',
      expandable: false,
      tone: 'error',
    });
  });

  it('chatIdOf works for every state', () => {
    expect(chatIdOf({ kind: 'card', card })).toBe('wa:name:abc');
    expect(chatIdOf({ kind: 'loading', chatId: 'x' })).toBe('x');
  });
});
