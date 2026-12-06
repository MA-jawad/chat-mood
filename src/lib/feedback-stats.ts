/**
 * Stats over feedback records (popup: this tester; eval page: combined across testers).
 *
 * The true mood of a rated card: 👍 → the card's mood; 👎 → the corrected mood the tester picked
 * (which may equal the card's mood when only the one-liner was wrong).
 */
import type { FeedbackRecord } from './feedback-schema';

export interface Bucket {
  key: string;
  ratings: number;
  up: number;
  /** 👍 / ratings */
  upRate: number;
  /** Ratings where the card's mood was right / ratings. */
  moodAccuracy: number;
}

export interface FeedbackStats {
  overall: Bucket;
  /** By the card's (predicted) mood. */
  byMood: Bucket[];
  byLanguage: Bucket[];
  byChatType: Bucket[];
  byPromptVersion: Bucket[];
  byAnalyzer: Bucket[];
  /** confusion[predicted][actual] = count. */
  confusion: Record<string, Record<string, number>>;
  /** Distinct moods seen as predicted or actual, for table axes. */
  moods: string[];
}

export function trueMood(r: FeedbackRecord): string {
  return r.rating === 'up' ? r.card.mood : (r.correction?.mood ?? r.card.mood);
}

export function moodCorrect(r: FeedbackRecord): boolean {
  return trueMood(r) === r.card.mood;
}

function bucket(key: string, rs: FeedbackRecord[]): Bucket {
  const up = rs.filter((r) => r.rating === 'up').length;
  const correct = rs.filter(moodCorrect).length;
  return {
    key,
    ratings: rs.length,
    up,
    upRate: rs.length ? up / rs.length : 0,
    moodAccuracy: rs.length ? correct / rs.length : 0,
  };
}

function groupBy(rs: FeedbackRecord[], keyOf: (r: FeedbackRecord) => string): Bucket[] {
  const groups = new Map<string, FeedbackRecord[]>();
  for (const r of rs) {
    const k = keyOf(r);
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  return [...groups].map(([k, g]) => bucket(k, g)).sort((a, b) => b.ratings - a.ratings || a.key.localeCompare(b.key));
}

export function feedbackStats(records: FeedbackRecord[]): FeedbackStats {
  const confusion: Record<string, Record<string, number>> = {};
  const moods = new Set<string>();
  for (const r of records) {
    const p = r.card.mood;
    const t = trueMood(r);
    moods.add(p);
    moods.add(t);
    confusion[p] ??= {};
    confusion[p][t] = (confusion[p][t] ?? 0) + 1;
  }
  return {
    overall: bucket('all', records),
    byMood: groupBy(records, (r) => r.card.mood),
    byLanguage: groupBy(records, (r) => r.language),
    byChatType: groupBy(records, (r) => r.chatType),
    byPromptVersion: groupBy(records, (r) => r.promptVersion ?? 'none (stub)'),
    byAnalyzer: groupBy(records, (r) => r.analyzer),
    confusion,
    moods: [...moods].sort(),
  };
}

export const pct = (x: number) => `${Math.round(x * 100)}%`;
