import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { StubAnalyzer } from '@/analysis/stub-analyzer';
import type { Analyzer } from '@/analysis/analyzer';
import { getBuffer } from '@/lib/buffer-store';
import { getStoredCard, listStoredCards } from '@/lib/card-store';
import { clearDebugData, readDebugData, saveDebugMessages, saveDebugRun } from '@/lib/debug-db';
import type { ChatInfo, Message } from '@/lib/schemas';
import { DEFAULT_SETTINGS, type Settings } from '@/lib/settings';
import type { FeedbackRecord } from '@/lib/feedback';
import { ChatService, type Scheduler } from './chat-service';
import { deleteAllData } from './delete-all';

const MIN = 60_000;
const T0 = new Date(2026, 11, 5, 10, 0).getTime();
const chat: ChatInfo = { chatId: 'wa:name:asha', platform: 'whatsapp', contactName: 'Asha Rao', isGroup: false };
const group: ChatInfo = { chatId: 'wa:name:family', platform: 'whatsapp', contactName: 'Family', isGroup: true };

let now: number;
let settings: Settings;
let timers: Map<string, number>;
let notified: { tabId: number; pending: number; mood: string | undefined; analysing: boolean; error: string | null }[];
let service: ChatService;

const scheduler: Scheduler = {
  schedule: (chatId, at) => void timers.set(chatId, at),
  cancel: (chatId) => void timers.delete(chatId),
};

let seq = 0;
const msg = (text: string, sender: Message['sender'] = 'them', at = now, chatId = chat.chatId): Message => ({
  id: `M${++seq}`,
  chatId,
  platform: 'whatsapp',
  sender,
  text,
  timestamp: at,
});
const many = (n: number, start = T0) => Array.from({ length: n }, (_, i) => msg(`hello ${i}`, i % 2 ? 'me' : 'them', start + i * MIN));

function makeService(analyzer: Analyzer = new StubAnalyzer()) {
  return new ChatService({
    analyzer,
    scheduler,
    getSettings: async () => settings,
    now: () => now,
    debug: { saveMessages: saveDebugMessages, saveRun: saveDebugRun },
    notifyTab: (tabId, status) =>
      void notified.push({
        tabId,
        pending: status.pendingCount,
        mood: status.card?.card.mood,
        analysing: status.analysing,
        error: status.error,
      }),
  });
}

beforeEach(async () => {
  fakeBrowser.reset();
  await clearDebugData();
  now = T0 + 60 * MIN;
  settings = { ...DEFAULT_SETTINGS };
  timers = new Map();
  notified = [];
  service = makeService();
});

describe('buffer', () => {
  it('stores unanalysed messages in storage.session, deduped by id', async () => {
    const a = msg('hi');
    await service.chatOpened(chat, [a], false, 1);
    const status = await service.newMessages(chat, [a, msg('there')]);
    expect(status.pendingCount).toBe(2);
    expect((await getBuffer(chat.chatId))?.messages.map((m) => m.text)).toEqual(['hi', 'there']);
  });

  it('caps the buffer at 300 messages per chat', async () => {
    settings.includeGroups = false;
    const svc = new ChatService({
      analyzer: { name: 'never', analyze: vi.fn() },
      scheduler,
      getSettings: async () => settings,
      now: () => now,
      config: { ...(await import('@/lib/config')).CONFIG, countTrigger: 10_000 },
    });
    await svc.chatOpened(chat, many(320), false, 1);
    const buffer = await getBuffer(chat.chatId);
    expect(buffer?.messages).toHaveLength(300);
    expect(buffer?.messages[0]?.text).toBe('hello 20');
  });

  it('never writes raw messages to chrome.storage.local', async () => {
    const secret = 'the vault code is 4815162342';
    await service.chatOpened(chat, [msg(secret), ...many(20)], false, 1); // 21 ≥ 15 → analysed
    await service.chatLeft(chat.chatId, 'switch', 1);
    expect(await listStoredCards()).toHaveLength(1);
    const local = JSON.stringify(await fakeBrowser.storage.local.get(null));
    expect(local).not.toContain('4815162342');
    expect(local).not.toContain('hello 3');
  });
});

describe('triggers', () => {
  it('does not analyse below 15 messages; schedules an idle timer 2 minutes after the last new message', async () => {
    await service.chatOpened(chat, many(5), false, 1);
    expect(await getStoredCard(chat.chatId)).toBeNull();
    expect(timers.get(chat.chatId)).toBe(now + 2 * MIN);
  });

  it('analyses when 15 unanalysed messages arrive', async () => {
    await service.chatOpened(chat, many(14), false, 1);
    expect(await getStoredCard(chat.chatId)).toBeNull();
    const status = await service.newMessages(chat, [msg('fifteenth')]);
    expect(status.card?.card.oneLiner).toMatch(/^\[stub\]/);
    expect(status.pendingCount).toBe(0);
    expect(status.card?.analysedUpTo.messageId).toBe(`M${seq}`);
  });

  it('analyses when I leave the chat, close the tab, or hide it', async () => {
    for (const reason of ['switch', 'closed', 'hidden'] as const) {
      fakeBrowser.reset();
      now += 10 * MIN;
      await service.chatOpened(chat, [msg('hey')], false, 1);
      await service.chatLeft(chat.chatId, reason, 1);
      expect((await getStoredCard(chat.chatId))?.card.chatId).toBe(chat.chatId);
    }
  });

  it('analyses when the tab is removed', async () => {
    await service.chatOpened(chat, [msg('hey')], false, 7);
    await service.tabClosed(7);
    expect(await getStoredCard(chat.chatId)).not.toBeNull();
  });

  it('analyses when the idle timer fires', async () => {
    await service.chatOpened(chat, [msg('hey')], false, 1);
    now += 2 * MIN;
    await service.timerFired(chat.chatId);
    expect(await getStoredCard(chat.chatId)).not.toBeNull();
    expect(timers.has(chat.chatId)).toBe(false); // nothing pending any more
  });

  it('skips when nothing is newer than analysedUpTo', async () => {
    const analyzer = { name: 'spy', analyze: vi.fn(new StubAnalyzer().analyze) };
    service = makeService(analyzer);
    const messages = [msg('a'), msg('b')];
    await service.chatOpened(chat, messages, false, 1);
    await service.chatLeft(chat.chatId, 'switch', 1);
    expect(analyzer.analyze).toHaveBeenCalledTimes(1);

    // Re-opening re-sends the same messages: they are filtered out, nothing to analyse.
    now += 10 * MIN;
    const status = await service.chatOpened(chat, messages, false, 1);
    expect(status.pendingCount).toBe(0);
    await service.chatLeft(chat.chatId, 'switch', 1);
    expect(analyzer.analyze).toHaveBeenCalledTimes(1);
  });

  it('a later message in the same minute as analysedUpTo still counts as new', async () => {
    await service.chatOpened(chat, [msg('a', 'them', now)], false, 1);
    await service.chatLeft(chat.chatId, 'switch', 1);
    now += 40_000;
    const status = await service.chatOpened(chat, [msg('b', 'me', now - 40_000)], false, 1);
    expect(status.pendingCount).toBe(1);
  });

  it('runs at most once per 30 s per chat, deferring the rest', async () => {
    const analyzer = { name: 'spy', analyze: vi.fn(new StubAnalyzer().analyze) };
    service = makeService(analyzer);
    await service.chatOpened(chat, [msg('a')], false, 1);
    await service.chatLeft(chat.chatId, 'switch', 1);
    expect(analyzer.analyze).toHaveBeenCalledTimes(1);

    now += 10_000;
    await service.chatOpened(chat, [msg('b')], false, 1);
    expect(await service.trigger(chat.chatId, 'left')).toBe('defer');
    expect(analyzer.analyze).toHaveBeenCalledTimes(1);
    expect(timers.get(chat.chatId)).toBe(now - 10_000 + 30_000);

    now += 20_000;
    await service.timerFired(chat.chatId);
    expect(analyzer.analyze).toHaveBeenCalledTimes(2);
  });

  it('passes the previous card and session-grouped messages to the analyzer', async () => {
    const analyzer = { name: 'spy', analyze: vi.fn(new StubAnalyzer().analyze) };
    service = makeService(analyzer);
    const b = msg('b', 'me', T0 + 4 * 60 * MIN);
    await service.chatOpened(chat, [msg('a', 'them', T0), b], false, 1);
    await service.chatLeft(chat.chatId, 'switch', 1);
    const first = analyzer.analyze.mock.calls[0]![0];
    expect(first.previousCard).toBeNull();
    expect(first.sessions).toHaveLength(2);
    expect(first.contactName).toBe('Asha Rao');

    now = T0 + 5 * 60 * MIN;
    await service.chatOpened(chat, [msg('c')], false, 1);
    await service.chatLeft(chat.chatId, 'switch', 1);
    const second = analyzer.analyze.mock.calls[1]![0];
    expect(second.previousCard?.lastMessageId).toBe(b.id);
    expect(second.sessions.flatMap((s) => s.messages.map((m) => m.text))).toEqual(['c']);
  });

  it('notifies the chat tab after analysis', async () => {
    await service.chatOpened(chat, [msg('thanks a lot')], false, 3);
    await service.chatLeft(chat.chatId, 'hidden', 3);
    expect(notified).toEqual([
      { tabId: 3, pending: 1, mood: undefined, analysing: true, error: null }, // "Analysing…"
      { tabId: 3, pending: 0, mood: 'grateful', analysing: false, error: null },
    ]);
  });
});

describe('card store', () => {
  it('stores one card per chat with analysedUpTo, summary ≤ 400 chars', async () => {
    await service.chatOpened(chat, many(15), false, 1);
    const stored = await getStoredCard(chat.chatId);
    expect(stored?.analyzer).toBe('stub');
    expect(stored?.analysedUpTo).toMatchObject({ messageId: `M${seq}`, timestamp: T0 + 14 * MIN });
    expect(stored!.card.summary.length).toBeLessThanOrEqual(400);
    expect(await fakeBrowser.storage.local.get(null)).toHaveProperty([`card:${chat.chatId}`]);
  });

  it('clamps over-long analyzer output', async () => {
    service = makeService({
      name: 'verbose',
      analyze: async () => ({ emoji: '💬', mood: 'x', oneLiner: 'o'.repeat(500), summary: 'word '.repeat(200) }),
    });
    await service.chatOpened(chat, [msg('a')], false, 1);
    await service.chatLeft(chat.chatId, 'switch', 1);
    const stored = await getStoredCard(chat.chatId);
    expect(stored!.card.summary.length).toBeLessThanOrEqual(400);
    expect(stored!.card.oneLiner.length).toBeLessThanOrEqual(140);
  });
});

describe('groups', () => {
  it('skips group chats when "Include group chats" is off', async () => {
    settings.includeGroups = false;
    const status = await service.chatOpened(group, many(20).map((m) => ({ ...m, chatId: group.chatId })), false, 1);
    expect(status.pendingCount).toBe(0);
    expect(await getStoredCard(group.chatId)).toBeNull();
  });

  it('groups: newest 80 messages only, group analyzer kind, at most once per 5 minutes', async () => {
    const analyze = vi.fn(new StubAnalyzer().analyze);
    const kinds: (string | undefined)[] = [];
    service = new ChatService({
      analyzer: { current: async (kind) => (kinds.push(kind), { name: 'x', analyze }) },
      scheduler,
      getSettings: async () => settings,
      now: () => now,
    });
    const gm = (n: number, start: number) => many(n, start).map((m) => ({ ...m, chatId: group.chatId }));
    await service.chatOpened(group, gm(120, T0), false, 1);
    expect(analyze).toHaveBeenCalledTimes(1);
    const input = analyze.mock.calls[0]![0];
    expect(input.isGroup).toBe(true);
    expect(input.sessions.flatMap((s) => s.messages)).toHaveLength(80);
    expect(kinds).toEqual(['group']);
    expect((await service.getStatus(group.chatId)).pendingCount).toBe(0); // older ones dropped too

    now += 60_000;
    await service.chatOpened(group, gm(20, T0 + 3 * 60 * MIN), false, 1);
    expect(analyze).toHaveBeenCalledTimes(1);
    expect(await service.trigger(group.chatId, 'left')).toBe('defer');
    expect((await getBuffer(group.chatId))?.deferredUntil).toBe(now - 60_000 + 5 * MIN);
  });

  it('analyses group chats when "Include group chats" is on', async () => {
    settings.includeGroups = true;
    await service.chatOpened(group, many(20).map((m) => ({ ...m, chatId: group.chatId })), false, 1);
    expect(await getStoredCard(group.chatId)).not.toBeNull();
  });
});

describe('debug mode', () => {
  it('saves nothing to IndexedDB when off', async () => {
    await service.chatOpened(chat, many(15), false, 1);
    expect(await readDebugData()).toEqual({ messages: [], runs: [] });
  });

  it('saves raw messages and analysis runs to IndexedDB when on', async () => {
    settings.debugMode = true;
    await service.chatOpened(chat, many(15), false, 1);
    const data = await readDebugData();
    expect(data.messages).toHaveLength(15);
    expect(data.runs).toHaveLength(1);
    expect(data.runs[0]?.output.oneLiner).toMatch(/^\[stub\]/);
  });
});

describe('backfill flag and delete all', () => {
  it('remembers that backfill ran for a chat', async () => {
    expect((await service.getStatus(chat.chatId)).backfilled).toBe(false);
    await service.chatOpened(chat, [msg('a')], true, 1);
    expect((await service.getStatus(chat.chatId)).backfilled).toBe(true);
  });

  it('deletes cards, buffers, timers and debug data', async () => {
    settings.debugMode = true;
    await service.chatOpened(chat, many(15), false, 1);
    await service.chatOpened(chat, [msg('later')], false, 1);
    await deleteAllData();
    expect(await listStoredCards()).toEqual([]);
    expect(await getBuffer(chat.chatId)).toBeNull();
    expect(await readDebugData()).toEqual({ messages: [], runs: [] });
    expect(await fakeBrowser.storage.local.get(null)).toEqual({});
  });
});

describe('on-device AI (Phase 4)', () => {
  const ai = () => ({
    name: 'gemini-nano',
    model: 'Gemini Nano · Chrome 148',
    analyze: vi.fn<Analyzer['analyze']>(async () => ({
      emoji: '😫',
      mood: 'stressed',
      oneLiner: 'Ravi was stressed about results; you reassured him.',
      summary: 'Ravi is worried about results.',
      openLoop: 'results on Friday',
      confidence: 'low' as const,
    })),
  });

  it('uses whatever analyzer the source picks, and stores analyzer + model + AI fields', async () => {
    const nano = ai();
    let current: Analyzer = new StubAnalyzer();
    service = new ChatService({
      analyzer: { current: async () => current },
      scheduler,
      getSettings: async () => settings,
      now: () => now,
    });
    await service.chatOpened(chat, [msg('a')], false, 1);
    await service.chatLeft(chat.chatId, 'switch', 1);
    expect((await getStoredCard(chat.chatId))?.analyzer).toBe('stub');

    current = nano;
    now += MIN;
    await service.chatOpened(chat, [msg('b')], false, 1);
    await service.chatLeft(chat.chatId, 'switch', 1);
    const stored = await getStoredCard(chat.chatId);
    expect(stored).toMatchObject({ analyzer: 'gemini-nano', model: 'Gemini Nano · Chrome 148' });
    expect(stored?.card).toMatchObject({ emoji: '😫', openLoop: 'results on Friday', confidence: 'low' });
    expect(stored?.card.oneLiner).not.toMatch(/\[stub\]/);
    // The stub's summary is not passed to the model as memory.
    expect(nano.analyze.mock.calls[0]![0].previousCard).toBeNull();
  });

  it('passes the previous summary when the same analyzer wrote it', async () => {
    const nano = ai();
    service = makeService(nano);
    await service.chatOpened(chat, [msg('a')], false, 1);
    await service.chatLeft(chat.chatId, 'switch', 1);
    now += MIN;
    await service.chatOpened(chat, [msg('b')], false, 1);
    await service.chatLeft(chat.chatId, 'switch', 1);
    expect(nano.analyze.mock.calls[1]![0].previousCard?.summary).toBe('Ravi is worried about results.');
  });

  it('keeps the previous card and reports the error when analysis fails', async () => {
    const nano = ai();
    service = makeService(nano);
    await service.chatOpened(chat, [msg('a')], false, 1);
    await service.chatLeft(chat.chatId, 'switch', 1);
    const before = await getStoredCard(chat.chatId);

    nano.analyze.mockRejectedValueOnce(new Error('On-device analysis failed: bad JSON'));
    now += MIN;
    await service.chatOpened(chat, [msg('b')], false, 1);
    await service.chatLeft(chat.chatId, 'switch', 1);
    expect(await getStoredCard(chat.chatId)).toEqual(before);
    const status = await service.getStatus(chat.chatId);
    expect(status).toMatchObject({ pendingCount: 1, analysing: false, error: 'On-device analysis failed: bad JSON' });

    // The next success clears the error.
    now += MIN;
    await service.timerFired(chat.chatId);
    expect((await service.getStatus(chat.chatId)).error).toBeNull();
  });

  it('re-analyse: fresh (no memory), uses the on-screen messages, ignores the rate limit', async () => {
    const nano = ai();
    service = makeService(nano);
    const onScreen = [msg('a', 'them', now - 5 * MIN), msg('b', 'me', now - 4 * MIN)];
    await service.chatOpened(chat, onScreen, false, 1);
    await service.chatLeft(chat.chatId, 'switch', 1);
    now += 1000; // well inside 30 s
    const status = await service.reanalyse(chat, onScreen, 1);
    expect(nano.analyze).toHaveBeenCalledTimes(2);
    const input = nano.analyze.mock.calls[1]![0];
    expect(input.previousCard).toBeNull();
    expect(input.sessions.flatMap((s) => s.messages.map((m) => m.text))).toEqual(['a', 'b']);
    expect(status.card?.analysedUpTo.messageId).toBe(onScreen[1]!.id);
  });

  it('"Re-analyse all stub cards" flags stub cards only when the AI is ready', async () => {
    await service.chatOpened(chat, [msg('a')], false, 1); // stub analyzer
    await service.chatLeft(chat.chatId, 'switch', 1);
    expect(await service.reanalyseStubCards()).toEqual({ marked: 0, aiReady: false });

    const svc = new ChatService({
      analyzer: { current: async () => ai() },
      scheduler,
      getSettings: async () => settings,
      now: () => now,
      notifyTab: (tabId, status) =>
        void notified.push({ tabId, pending: status.pendingCount, mood: status.card?.card.mood, analysing: false, error: null }),
    });
    await svc.chatOpened(chat, [], false, 4); // chat open in tab 4
    notified = [];
    expect(await svc.reanalyseStubCards()).toEqual({ marked: 1, aiReady: true });
    expect((await getStoredCard(chat.chatId))?.needsReanalysis).toBe(true);
    expect(notified.map((n) => n.tabId)).toEqual([4]);
    expect(await svc.reanalyseStubCards()).toEqual({ marked: 0, aiReady: true }); // already flagged

    await svc.reanalyse(chat, [msg('b')], 4);
    expect(await getStoredCard(chat.chatId)).toMatchObject({ analyzer: 'gemini-nano' });
    expect((await getStoredCard(chat.chatId))?.needsReanalysis).toBeUndefined();
  });
});

describe('feedback (Phase 5)', () => {
  it('stores an anonymised record, marks the card rated, keeps conversations out unless opted in', async () => {
    const saved: FeedbackRecord[] = [];
    service = new ChatService({
      analyzer: {
        name: 'gemini-nano',
        model: 'Gemini Nano · Chrome 148',
        promptVersion: '4b.1',
        analyze: async () => ({ emoji: '😫', mood: 'stressed', oneLiner: 'Asha was stressed; call 9000000000.', summary: 'Asha Rao is worried.' }),
      },
      scheduler,
      getSettings: async () => settings,
      now: () => now,
      feedback: { save: async (r) => void saved.push(r) },
    });
    await service.chatOpened(chat, [msg('kal results hai, bahut tension yaar'), msg('tension mat le', 'me')], false, 1);
    await service.chatLeft(chat.chatId, 'switch', 1);
    const card = await getStoredCard(chat.chatId);
    expect(card).toMatchObject({ promptVersion: '4b.1', chatType: '1:1', language: 'Hinglish' });

    const status = await service.submitFeedback(chat.chatId, 'down', { mood: 'worried', oneLinerWrong: true, oneLiner: 'Asha was worried' });
    expect(status.card?.card.rating).toBe('down');
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({
      rating: 'down',
      correction: { mood: 'worried', oneLinerWrong: true, oneLiner: 'Person1 was worried' },
      chatType: '1:1',
      language: 'Hinglish',
      analyzer: 'gemini-nano',
      promptVersion: '4b.1',
      card: { mood: 'stressed', oneLiner: 'Person1 was stressed; call [phone].', summary: 'Person1 is worried.' },
      conversation: null,
    });
    expect(JSON.stringify(saved[0])).not.toMatch(/Asha|Rao|wa:name/);

    settings.saveConversations = true;
    now += 60 * MIN;
    await service.reanalyse(chat, [msg('Asha here')], 1);
    await service.submitFeedback(chat.chatId, 'up', null);
    expect(saved[1]?.conversation?.conversations[0]?.[0]).toMatchObject({ from: 'Person1' });
    expect(JSON.stringify(saved[1])).not.toMatch(/Asha|Rao/);
  });
});
