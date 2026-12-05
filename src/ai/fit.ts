import type { Session } from '@/lib/sessions';

export interface Fitted {
  sessions: Session[];
  /** Oldest messages dropped. */
  omitted: number;
  text: string;
  tokens: number;
}

/** Sessions without their `drop` oldest messages (empty sessions removed). */
export function dropOldest(sessions: Session[], drop: number): Session[] {
  let left = drop;
  const out: Session[] = [];
  for (const s of sessions) {
    if (left >= s.messages.length) {
      left -= s.messages.length;
      continue;
    }
    const messages = left > 0 ? s.messages.slice(left) : s.messages;
    left = 0;
    out.push({ ...s, startedAt: messages[0]!.timestamp, messages });
  }
  return out;
}

/**
 * Fit the prompt into `budget` tokens by dropping the OLDEST messages first; the newest message
 * is always kept. Binary search over how many to drop (few measure calls even for 300 messages).
 */
export async function fitToBudget(
  sessions: Session[],
  build: (sessions: Session[], omitted: number) => string,
  measure: (text: string) => Promise<number>,
  budget: number,
): Promise<Fitted> {
  const total = sessions.reduce((n, s) => n + s.messages.length, 0);
  const attempt = async (drop: number) => {
    const kept = dropOldest(sessions, drop);
    const text = build(kept, drop);
    return { sessions: kept, omitted: drop, text, tokens: await measure(text) };
  };

  const all = await attempt(0);
  if (all.tokens <= budget || total <= 1) return all;

  // Find the smallest drop in [1, total-1] that fits; keep at least the newest message.
  let lo = 1;
  let hi = total - 1;
  let best = await attempt(hi);
  if (best.tokens > budget) return best; // even the newest alone doesn't fit: send it anyway (text is capped)
  // Invariant: `best` fits and best.omitted === hi.
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    const r = await attempt(mid);
    if (r.tokens <= budget) {
      best = r;
      hi = mid;
    } else {
      lo = mid + 1;
    }
  }
  return best;
}
