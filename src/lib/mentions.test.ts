import { describe, expect, it } from 'vitest';
import type { Message } from './schemas';
import { markMentions, mentionsAny, parseMyNames } from './mentions';

describe('mentions', () => {
  it('parses my names: comma/semicolon separated, lower-cased, leading @ dropped, deduped', () => {
    expect(parseMyNames(' Sam ; @sam, +91 90000 00000,x ')).toEqual(['sam', '+91 90000 00000']);
    expect(parseMyNames('')).toEqual([]);
  });

  it('finds "@name" with a boundary after it, case-insensitive, ignoring invisible characters', () => {
    const names = parseMyNames('Sam, Sam Patel');
    expect(mentionsAny('hey @Sam can you check?', names)).toBe(true);
    expect(mentionsAny('@⁨Sam Patel⁩ please', names)).toBe(true);
    expect(mentionsAny('@Samantha is coming', names)).toBe(false);
    expect(mentionsAny('Sam is coming', names)).toBe(false);
  });

  it('matches phone numbers with or without spaces', () => {
    const names = parseMyNames('+91 90000 00000');
    expect(mentionsAny('@+919000000000 ok?', names)).toBe(true);
    expect(mentionsAny('@+91 90000 00000 ok?', names)).toBe(true);
    expect(mentionsAny('@+91 90000 00001', names)).toBe(false);
  });

  it('marks only messages from others', () => {
    const m = (sender: Message['sender'], text: string): Message => ({
      id: text,
      chatId: 'c',
      platform: 'whatsapp',
      sender,
      text,
      timestamp: 0,
    });
    const out = markMentions([m('them', '@Sam hi'), m('me', '@Sam me'), m('them', 'hi')], ['sam']);
    expect(out.map((x) => x.mentionsMe ?? false)).toEqual([true, false, false]);
  });
});
