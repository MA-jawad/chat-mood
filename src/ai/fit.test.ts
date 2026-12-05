import { describe, expect, it } from 'vitest';
import type { Message } from '@/lib/schemas';
import type { Session } from '@/lib/sessions';
import { dropOldest, fitToBudget } from './fit';

const msg = (i: number): Message => ({ id: `m${i}`, chatId: 'c', platform: 'whatsapp', sender: 'me', text: `t${i}`, timestamp: i });
const sessions: Session[] = [
  { startedAt: 0, endedAt: 2, messages: [msg(0), msg(1), msg(2)] },
  { startedAt: 10, endedAt: 11, messages: [msg(10), msg(11)] },
];
const ids = (s: Session[]) => s.flatMap((x) => x.messages.map((m) => m.id));

describe('dropOldest', () => {
  it('drops across sessions and fixes startedAt', () => {
    expect(ids(dropOldest(sessions, 0))).toEqual(['m0', 'm1', 'm2', 'm10', 'm11']);
    const two = dropOldest(sessions, 2);
    expect(ids(two)).toEqual(['m2', 'm10', 'm11']);
    expect(two[0]?.startedAt).toBe(2);
    expect(dropOldest(sessions, 3)).toHaveLength(1);
  });
});

describe('fitToBudget', () => {
  const build = (s: Session[]) => ids(s).join(',');
  const measure = async (text: string) => (text ? text.split(',').length * 10 : 0);

  it('keeps everything when it fits (one measurement)', async () => {
    let calls = 0;
    const r = await fitToBudget(sessions, build, async (t) => (calls++, measure(t)), 100);
    expect(r.omitted).toBe(0);
    expect(calls).toBe(1);
  });

  it('drops the fewest oldest messages needed', async () => {
    const r = await fitToBudget(sessions, build, measure, 30);
    expect(r.omitted).toBe(2);
    expect(r.text).toBe('m2,m10,m11');
  });

  it('always keeps the newest message', async () => {
    const r = await fitToBudget(sessions, build, measure, 1);
    expect(r.text).toBe('m11');
  });
});
