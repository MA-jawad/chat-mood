import { describe, expect, it } from 'vitest';
import { Card, Message } from './schemas';

const validMessage = {
  id: 'm1',
  chatId: 'c1',
  platform: 'whatsapp',
  sender: 'them',
  text: 'See you tomorrow!',
  timestamp: 1_764_000_000_000,
};

const validCard = {
  chatId: 'c1',
  platform: 'whatsapp',
  contactName: 'Sam',
  emoji: '😊',
  mood: 'warm',
  oneLiner: 'Friendly plans for tomorrow.',
  summary: 'You and Sam agreed to meet tomorrow; tone was upbeat.',
  lastMessageId: 'm1',
  updatedAt: 1_764_000_000_000,
};

describe('Message', () => {
  it('accepts a valid message', () => {
    expect(Message.parse(validMessage)).toEqual(validMessage);
  });

  it('rejects an unknown sender', () => {
    expect(Message.safeParse({ ...validMessage, sender: 'bot' }).success).toBe(false);
  });

  it('rejects an unknown platform', () => {
    expect(Message.safeParse({ ...validMessage, platform: 'slack' }).success).toBe(false);
  });

  it('rejects a missing id', () => {
    const { id: _id, ...rest } = validMessage;
    expect(Message.safeParse(rest).success).toBe(false);
  });
});

describe('Card', () => {
  it('accepts a valid card', () => {
    expect(Card.parse(validCard)).toEqual(validCard);
  });

  it('rejects an empty oneLiner', () => {
    expect(Card.safeParse({ ...validCard, oneLiner: '' }).success).toBe(false);
  });

  it('rejects a non-integer updatedAt', () => {
    expect(Card.safeParse({ ...validCard, updatedAt: 1.5 }).success).toBe(false);
  });
});
