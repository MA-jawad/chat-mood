/**
 * Pure WhatsApp parsing logic. No DOM access here: the DOM layer (dom.ts) turns the page
 * into plain RawItem objects, and these functions turn RawItems into Message objects.
 */
import { Message, type Mention, type Sender } from '@/lib/schemas';
import { SELF_QUOTE_LABELS } from './selectors';

export type DateOrder = 'dmy' | 'mdy' | 'ymd';

/** WhatsApp's default for the user's locale (India). Used only when the data can't tell us. */
export const DEFAULT_DATE_ORDER: DateOrder = 'dmy';

// ---------------------------------------------------------------------------
// Raw items produced by the DOM layer
// ---------------------------------------------------------------------------

export interface RawRow {
  kind: 'row';
  /** Raw data-id attribute. */
  dataId: string;
  /** Content not rendered (off-screen virtualized row). */
  virtualized: boolean;
  /** Has a message bubble. False for system rows. */
  isMessage: boolean;
  /** data-pre-plain-text value, e.g. "[10:32 pm, 4/12/2026] Asha: ". */
  prePlainText: string | null;
  /** Time shown in the bubble's meta area, e.g. "10:32 pm". */
  metaTime: string | null;
  /** Message body or caption text, excluding quoted messages and link previews. */
  text: string | null;
  hasMedia: boolean;
  /** Bubble tail marker. Only the first bubble of a run has one. */
  tail: 'in' | 'out' | null;
  /** Delivery ticks present: outgoing only. */
  hasStatusIcon: boolean;
  /** Horizontal position of the bubble, or null if unknown (no layout). */
  align: 'left' | 'right' | null;
  /** Author label of a quoted (replied-to) message, e.g. "You". */
  quotedAuthor?: string | null;
  /** @mentions in the message body. */
  mentions?: Mention[];
}

export interface RawDivider {
  kind: 'divider';
  /** e.g. "Today", "Yesterday", "Wednesday", "4/12/2026". */
  text: string;
}

export type RawItem = RawRow | RawDivider;

// ---------------------------------------------------------------------------
// IDs
// ---------------------------------------------------------------------------

export interface ParsedMessageId {
  id: string;
  /** Only known for the legacy "true_/false_" format. */
  fromMe: boolean | null;
  /** Only known for the legacy format, e.g. "919000000000@c.us". */
  chatJid: string | null;
}

/**
 * Current format (verified 2026-12-05): bare hex id like "3EB0C9FA…" — no sender or chat info.
 * Legacy format: "true_919000000000@c.us_3EB0…" (optionally with a trailing participant for groups).
 */
export function parseMessageId(raw: string): ParsedMessageId {
  const id = raw.trim();
  const legacy = id.match(/^(true|false)_([^_]+@[^_]+)_([^_]+)(?:_.*)?$/);
  if (legacy) return { id, fromMe: legacy[1] === 'true', chatJid: legacy[2] ?? null };
  return { id, fromMe: null, chatJid: null };
}

/** Normalize a display name for comparison and hashing. */
export function normalizeName(name: string): string {
  return name.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
}

/** cyrb53: small, fast, non-cryptographic 53-bit string hash. Returns 14 hex chars. */
export function hashString(str: string, seed = 0): string {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0');
}

/**
 * Stable chat id. WhatsApp Web no longer exposes the chat JID in the DOM, so we hash the
 * normalized contact name. Limitation: renaming a contact changes the id, and two chats with
 * the same display name share one.
 */
export function chatIdFor(contactName: string, legacyJid: string | null = null): string {
  if (legacyJid) return `wa:${legacyJid}`;
  return `wa:name:${hashString(normalizeName(contactName))}`;
}

// ---------------------------------------------------------------------------
// Dates and times
// ---------------------------------------------------------------------------

export interface DayParts {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
}

const TIME_RE = /(\d{1,2})[:.](\d{2})(?:[:.]\d{2})?(?:\s*([ap])\.?\s?m\.?)?/i;
const NUMERIC_DATE_RE = /(\d{1,4})[/.\-](\d{1,2})[/.\-](\d{1,4})/;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

/** Parse "10:32 pm", "10:32 PM", "22:32", "10.32 a.m.", "10:32 a. m." into minutes since midnight. */
export function parseTime(text: string): number | null {
  const m = text.match(TIME_RE);
  if (!m) return null;
  let hours = Number(m[1]);
  const minutes = Number(m[2]);
  const meridiem = m[3]?.toLowerCase();
  if (minutes > 59) return null;
  if (meridiem) {
    if (hours < 1 || hours > 12) return null;
    if (hours === 12) hours = 0;
    if (meridiem === 'p') hours += 12;
  } else if (hours > 23) {
    return null;
  }
  return hours * 60 + minutes;
}

function validDay(year: number, month: number, day: number): DayParts | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const d = new Date(year, month - 1, day);
  if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) return null;
  return { year, month, day };
}

function fullYear(y: number): number {
  return y < 100 ? 2000 + y : y;
}

/**
 * Parse a date like "04/12/2026", "4.12.26", "2026-12-04", "December 4, 2026" or "4 December 2026".
 * For ambiguous numeric dates the given order is used; if it gives an impossible date, the other
 * order is tried.
 */
/** The three parts of a numeric date ("04/12/2026" → ["04", "12", "2026"]), plus the matched text. */
function numericDate(text: string): { parts: [string, string, string]; match: string } | null {
  const n = text.match(NUMERIC_DATE_RE);
  if (!n || n[1] === undefined || n[2] === undefined || n[3] === undefined) return null;
  return { parts: [n[1], n[2], n[3]], match: n[0] };
}

export function parseDate(text: string, order: DateOrder): DayParts | null {
  const n = numericDate(text);
  if (n) {
    const [a, b, c] = n.parts;
    if (a.length === 4) return validDay(Number(a), Number(b), Number(c));
    const year = fullYear(Number(c));
    const first = Number(a);
    const second = Number(b);
    const primary = order === 'mdy' ? validDay(year, first, second) : validDay(year, second, first);
    if (primary) return primary;
    return order === 'mdy' ? validDay(year, second, first) : validDay(year, first, second);
  }
  const lower = text.toLowerCase();
  const mo = lower.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/);
  const monthIdx = mo?.[1] ? MONTHS.indexOf(mo[1]) : -1;
  const year = lower.match(/\b(\d{4})\b/);
  const day = lower.replace(/\b\d{4}\b/, '').match(/\b(\d{1,2})(?:st|nd|rd|th)?\b/);
  if (monthIdx >= 0 && year && day) return validDay(Number(year[1]), monthIdx + 1, Number(day[1]));
  return null;
}

/**
 * Work out day/month order from dates in the chat. Returns null when every date is ambiguous
 * (both parts ≤ 12).
 */
export function inferDateOrder(texts: Iterable<string>): DateOrder | null {
  for (const text of texts) {
    const n = numericDate(text);
    if (!n) continue;
    if (n.parts[0].length === 4) return 'ymd';
    const first = Number(n.parts[0]);
    const second = Number(n.parts[1]);
    if (first > 12 && second <= 12) return 'dmy';
    if (second > 12 && first <= 12) return 'mdy';
  }
  return null;
}

/** Local-time epoch ms for a day plus minutes since midnight. */
export function toTimestamp(day: DayParts, minutes: number): number {
  return new Date(day.year, day.month - 1, day.day, Math.floor(minutes / 60), minutes % 60).getTime();
}

function dayOf(ts: number): DayParts {
  const d = new Date(ts);
  return { year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate() };
}

function daysBefore(now: number, days: number): DayParts {
  const d = new Date(now);
  return dayOf(new Date(d.getFullYear(), d.getMonth(), d.getDate() - days).getTime());
}

/**
 * Parse "10:32 pm, 04/12/2026" (WhatsApp's "[time, date]") or "04/12/2026, 10:32 pm" into epoch ms.
 * The date is extracted first so a dotted date ("04.12.2026") is not mistaken for a time.
 */
export function parseDateTime(text: string, order: DateOrder): number | null {
  const numeric = numericDate(text);
  const day = parseDate(text, order);
  if (!day) return null;
  const rest = numeric ? text.replace(numeric.match, ' ') : text;
  const minutes = parseTime(rest);
  if (minutes === null) return null;
  return toTimestamp(day, minutes);
}

export interface PrePlainText {
  /** The bracketed part, e.g. "10:32 pm, 04/12/2026". */
  when: string;
  senderName: string;
  timestamp: number | null;
}

/** Parse data-pre-plain-text: "[10:32 pm, 04/12/2026] Asha Rao: ". */
export function parsePrePlainText(raw: string, order: DateOrder): PrePlainText | null {
  const m = raw.match(/^\s*\[([^\]]+)\]\s*([\s\S]*?)\s*:\s*$/);
  if (!m || m[1] === undefined) return null;
  const when = m[1].trim();
  return { when, senderName: (m[2] ?? '').trim(), timestamp: parseDateTime(when, order) };
}

/** Parse a date divider: "Today", "Yesterday", a weekday name (within the last week), or a date. */
export function parseDividerDate(text: string, now: number, order: DateOrder): DayParts | null {
  const t = text.trim().toLowerCase();
  if (t === 'today') return daysBefore(now, 0);
  if (t === 'yesterday') return daysBefore(now, 1);
  const weekday = WEEKDAYS.indexOf(t);
  if (weekday >= 0) {
    const diff = (new Date(now).getDay() - weekday + 7) % 7 || 7;
    return daysBefore(now, diff);
  }
  return parseDate(text, order);
}

// ---------------------------------------------------------------------------
// Sender
// ---------------------------------------------------------------------------

export interface SenderSignals {
  tail: 'in' | 'out' | null;
  hasStatusIcon: boolean;
  align: 'left' | 'right' | null;
  /** Name from data-pre-plain-text, if any. */
  senderName: string | null;
  /** Name in the chat header. */
  contactName: string | null;
  /** From a legacy-format data-id, if any. */
  legacyFromMe: boolean | null;
}

/**
 * Decide who sent a message, strongest signal first:
 * legacy id prefix → outgoing tail / delivery ticks → incoming tail →
 * sender name equals header name → bubble alignment.
 */
export function resolveSender(s: SenderSignals): Sender | null {
  if (s.legacyFromMe !== null) return s.legacyFromMe ? 'me' : 'them';
  if (s.tail === 'out' || s.hasStatusIcon) return 'me';
  if (s.tail === 'in') return 'them';
  if (s.senderName && s.contactName && normalizeName(s.senderName) === normalizeName(s.contactName)) return 'them';
  if (s.align) return s.align === 'right' ? 'me' : 'them';
  return null;
}

// ---------------------------------------------------------------------------
// Building messages
// ---------------------------------------------------------------------------

export const MEDIA_PLACEHOLDER = '[media]';

export type SkipReason = 'virtualized' | 'system' | 'no-content' | 'no-timestamp' | 'unknown-sender' | 'invalid';

export interface BuildContext {
  chatId: string;
  contactName: string;
  /** Epoch ms used to resolve "Today" / "Yesterday" / weekday dividers. */
  now: number;
  /** Order learned earlier in this session, if any. Data in `items` takes precedence. */
  dateOrder?: DateOrder | null;
}

export interface BuildResult {
  messages: Message[];
  skipped: Record<SkipReason, number>;
  dateOrder: DateOrder;
  /** True if `dateOrder` came from unambiguous dates in the data (worth remembering). */
  dateOrderFromData: boolean;
  /**
   * Distinct names on incoming messages that differ from the header name. In a 1:1 chat every
   * incoming message carries the contact's (header) name, so any such name means a group chat.
   */
  otherSenderCount: number;
}

/** Text for a message: body/caption, "[media]" or "[media] caption", or null if empty. */
export function messageText(text: string | null, hasMedia: boolean): string | null {
  const t = text?.trim() || '';
  if (hasMedia) return t ? `${MEDIA_PLACEHOLDER} ${t}` : MEDIA_PLACEHOLDER;
  return t || null;
}

/** A quoted message's author label is mine ("You"). */
export function isSelfQuote(author: string | null | undefined): boolean {
  return !!author && (SELF_QUOTE_LABELS as readonly string[]).includes(normalizeName(author));
}

/**
 * Turn page items (in DOM order) into Messages. Rows without a data-pre-plain-text timestamp
 * (e.g. media without caption) get their date from the nearest preceding date divider or
 * message, and their time from the bubble's meta area.
 */
export function emptySkipped(): Record<SkipReason, number> {
  return { virtualized: 0, system: 0, 'no-content': 0, 'no-timestamp': 0, 'unknown-sender': 0, invalid: 0 };
}

export function buildMessages(items: RawItem[], ctx: BuildContext): BuildResult {
  const skipped = emptySkipped();

  const dateTexts: string[] = [];
  for (const item of items) {
    if (item.kind === 'divider') dateTexts.push(item.text);
    else if (item.prePlainText) dateTexts.push(item.prePlainText.replace(/\][\s\S]*$/, ''));
  }
  const inferred = inferDateOrder(dateTexts);
  const order = inferred ?? ctx.dateOrder ?? DEFAULT_DATE_ORDER;

  const messages: Message[] = [];
  const otherSenders = new Set<string>();
  const contact = normalizeName(ctx.contactName);
  let currentDay: DayParts | null = null;
  // Name of the sender of the current run of incoming messages. Only some bubbles carry
  // data-pre-plain-text (media without a caption doesn't), so the run's name is carried forward.
  let runSender: string | null = null;

  for (const item of items) {
    if (item.kind === 'divider') {
      currentDay = parseDividerDate(item.text, ctx.now, order) ?? currentDay;
      continue;
    }
    if (item.virtualized) {
      skipped.virtualized++;
      continue;
    }
    if (!item.isMessage) {
      skipped.system++;
      continue;
    }

    const pre = item.prePlainText ? parsePrePlainText(item.prePlainText, order) : null;
    let timestamp: number | null = pre?.timestamp ?? null;
    if (timestamp !== null) {
      currentDay = dayOf(timestamp);
    } else if (item.metaTime && currentDay) {
      const minutes = parseTime(item.metaTime);
      if (minutes !== null) timestamp = toTimestamp(currentDay, minutes);
    }

    const text = messageText(item.text, item.hasMedia);
    if (text === null) {
      skipped['no-content']++;
      continue;
    }
    if (timestamp === null) {
      skipped['no-timestamp']++;
      continue;
    }

    const sender = resolveSender({
      tail: item.tail,
      hasStatusIcon: item.hasStatusIcon,
      align: item.align,
      senderName: pre?.senderName ?? null,
      contactName: ctx.contactName,
      legacyFromMe: parseMessageId(item.dataId).fromMe,
    });
    if (!sender) {
      skipped['unknown-sender']++;
      continue;
    }
    if (sender === 'me') runSender = null;
    else if (pre?.senderName) runSender = pre.senderName;
    else if (item.tail === 'in') runSender = null; // a new run whose sender we can't read
    if (sender === 'them' && pre?.senderName && normalizeName(pre.senderName) !== contact) {
      otherSenders.add(normalizeName(pre.senderName));
    }

    const parsed = Message.safeParse({
      id: parseMessageId(item.dataId).id,
      chatId: ctx.chatId,
      platform: 'whatsapp',
      sender,
      text,
      timestamp,
      senderName: sender === 'them' ? runSender : null,
      quotesMe: isSelfQuote(item.quotedAuthor) || undefined,
      mentions: item.mentions?.length ? item.mentions : undefined,
    });
    if (!parsed.success) {
      skipped.invalid++;
      continue;
    }
    messages.push(parsed.data);
  }

  return {
    messages,
    skipped,
    dateOrder: order,
    dateOrderFromData: inferred !== null,
    otherSenderCount: otherSenders.size,
  };
}
