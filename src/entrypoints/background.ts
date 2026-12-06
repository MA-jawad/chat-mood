import { StubAnalyzer } from '@/analysis/stub-analyzer';
import { AiAnalyzerSource, createAiHost } from '@/background/ai-host';
import { alarmScheduler, chatIdFromAlarm } from '@/background/alarm-scheduler';
import { ChatService } from '@/background/chat-service';
import { deleteAllData } from '@/background/delete-all';
import { saveDebugMessages, saveDebugRun } from '@/lib/debug-db';
import { saveFeedback } from '@/lib/feedback';
import { ToBackground, type ToContent } from '@/lib/protocol';
import { getSettings } from '@/lib/settings';

export default defineBackground(() => {
  // Gemini Nano (on-device) when the model is available; the labelled stub otherwise.
  const analyzers = new AiAnalyzerSource(createAiHost(self), new StubAnalyzer());
  const service = new ChatService({
    analyzer: analyzers,
    scheduler: alarmScheduler,
    getSettings,
    debug: { saveMessages: saveDebugMessages, saveRun: saveDebugRun },
    feedback: { save: saveFeedback },
    async notifyTab(tabId, status) {
      const msg: ToContent = { type: 'chatStatus', status };
      await browser.tabs.sendMessage(tabId, msg).catch(() => undefined); // tab may be gone
    },
  });

  async function handle(raw: unknown, tabId: number | null): Promise<unknown> {
    const parsed = ToBackground.safeParse(raw);
    if (!parsed.success) return { error: 'invalid message' };
    const msg = parsed.data;
    switch (msg.type) {
      case 'chatOpened':
        return service.chatOpened(msg.chat, msg.messages, msg.backfilled, tabId);
      case 'newMessages':
        return service.newMessages(msg.chat, msg.messages);
      case 'chatLeft':
        await service.chatLeft(msg.chatId, msg.reason, tabId);
        return { ok: true };
      case 'getChatStatus':
        return service.getStatus(msg.chatId);
      case 'deleteAllData':
        await deleteAllData();
        return { ok: true };
      case 'reanalyse':
        return service.reanalyse(msg.chat, msg.messages, tabId);
      case 'reanalyseStubCards':
        return service.reanalyseStubCards();
      case 'submitFeedback':
        return service.submitFeedback(msg.chatId, msg.rating, msg.correction);
      case 'getAiStatus':
        return analyzers.status(msg.refresh);
    }
  }

  // Listeners are registered synchronously so a restarted service worker still receives events.
  browser.runtime.onMessage.addListener((raw, sender, sendResponse) => {
    handle(raw, sender.tab?.id ?? null)
      .then(sendResponse)
      .catch((error: unknown) => {
        console.error('[Chat Mood] background error', error);
        sendResponse({ error: String(error) });
      });
    return true; // async response
  });

  browser.alarms.onAlarm.addListener((alarm) => {
    const chatId = chatIdFromAlarm(alarm.name);
    if (chatId) void service.timerFired(chatId);
  });

  browser.tabs.onRemoved.addListener((tabId) => {
    void service.tabClosed(tabId);
  });
});
