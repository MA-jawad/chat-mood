import { describe, expect, it } from 'vitest';
import type { AnalyzerInput } from '@/analysis/analyzer';
import { splitSessions } from './sessions';
import type { Message } from './schemas';
import { anonymiseInput, anonymiserFor, maskPII, senderNamesOf } from './anonymise';

const T0 = new Date(2026, 11, 5, 20, 0).getTime();
const m = (over: Partial<Message>, i: number): Message => ({
  id: `x${i}`,
  chatId: 'c',
  platform: 'whatsapp',
  sender: 'them',
  text: 'hi',
  timestamp: T0 + i * 60_000,
  ...over,
});

describe('anonymise', () => {
  it('masks phone numbers, emails and URLs', () => {
    expect(maskPII('call +91 90000 00000 or 040-1234567, mail sam@example.com, see https://example.com/x?y=1')).toBe(
      'call [phone] or [phone], mail [email], see [url]',
    );
    expect(maskPII('meet at 5:30 on 12/12, room 42')).toBe('meet at 5:30 on 12/12, room 42');
  });

  it('1:1: the contact becomes Person1 (full name and each word), I am Me', () => {
    const input: AnalyzerInput = {
      contactName: 'Asha Rao',
      previousCard: null,
      sessions: splitSessions([m({ text: 'Asha here, call me on 9000000000' }, 0), m({ sender: 'me', text: 'ok Asha Rao!' }, 2)]),
    };
    const a = anonymiserFor(input.contactName, false);
    const out = anonymiseInput(input, a);
    expect(out.conversations[0]).toEqual([
      { from: 'Person1', text: 'Person1 here, call me on [phone]', minute: 0 },
      { from: 'Me', text: 'ok Person1!', minute: 2 },
    ]);
    expect(a.text('Asha was stressed; Rao too')).toBe('Person1 was stressed; Person1 too');
  });

  it('groups: the group name becomes Group, each sender a stable PersonN, flags kept', () => {
    const input: AnalyzerInput = {
      contactName: 'Goa Trip',
      previousCard: null,
      isGroup: true,
      sessions: splitSessions([
        m({ senderName: 'Priya', text: 'Arjun, Goa Trip plan?' }, 0),
        m({ senderName: 'Arjun', text: '@Sam yes', mentionsMe: true }, 1),
        m({ senderName: 'Priya', text: 'ok' }, 2),
      ]),
    };
    const out = anonymiseInput(input, anonymiserFor(input.contactName, true, senderNamesOf(input)));
    expect(out.conversations[0]).toEqual([
      { from: 'Person1', text: 'Person2, Group plan?', minute: 0 },
      { from: 'Person2', text: '@Sam yes', minute: 1, mentionsMe: true },
      { from: 'Person1', text: 'ok', minute: 2 },
    ]);
  });
});
