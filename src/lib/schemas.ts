import { z } from 'zod';

/** Chat sites we support. Extended in Phase 6 (telegram, gmail). */
export const Platform = z.enum(['whatsapp']);
export type Platform = z.infer<typeof Platform>;

export const Sender = z.enum(['me', 'them']);
export type Sender = z.infer<typeof Sender>;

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
  oneLiner: z.string().min(1),
  /** A longer summary, e.g. for a tooltip or expanded view. */
  summary: z.string(),
  /** ID of the newest message this card was built from. */
  lastMessageId: z.string().min(1),
  /** Unix epoch milliseconds. */
  updatedAt: z.number().int().nonnegative(),
});
export type Card = z.infer<typeof Card>;
