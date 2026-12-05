import { describe, expect, it } from 'vitest';
import type { Card, Message } from '@/lib/schemas';
import { splitSessions } from '@/lib/sessions';
import { balance, pickMood, rollSummary, StubAnalyzer } from './stub-analyzer';

const T0 = new Date(2026, 11, 4, 20, 0).getTime();
let n = 0;
const msg = (text: string, sender: Message['sender'] = 'them', at = T0 + n++ * 60_000): Message => ({
  id: `m${n}`,
  chatId: 'c',
  platform: 'whatsapp',
  sender,
  text,
  timestamp: at,
});

describe('pickMood', () => {
  it.each([
    [['hahaha 😂', 'lol'], 'playful', '😂'],
    [['thank you so much', 'shukriya'], 'grateful', '🙏'],
    [['sorry yaar, my bad'], 'apologetic', '🙇'],
    [['happy birthday!! 🎂'], 'celebratory', '🎉'],
    [['naku chala kopam ga undi', 'why are you so upset'], 'tense', '😠'],
    [['miss you ra bangaram'], 'affectionate', '❤️'],
    [['kal milte hain', 'repu meet avudam'], 'making plans', '📅'],
  ])('%j → %s', (texts, mood, emoji) => {
    expect(pickMood(texts.map((t) => msg(t)))).toEqual({ mood, emoji });
  });

  it('falls back to talk balance', () => {
    expect(pickMood([msg('a', 'me'), msg('b', 'me'), msg('c', 'me'), msg('d')]).mood).toBe('one-sided (you)');
    expect(pickMood([msg('a', 'me'), msg('b')]).mood).toBe('neutral');
    expect(pickMood([]).mood).toBe('quiet');
  });

  it('does not match inside other words', () => {
    expect(pickMood([msg('the kaleidoscope'), msg('hello')]).mood).not.toBe('making plans');
  });
});

describe('rollSummary', () => {
  it('appends new lines and drops the oldest to stay within the limit', () => {
    let s = rollSummary(null, ['line one'], 400);
    expect(s).toBe('[stub heuristics, no AI]\nline one');
    for (let i = 0; i < 40; i++) s = rollSummary(s, [`04/12/2026: ${i} msgs (you 1, them 2), neutral`], 400);
    expect(s.length).toBeLessThanOrEqual(400);
    expect(s.startsWith('[stub heuristics, no AI]')).toBe(true);
    expect(s).toContain('39 msgs');
    expect(s).not.toContain('line one');
  });
});

describe('StubAnalyzer', () => {
  const analyzer = new StubAnalyzer();
  const secret = 'my secret plan is xyzzy';

  it('produces a labelled card without copying message text', async () => {
    const messages = [msg(secret), msg('hahaha', 'me'), msg('lol 😂')];
    const out = await analyzer.analyze({ contactName: 'Asha', previousCard: null, sessions: splitSessions(messages) });
    expect(out.oneLiner).toMatch(/^\[stub\] playful · they talked more \(2 vs 1\) · last chat 04\/12\/2026 20:\d\d$/);
    expect(out.emoji).toBe('😂');
    expect(out.summary).toMatch(/^\[stub heuristics, no AI\]\n04\/12\/2026: 3 msgs \(you 1, them 2\), playful$/);
    expect(JSON.stringify(out)).not.toContain('xyzzy');
    expect(out.summary.length).toBeLessThanOrEqual(400);
    expect(out.oneLiner.length).toBeLessThanOrEqual(140);
  });

  it('rolls the previous summary forward, one line per session', async () => {
    const previous: Card = {
      chatId: 'c',
      platform: 'whatsapp',
      contactName: 'Asha',
      emoji: '💬',
      mood: 'neutral',
      oneLiner: 'x',
      summary: '[stub heuristics, no AI]\n01/12/2026: 4 msgs (you 2, them 2), neutral',
      lastMessageId: 'old',
      updatedAt: T0,
    };
    const a = msg('thanks', 'them', T0);
    const b = msg('ok', 'me', T0 + 5 * 3_600_000);
    const out = await analyzer.analyze({ contactName: 'Asha', previousCard: previous, sessions: splitSessions([a, b]) });
    expect(out.summary.split('\n')).toHaveLength(4);
    expect(out.summary).toContain('01/12/2026: 4 msgs');
  });

  it('keeps the previous card when there is nothing new', async () => {
    expect((await analyzer.analyze({ contactName: 'A', previousCard: null, sessions: [] })).mood).toBe('quiet');
  });

  it('balance counts senders', () => {
    expect(balance([msg('a', 'me'), msg('b'), msg('c')])).toEqual({ me: 1, them: 2 });
  });
});
