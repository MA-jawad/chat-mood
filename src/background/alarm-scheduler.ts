import { browser } from '#imports';
import type { Scheduler } from './chat-service';

/** chrome.alarms survive service-worker restarts, unlike setTimeout. One alarm per chat. */
export const ALARM_PREFIX = 'chat-mood:analyse:';

export const alarmScheduler: Scheduler = {
  async schedule(chatId, at) {
    await browser.alarms.create(`${ALARM_PREFIX}${chatId}`, { when: at });
  },
  async cancel(chatId) {
    await browser.alarms.clear(`${ALARM_PREFIX}${chatId}`);
  },
};

export function chatIdFromAlarm(name: string): string | null {
  return name.startsWith(ALARM_PREFIX) ? name.slice(ALARM_PREFIX.length) : null;
}

export async function clearAllAlarms(): Promise<void> {
  const alarms = await browser.alarms.getAll();
  await Promise.all(alarms.filter((a) => a.name.startsWith(ALARM_PREFIX)).map((a) => browser.alarms.clear(a.name)));
}
