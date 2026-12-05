import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { saveStoredCard } from './card-store';
import { clearDebugData, saveDebugMessages } from './debug-db';
import { buildDebugExport, EXPORT_FORMAT, exportFileName } from './export';

const T = new Date(2026, 11, 5, 9, 7).getTime();

beforeEach(async () => {
  fakeBrowser.reset();
  await clearDebugData();
});

describe('buildDebugExport', () => {
  it('includes cards, settings, debug messages and runs', async () => {
    await saveStoredCard({
      card: {
        chatId: 'wa:a',
        platform: 'whatsapp',
        contactName: 'A',
        emoji: '💬',
        mood: 'neutral',
        oneLiner: 'x',
        summary: 'y',
        lastMessageId: 'm1',
        updatedAt: T,
      },
      analysedUpTo: { messageId: 'm1', timestamp: T, idsAtTimestamp: ['m1'] },
      analyzer: 'stub',
    });
    await saveDebugMessages([{ id: 'm1', chatId: 'wa:a', platform: 'whatsapp', sender: 'me', text: 'hi', timestamp: T }], T);
    const data = await buildDebugExport(T);
    expect(data.format).toBe(EXPORT_FORMAT);
    expect(data.cards).toHaveLength(1);
    expect(data.debugMessages.map((m) => m.text)).toEqual(['hi']);
    expect(data.analysisRuns).toEqual([]);
    expect(data.settings.showBadge).toBe(true);
    expect(JSON.parse(JSON.stringify(data))).toEqual(data); // serializable
  });

  it('names the file by date', () => {
    expect(exportFileName(T)).toBe('chat-mood-debug-20261205-0907.json');
  });
});
