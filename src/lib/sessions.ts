import { CONFIG } from './config';
import type { AnalysedUpTo, Message } from './schemas';

/** A conversation: consecutive messages with no gap longer than the session gap. */
export interface Session {
  startedAt: number;
  endedAt: number;
  messages: Message[];
}

/** Stable sort by timestamp (messages in the same minute keep their DOM/arrival order). */
export function sortMessages(messages: readonly Message[]): Message[] {
  return messages
    .map((m, i) => [m, i] as const)
    .sort((a, b) => a[0].timestamp - b[0].timestamp || a[1] - b[1])
    .map(([m]) => m);
}

/** Split messages into sessions wherever the gap between two messages exceeds `gapMs`. */
export function splitSessions(messages: readonly Message[], gapMs: number = CONFIG.sessionGapMs): Session[] {
  const sessions: Session[] = [];
  let current: Session | null = null;
  for (const m of sortMessages(messages)) {
    if (!current || m.timestamp - current.endedAt > gapMs) {
      current = { startedAt: m.timestamp, endedAt: m.timestamp, messages: [] };
      sessions.push(current);
    }
    current.messages.push(m);
    current.endedAt = m.timestamp;
  }
  return sessions;
}

/** True if `m` is newer than what the card already covers. */
export function isUnanalysed(m: Message, upTo: AnalysedUpTo | null | undefined): boolean {
  if (!upTo) return true;
  if (m.timestamp > upTo.timestamp) return true;
  if (m.timestamp < upTo.timestamp) return false;
  return m.id !== upTo.messageId && !upTo.idsAtTimestamp.includes(m.id);
}

/**
 * Merge incoming messages into a buffer: dedupe by id, keep chronological order,
 * keep only the newest `cap`. Returns the merged list and the messages actually added.
 */
export function mergeMessages(
  existing: readonly Message[],
  incoming: readonly Message[],
  cap: number = CONFIG.bufferCap,
): { messages: Message[]; added: Message[] } {
  const ids = new Set(existing.map((m) => m.id));
  const added: Message[] = [];
  for (const m of incoming) {
    if (ids.has(m.id)) continue;
    ids.add(m.id);
    added.push(m);
  }
  const merged = sortMessages([...existing, ...added]);
  const messages = merged.length > cap ? merged.slice(merged.length - cap) : merged;
  const kept = new Set(messages.map((m) => m.id));
  return { messages, added: added.filter((m) => kept.has(m.id)) };
}

/** Whether history backfill has loaded enough. */
export function backfillGoalReached(
  messages: readonly Message[],
  now: number,
  cfg: { maxSessions: number; maxMessages: number; maxAgeMs: number } = CONFIG.backfill,
  gapMs: number = CONFIG.sessionGapMs,
): boolean {
  if (messages.length >= cfg.maxMessages) return true;
  if (!messages.length) return false;
  const oldest = Math.min(...messages.map((m) => m.timestamp));
  if (oldest <= now - cfg.maxAgeMs) return true;
  // More than N sessions visible means the N most recent ones are complete.
  return splitSessions(messages, gapMs).length > cfg.maxSessions;
}

/** Cut text to `max` characters at a word boundary, adding "…". */
export function clampText(text: string, max: number): string {
  const t = text.trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
}
