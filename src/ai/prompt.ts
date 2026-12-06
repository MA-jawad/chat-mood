/**
 * Prompt for the on-device model: system prompt, synthetic few-shot examples (no real chats),
 * transcript formatting, the JSON schema used as responseConstraint, and output validation.
 */
import { z } from 'zod';
import { CONFIG } from '@/lib/config';
import { formatDateTime } from '@/lib/format';
import type { Message } from '@/lib/schemas';
import type { Session } from '@/lib/sessions';
import { CONFIDENCES, MOODS } from './moods';
import type { LanguageModelMessage } from './prompt-api';

/**
 * Version of the prompts (system prompts, few-shots, transcript format, schemas) for 1:1 and group
 * chats. Stored on every AI card and every feedback record. Bump it whenever any of them changes.
 */
export const PROMPT_VERSION = '4b.1';

export const ONE_LINER_MAX = 90;
export const MESSAGE_MAX_CHARS = 400;

export const SYSTEM_PROMPT = `You summarise a private one-to-one chat for the user, called "Me", so they don't misjudge the tone the next time they message this person.

Focus on the other person's emotional state and the tone at the END of the most recent conversation, then briefly how Me responded.

Rules:
- Messages are often Hindi or Telugu written in English letters (Hinglish, Tenglish), mixed with English. Understand them, but always write in English.
- Use only what the messages say. Never invent facts, names or events. If unsure, use mood "neutral" with confidence "low".
- "[media]" means a photo, video or file was shared. You can't see it: at most note that something was shared.
- mood: exactly one of ${MOODS.join(', ')}. It describes the other person at the end of the latest conversation.
- oneLiner: at most ${ONE_LINER_MAX} characters, written to Me as "you", e.g. "Ravi was stressed about results; you reassured him."
- summary: at most ${CONFIG.summaryMaxChars} characters. Update the previous summary with the new messages: keep what still matters, drop what doesn't. Call Me "you".
- openLoop: only if something is pending to follow up (a result, a plan, a promise), e.g. "exam results on Friday". Otherwise leave it out.
- confidence: low, medium or high.
- Don't quote messages at length.
Reply with JSON only.`;

/** JSON schema for responseConstraint. */
export const RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    mood: { type: 'string', enum: [...MOODS] },
    oneLiner: { type: 'string', maxLength: ONE_LINER_MAX },
    summary: { type: 'string', maxLength: CONFIG.summaryMaxChars },
    openLoop: { type: 'string', maxLength: CONFIG.openLoopMaxChars },
    confidence: { type: 'string', enum: [...CONFIDENCES] },
  },
  required: ['mood', 'oneLiner', 'summary', 'confidence'],
  additionalProperties: false,
} as const;

/** What the model returns, validated. Lengths are clamped afterwards rather than rejected. */
export const ModelOutput = z.object({
  mood: z.enum(MOODS),
  oneLiner: z.string().trim().min(1),
  summary: z.string().trim().min(1),
  openLoop: z
    .string()
    .trim()
    .nullish()
    .transform((s) => (s ? s : null)),
  confidence: z.enum(CONFIDENCES),
});
export type ModelOutput = z.infer<typeof ModelOutput>;

/** Parse the model's reply; null if it isn't valid JSON of the right shape. */
export function parseModelOutput(raw: string): ModelOutput | null {
  const text = raw.trim().replace(/^```(?:json)?\s*|\s*```$/g, '');
  try {
    const parsed = ModelOutput.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function timeOf(ts: number): string {
  return formatDateTime(ts).slice(-5); // "hh:mm", 24-hour
}

export function dateOf(ts: number): string {
  return formatDateTime(ts).slice(0, 10); // "dd/mm/yyyy"
}

/** A message on one line ("
" → " / "), cut at MESSAGE_MAX_CHARS. */
export function oneLine(text: string): string {
  const flat = text.replace(/\s*\n\s*/g, ' / ').trim();
  return flat.length > MESSAGE_MAX_CHARS ? `${flat.slice(0, MESSAGE_MAX_CHARS - 1)}…` : flat;
}

export function formatMessage(m: Message, contactName: string): string {
  return `[${timeOf(m.timestamp)}] ${m.sender === 'me' ? 'Me' : contactName}: ${oneLine(m.text)}`;
}

/** Sessions → transcript, each conversation headed by "--- new conversation, <date> ---". */
export function formatTranscript(sessions: Session[], contactName: string): string {
  return sessions
    .filter((s) => s.messages.length)
    .map((s) => [`--- new conversation, ${dateOf(s.startedAt)} ---`, ...s.messages.map((m) => formatMessage(m, contactName))].join('\n'))
    .join('\n');
}

export interface PromptParts {
  contactName: string;
  previousSummary: string | null;
  sessions: Session[];
  /** Older messages left out to fit the context window. */
  omitted: number;
}

export function buildUserPrompt({ contactName, previousSummary, sessions, omitted }: PromptParts): string {
  return [
    `Contact: ${contactName}`,
    `Previous summary (earlier conversations, context only): ${previousSummary?.trim() || 'none'}`,
    omitted > 0 ? `(${omitted} older message${omitted === 1 ? '' : 's'} left out)` : null,
    'Messages, oldest first:',
    formatTranscript(sessions, contactName),
    '',
    `Describe ${contactName}'s mood and the tone at the end of the most recent conversation. Reply with JSON only.`,
  ]
    .filter((l) => l !== null)
    .join('\n');
}

/** Few-shot examples. Entirely synthetic: invented people and conversations. */
const FEW_SHOTS: { user: string; assistant: object }[] = [
  {
    user: `Contact: Ravi
Previous summary (earlier conversations, context only): none
Messages, oldest first:
--- new conversation, 02/12/2026 ---
[21:10] Ravi: yaar kal results aa rahe hai, bahut tension ho rahi hai
[21:11] Ravi: agar fail ho gaya toh ghar pe kya bolunga
[21:13] Me: arre tension mat le, tune itni mehnat ki hai
[21:14] Me: kal saath mein check karte hai
[21:15] Ravi: hmm ok, thanks bhai

Describe Ravi's mood and the tone at the end of the most recent conversation. Reply with JSON only.`,
    assistant: {
      mood: 'stressed',
      oneLiner: "Ravi was stressed about tomorrow's results; you reassured him.",
      summary:
        "Ravi is anxious about his exam results, due the next day, and worried about his family's reaction. You reassured him and offered to check the results together; he calmed down a little and thanked you.",
      openLoop: 'his exam results the next day',
      confidence: 'high',
    },
  },
  {
    user: `Contact: Sravani
Previous summary (earlier conversations, context only): You and Sravani planned dinner for Saturday.
Messages, oldest first:
--- new conversation, 05/12/2026 ---
[19:02] Sravani: nenu nee kosam 1 hour wait chesa restaurant lo
[19:03] Sravani: kanisam call aina cheyochu kada
[19:20] Me: sorry ra, office meeting lo stuck ayyanu, phone silent lo undi
[19:24] Sravani: prathi sari ide cheptav
[19:25] Sravani: sare le

Describe Sravani's mood and the tone at the end of the most recent conversation. Reply with JSON only.`,
    assistant: {
      mood: 'upset',
      oneLiner: 'Sravani was hurt you missed dinner without calling; it ended cold.',
      summary:
        "You and Sravani had planned dinner on Saturday. She waited an hour and was hurt that you didn't call. You apologised (stuck in a meeting), but she said you always say that and ended with a curt \"fine\".",
      confidence: 'high',
    },
  },
  {
    user: `Contact: Dan
Previous summary (earlier conversations, context only): none
Messages, oldest first:
--- new conversation, 01/12/2026 ---
[10:05] Dan: [media]
[10:06] Dan: ok
[18:40] Me: got it, thanks

Describe Dan's mood and the tone at the end of the most recent conversation. Reply with JSON only.`,
    assistant: {
      mood: 'neutral',
      oneLiner: 'Dan shared something and said "ok"; too little to read his mood.',
      summary: 'Dan shared a photo or file with a short "ok" and you thanked him. Not enough was said to tell how he feels.',
      confidence: 'low',
    },
  },
];

/** What differs between chat kinds: instructions, few-shots, prompt layout and output schema. */
export interface PromptProfile {
  readonly kind: 'direct' | 'group';
  readonly schema: object;
  initialPrompts(): LanguageModelMessage[];
  buildPrompt(parts: PromptParts): string;
}

export function initialPrompts(): LanguageModelMessage[] {
  return [
    { role: 'system', content: SYSTEM_PROMPT },
    ...FEW_SHOTS.flatMap(({ user, assistant }): LanguageModelMessage[] => [
      { role: 'user', content: user },
      { role: 'assistant', content: JSON.stringify(assistant) },
    ]),
  ];
}

/** One-to-one chats. */
export const DIRECT_PROFILE: PromptProfile = {
  kind: 'direct',
  schema: RESPONSE_SCHEMA,
  initialPrompts,
  buildPrompt: buildUserPrompt,
};
