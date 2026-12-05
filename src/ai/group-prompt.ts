/**
 * Prompt for GROUP chats: its own system prompt, JSON schema and synthetic few-shots (invented
 * groups and people). Messages carry the sender's name, and markers for messages that @mention
 * me or quote my messages.
 */
import { CONFIG } from '@/lib/config';
import type { Message } from '@/lib/schemas';
import type { Session } from '@/lib/sessions';
import { CONFIDENCES, MOODS } from './moods';
import { dateOf, oneLine, ONE_LINER_MAX, timeOf, type PromptParts, type PromptProfile } from './prompt';
import type { LanguageModelMessage } from './prompt-api';

export const MENTION_MARK = '[mentions you]';
export const QUOTE_MARK = '[replying to you]';

export const GROUP_SYSTEM_PROMPT = `You summarise a WhatsApp GROUP chat for the user, called "Me", so they can catch up at a glance.

Focus on the overall vibe of the group at the END of the most recent conversation, what the group is talking about, and anything that needs Me.

Each line is "[time] Name: text". ${MENTION_MARK} means the message @mentions Me. ${QUOTE_MARK} means it replies to one of Me's messages. Treat both, and direct questions to Me, as needing Me.

Rules:
- Messages are often Hindi or Telugu written in English letters (Hinglish, Tenglish), mixed with English. Understand them, but always write in English.
- Use only what the messages say. Never invent facts, names or events. If unsure, use mood "neutral" with confidence "low".
- "[media]" means a photo, video or file was shared. You can't see it.
- mood: exactly one of ${MOODS.join(', ')}. It is the overall vibe of the group at the end of the latest conversation.
- oneLiner: at most ${ONE_LINER_MAX} characters, written to Me as "you": what the group is talking about, plus anything that needs you, e.g. "Trip planning for Goa; Priya asked you to book the tickets."
- summary: at most ${CONFIG.summaryMaxChars} characters. The main topics, and anyone who seems upset or stressed. Update the previous summary with the new messages. Call Me "you".
- openLoop: only if something is waiting for Me: a question to Me, an @mention of Me, or a reply Me owes. Say who and what, e.g. "Priya asked if you can book the tickets". Otherwise leave it out.
- confidence: low, medium or high.
- Don't quote messages at length.
Reply with JSON only.`;

/** JSON schema for responseConstraint (group chats). */
export const GROUP_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    mood: { type: 'string', enum: [...MOODS], description: 'Overall vibe of the group at the end of the latest conversation' },
    oneLiner: { type: 'string', maxLength: ONE_LINER_MAX, description: 'What the group is talking about + anything that needs me' },
    summary: { type: 'string', maxLength: CONFIG.summaryMaxChars, description: 'Main topics + anyone upset or stressed' },
    openLoop: {
      type: 'string',
      maxLength: CONFIG.openLoopMaxChars,
      description: 'Questions or @mentions directed at me, or things waiting for my reply',
    },
    confidence: { type: 'string', enum: [...CONFIDENCES] },
  },
  required: ['mood', 'oneLiner', 'summary', 'confidence'],
  additionalProperties: false,
} as const;

const ASK = 'Describe the group vibe at the end of the most recent conversation, what it is about, and anything that needs Me. Reply with JSON only.';

const PHONE_LIKE = /^\+?[\d\s()-]{7,}$/;

/**
 * Display names for senders. Unsaved contacts appear as phone numbers: those become
 * "Unsaved contact 1", "Unsaved contact 2"… so numbers never reach the model (or a card).
 */
export function senderLabels(sessions: Session[]): (m: Message) => string {
  const numbers = new Map<string, string>();
  for (const s of sessions) {
    for (const m of s.messages) {
      const name = m.senderName?.replace(/^~\s*/, '').trim();
      if (name && PHONE_LIKE.test(name) && !numbers.has(name)) numbers.set(name, `Unsaved contact ${numbers.size + 1}`);
    }
  }
  return (m) => {
    if (m.sender === 'me') return 'Me';
    const name = m.senderName?.replace(/^~\s*/, '').trim();
    if (!name) return 'Someone';
    return numbers.get(name) ?? name;
  };
}

export function formatGroupMessage(m: Message, label: string): string {
  const marks = [m.mentionsMe ? MENTION_MARK : null, m.quotesMe ? QUOTE_MARK : null].filter(Boolean).join(' ');
  return `[${timeOf(m.timestamp)}] ${label}:${marks ? ` ${marks}` : ''} ${oneLine(m.text)}`;
}

export function formatGroupTranscript(sessions: Session[]): string {
  const label = senderLabels(sessions);
  return sessions
    .filter((s) => s.messages.length)
    .map((s) =>
      [`--- new conversation, ${dateOf(s.startedAt)} ---`, ...s.messages.map((m) => formatGroupMessage(m, label(m)))].join('\n'),
    )
    .join('\n');
}

export function buildGroupPrompt({ contactName, previousSummary, sessions, omitted }: PromptParts): string {
  return [
    `Group: ${contactName}`,
    `Previous summary (earlier conversations, context only): ${previousSummary?.trim() || 'none'}`,
    omitted > 0 ? `(${omitted} older message${omitted === 1 ? '' : 's'} left out)` : null,
    'Messages, oldest first:',
    formatGroupTranscript(sessions),
    '',
    ASK,
  ]
    .filter((l) => l !== null)
    .join('\n');
}

/** Few-shot examples. Entirely synthetic: invented groups, people and conversations. */
const GROUP_FEW_SHOTS: { user: string; assistant: object }[] = [
  {
    user: `Group: Goa Trip 2027
Previous summary (earlier conversations, context only): none
Messages, oldest first:
--- new conversation, 03/12/2026 ---
[20:01] Priya: guys tickets ka price badh raha hai, aaj book karna padega
[20:03] Arjun: haan yaar, main ready hoon
[20:04] Neha: mera bhi ok, bas dates confirm karo
[20:06] Priya: ${MENTION_MARK} tu book kar dega kya? tere paas card hai na
[20:07] Arjun: 😂 mast trip hone wali hai

${ASK}`,
    assistant: {
      mood: 'excited',
      oneLiner: 'Goa trip planning, prices rising; Priya asked you to book the tickets.',
      summary:
        'The group is excited about the Goa trip and wants to book tickets today because prices are rising. Arjun and Neha are in; Neha wants the dates confirmed. Priya @mentioned you to book the tickets with your card.',
      openLoop: 'Priya asked if you can book the tickets today',
      confidence: 'high',
    },
  },
  {
    user: `Group: Flat 4B
Previous summary (earlier conversations, context only): none
Messages, oldest first:
--- new conversation, 04/12/2026 ---
[08:30] Kiran: who left the geyser on all night again
[08:32] Unsaved contact 1: not me
[08:35] Kiran: this is the third time, the bill is going to be huge
[08:40] Me: sorry, might have been me, will check
[08:41] Kiran: ${QUOTE_MARK} please do, I'm tired of reminding everyone

${ASK}`,
    assistant: {
      mood: 'tense',
      oneLiner: 'Kiran is annoyed about the geyser left on; he wants you to check.',
      summary:
        'Kiran is frustrated that the geyser was left on overnight for the third time and worried about the bill. You said it might have been you; he replied to you asking you to check, sounding tired of reminding people.',
      openLoop: 'Kiran is waiting for you to check the geyser',
      confidence: 'high',
    },
  },
];

function groupInitialPrompts(): LanguageModelMessage[] {
  return [
    { role: 'system', content: GROUP_SYSTEM_PROMPT },
    ...GROUP_FEW_SHOTS.flatMap(({ user, assistant }): LanguageModelMessage[] => [
      { role: 'user', content: user },
      { role: 'assistant', content: JSON.stringify(assistant) },
    ]),
  ];
}

export const GROUP_PROFILE: PromptProfile = {
  kind: 'group',
  schema: GROUP_RESPONSE_SCHEMA,
  initialPrompts: groupInitialPrompts,
  buildPrompt: buildGroupPrompt,
};
