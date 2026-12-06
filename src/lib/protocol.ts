/** Messages between content scripts / popup and the background service worker. */
import { z } from 'zod';
import { Correction, Rating } from './feedback-schema';
import { ChatInfo, Message, StoredCard } from './schemas';

export const ChatLeftReason = z.enum(['switch', 'closed', 'hidden']);
export type ChatLeftReason = z.infer<typeof ChatLeftReason>;

export const ToBackground = z.discriminatedUnion('type', [
  /** A chat was opened and its loaded messages read (after history backfill, if any). */
  z.object({ type: z.literal('chatOpened'), chat: ChatInfo, messages: z.array(Message), backfilled: z.boolean() }),
  /** Messages first seen after chatOpened. */
  z.object({ type: z.literal('newMessages'), chat: ChatInfo, messages: z.array(Message) }),
  /** I left the chat (switched, closed the tab, or hid it). */
  z.object({ type: z.literal('chatLeft'), chatId: z.string().min(1), reason: ChatLeftReason }),
  /** Card, pending count and backfill flag for a chat (no side effects). */
  z.object({ type: z.literal('getChatStatus'), chatId: z.string().min(1) }),
  /** Popup: delete cards, buffers, timers and debug data. */
  z.object({ type: z.literal('deleteAllData') }),
  /** Badge "Re-analyse": analyse again from the messages read in the open chat. */
  z.object({ type: z.literal('reanalyse'), chat: ChatInfo, messages: z.array(Message) }),
  /** Popup: mark every stub card for re-analysis the next time its chat is open. */
  z.object({ type: z.literal('reanalyseStubCards') }),
  /** Badge 👍/👎 on the current card (👎 carries the correction). */
  z.object({ type: z.literal('submitFeedback'), chatId: z.string().min(1), rating: Rating, correction: Correction.nullable() }),
  /** Popup: where analysis runs and whether the on-device model is ready. */
  z.object({ type: z.literal('getAiStatus'), refresh: z.boolean().default(false) }),
]);
export type ToBackground = z.infer<typeof ToBackground>;

export const ChatStatus = z.object({
  chatId: z.string(),
  card: StoredCard.nullable(),
  /** Messages newer than the card's analysedUpTo, waiting in the buffer. */
  pendingCount: z.number().int().nonnegative(),
  /** History backfill already ran for this chat in this browser session. */
  backfilled: z.boolean(),
  /** An analysis is running right now. */
  analysing: z.boolean().default(false),
  /** Why the last analysis failed (cleared by the next success). */
  error: z.string().nullable().default(null),
});
export type ChatStatus = z.infer<typeof ChatStatus>;

export const AiAvailability = z.enum(['unavailable', 'downloadable', 'downloading', 'available', 'no-api']);
export type AiAvailability = z.infer<typeof AiAvailability>;

export const AiStatus = z.object({
  /** Where the Prompt API would run. */
  where: z.enum(['service-worker', 'offscreen']),
  availability: AiAvailability,
  /** Analyzer used for new cards right now. */
  analyzer: z.enum(['gemini-nano', 'stub']),
  model: z.string().nullable(),
  reason: z.string(),
});
export type AiStatus = z.infer<typeof AiStatus>;

export const ReanalyseStubResult = z.object({ marked: z.number().int(), aiReady: z.boolean() });
export type ReanalyseStubResult = z.infer<typeof ReanalyseStubResult>;

export type ToContent = { type: 'chatStatus'; status: ChatStatus };
