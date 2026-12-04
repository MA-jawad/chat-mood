// Read-only: this script must never click, type, send, or modify the chat page.
export default defineContentScript({
  matches: ['https://web.whatsapp.com/*'],
  runAt: 'document_idle',
  main() {
    console.log('Chat Mood loaded');
  },
});
