import { listStoredCards } from './card-store';
import { readDebugData } from './debug-db';
import { getSettings } from './settings';

export const EXPORT_FORMAT = 'chat-mood-debug-export/1';

/** Everything Chat Mood stores on this device: cards, settings, and (debug mode) raw messages + runs. */
export async function buildDebugExport(now = Date.now()) {
  const [cards, settings, debug] = await Promise.all([listStoredCards(), getSettings(), readDebugData()]);
  return {
    format: EXPORT_FORMAT,
    exportedAt: new Date(now).toISOString(),
    settings,
    cards,
    debugMessages: debug.messages,
    analysisRuns: debug.runs,
  };
}

export function exportFileName(now = Date.now()): string {
  const d = new Date(now);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `chat-mood-debug-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.json`;
}
