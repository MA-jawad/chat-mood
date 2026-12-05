import { describe, expect, it } from 'vitest';
import type { Message } from './schemas';
import { backfillGoalReached, clampText, isUnanalysed, mergeMessages, sortMessages, splitSessions } from './sessions';

const H = 3_600_000;
const T0 = new Date(2026, 11, 1, 9, 0).getTime();
const msg = (id: string, at: number, sender: Message['sender'] = 'them'): Message => ({
  id,
  chatId: 'c',
  platform: 'whatsapp',
  sender,
  text: id,
  timestamp: at,
});

describe('splitSessions', () => {
  it('splits on gaps longer than 3 hours by default', () => {
    const sessions = splitSessions([msg('a', T0), msg('b', T0 + 2 * H), msg('c', T0 + 5 * H + 1), msg('d', T0 + 5.5 * H)]);
    expect(sessions.map((s) => s.messages.map((m) => m.id))).toEqual([['a', 'b'], ['c', 'd']]);
    expect(sessions[1]).toMatchObject({ startedAt: T0 + 5 * H + 1, endedAt: T0 + 5.5 * H });
  });

  it('a gap of exactly the limit stays in the same session', () => {
    expect(splitSessions([msg('a', T0), msg('b', T0 + 3 * H)])).toHaveLength(1);
  });

  it('is configurable and sorts input', () => {
    expect(splitSessions([msg('b', T0 + 20 * 60_000), msg('a', T0)], 10 * 60_000).map((s) => s.messages[0]!.id)).toEqual(['a', 'b']);
  });

  it('handles empty input', () => {
    expect(splitSessions([])).toEqual([]);
  });
});

describe('sortMessages', () => {
  it('is stable for equal timestamps', () => {
    expect(sortMessages([msg('x', T0), msg('y', T0), msg('w', T0 - 1)]).map((m) => m.id)).toEqual(['w', 'x', 'y']);
  });
});

describe('isUnanalysed', () => {
  const upTo = { messageId: 'b', timestamp: T0, idsAtTimestamp: ['a', 'b'] };
  it('compares by timestamp, then by ids in the same minute', () => {
    expect(isUnanalysed(msg('z', T0 + 60_000), upTo)).toBe(true);
    expect(isUnanalysed(msg('z', T0 - 60_000), upTo)).toBe(false);
    expect(isUnanalysed(msg('a', T0), upTo)).toBe(false);
    expect(isUnanalysed(msg('b', T0), upTo)).toBe(false);
    expect(isUnanalysed(msg('c', T0), upTo)).toBe(true);
    expect(isUnanalysed(msg('c', T0), null)).toBe(true);
  });
});

describe('mergeMessages', () => {
  it('dedupes by id and reports only added messages', () => {
    const r = mergeMessages([msg('a', T0)], [msg('a', T0), msg('b', T0 + 1)]);
    expect(r.messages.map((m) => m.id)).toEqual(['a', 'b']);
    expect(r.added.map((m) => m.id)).toEqual(['b']);
  });

  it('caps at the newest N', () => {
    const many = Array.from({ length: 310 }, (_, i) => msg(`m${i}`, T0 + i * 1000));
    const r = mergeMessages([], many, 300);
    expect(r.messages).toHaveLength(300);
    expect(r.messages[0]!.id).toBe('m10');
    expect(r.added).toHaveLength(300);
  });

  it('drops old incoming messages that do not fit the cap', () => {
    const existing = Array.from({ length: 3 }, (_, i) => msg(`n${i}`, T0 + i));
    const r = mergeMessages(existing, [msg('old', T0 - 100)], 3);
    expect(r.messages.map((m) => m.id)).toEqual(['n0', 'n1', 'n2']);
    expect(r.added).toEqual([]);
  });
});

describe('backfillGoalReached', () => {
  const now = T0 + 24 * H;
  const cfg = { maxSessions: 2, maxMessages: 80, maxAgeMs: 7 * 24 * H };

  it('stops at 80 messages', () => {
    const many = Array.from({ length: 80 }, (_, i) => msg(`m${i}`, now - i * 60_000));
    expect(backfillGoalReached(many, now, cfg)).toBe(true);
    expect(backfillGoalReached(many.slice(1), now, cfg)).toBe(false);
  });

  it('stops at 7 days back', () => {
    expect(backfillGoalReached([msg('a', now - 7 * 24 * H)], now, cfg)).toBe(true);
    expect(backfillGoalReached([msg('a', now - 6 * 24 * H)], now, cfg)).toBe(false);
  });

  it('stops once 2 sessions are complete (a third becomes visible)', () => {
    const two = [msg('a', now - 10 * H), msg('b', now - 5 * H), msg('c', now)];
    expect(backfillGoalReached(two.slice(1), now, cfg)).toBe(false);
    expect(backfillGoalReached(two, now, cfg)).toBe(true);
  });

  it('is false for no messages', () => {
    expect(backfillGoalReached([], now, cfg)).toBe(false);
  });
});

describe('clampText', () => {
  it('leaves short text and cuts long text at a word boundary', () => {
    expect(clampText('short', 10)).toBe('short');
    const out = clampText('one two three four five six', 15);
    expect(out.length).toBeLessThanOrEqual(15);
    expect(out).toBe('one two three…');
  });
});
