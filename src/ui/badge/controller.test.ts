// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BadgeController, type ChatRef } from './controller';
import { BadgeMount, HOST_TAG } from './mount';
import type { Theme } from './view';
import type { Card, Message } from '@/lib/schemas';

const NOW = new Date(2026, 11, 5, 12, 0).getTime();
let mount: BadgeMount;
let controller: BadgeController;
let theme: Theme;

const msg = (id: string, sender: Message['sender'], minutesAgo: number): Message => ({
  id,
  chatId: 'x',
  platform: 'whatsapp',
  sender,
  text: 't',
  timestamp: NOW - minutesAgo * 60_000,
});
const card: Card = {
  chatId: 'a',
  platform: 'whatsapp',
  contactName: 'A',
  emoji: '😊',
  mood: 'warm',
  oneLiner: 'stub line',
  summary: '',
  lastMessageId: '1',
  updatedAt: NOW,
};
const header = () => document.querySelector('header')!;
const badge = () => mount.container.querySelector<HTMLElement>('[data-testid="chat-mood-badge"]');
const oneLiner = () => mount.container.querySelector('[data-testid="chat-mood-oneliner"]')?.textContent;

beforeEach(() => {
  document.body.innerHTML = '<div id="main"><header>Chat</header><div id="panel">messages</div><footer></footer></div>';
  theme = 'light';
  mount = new BadgeMount();
  controller = new BadgeController({
    findAnchor: () => document.querySelector('#main header'),
    readTheme: () => theme,
    now: () => NOW,
    mount,
  });
  controller.setEnabled(true);
});

afterEach(() => controller.destroy());

describe('BadgeController', () => {
  it('mounts a shadow host right after the header, without touching other nodes', () => {
    const chat: ChatRef = { chatId: 'a', contactName: 'A' };
    controller.chatChanged(chat);
    expect(mount.host.tagName.toLowerCase()).toBe(HOST_TAG);
    expect(header().nextElementSibling).toBe(mount.host);
    expect(document.querySelector('#panel')!.textContent).toBe('messages');
    expect(mount.host.shadowRoot).toBeNull(); // closed shadow root: page scripts can't read it
    expect(badge()?.dataset.state).toBe('loading');
  });

  it('goes loading → placeholder with counts and the latest message', () => {
    const chat: ChatRef = { chatId: 'a', contactName: 'A' };
    controller.chatChanged(chat);
    controller.chatOpened(chat, [msg('1', 'them', 30), msg('2', 'me', 5)]);
    expect(badge()?.dataset.state).toBe('placeholder');
    expect(oneLiner()).toBe('Not analysed yet · 2 messages seen · last message from me, 5 min ago');

    controller.messagesAdded(chat, [msg('3', 'them', 1)]);
    expect(oneLiner()).toBe('Not analysed yet · 3 messages seen · last message from them, 1 min ago');
  });

  it('switches chats synchronously and never shows the previous chat', () => {
    const a: ChatRef = { chatId: 'a', contactName: 'A' };
    const b: ChatRef = { chatId: 'b', contactName: 'B' };
    controller.chatChanged(a);
    controller.chatOpened(a, [msg('1', 'them', 1)]);
    expect(badge()?.dataset.state).toBe('placeholder');

    controller.chatChanged(b);
    expect(badge()?.dataset.state).toBe('loading'); // immediately, in the same tick
    expect(controller.currentState).toEqual({ kind: 'loading', chatId: 'b' });

    // Late events for the old chat are ignored.
    controller.chatOpened(a, [msg('1', 'them', 1)]);
    controller.messagesAdded(a, [msg('2', 'them', 1)]);
    expect(badge()?.dataset.state).toBe('loading');
  });

  it('collapses (resets expanded state) when the chat changes', async () => {
    const a: ChatRef = { chatId: 'a', contactName: 'A' };
    const b: ChatRef = { chatId: 'b', contactName: 'B' };
    controller.chatChanged(a);
    controller.chatOpened(a, []);
    mount.container.querySelector<HTMLButtonElement>('[data-testid="chat-mood-toggle"]')!.click();
    await new Promise((r) => setTimeout(r, 0)); // React flushes click updates in a microtask
    expect(mount.container.querySelector('[data-testid="chat-mood-details"]')).not.toBeNull();
    controller.chatChanged(b);
    controller.chatOpened(b, []);
    expect(mount.container.querySelector('[data-testid="chat-mood-details"]')).toBeNull();
  });

  it('hides when no chat is open', () => {
    controller.chatChanged({ chatId: 'a', contactName: 'A' });
    controller.chatChanged(null);
    expect(mount.mounted).toBe(false);
    expect(badge()).toBeNull();
  });

  it('re-mounts after the page removes the host', () => {
    const chat: ChatRef = { chatId: 'a', contactName: 'A' };
    controller.chatChanged(chat);
    controller.chatOpened(chat, []);
    mount.host.remove();
    controller.domChanged();
    expect(header().nextElementSibling).toBe(mount.host);
    expect(badge()?.dataset.state).toBe('placeholder');
  });

  it('follows a re-rendered header', () => {
    controller.chatChanged({ chatId: 'a', contactName: 'A' });
    const fresh = document.createElement('header');
    header().replaceWith(fresh);
    controller.domChanged();
    expect(fresh.nextElementSibling).toBe(mount.host);
  });

  it('respects the Show badge setting', () => {
    controller.chatChanged({ chatId: 'a', contactName: 'A' });
    controller.setEnabled(false);
    expect(mount.mounted).toBe(false);
    controller.domChanged();
    expect(mount.mounted).toBe(false);
    controller.setEnabled(true);
    expect(mount.mounted).toBe(true);
  });

  it('shows errors for the open chat only', () => {
    const a: ChatRef = { chatId: 'a', contactName: 'A' };
    controller.chatChanged(a);
    controller.chatOpened(a, [], "Can't read this chat.");
    expect(badge()?.dataset.state).toBe('error');
    controller.showError({ chatId: 'z', contactName: 'Z' }, 'other');
    expect(oneLiner()).toBe("Can't read this chat.");
  });

  it('shows a stored card immediately on chat change, then the pending count', () => {
    const chat: ChatRef = { chatId: 'a', contactName: 'A' };
    controller.chatChanged(chat, card);
    expect(badge()?.dataset.state).toBe('card');
    expect(oneLiner()).toBe('stub line');
    controller.setPending(chat, 2);
    expect(mount.container.querySelector('[data-testid="chat-mood-pending-chip"]')?.textContent).toBe('2 new');
  });

  it('shows "Reading history…" while backfilling, then the result', () => {
    const chat: ChatRef = { chatId: 'a', contactName: 'A' };
    controller.chatChanged(chat);
    controller.chatOpened(chat, [msg('1', 'them', 3)]);
    controller.setBackfilling(chat, true);
    expect(badge()?.dataset.state).toBe('backfill');
    expect(oneLiner()).toBe('Reading history…');
    controller.setBackfilling(chat, false);
    expect(badge()?.dataset.state).toBe('placeholder');
    controller.setCard(chat, card);
    expect(badge()?.dataset.state).toBe('card');
  });

  it('hides for an excluded chat (group) and ignores updates for other chats', () => {
    const chat: ChatRef = { chatId: 'a', contactName: 'A' };
    controller.chatChanged(chat);
    controller.setHidden(chat, true);
    expect(mount.host.isConnected).toBe(false);
    controller.setCard({ chatId: 'a', contactName: 'A' }, card); // different object: another open
    expect(controller.currentState).toBeNull();
    controller.setHidden(chat, false);
    expect(badge()?.dataset.state).toBe('loading');
  });

  it('analysing and analysis errors: with and without a card', () => {
    const chat: ChatRef = { chatId: 'a', contactName: 'A' };
    controller.chatChanged(chat);
    controller.chatOpened(chat, [msg('1', 'them', 3)]);
    controller.setAnalysing(chat, true);
    expect(badge()?.dataset.state).toBe('analysing');
    expect(oneLiner()).toBe('Analysing…');
    controller.setAnalysing(chat, false);
    controller.setAnalysisError(chat, 'On-device analysis failed: x');
    expect(badge()?.dataset.state).toBe('error');

    controller.setCard(chat, card);
    expect(badge()?.dataset.state).toBe('card');
    expect(oneLiner()).toBe('Analysis failed · previous card kept');
    controller.setAnalysisError(chat, null);
    expect(oneLiner()).toBe('stub line');
  });

  it('Re-analyse calls back with the open chat', async () => {
    const calls: ChatRef[] = [];
    controller.destroy();
    mount = new BadgeMount();
    controller = new BadgeController({
      findAnchor: () => document.querySelector('#main header'),
      readTheme: () => theme,
      now: () => NOW,
      mount,
      onReanalyse: (c) => calls.push(c),
    });
    controller.setEnabled(true);
    const chat: ChatRef = { chatId: 'a', contactName: 'A' };
    controller.chatChanged(chat, card);
    mount.container.querySelector<HTMLElement>('[data-testid="chat-mood-toggle"]')!.click();
    await new Promise((r) => setTimeout(r, 0));
    mount.container.querySelector<HTMLElement>('[data-testid="chat-mood-reanalyse"]')!.click();
    expect(calls).toEqual([chat]);
  });

  it('follows the page theme', () => {
    controller.chatChanged({ chatId: 'a', contactName: 'A' });
    expect(badge()?.dataset.theme).toBe('light');
    theme = 'dark';
    controller.refreshTheme();
    expect(badge()?.dataset.theme).toBe('dark');
  });
});
