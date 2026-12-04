// Read-only: this script must never click, type, send, scroll, or modify the chat page.
import type { Message } from '@/lib/schemas';
import { formatDateTime } from '@/lib/format';
import { WhatsAppWatcher } from '@/adapters/whatsapp/watcher';

const TAG = '[Chat Mood]';

function row(m: Message) {
  return { time: formatDateTime(m.timestamp), sender: m.sender, text: m.text, id: m.id };
}

export default defineContentScript({
  matches: ['https://web.whatsapp.com/*'],
  runAt: 'document_idle',
  main(ctx) {
    console.log('Chat Mood loaded');

    const watcher = new WhatsAppWatcher({
      onChatOpen({ chat, messages, skipped, dateOrder }) {
        const skippedNonZero = Object.fromEntries(Object.entries(skipped).filter(([, n]) => n > 0));
        console.log(
          `${TAG} Chat opened: "${chat.contactName}" (chatId ${chat.chatId}): ${messages.length} messages read` +
            ` | date order ${dateOrder} | skipped`,
          skippedNonZero,
        );
        console.table(messages.map(row));
      },
      onMessages(chat, messages, previousLatest) {
        for (const m of messages) {
          const older = previousLatest !== null && m.timestamp < previousLatest;
          console.log(`${TAG} ${older ? 'Older message loaded' : 'New message'} in "${chat.contactName}":`, row(m));
        }
      },
      onHealthIssue(issue) {
        console.warn(
          `${TAG} Selector health: "${issue.key}" matched nothing. Tried: ${issue.tried.join(' | ')}. ` +
            `WhatsApp Web may have changed; update src/adapters/whatsapp/selectors.ts.`,
        );
      },
    });

    watcher.start();
    ctx.onInvalidated(() => watcher.stop());
  },
});
