import { z } from 'zod';
import { CONFIG } from './config';

/** Chat sites we support. Extended in Phase 6 (telegram, gmail). */
export const Platform = z.enum(['whatsapp']);
export type Platform = z.infer<typeof Platform>;

export const Sender = z.enum(['me', 'them']);
export type Sender = z.infer<typeof Sender>;

/** An @mention inside a message: the mentioned person's display name and WhatsApp id ("lid"), if shown. */
export const Mention = z.object({ name: z.string(), lid: z.string().nullable() });
export type Mention = z.infer<typeof Mention>;

/**
 * A single chat message read from the page.
 * Lives in memory only: never persisted to disk outside debug mode.
 */
export const Message = z.object({
  id: z.string().min(1),
  chatId: z.string().min(1),
  platform: Platform,
  sender: Sender,
  text: z.string(),
  /** Unix epoch milliseconds. */
  timestamp: z.number().int().nonnegative(),
  /** Display name of the sender of an incoming message (from data-pre-plain-text). Needed in groups. */
  senderName: z.string().nullable().optional(),
  /** @mentions read from the page. Content script only: removed before messages reach the background. */
  mentions: z.array(Mention).optional(),
  /** The message @mentions me (my learned lid, or one of my names from settings). */
  mentionsMe: z.boolean().optional(),
  /** The message quotes (replies to) one of my messages. */
  quotesMe: z.boolean().optional(),
});
export type Message = z.infer<typeof Message>;

/** The mood summary for one chat. This is what gets stored in chrome.storage.local. */
export const Card = z.object({
  chatId: z.string().min(1),
  platform: Platform,
  contactName: z.string(),
  emoji: z.string().min(1),
  /** Short mood label, e.g. "warm", "tense", "neutral". */
  mood: z.string().min(1),
  /** The one-line summary shown on the badge. */
  oneLiner: z.string().min(1).max(CONFIG.oneLinerMaxChars),
  /** Rolling summary: shown expanded, and passed to the next analysis as memory. */
  summary: z.string().max(CONFIG.summaryMaxChars),
  /** A pending thing worth following up, e.g. "exam results on Friday" (AI cards only). */
  openLoop: z.string().max(CONFIG.openLoopMaxChars).nullable().optional(),
  /** How sure the analyzer is (AI cards only). Low → the badge shows a subtle "?". */
  confidence: z.enum(['low', 'medium', 'high']).nullable().optional(),
  /** My feedback on this card (cleared when the card is re-made). */
  rating: z.enum(['up', 'down']).nullable().optional(),
  /** ID of the newest message this card was built from. */
  lastMessageId: z.string().min(1),
  /** Unix epoch milliseconds. */
  updatedAt: z.number().int().nonnegative(),
});
export type Card = z.infer<typeof Card>;

/** The newest message an analysis covered. */
export const AnalysedUpTo = z.object({
  messageId: z.string().min(1),
  timestamp: z.number().int().nonnegative(),
  /**
   * Ids of analysed messages sharing `timestamp`. WhatsApp timestamps have minute precision,
   * so this tells a later message in the same minute apart from one already analysed.
   */
  idsAtTimestamp: z.array(z.string()).default([]),
});
export type AnalysedUpTo = z.infer<typeof AnalysedUpTo>;

/** One entry per chat in chrome.storage.local (key "card:<chatId>"). Contains no raw messages. */
export const StoredCard = z.object({
  card: Card,
  analysedUpTo: AnalysedUpTo,
  /** Which analyzer produced the card, e.g. "stub" or "gemini-nano". */
  analyzer: z.string(),
  /** Model behind the analyzer, e.g. "Gemini Nano · Chrome 148" (null for the stub). */
  model: z.string().nullable().optional(),
  /** Prompt version that produced the card (AI cards; null for the stub). */
  promptVersion: z.string().nullable().optional(),
  /** One-to-one or group chat. */
  chatType: z.enum(['1:1', 'group']).optional(),
  /** Rough language of the analysed messages (English / Hinglish / Tenglish / mixed). */
  language: z.enum(['English', 'Hinglish', 'Tenglish', 'mixed']).optional(),
  /** Set by "Re-analyse all stub cards": re-analyse the next time this chat is open. */
  needsReanalysis: z.boolean().optional(),
});
export type StoredCard = z.infer<typeof StoredCard>;

/** The open chat as reported by a site adapter. */
export const ChatInfo = z.object({
  chatId: z.string().min(1),
  platform: Platform,
  contactName: z.string(),
  isGroup: z.boolean(),
});
export type ChatInfo = z.infer<typeof ChatInfo>;
