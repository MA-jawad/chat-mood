/**
 * STUB ANALYZER: simple heuristics, no AI. Exists only so the buffer → trigger → card pipeline
 * works end to end before Phase 4. Every card it produces is labelled "[stub]".
 *
 * It counts who talked more, notes when, and picks a mood from a few keyword/emoji lists that
 * cover English plus common Hinglish/Tenglish (romanized Hindi/Telugu) words. It never copies
 * message text into its output.
 */
import { CONFIG } from '@/lib/config';
import { formatDateTime } from '@/lib/format';
import type { Message } from '@/lib/schemas';
import type { Analyzer, AnalyzerInput, AnalyzerOutput } from './analyzer';

interface MoodRule {
  mood: string;
  emoji: string;
  /** Whole-word patterns (lowercase, Latin script). */
  words: RegExp;
  /** Emoji that count as a hit. */
  emojis: string[];
}

// Order = priority on ties.
const RULES: MoodRule[] = [
  {
    mood: 'celebratory',
    emoji: '🎉',
    words: /\b(congrats|congratulations|happy birthday|hbd|badhai|mubarak|shubhakankshalu|well done|party)\b/,
    emojis: ['🎉', '🎂', '🥳', '🎊'],
  },
  {
    mood: 'tense',
    emoji: '😠',
    words: /\b(angry|upset|annoyed|irritat\w*|gussa|naraz|kopam|chiraaku|fight|wtf|stop it|leave me)\b/,
    emojis: ['😡', '😠', '🤬', '😤'],
  },
  {
    mood: 'low',
    emoji: '😢',
    words: /\b(sad|crying|cry|feeling low|depressed|dukh|udaas|baadha|hurt)\b/,
    emojis: ['😢', '😭', '😞', '💔'],
  },
  {
    mood: 'apologetic',
    emoji: '🙇',
    words: /\b(sorry|sry|my bad|maaf|maafi|kshaminchu|kshaminchandi)\b/,
    emojis: ['🙇', '😔'],
  },
  {
    mood: 'affectionate',
    emoji: '❤️',
    words: /\b(love|love you|miss you|miss u|pyaar|pyar|jaan|ishtam|prema|bangaram|cutie)\b/,
    emojis: ['❤️', '😍', '🥰', '😘', '💕'],
  },
  {
    mood: 'grateful',
    emoji: '🙏',
    words: /\b(thanks|thank you|thank u|thx|tq|ty|dhanyavad|dhanyavaad|shukriya|dhanyavadalu)\b/,
    emojis: ['🙏'],
  },
  {
    mood: 'playful',
    emoji: '😂',
    words: /\b(haha\w*|hehe\w*|lol|lmao|rofl|hihi\w*)\b/,
    emojis: ['😂', '🤣', '😆', '😹'],
  },
  {
    mood: 'making plans',
    emoji: '📅',
    words: /\b(meet|tomorrow|tmrw|kal|repu|see you|plan|let'?s|chalo|chaliye|vasta|vastunna|ravali)\b/,
    emojis: ['📅', '📍'],
  },
];

function countHits(rule: MoodRule, text: string): number {
  const lower = text.toLowerCase();
  let hits = 0;
  const re = new RegExp(rule.words.source, 'g');
  hits += lower.match(re)?.length ?? 0;
  for (const e of rule.emojis) hits += lower.split(e).length - 1;
  return hits;
}

export interface MoodPick {
  mood: string;
  emoji: string;
}

/** Pick a mood for a set of messages; falls back to talk balance. */
export function pickMood(messages: readonly Message[]): MoodPick {
  let best: { rule: MoodRule; score: number } | null = null;
  for (const rule of RULES) {
    const score = messages.reduce((s, m) => s + countHits(rule, m.text), 0);
    if (score > 0 && (!best || score > best.score)) best = { rule, score };
  }
  if (best) return { mood: best.rule.mood, emoji: best.rule.emoji };
  const { me, them } = balance(messages);
  if (me + them === 0) return { mood: 'quiet', emoji: '🤫' };
  if (me > them * 2) return { mood: 'one-sided (you)', emoji: '🗣️' };
  if (them > me * 2) return { mood: 'one-sided (them)', emoji: '👂' };
  return { mood: 'neutral', emoji: '💬' };
}

export function balance(messages: readonly Message[]): { me: number; them: number } {
  let me = 0;
  for (const m of messages) if (m.sender === 'me') me++;
  return { me, them: messages.length - me };
}

function balanceText({ me, them }: { me: number; them: number }): string {
  if (me > them) return `you talked more (${me} vs ${them})`;
  if (them > me) return `they talked more (${them} vs ${me})`;
  return `even (${me} each)`;
}

const STUB_HEADER = '[stub heuristics, no AI]';

/** Keep the newest summary lines that fit within `max` characters (header first). */
export function rollSummary(previous: string | null, newLines: string[], max: number): string {
  const old = (previous ?? '')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && l !== STUB_HEADER);
  const lines = [...old, ...newLines];
  while (lines.length > 1 && [STUB_HEADER, ...lines].join('\n').length > max) lines.shift();
  const text = [STUB_HEADER, ...lines].join('\n');
  return text.length > max ? text.slice(0, max) : text;
}

export class StubAnalyzer implements Analyzer {
  readonly name = 'stub';

  async analyze({ previousCard, sessions }: AnalyzerInput): Promise<AnalyzerOutput> {
    const all = sessions.flatMap((s) => s.messages);
    const latest = sessions.at(-1);
    if (!latest || !all.length) {
      return {
        emoji: previousCard?.emoji ?? '🤫',
        mood: previousCard?.mood ?? 'quiet',
        oneLiner: previousCard?.oneLiner ?? '[stub] No messages to analyse',
        summary: previousCard?.summary ?? STUB_HEADER,
      };
    }

    const pick = pickMood(latest.messages);
    const latestBalance = balance(latest.messages);
    const oneLiner = `[stub] ${pick.mood} · ${balanceText(latestBalance)} · last chat ${formatDateTime(latest.endedAt)}`;

    const newLines = sessions.map((s) => {
      const b = balance(s.messages);
      return `${formatDateTime(s.startedAt).slice(0, 10)}: ${s.messages.length} msgs (you ${b.me}, them ${b.them}), ${pickMood(s.messages).mood}`;
    });

    return {
      emoji: pick.emoji,
      mood: pick.mood,
      oneLiner: oneLiner.slice(0, CONFIG.oneLinerMaxChars),
      summary: rollSummary(previousCard?.summary ?? null, newLines, CONFIG.summaryMaxChars),
    };
  }
}
