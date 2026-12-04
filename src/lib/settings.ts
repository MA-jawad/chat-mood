import { z } from 'zod';
import { storage } from '#imports';

/** User settings, stored in chrome.storage.local under "settings". */
export const Settings = z.object({
  /** Show the mood badge on chat sites. */
  showBadge: z.boolean().default(true),
  /** Debug mode: allows raw messages to be stored. Does nothing yet. */
  debugMode: z.boolean().default(false),
});
export type Settings = z.infer<typeof Settings>;

export const DEFAULT_SETTINGS: Settings = Settings.parse({});

const settingsItem = storage.defineItem<Partial<Settings>>('local:settings', { fallback: {} });

/** Parse stored data, filling defaults and dropping invalid values. */
export function normalizeSettings(raw: unknown): Settings {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const result = { ...DEFAULT_SETTINGS };
  for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]) {
    const parsed = Settings.shape[key].safeParse(obj[key]);
    if (parsed.success) result[key] = parsed.data;
  }
  return result;
}

export async function getSettings(): Promise<Settings> {
  return normalizeSettings(await settingsItem.getValue());
}

export async function updateSettings(patch: Partial<Settings>): Promise<Settings> {
  const next = { ...(await getSettings()), ...patch };
  await settingsItem.setValue(next);
  return next;
}

/** Call `cb` whenever settings change. Returns an unsubscribe function. */
export function watchSettings(cb: (settings: Settings) => void): () => void {
  return settingsItem.watch((value) => cb(normalizeSettings(value)));
}
