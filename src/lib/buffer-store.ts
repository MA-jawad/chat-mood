/**
 * Unanalysed messages per chat, in chrome.storage.session: memory only, survives service-worker
 * restarts, cleared when the browser closes, and not readable by content scripts (default access
 * level). Raw messages live here and nowhere else (outside debug mode).
 */
import { browser, storage } from '#imports';
import type { AnonymisedInput } from './anonymise';
import type { ChatInfo, Message } from './schemas';

export interface ChatBuffer {
  chat: ChatInfo;
  /** Unanalysed messages, chronological, deduped, capped. */
  messages: Message[];
  /** When the last new message was added (epoch ms). */
  lastReceivedAt: number | null;
  /** When the last analysis ran (epoch ms), for rate limiting. */
  lastAnalysedAt: number | null;
  /** A trigger was rate-limited; run at this time. */
  deferredUntil: number | null;
  /** History backfill already ran for this chat in this browser session. */
  backfilled: boolean;
  /** Why the last analysis failed; cleared by the next success. */
  lastError?: string | null;
}

export const BUFFER_KEY_PREFIX = 'buffer:';
const key = (chatId: string) => `session:${BUFFER_KEY_PREFIX}${chatId}` as const;
const TABS_KEY = 'session:tabs' as const;

export function emptyBuffer(chat: ChatInfo): ChatBuffer {
  return { chat, messages: [], lastReceivedAt: null, lastAnalysedAt: null, deferredUntil: null, backfilled: false };
}

export async function getBuffer(chatId: string): Promise<ChatBuffer | null> {
  return (await storage.getItem<ChatBuffer>(key(chatId))) ?? null;
}

export async function saveBuffer(buffer: ChatBuffer): Promise<void> {
  await storage.setItem(key(buffer.chat.chatId), buffer);
}

/** tabId → chatId currently open in that tab (for "tab closed" triggers). */
export async function getTabChats(): Promise<Record<string, string>> {
  return (await storage.getItem<Record<string, string>>(TABS_KEY)) ?? {};
}

export async function setTabChat(tabId: number, chatId: string | null): Promise<void> {
  const tabs = await getTabChats();
  if (chatId) tabs[String(tabId)] = chatId;
  else delete tabs[String(tabId)];
  await storage.setItem(TABS_KEY, tabs);
}

/**
 * What feedback on the current card needs and the card itself doesn't hold: the names to
 * anonymise (contact/group and senders) and, if opted in, the anonymised analysed conversation.
 * Memory only (chrome.storage.session), replaced by each analysis.
 */
export interface FeedbackContext {
  names: string[];
  conversation: AnonymisedInput | null;
}

const contextKey = (chatId: string) => `session:context:${chatId}` as const;

export async function getFeedbackContext(chatId: string): Promise<FeedbackContext | null> {
  return (await storage.getItem<FeedbackContext>(contextKey(chatId))) ?? null;
}

export async function saveFeedbackContext(chatId: string, context: FeedbackContext): Promise<void> {
  await storage.setItem(contextKey(chatId), context);
}

export async function clearSessionData(): Promise<void> {
  await browser.storage.session.clear();
}
