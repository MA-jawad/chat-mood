/**
 * Anonymisation for feedback: names become Me / Person1 / Person2…, the chat or group name
 * becomes "Chat"/"Group", and phone numbers, emails and URLs are masked. Used for everything
 * written to the feedback database and the feedback export.
 */
import type { AnalyzerInput } from '@/analysis/analyzer';

const URL_RE = /\b(?:https?:\/\/|www\.)\S+/gi;
const EMAIL_RE = /\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b/g;
// 7+ digits, optionally with +, spaces, dots, dashes or brackets between them.
const PHONE_RE = /(?:\+|\b)\d(?:[\s().-]*\d){6,}\b/g;

/** Mask URLs, emails and phone numbers. */
export function maskPII(text: string): string {
  return text.replace(URL_RE, '[url]').replace(EMAIL_RE, '[email]').replace(PHONE_RE, '[phone]');
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Replaces known names (whole names first, then their words) with stable labels. */
export class Anonymiser {
  private readonly labels = new Map<string, string>();
  private readonly terms: { term: string; label: string }[] = [];
  private count = 0;

  /** Label for a person, e.g. "Person1"; the same name always gets the same label. */
  person(name: string): string {
    const key = name.trim().toLowerCase();
    let label = this.labels.get(key);
    if (!label) {
      label = `Person${++this.count}`;
      this.labels.set(key, label);
      this.addTerms(name, label);
    }
    return label;
  }

  /** A name to replace with a fixed label (e.g. the group's name → "Group"). */
  alias(name: string, label: string): void {
    this.addTerms(name, label);
  }

  /** Replace every known name and its words (3+ letters), then mask PII. */
  text(text: string): string {
    let out = text;
    for (const { term, label } of [...this.terms].sort((a, b) => b.term.length - a.term.length)) {
      out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(term)}(?![\\p{L}\\p{N}])`, 'giu'), label);
    }
    return maskPII(out);
  }

  private addTerms(name: string, label: string): void {
    const clean = name.replace(/^~\s*/, '').trim();
    if (!clean) return;
    this.terms.push({ term: clean, label });
    for (const word of clean.split(/[^\p{L}\p{N}]+/u)) {
      if (word.length >= 3 && /\p{L}/u.test(word)) this.terms.push({ term: word, label });
    }
  }
}

export interface AnonymisedMessage {
  /** "Me", "Person1", "Person2"… */
  from: string;
  text: string;
  /** Minutes since the first message of the conversation. */
  minute: number;
  mentionsMe?: boolean;
  quotesMe?: boolean;
}

export interface AnonymisedInput {
  isGroup: boolean;
  previousSummary: string | null;
  conversations: AnonymisedMessage[][];
}

/** An anonymiser that knows every name in an analysis input (contact or group, and senders). */
export function anonymiserFor(contactName: string, isGroup: boolean, senderNames: readonly string[] = []): Anonymiser {
  const a = new Anonymiser();
  if (isGroup) a.alias(contactName, 'Group');
  else a.person(contactName);
  for (const n of senderNames) if (n && (isGroup || n.trim().toLowerCase() !== contactName.trim().toLowerCase())) a.person(n);
  return a;
}

/** Sender names in an input (group messages carry them). */
export function senderNamesOf(input: AnalyzerInput): string[] {
  return [...new Set(input.sessions.flatMap((s) => s.messages.map((m) => m.senderName ?? '').filter(Boolean)))];
}

/** The analysed input with names replaced and PII masked. */
export function anonymiseInput(input: AnalyzerInput, a: Anonymiser): AnonymisedInput {
  const isGroup = !!input.isGroup;
  return {
    isGroup,
    previousSummary: input.previousCard?.summary ? a.text(input.previousCard.summary) : null,
    conversations: input.sessions.map((s) =>
      s.messages.map((m) => ({
        from: m.sender === 'me' ? 'Me' : isGroup ? (m.senderName ? a.person(m.senderName) : 'Someone') : a.person(input.contactName),
        text: a.text(m.text),
        minute: Math.round((m.timestamp - s.startedAt) / 60_000),
        ...(m.mentionsMe ? { mentionsMe: true } : {}),
        ...(m.quotesMe ? { quotesMe: true } : {}),
      })),
    ),
  };
}
