import { describe, expect, it } from 'vitest';
import type { Message } from './schemas';
import { detectMentions, matchMention, mergeLids, nameMatches, normalizeMentionName, parseMyNames, textMentionsAny } from './mentions';

const msg = (over: Partial<Message>): Message => ({
  id: 'm',
  chatId: 'c',
  platform: 'whatsapp',
  sender: 'them',
  text: 'hi',
  timestamp: 0,
  ...over,
});

describe('mentions', () => {
  it('normalises names: symbols and emoji stripped, spaces collapsed, lower-case', () => {
    expect(normalizeMentionName('@°•○●》M A Sam  Patel 🌟')).toBe('m a sam patel');
    expect(normalizeMentionName('@⁨Sam⁩')).toBe('sam');
  });

  it('parses my names into normalised entries', () => {
    expect(parseMyNames(' Sam ; @sam, +91 90000 00000,x ')).toEqual(['sam', '91 90000 00000']);
    expect(parseMyNames('')).toEqual([]);
  });

  it('a name matches when it contains every word of an entry', () => {
    expect(nameMatches('@°•○●》M A Sam Patel', 'sam')).toBe(true);
    expect(nameMatches('Sam Patel', 'sam patel')).toBe(true);
    expect(nameMatches('Samantha', 'sam')).toBe(false);
    expect(nameMatches('Sam Rao', 'sam patel')).toBe(false);
    expect(nameMatches('+91 90000 00000', '91 90000 00000')).toBe(true);
    expect(nameMatches('9000000000', '91 90000 00000')).toBe(true);
  });

  it('matches by lid first, then by name', () => {
    const me = { names: ['sam'], lids: ['111'] };
    expect(matchMention({ name: 'Someone Else', lid: '111' }, me)).toBe('lid');
    expect(matchMention({ name: '★ Sam ★', lid: '222' }, me)).toBe('name');
    expect(matchMention({ name: 'Priya', lid: '333' }, me)).toBeNull();
  });

  it('falls back to the text after "@" when there are no mention spans', () => {
    expect(textMentionsAny('hey @Sam can you check?', ['sam'])).toBe(true);
    expect(textMentionsAny('@Samantha is coming', ['sam'])).toBe(false);
    expect(textMentionsAny('Sam is coming', ['sam'])).toBe(false);
    expect(textMentionsAny('@+91 90000 00000 ok?', ['91 90000 00000'])).toBe(true);
  });

  it('flags mentions of me, learns my lid from a name match, and strips raw mentions', () => {
    const { messages, learnedLids } = detectMentions(
      [
        msg({ id: 'a', mentions: [{ name: '°•○●》Sam', lid: '555' }] }),
        msg({ id: 'b', mentions: [{ name: 'Priya', lid: '777' }] }),
        msg({ id: 'c', sender: 'me', mentions: [{ name: 'Sam', lid: '555' }] }),
        msg({ id: 'd', text: '@Sam ok?' }),
      ],
      { names: ['sam'], lids: [] },
    );
    expect(messages.map((m) => m.mentionsMe ?? false)).toEqual([true, false, false, true]);
    expect(messages.every((m) => !('mentions' in m))).toBe(true);
    expect(learnedLids).toEqual(['555']);
  });

  it('keeps at most 5 lids, newest last', () => {
    expect(mergeLids(['1', '2', '3', '4', '5'], ['6', '2'])).toEqual(['2', '3', '4', '5', '6']);
  });
});
