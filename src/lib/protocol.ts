/** Messages between content scripts / popup and the background service worker. */
import { z } from 'zod';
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
]);
export type ToBackground = z.infer<typeof ToBackground>;

export const ChatStatus = z.object({
  chatId: z.string(),
  card: StoredCard.nullable(),
  /** Messages newer than the card's analysedUpTo, waiting in the buffer. */
  pendingCount: z.number().int().nonnegative(),
  /** History backfill already ran for this chat in this browser session. */
  backfilled: z.boolean(),
});
export type ChatStatus = z.infer<typeof ChatStatus>;

export type ToContent = { type: 'chatStatus'; status: ChatStatus };
