import { describe, expect, it } from 'vitest';
import type { Message } from '@/lib/schemas';
import { splitSessions } from '@/lib/sessions';
import { buildGroupPrompt, GROUP_PROFILE, GROUP_RESPONSE_SCHEMA, MENTION_MARK, QUOTE_MARK } from './group-prompt';
import { RESPONSE_SCHEMA } from './prompt';

const T0 = new Date(2026, 11, 5, 20, 0).getTime();
const m = (over: Partial<Message>, i: number): Message => ({
  id: `g${i}`,
  chatId: 'wa:g',
  platform: 'whatsapp',
  sender: 'them',
  text: 'hi',
  timestamp: T0 + i * 60_000,
  ...over,
});

describe('group prompt', () => {
  it('formats sender names, me, markers, and hides phone numbers', () => {
    const msgs = [
      m({ senderName: 'Priya', text: 'tickets?' }, 0),
      m({ senderName: '+91 90000 00000', text: 'same' }, 1),
      m({ sender: 'me', text: 'on it' }, 2),
      m({ senderName: 'Priya', text: '@Sam book?', mentionsMe: true }, 3),
      m({ senderName: 'Arjun', text: 'agree', quotesMe: true }, 4),
      m({ senderName: null, text: '[media]' }, 5),
    ];
    const text = buildGroupPrompt({ contactName: 'Goa Trip', previousSummary: null, sessions: splitSessions(msgs), omitted: 2 });
    expect(text).toContain('Group: Goa Trip');
    expect(text).toContain('(2 older messages left out)');
    expect(text).toContain('[20:00] Priya: tickets?');
    expect(text).toContain('[20:01] Unsaved contact 1: same');
    expect(text).not.toContain('90000');
    expect(text).toContain('[20:02] Me: on it');
    expect(text).toContain(`[20:03] Priya: ${MENTION_MARK} @Sam book?`);
    expect(text).toContain(`[20:04] Arjun: ${QUOTE_MARK} agree`);
    expect(text).toContain('[20:05] Someone: [media]');
  });

  it('has its own schema with the same output fields as one-to-one chats', () => {
    expect(GROUP_PROFILE.schema).toBe(GROUP_RESPONSE_SCHEMA);
    expect(Object.keys(GROUP_RESPONSE_SCHEMA.properties)).toEqual(Object.keys(RESPONSE_SCHEMA.properties));
    expect(GROUP_PROFILE.initialPrompts()[0]?.content).toContain('GROUP chat');
  });
});
