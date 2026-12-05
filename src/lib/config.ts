/** Tunables for buffering, triggers, analysis and history backfill. */
export const CONFIG = {
  /** A gap longer than this between two messages starts a new conversation (session). */
  sessionGapMs: 3 * 60 * 60 * 1000,
  /** Max unanalysed messages kept per chat in the session buffer (newest win). */
  bufferCap: 300,
  /** Analyse when this many unanalysed messages are buffered. */
  countTrigger: 15,
  /** Analyse when no new message arrived for this long. */
  idleMs: 2 * 60 * 1000,
  /** At most one analysis per chat per this interval. */
  minIntervalMs: 30 * 1000,
  /** Card text limits. The summary is the rolling memory passed to the next analysis. */
  summaryMaxChars: 400,
  oneLinerMaxChars: 140,
  openLoopMaxChars: 120,
  /** Limits for group chats (busy groups produce many messages). History backfill is skipped for groups. */
  group: {
    /** Analyse at most this many of the newest messages. */
    maxMessages: 80,
    /** At most one analysis per group per this interval. */
    minIntervalMs: 5 * 60 * 1000,
  },
  backfill: {
    /** Stop once this many most-recent sessions are fully loaded. */
    maxSessions: 2,
    maxMessages: 80,
    maxAgeMs: 7 * 24 * 60 * 60 * 1000,
    /** Hard stop for the whole backfill. */
    timeoutMs: 45 * 1000,
    /** Wait after each scroll step so rows render and get read. */
    stepWaitMs: 450,
    /** At the top of the loaded history, wait this long for older messages to load. */
    loadWaitMs: 3000,
  },
};

export type Config = typeof CONFIG;
