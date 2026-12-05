// Offscreen document: hosts Chrome's on-device Prompt API (LanguageModel), which is exposed to
// documents but not to the extension service worker. No UI, no network.
import { isToOffscreen, type OffscreenReply } from '@/ai/offscreen-protocol';
import { AiRunner } from '@/ai/runner';

const runner = new AiRunner('offscreen');

browser.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!isToOffscreen(msg)) return undefined; // content-script traffic for the background
  const reply: Promise<OffscreenReply> =
    msg.type === 'ai:status'
      ? runner.status().then((status) => ({ ok: true, status }))
      : runner.analyze(msg.input).then((output) => ({ ok: true, output }));
  reply
    .catch((error: unknown): OffscreenReply => ({ ok: false, error: error instanceof Error ? error.message : String(error) }))
    .then(sendResponse);
  return true;
});
