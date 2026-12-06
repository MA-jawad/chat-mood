/**
 * Card feedback (👍/👎) for real-world evaluation, in IndexedDB on this device.
 *
 * Every record is anonymised BEFORE it is stored: the card's text has names replaced
 * (Me / Person1… / Group) and phone numbers, emails and URLs masked; no chat id or contact name
 * is kept. The analysed conversation is included only while "Save anonymised conversation with
 * feedback" is on, and is anonymised the same way. The export is exactly what is stored.
 */
import Dexie, { type Table } from 'dexie';
import { z } from 'zod';
import { CONFIDENCES, MOODS } from '@/ai/moods';
import { LANGUAGE_TAGS, type LanguageTag } from './language';

export const Rating = z.enum(['up', 'down']);
export type Rating = z.infer<typeof Rating>;

export const ChatType = z.enum(['1:1', 'group']);
export type ChatType = z.infer<typeof ChatType>;

/** 👎 details: the correct mood (always chosen), and optionally a better one-liner. */
export const Correction = z.object({
  mood: z.enum(MOODS),
  oneLinerWrong: z.boolean(),
  oneLiner: z.string().trim().max(140).nullable().optional(),
});
export type Correction = z.infer<typeof Correction>;

const AnonymisedMessage = z.object({
  from: z.string(),
  text: z.string(),
  minute: z.number(),
  mentionsMe: z.boolean().optional(),
  quotesMe: z.boolean().optional(),
});

export const FeedbackRecord = z.object({
  id: z.number().int().optional(),
  /** Epoch ms when the rating was given. */
  at: z.number().int().nonnegative(),
  rating: Rating,
  correction: Correction.nullable(),
  chatType: ChatType,
  language: z.enum(LANGUAGE_TAGS as [LanguageTag, ...LanguageTag[]]),
  analyzer: z.string(),
  model: z.string().nullable(),
  promptVersion: z.string().nullable(),
  /** The rated card, anonymised. */
  card: z.object({
    mood: z.string(),
    emoji: z.string(),
    oneLiner: z.string(),
    summary: z.string(),
    openLoop: z.string().nullable(),
    confidence: z.enum(CONFIDENCES).nullable(),
    /** When the card was made (epoch ms). */
    madeAt: z.number().int().nonnegative(),
  }),
  /** Anonymised analysed input; only when the tester opted in. */
  conversation: z
    .object({ isGroup: z.boolean(), previousSummary: z.string().nullable(), conversations: z.array(z.array(AnonymisedMessage)) })
    .nullable(),
});
export type FeedbackRecord = z.infer<typeof FeedbackRecord>;

export const FEEDBACK_FORMAT = 'chat-mood-feedback/1';

export const FeedbackExport = z.object({
  format: z.literal(FEEDBACK_FORMAT),
  exportedAt: z.string(),
  /** Random id per install, so combined stats can count testers. Not linked to any account. */
  testerId: z.string(),
  extensionVersion: z.string(),
  records: z.array(FeedbackRecord),
});
export type FeedbackExport = z.infer<typeof FeedbackExport>;

interface Meta {
  key: string;
  value: string;
}

class FeedbackDb extends Dexie {
  records!: Table<FeedbackRecord, number>;
  meta!: Table<Meta, string>;

  constructor() {
    super('chat-mood-feedback');
    this.version(1).stores({ records: '++id, at', meta: 'key' });
  }
}

let db: FeedbackDb | null = null;
function getDb(): FeedbackDb {
  db ??= new FeedbackDb();
  return db;
}

export async function saveFeedback(record: FeedbackRecord): Promise<number> {
  return getDb().records.add(FeedbackRecord.parse(record));
}

export async function listFeedback(): Promise<FeedbackRecord[]> {
  return getDb().records.orderBy('at').toArray();
}

export async function clearFeedback(): Promise<void> {
  const d = getDb();
  await Promise.all([d.records.clear(), d.meta.clear()]);
}

async function testerId(): Promise<string> {
  const d = getDb();
  const existing = await d.meta.get('testerId');
  if (existing) return existing.value;
  const value = crypto.randomUUID();
  await d.meta.put({ key: 'testerId', value });
  return value;
}

export async function buildFeedbackExport(extensionVersion: string, now = Date.now()): Promise<FeedbackExport> {
  return {
    format: FEEDBACK_FORMAT,
    exportedAt: new Date(now).toISOString(),
    testerId: await testerId(),
    extensionVersion,
    records: await listFeedback(),
  };
}

export function feedbackFileName(now = Date.now()): string {
  const d = new Date(now);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `chat-mood-feedback-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}.json`;
}

/** Parse an imported feedback file; null if it isn't one. */
export function parseFeedbackExport(raw: unknown): FeedbackExport | null {
  const parsed = FeedbackExport.safeParse(raw);
  return parsed.success ? parsed.data : null;
}
