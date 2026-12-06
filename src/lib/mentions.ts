/**
 * @mention detection (site-agnostic, no DOM).
 *
 * The adapter reads mentions from the page as { name, lid } (WhatsApp: data-plain-text and the
 * "<id>@lid" template). A mention is mine when its lid is one of my learned lids, or else when
 * its normalised name contains all the words of one of my names (settings "myNames"). When a
 * mention matches by name and carries a lid, that lid is learned so later mentions match by id.
 * Without mention spans, the text after each "@" is checked against my names.
 */
import type { Mention, Message } from './schemas';

export const MAX_MY_LIDS = 5;

/** Invisible formatting characters (bidi isolates, zero-width). */
const INVISIBLE = /[​-‏⁠-⁯﻿]/g;

/** Lower-case words only: symbols, emoji and punctuation become spaces ("@°•○●》M A Jawad" → "m a jawad"). */
export function normalizeMentionName(text: string): string {
  return text
    .normalize('NFKC')
    .replace(INVISIBLE, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim();
}

/** "Jawad, +91 90000 00000" → ["jawad", "91 90000 00000"]. Each entry is matched separately. */
export function parseMyNames(raw: string): string[] {
  return [
    ...new Set(
      raw
        .split(/[,;\n]/)
        .map(normalizeMentionName)
        .filter((n) => n.replace(/ /g, '').length >= 2),
    ),
  ];
}

const isPhone = (entry: string) => /^[\d ]+$/.test(entry) && entry.replace(/ /g, '').length >= 7;

/** A normalised name contains all words of `entry` (phone entries: same digits). */
export function nameMatches(name: string, entry: string): boolean {
  const n = normalizeMentionName(name);
  if (isPhone(entry)) {
    const digits = n.replace(/\D/g, '');
    const want = entry.replace(/\D/g, '');
    return digits.length >= 7 && (digits.endsWith(want) || want.endsWith(digits));
  }
  const words = new Set(n.split(' '));
  return entry.split(' ').every((w) => words.has(w));
}

export interface MyIdentity {
  /** From parseMyNames. */
  names: readonly string[];
  /** Learned WhatsApp lids. */
  lids: readonly string[];
}

export type MentionMatch = 'lid' | 'name' | null;

export function matchMention(m: Mention, me: MyIdentity): MentionMatch {
  if (m.lid && me.lids.includes(m.lid)) return 'lid';
  if (me.names.some((entry) => nameMatches(m.name, entry))) return 'name';
  return null;
}

/** Fallback without mention spans: does the text right after any "@" start with one of my names? */
export function textMentionsAny(text: string, names: readonly string[]): boolean {
  if (!names.length || !text.includes('@')) return false;
  return text
    .split('@')
    .slice(1)
    .some((after) => {
      const seg = normalizeMentionName(after.slice(0, 60));
      return names.some((entry) =>
        isPhone(entry)
          ? seg.replace(/\D/g, '').startsWith(entry.replace(/\D/g, ''))
          : seg === entry || seg.startsWith(`${entry} `),
      );
    });
}

export interface DetectResult {
  /** Messages with `mentionsMe` set and the raw `mentions` removed. */
  messages: Message[];
  /** Lids of name-matched mentions not known yet. */
  learnedLids: string[];
}

/** Flag messages from others that mention me; strip raw mentions so they never leave the content script. */
export function detectMentions(messages: Message[], me: MyIdentity): DetectResult {
  const learned = new Set<string>();
  const out = messages.map((m) => {
    const { mentions, ...rest } = m;
    if (m.sender !== 'them') return rest;
    let mine = false;
    if (mentions?.length) {
      for (const mention of mentions) {
        const match = matchMention(mention, me);
        if (!match) continue;
        mine = true;
        if (match === 'name' && mention.lid && !me.lids.includes(mention.lid)) learned.add(mention.lid);
      }
    } else {
      mine = textMentionsAny(m.text, me.names);
    }
    return mine ? { ...rest, mentionsMe: true } : rest;
  });
  return { messages: out, learnedLids: [...learned] };
}

/** Add newly learned lids, newest last, keeping at most MAX_MY_LIDS. */
export function mergeLids(known: readonly string[], learned: readonly string[]): string[] {
  return [...new Set([...known, ...learned])].slice(-MAX_MY_LIDS);
}
