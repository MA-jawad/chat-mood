import { describe, expect, it } from 'vitest';
import { MessageCache } from './message-cache';
import type { Message } from './schemas';

const msg = (id: string, timestamp: number): Message => ({
  id,
  chatId: 'c',
  platform: 'whatsapp',
  sender: 'them',
  text: id,
  timestamp,
});

describe('MessageCache', () => {
  it('dedupes by id and returns only new messages', () => {
    const cache = new MessageCache();
    expect(cache.addAll([msg('a', 2), msg('b', 1)]).map((m) => m.id)).toEqual(['a', 'b']);
    expect(cache.addAll([msg('a', 2), msg('c', 3)]).map((m) => m.id)).toEqual(['c']);
    expect(cache.size).toBe(3);
  });

  it('sorts by timestamp and tracks the latest', () => {
    const cache = new MessageCache();
    expect(cache.latestTimestamp).toBeNull();
    cache.addAll([msg('a', 5), msg('b', 1), msg('c', 3)]);
    expect(cache.all().map((m) => m.id)).toEqual(['b', 'c', 'a']);
    expect(cache.latestTimestamp).toBe(5);
  });
});
