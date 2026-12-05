import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { CardCache, deleteAllCards, getStoredCard, listStoredCards, saveStoredCard } from './card-store';
import type { StoredCard } from './schemas';

const T = new Date(2026, 11, 5, 9, 0).getTime();
const stored = (chatId: string, updatedAt: number, over: Partial<StoredCard['card']> = {}): StoredCard => ({
  card: {
    chatId,
    platform: 'whatsapp',
    contactName: chatId,
    emoji: '💬',
    mood: 'neutral',
    oneLiner: 'line',
    summary: 'sum',
    lastMessageId: 'm',
    updatedAt,
    ...over,
  },
  analysedUpTo: { messageId: 'm', timestamp: T, idsAtTimestamp: [] },
  analyzer: 'stub',
});

beforeEach(() => fakeBrowser.reset());

describe('card store', () => {
  it('saves one entry per chat under card:<chatId> in storage.local', async () => {
    await saveStoredCard(stored('wa:a', T));
    await saveStoredCard(stored('wa:a', T + 1, { mood: 'warm' }));
    expect(Object.keys(await fakeBrowser.storage.local.get(null))).toEqual(['card:wa:a']);
    expect((await getStoredCard('wa:a'))?.card.mood).toBe('warm');
  });

  it('clamps summary to 400 and one-liner to 140 characters', async () => {
    const saved = await saveStoredCard(stored('wa:a', T, { summary: 's'.repeat(900), oneLiner: 'o'.repeat(300) }));
    expect(saved.card.summary.length).toBeLessThanOrEqual(400);
    expect(saved.card.oneLiner.length).toBeLessThanOrEqual(140);
  });

  it('ignores malformed entries', async () => {
    await fakeBrowser.storage.local.set({ 'card:wa:bad': { nope: true } });
    expect(await getStoredCard('wa:bad')).toBeNull();
    expect(await listStoredCards()).toEqual([]);
  });

  it('lists newest first and deletes all cards (keeping settings)', async () => {
    await fakeBrowser.storage.local.set({ settings: { showBadge: false } });
    await saveStoredCard(stored('wa:a', T));
    await saveStoredCard(stored('wa:b', T + 5));
    expect((await listStoredCards()).map((c) => c.card.chatId)).toEqual(['wa:b', 'wa:a']);
    await deleteAllCards();
    expect(await listStoredCards()).toEqual([]);
    expect(await fakeBrowser.storage.local.get(null)).toEqual({ settings: { showBadge: false } });
  });
});

describe('CardCache', () => {
  it('loads cards and follows storage changes', async () => {
    await saveStoredCard(stored('wa:a', T));
    const cache = new CardCache();
    await cache.load();
    expect(cache.get('wa:a')?.card.chatId).toBe('wa:a');

    const events: [string, boolean][] = [];
    cache.subscribe((id, card) => events.push([id, !!card]));
    await saveStoredCard(stored('wa:b', T + 1));
    await fakeBrowser.storage.local.remove('card:wa:a');
    expect(events).toEqual([
      ['wa:b', true],
      ['wa:a', false],
    ]);
    expect(cache.list().map((c) => c.card.chatId)).toEqual(['wa:b']);
    cache.dispose();
  });
});
