/** When to analyse a chat. Pure: no storage, no timers. */

export type TriggerReason =
  /** I switched to another chat. */
  | 'left'
  /** The WhatsApp tab was hidden. */
  | 'hidden'
  /** The WhatsApp tab (or page) was closed. */
  | 'closed'
  /** Enough new unanalysed messages arrived. */
  | 'count'
  /** A scheduled timer fired: no new messages for a while, or a deferred trigger. */
  | 'timer';

export type TriggerDecision =
  | { action: 'run' }
  | { action: 'defer'; at: number }
  | { action: 'skip'; why: 'nothing-new' };

export interface TriggerInput {
  pendingCount: number;
  lastAnalysedAt: number | null;
  now: number;
  minIntervalMs: number;
}

/**
 * Any trigger runs an analysis only if there are unanalysed messages, and at most once per
 * `minIntervalMs` per chat; too-early triggers are deferred to the end of that interval.
 */
export function decideTrigger({ pendingCount, lastAnalysedAt, now, minIntervalMs }: TriggerInput): TriggerDecision {
  if (pendingCount <= 0) return { action: 'skip', why: 'nothing-new' };
  if (lastAnalysedAt !== null && now - lastAnalysedAt < minIntervalMs) {
    return { action: 'defer', at: lastAnalysedAt + minIntervalMs };
  }
  return { action: 'run' };
}

/** When the timer for a chat should fire: idle deadline, or an earlier deferred run. */
export function nextTimerAt(lastReceivedAt: number | null, idleMs: number, deferredUntil: number | null): number | null {
  const idleAt = lastReceivedAt === null ? null : lastReceivedAt + idleMs;
  if (idleAt === null) return deferredUntil;
  if (deferredUntil === null) return idleAt;
  return Math.min(idleAt, deferredUntil);
}
