import { z } from 'zod';
import { storage } from '#imports';

/** User settings, stored in chrome.storage.local under "settings". */
export const Settings = z.object({
  /** Show the mood badge on chat sites. */
  showBadge: z.boolean().default(true),
  /** The first time a chat without a card is opened, scroll up to read recent history. */
  readHistory: z.boolean().default(true),
  /** Show the badge and analyse group chats too. */
  includeGroups: z.boolean().default(true),
  /** My name(s) as they appear in group @mentions, comma-separated (e.g. "Jawad, +91 90000 00000"). */
  myNames: z.string().max(200).default(''),
  /** My WhatsApp mention ids ("lid"), learned from mentions whose name matched myNames. Local only. */
  myLids: z.array(z.string().max(64)).max(5).default([]),
  /** Save the analysed conversation, anonymised, with each 👍/👎 (for training). Off by default. */
  saveConversations: z.boolean().default(false),
  /** Debug mode: also save raw messages and analysis runs to IndexedDB for evaluation. */
  debugMode: z.boolean().default(false),
});
export type Settings = z.infer<typeof Settings>;

export const DEFAULT_SETTINGS: Settings = Settings.parse({});

const settingsItem = storage.defineItem<Partial<Settings>>('local:settings', { fallback: {} });

/** Parse stored data, filling defaults and dropping invalid values. */
export function normalizeSettings(raw: unknown): Settings {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const result: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]) {
    const parsed = Settings.shape[key].safeParse(obj[key]);
    if (parsed.success) result[key] = parsed.data;
  }
  return result as Settings;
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
