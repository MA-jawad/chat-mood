import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import type { ChatStatus, ToBackground } from '@/lib/protocol';
import type { Card, Message, StoredCard } from '@/lib/schemas';
import { DEFAULT_SETTINGS, type Settings } from '@/lib/settings';
import type { BackfillResult } from './backfill';
import { ContentApp, type BackfillRun, type BadgePort, type ChatRef, type ContentAppDeps } from './app';

const T0 = new Date(2026, 11, 5, 10, 0).getTime();
const msg = (id: string, chatId = 'wa:a'): Message => ({ id, chatId, platform: 'whatsapp', sender: 'them', text: 't', timestamp: T0 });
const card: Card = {
  chatId: 'wa:a',
  platform: 'whatsapp',
  contactName: 'A',
  emoji: '😊',
  mood: 'warm',
  oneLiner: 'ok',
  summary: '',
  lastMessageId: 'm0',
  updatedAt: T0,
};
const stored: StoredCard = { card, analysedUpTo: { messageId: 'm0', timestamp: T0, idsAtTimestamp: [] }, analyzer: 'stub' };

let sent: ToBackground[];
let statusFor: (msg: ToBackground) => ChatStatus | null;
let cards: Map<string, StoredCard>;
let settings: Settings;
let hidden: boolean;
let badge: { [K in keyof BadgePort]: Mock<BadgePort[K]> };
let backfill: BackfillRun & { resolve(r: BackfillResult): void; abortReason: string | null };
let app: ContentApp;

function makeBackfill() {
  let resolve!: (r: BackfillResult) => void;
  const promise = new Promise<BackfillResult>((r) => (resolve = r));
  const b = {
    abortReason: null as string | null,
    run: vi.fn(() => promise),
    abort: vi.fn((reason: string) => {
      b.abortReason = reason;
      resolve({ outcome: 'aborted', abortReason: reason, restored: false, steps: 1 });
    }),
    resolve,
  };
  return b;
}

const status = (chatId: string, over: Partial<ChatStatus> = {}): ChatStatus => ({
  chatId,
  card: null,
  pendingCount: 0,
  backfilled: false,
  analysing: false,
  error: null,
  ...over,
}) as ChatStatus;
const types = () => sent.map((m) => (m.type === 'chatLeft' ? `chatLeft:${m.reason}` : m.type));
const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  sent = [];
  cards = new Map();
  settings = { ...DEFAULT_SETTINGS };
  hidden = false;
  statusFor = (m) => ('chatId' in m ? status(m.chatId) : 'chat' in m ? status(m.chat.chatId) : null);
  badge = {
    setEnabled: vi.fn(),
    chatChanged: vi.fn(),
    chatOpened: vi.fn(),
    messagesAdded: vi.fn(),
    setCard: vi.fn(),
    setPending: vi.fn(),
    setBackfilling: vi.fn(),
    setHidden: vi.fn(),
    setAnalysing: vi.fn(),
    setAnalysisError: vi.fn(),
  };
  backfill = makeBackfill();
  app = new ContentApp(deps());
});

function deps(): ContentAppDeps {
  return {
    platform: 'whatsapp',
    badge,
    send: async (m) => {
      sent.push(m);
      return statusFor(m);
    },
    getCard: (id) => cards.get(id) ?? null,
    getSettings: () => settings,
    createBackfill: () => backfill,
    isHidden: () => hidden,
  };
}

const chatA: ChatRef = { chatId: 'wa:a', contactName: 'A' };
const chatB: ChatRef = { chatId: 'wa:b', contactName: 'B' };
const open = (chat: ChatRef, messages: Message[] = [msg('m1')], isGroup = false) =>
  app.onChatOpen({ chat, messages, isGroup, problem: null });

describe('ContentApp', () => {
  it('shows a stored card immediately on chat change', () => {
    cards.set('wa:a', stored);
    app.onChatChange(chatA);
    expect(badge.chatChanged).toHaveBeenCalledWith(chatA, card);
  });

  it('with a card: no backfill, sends chatOpened, shows "N new"', async () => {
    cards.set('wa:a', stored);
    statusFor = (m) => status('wa:a', { card: stored, pendingCount: m.type === 'chatOpened' ? 4 : 0 });
    app.onChatChange(chatA);
    await open(chatA);
    expect(backfill.run).not.toHaveBeenCalled();
    expect(types()).toEqual(['getChatStatus', 'chatOpened']);
    expect(badge.setPending).toHaveBeenLastCalledWith(chatA, 4);
  });

  it('without a card: backfills first, holds messages, then sends them all in one chatOpened', async () => {
    app.onChatChange(chatA);
    const opening = open(chatA, [msg('m1')]);
    await flush();
    expect(badge.setBackfilling).toHaveBeenCalledWith(chatA, true);
    await app.onMessages(chatA, [msg('older1'), msg('older2')]); // read while scrolling up
    expect(types()).toEqual(['getChatStatus']); // nothing sent yet
    backfill.resolve({ outcome: 'goal', abortReason: null, restored: true, steps: 5 });
    await opening;
    expect(badge.setBackfilling).toHaveBeenLastCalledWith(chatA, false);
    const opened = sent.find((m) => m.type === 'chatOpened');
    expect(opened).toMatchObject({ backfilled: true });
    expect(opened?.type === 'chatOpened' && opened.messages.map((m) => m.id)).toEqual(['m1', 'older1', 'older2']);
  });

  it('skips backfill when the setting is off or it already ran', async () => {
    settings.readHistory = false;
    app.onChatChange(chatA);
    await open(chatA);
    expect(backfill.run).not.toHaveBeenCalled();

    settings.readHistory = true;
    statusFor = (m) => status('wa:b', { backfilled: m.type === 'getChatStatus' });
    app.onChatChange(chatB);
    await open(chatB, [msg('x', 'wa:b')]);
    expect(backfill.run).not.toHaveBeenCalled();
  });

  it('switching chats mid-backfill aborts it, still delivers messages, and reports the chat as left', async () => {
    app.onChatChange(chatA);
    const opening = open(chatA);
    await flush();
    app.onChatChange(chatB);
    await opening;
    expect(backfill.abortReason).toBe('chat switch');
    expect(types()).toEqual(['getChatStatus', 'chatOpened', 'chatLeft:switch']);
    expect(sent[1]).toMatchObject({ type: 'chatOpened', backfilled: false });
  });

  it('sends chatLeft for the previous chat on switch', async () => {
    cards.set('wa:a', stored);
    app.onChatChange(chatA);
    await open(chatA);
    app.onChatChange(chatB);
    expect(sent.at(-1)).toEqual({ type: 'chatLeft', chatId: 'wa:a', reason: 'switch' });
  });

  it('forwards new messages after chatOpened', async () => {
    cards.set('wa:a', stored);
    app.onChatChange(chatA);
    await open(chatA);
    await app.onMessages(chatA, [msg('m2')]);
    expect(sent.at(-1)).toMatchObject({ type: 'newMessages', messages: [{ id: 'm2' }] });
  });

  it('group chats: hidden and nothing sent unless included', async () => {
    settings.includeGroups = false;
    app.onChatChange(chatA);
    await open(chatA, [msg('m1')], true);
    expect(badge.setHidden).toHaveBeenCalledWith(chatA, true);
    await app.onMessages(chatA, [msg('m2')]);
    expect(sent).toEqual([]);

    settings.includeGroups = true;
    app.onChatChange(chatB);
    cards.set('wa:b', stored);
    await open(chatB, [msg('x', 'wa:b')], true);
    expect(sent.some((m) => m.type === 'chatOpened' && m.chat.isGroup)).toBe(true);
  });

  it('group chats: no history backfill', async () => {
    app.onChatChange(chatA);
    await open(chatA, [msg('m1')], true);
    expect(backfill.run).not.toHaveBeenCalled();
    expect(sent.find((m) => m.type === 'chatOpened')).toMatchObject({ backfilled: false, chat: { isGroup: true } });
  });

  it('marks messages that @mention one of my names', async () => {
    settings.myNames = 'Sam';
    app.onChatChange(chatA);
    await open(chatA, [{ ...msg('m1'), text: 'hey @Sam?' }], true);
    await app.onMessages(chatA, [{ ...msg('m2'), text: 'no mention' }, { ...msg('m3'), text: '@sam!' }]);
    const opened = sent.find((m) => m.type === 'chatOpened');
    const newer = sent.find((m) => m.type === 'newMessages');
    expect(opened?.type === 'chatOpened' && opened.messages[0]?.mentionsMe).toBe(true);
    expect(newer?.type === 'newMessages' && newer.messages.map((m) => !!m.mentionsMe)).toEqual([false, true]);
  });

  it('learns my mention id from a name match and saves it', async () => {
    const saved: string[][] = [];
    app = new ContentApp({ ...deps(), saveMyLids: (lids) => void saved.push(lids) });
    settings.myNames = 'Sam';
    app.onChatChange(chatA);
    await open(chatA, [{ ...msg('m1'), mentions: [{ name: '°•○● Sam Patel', lid: '555' }] }], true);
    expect(saved).toEqual([['555']]);
    const opened = sent.find((m) => m.type === 'chatOpened');
    expect(opened?.type === 'chatOpened' && opened.messages[0]).toMatchObject({ mentionsMe: true });
    expect(opened?.type === 'chatOpened' && 'mentions' in opened.messages[0]!).toBe(false);
  });

  it('tab hidden → chatLeft:hidden; visible again → chatOpened', async () => {
    cards.set('wa:a', stored);
    app.onChatChange(chatA);
    await open(chatA);
    await app.onVisibilityChange(true);
    expect(sent.at(-1)).toEqual({ type: 'chatLeft', chatId: 'wa:a', reason: 'hidden' });
    await app.onVisibilityChange(false);
    expect(sent.at(-1)).toMatchObject({ type: 'chatOpened', chat: { chatId: 'wa:a' } });
  });

  it('page closed → chatLeft:closed', async () => {
    cards.set('wa:a', stored);
    app.onChatChange(chatA);
    await open(chatA);
    app.onPageHide();
    expect(sent.at(-1)).toEqual({ type: 'chatLeft', chatId: 'wa:a', reason: 'closed' });
  });

  it('applies pushed status and card changes for the open chat only', async () => {
    cards.set('wa:a', stored);
    app.onChatChange(chatA);
    await open(chatA);
    app.onStatus(status('wa:a', { card: stored, pendingCount: 0 }));
    expect(badge.setCard).toHaveBeenLastCalledWith(chatA, card);
    badge.setCard.mockClear();
    app.onStatus(status('wa:zzz', { card: stored }));
    app.onCardChanged('wa:zzz', stored);
    expect(badge.setCard).not.toHaveBeenCalled();
    app.onCardChanged('wa:a', null); // deleted
    expect(badge.setCard).toHaveBeenCalledWith(chatA, null);
  });

  it('survives an unreachable background', async () => {
    app = new ContentApp({
      platform: 'whatsapp',
      badge,
      send: async () => {
        throw new Error('Extension context invalidated.');
      },
      getCard: () => stored,
      getSettings: () => settings,
      createBackfill: () => null,
      isHidden: () => false,
    });
    app.onChatChange(chatA);
    await expect(open(chatA)).resolves.toBeUndefined();
  });

  it('shows "Analysing…" and analysis errors from the background', async () => {
    cards.set('wa:a', stored);
    app.onChatChange(chatA);
    await open(chatA);
    app.onStatus(status('wa:a', { card: stored, analysing: true }));
    expect(badge.setAnalysing).toHaveBeenLastCalledWith(chatA, true);
    app.onStatus(status('wa:a', { card: stored, error: 'On-device analysis failed: x' }));
    expect(badge.setAnalysing).toHaveBeenLastCalledWith(chatA, false);
    expect(badge.setAnalysisError).toHaveBeenLastCalledWith(chatA, 'On-device analysis failed: x');
  });

  it('Re-analyse sends every message read in the open chat', async () => {
    cards.set('wa:a', stored);
    app.onChatChange(chatA);
    await open(chatA, [msg('m1'), msg('m2')]);
    await app.onMessages(chatA, [msg('m3')]);
    await app.onReanalyse(chatA);
    const req = sent.at(-1);
    expect(req?.type).toBe('reanalyse');
    expect(req?.type === 'reanalyse' && req.messages.map((m) => m.id)).toEqual(['m1', 'm2', 'm3']);
    expect(badge.setAnalysing).toHaveBeenCalledWith(chatA, true);
  });

  it('re-analyses once when the card is flagged by "Re-analyse all stub cards"', async () => {
    const flagged = { ...stored, needsReanalysis: true };
    cards.set('wa:a', flagged);
    statusFor = (m) => status('wa:a', { card: m.type === 'reanalyse' ? stored : flagged });
    app.onChatChange(chatA);
    await open(chatA);
    await flush();
    expect(types().filter((t) => t === 'reanalyse')).toHaveLength(1);
    app.onStatus(status('wa:a', { card: flagged })); // a stale push doesn't loop
    expect(types().filter((t) => t === 'reanalyse')).toHaveLength(1);
  });
});
