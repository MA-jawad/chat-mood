/**
 * Card store: chrome.storage.local, one entry per chat under "card:<chatId>".
 * Only StoredCard objects (card + analysedUpTo + analyzer name) are written here, never raw messages.
 */
import { browser, storage } from '#imports';
import { CONFIG } from './config';
import { StoredCard } from './schemas';
import { clampText } from './sessions';

export const CARD_KEY_PREFIX = 'card:';
const key = (chatId: string) => `local:${CARD_KEY_PREFIX}${chatId}` as const;

function parse(raw: unknown): StoredCard | null {
  const r = StoredCard.safeParse(raw);
  return r.success ? r.data : null;
}

export async function getStoredCard(chatId: string): Promise<StoredCard | null> {
  return parse(await storage.getItem(key(chatId)));
}

/** Validates and clamps text fields before writing. Throws if the card is invalid. */
export async function saveStoredCard(stored: StoredCard): Promise<StoredCard> {
  const clamped: StoredCard = StoredCard.parse({
    ...stored,
    card: {
      ...stored.card,
      oneLiner: clampText(stored.card.oneLiner, CONFIG.oneLinerMaxChars),
      summary: clampText(stored.card.summary, CONFIG.summaryMaxChars),
    },
  });
  await storage.setItem(key(clamped.card.chatId), clamped);
  return clamped;
}

export async function listStoredCards(): Promise<StoredCard[]> {
  const all = await browser.storage.local.get(null);
  return Object.entries(all)
    .filter(([k]) => k.startsWith(CARD_KEY_PREFIX))
    .map(([, v]) => parse(v))
    .filter((c): c is StoredCard => !!c)
    .sort((a, b) => b.card.updatedAt - a.card.updatedAt);
}

export async function deleteAllCards(): Promise<void> {
  const all = await browser.storage.local.get(null);
  const keys = Object.keys(all).filter((k) => k.startsWith(CARD_KEY_PREFIX));
  if (keys.length) await browser.storage.local.remove(keys);
}

/**
 * In-memory mirror of all cards, kept in sync with storage, so the badge can show a chat's card
 * synchronously the moment the chat opens.
 */
export class CardCache {
  private readonly cards = new Map<string, StoredCard>();
  private readonly listeners = new Set<(chatId: string, card: StoredCard | null) => void>();
  private readonly onChanged = (changes: Record<string, { newValue?: unknown }>, area: string) => {
    if (area !== 'local') return;
    for (const [k, change] of Object.entries(changes)) {
      if (!k.startsWith(CARD_KEY_PREFIX)) continue;
      const chatId = k.slice(CARD_KEY_PREFIX.length);
      const card = parse(change.newValue);
      if (card) this.cards.set(chatId, card);
      else this.cards.delete(chatId);
      for (const l of this.listeners) l(chatId, card);
    }
  };

  async load(): Promise<void> {
    browser.storage.onChanged.addListener(this.onChanged);
    for (const c of await listStoredCards()) this.cards.set(c.card.chatId, c);
  }

  get(chatId: string): StoredCard | null {
    return this.cards.get(chatId) ?? null;
  }

  /** All cards, most recently updated first. */
  list(): StoredCard[] {
    return [...this.cards.values()].sort((a, b) => b.card.updatedAt - a.card.updatedAt);
  }

  subscribe(listener: (chatId: string, card: StoredCard | null) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  dispose(): void {
    browser.storage.onChanged.removeListener(this.onChanged);
    this.listeners.clear();
  }
}
