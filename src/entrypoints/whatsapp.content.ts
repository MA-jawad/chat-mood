// Read-only: this script must never click, type, send, scroll, or modify the chat page.
// The only DOM change it makes is inserting its own Shadow DOM badge host.
import type { Message } from '@/lib/schemas';
import { formatDateTime } from '@/lib/format';
import { getSettings, watchSettings } from '@/lib/settings';
import { findBadgeAnchor, readTheme } from '@/adapters/whatsapp/dom';
import { WhatsAppWatcher } from '@/adapters/whatsapp/watcher';
import { BadgeController } from '@/ui/badge/controller';

const TAG = '[Chat Mood]';

function row(m: Message) {
  return { time: formatDateTime(m.timestamp), sender: m.sender, text: m.text, id: m.id };
}

export default defineContentScript({
  matches: ['https://web.whatsapp.com/*'],
  runAt: 'document_idle',
  main(ctx) {
    console.log('Chat Mood loaded');

    const badge = new BadgeController({
      findAnchor: () => findBadgeAnchor(document),
      readTheme: () => readTheme(document),
    });

    const watcher = new WhatsAppWatcher({
      onChatChange(chat) {
        badge.chatChanged(chat);
      },
      onChatOpen({ chat, messages, skipped, dateOrder, healthIssues }) {
        const skippedNonZero = Object.fromEntries(Object.entries(skipped).filter(([, n]) => n > 0));
        console.log(
          `${TAG} Chat opened: "${chat.contactName}" (chatId ${chat.chatId}): ${messages.length} messages read` +
            ` | date order ${dateOrder} | skipped`,
          skippedNonZero,
        );
        console.table(messages.map(row));
        const problem = healthIssues.length
          ? "Can't read this chat. WhatsApp may have changed; see the console."
          : null;
        badge.chatOpened(chat, messages, problem);
      },
      onMessages(chat, messages, previousLatest) {
        for (const m of messages) {
          const older = previousLatest !== null && m.timestamp < previousLatest;
          console.log(`${TAG} ${older ? 'Older message loaded' : 'New message'} in "${chat.contactName}":`, row(m));
        }
        badge.messagesAdded(chat, messages);
      },
      onHealthIssue(issue) {
        console.warn(
          `${TAG} Selector health: "${issue.key}" matched nothing. Tried: ${issue.tried.join(' | ')}. ` +
            `WhatsApp Web may have changed; update src/adapters/whatsapp/selectors.ts.`,
        );
      },
      onError(chat, error) {
        console.error(`${TAG} Failed to read "${chat.contactName}":`, error);
        badge.showError(chat, 'Something went wrong reading this chat. See the console.');
      },
      onDomChange() {
        badge.domChanged();
      },
      onScan() {
        badge.refreshTheme();
      },
    });

    void getSettings().then((s) => badge.setEnabled(s.showBadge));
    const unwatchSettings = watchSettings((s) => badge.setEnabled(s.showBadge));

    watcher.start();
    ctx.onInvalidated(() => {
      watcher.stop();
      unwatchSettings();
      badge.destroy();
    });
  },
});
