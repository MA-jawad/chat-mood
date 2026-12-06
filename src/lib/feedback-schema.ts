/**
 * Feedback schemas (Zod). No storage code here: the content script and the protocol import these,
 * and must not pull in Dexie (whose minified code contains a U+FFFF noncharacter Chrome rejects
 * in content scripts). Storage lives in ./feedback.ts.
 */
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

/** Parse an imported feedback file; null if it isn't one. */
export function parseFeedbackExport(raw: unknown): FeedbackExport | null {
  const parsed = FeedbackExport.safeParse(raw);
  return parsed.success ? parsed.data : null;
}
