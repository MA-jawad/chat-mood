// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BadgeController } from '@/ui/badge/controller';
import { BadgeMount } from '@/ui/badge/mount';
import { findBadgeAnchor, readTheme } from './dom';
import { WhatsAppWatcher } from './watcher';

const FIXTURE = readFileSync(join(process.cwd(), 'src/adapters/whatsapp/__fixtures__/chat-1to1.html'), 'utf8');

let mount: BadgeMount;
let controller: BadgeController;
let watcher: WhatsAppWatcher;
const states: string[] = [];

const title = () => document.querySelector('[data-testid="conversation-info-header-chat-title"]')!;
const badge = () => mount.container.querySelector<HTMLElement>('[data-testid="chat-mood-badge"]');

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  vi.setSystemTime(new Date(2026, 11, 5, 12, 0));
  document.body.innerHTML = FIXTURE;
  states.length = 0;
  mount = new BadgeMount();
  controller = new BadgeController({ findAnchor: () => findBadgeAnchor(document), readTheme: () => readTheme(document), mount });
  controller.setEnabled(true);
  watcher = new WhatsAppWatcher({
    onChatChange: (chat) => {
      controller.chatChanged(chat);
      states.push(`${chat?.contactName ?? 'none'}:${badge()?.dataset.state ?? 'hidden'}`);
    },
    onChatOpen: (s) => controller.chatOpened(s.chat, s.messages, s.healthIssues.length ? 'broken' : null),
    onMessages: (chat, m) => controller.messagesAdded(chat, m),
    onDomChange: () => controller.domChanged(),
  });
});

afterEach(() => {
  watcher.stop();
  controller.destroy();
  vi.useRealTimers();
});

describe('WhatsApp + badge', () => {
  it('mounts below the header and shows the placeholder after the chat settles', async () => {
    watcher.start();
    const header = document.querySelector('[data-testid="conversation-header"]')!;
    expect(header.nextElementSibling).toBe(mount.host);
    expect(badge()?.dataset.state).toBe('loading');

    await vi.advanceTimersByTimeAsync(1000);
    expect(badge()?.dataset.state).toBe('placeholder');
    expect(mount.container.querySelector('[data-testid="chat-mood-oneliner"]')?.textContent).toBe(
      'Not analysed yet · 9 messages seen · last message from them, 30 min ago',
    );
  });

  it('on chat switch, the badge is already loading for the new chat when the change is reported', async () => {
    watcher.start();
    await vi.advanceTimersByTimeAsync(1000);
    expect(badge()?.dataset.state).toBe('placeholder');

    title().textContent = 'Bilal Khan';
    await vi.advanceTimersByTimeAsync(0); // deliver the MutationObserver callback only
    expect(states.at(-1)).toBe('Bilal Khan:loading');
    expect(controller.currentState).toMatchObject({ kind: 'loading' });
  });

  it('re-mounts when WhatsApp re-renders the header area', async () => {
    watcher.start();
    mount.host.remove();
    await vi.advanceTimersByTimeAsync(0);
    const header = document.querySelector('[data-testid="conversation-header"]')!;
    expect(header.nextElementSibling).toBe(mount.host);
  });

  it('hides when the chat closes', async () => {
    watcher.start();
    document.querySelector('#main')!.remove();
    await vi.advanceTimersByTimeAsync(0);
    expect(states.at(-1)).toBe('none:hidden');
    expect(mount.mounted).toBe(false);
  });
});
