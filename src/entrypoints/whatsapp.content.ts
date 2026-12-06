// Read-only: this script never clicks, types, or sends anything on the chat page.
// DOM changes are limited to (1) inserting our own Shadow DOM badge host and (2) scrolling the
// message panel during history backfill (the one documented exception; see CLAUDE.md).
import type { Message } from '@/lib/schemas';
import { CardCache } from '@/lib/card-store';
import { formatDateTime } from '@/lib/format';
import { ChatStatus, type ToBackground, type ToContent } from '@/lib/protocol';
import { getSettings, updateSettings, watchSettings } from '@/lib/settings';
import { findBadgeAnchor, query, queryAll, readTheme } from '@/adapters/whatsapp/dom';
import { WhatsAppWatcher } from '@/adapters/whatsapp/watcher';
import { ContentApp } from '@/content/app';
import { HistoryBackfill } from '@/content/backfill';
import { BadgeController } from '@/ui/badge/controller';

const TAG = '[Chat Mood]';

function row(m: Message) {
  return { time: formatDateTime(m.timestamp), sender: m.sender, text: m.text, id: m.id };
}

export default defineContentScript({
  matches: ['https://web.whatsapp.com/*'],
  runAt: 'document_idle',
  async main(ctx) {
    console.log('Chat Mood loaded');

    const cards = new CardCache();
    let settings = await getSettings();
    await cards.load();

    const badge = new BadgeController({
      findAnchor: () => findBadgeAnchor(document),
      readTheme: () => readTheme(document),
      onReanalyse: (chat) => void app.onReanalyse(chat),
      onFeedback: (chat, rating, correction) => void app.onFeedback(chat, rating, correction),
    });

    let watcher: WhatsAppWatcher;
    const app = new ContentApp({
      platform: 'whatsapp',
      badge,
      send: (msg: ToBackground) => browser.runtime.sendMessage(msg),
      getCard: (chatId) => cards.get(chatId),
      getSettings: () => settings,
      isHidden: () => document.visibilityState === 'hidden',
      saveMyLids: (myLids) => updateSettings({ myLids }),
      log: (message, ...args) => console.log(`${TAG} ${message}`, ...args),
      createBackfill() {
        const main = query(document, 'main');
        const panel = main && query(main, 'scrollPanel');
        if (!main || !(panel instanceof HTMLElement)) return null;
        return new HistoryBackfill({
          scroller: panel,
          rows: () =>
            queryAll(main, 'messageRow').map((el) => ({ id: el.getAttribute('data-id') ?? '', el })),
          getMessages: () => watcher.currentMessages(),
          readNow: () => watcher.scanNow(),
          inputTarget: document,
        });
      },
    });

    watcher = new WhatsAppWatcher({
      onChatChange(chat) {
        app.onChatChange(chat);
      },
      onChatOpen({ chat, messages, skipped, dateOrder, healthIssues, isGroup }) {
        const skippedNonZero = Object.fromEntries(Object.entries(skipped).filter(([, n]) => n > 0));
        // Names and message text reach the console only in debug mode; otherwise ids, counts and status.
        console.log(
          `${TAG} Chat opened: ${settings.debugMode ? `"${chat.contactName}" ` : ''}(chatId ${chat.chatId}${isGroup ? ', group' : ''}): ` +
            `${messages.length} messages read | date order ${dateOrder} | skipped`,
          skippedNonZero,
        );
        if (settings.debugMode) console.table(messages.map(row));
        const problem = healthIssues.length ? "Can't read this chat. WhatsApp may have changed; see the console." : null;
        void app.onChatOpen({ chat, messages, isGroup, problem });
      },
      onMessages(chat, messages, previousLatest) {
        if (settings.debugMode) {
          for (const m of messages) {
            const older = previousLatest !== null && m.timestamp < previousLatest;
            console.log(`${TAG} ${older ? 'Older message loaded' : 'New message'} in "${chat.contactName}":`, row(m));
          }
        } else {
          const older = messages.filter((m) => previousLatest !== null && m.timestamp < previousLatest).length;
          console.log(`${TAG} ${messages.length - older} new, ${older} older message(s) read in ${chat.chatId}`);
        }
        void app.onMessages(chat, messages);
      },
      onHealthIssue(issue) {
        console.warn(
          `${TAG} Selector health: "${issue.key}" matched nothing. Tried: ${issue.tried.join(' | ')}. ` +
            `WhatsApp Web may have changed; update src/adapters/whatsapp/selectors.ts.`,
        );
      },
      onError(chat, error) {
        console.error(`${TAG} Failed to read ${chat.chatId}:`, error);
        badge.showError(chat, 'Something went wrong reading this chat. See the console.');
      },
      onDomChange() {
        badge.domChanged();
      },
      onScan() {
        badge.refreshTheme();
      },
    });

    badge.setEnabled(settings.showBadge);
    const unwatchSettings = watchSettings((s) => {
      settings = s;
      app.onSettingsChanged(s);
    });
    const unsubscribeCards = cards.subscribe((chatId, card) => app.onCardChanged(chatId, card));

    const onRuntimeMessage = (raw: unknown) => {
      const msg = raw as ToContent;
      if (msg?.type !== 'chatStatus') return;
      const parsed = ChatStatus.safeParse(msg.status);
      if (parsed.success) app.onStatus(parsed.data);
    };
    browser.runtime.onMessage.addListener(onRuntimeMessage);

    const onVisibility = () => void app.onVisibilityChange(document.visibilityState === 'hidden');
    const onPageHide = () => app.onPageHide();
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);

    watcher.start();
    ctx.onInvalidated(() => {
      watcher.stop();
      unwatchSettings();
      unsubscribeCards();
      cards.dispose();
      browser.runtime.onMessage.removeListener(onRuntimeMessage);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
      badge.destroy();
    });
  },
});
