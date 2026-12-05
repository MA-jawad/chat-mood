import { browser } from '#imports';
import { clearSessionData } from '@/lib/buffer-store';
import { clearDebugData } from '@/lib/debug-db';
import { clearAllAlarms } from './alarm-scheduler';

/** "Delete all Chat Mood data": cards and settings, session buffers, timers, debug database. */
export async function deleteAllData(): Promise<void> {
  await Promise.all([browser.storage.local.clear(), clearSessionData(), clearAllAlarms(), clearDebugData()]);
}
