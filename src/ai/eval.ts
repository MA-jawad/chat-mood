import { MOOD_FAMILY, MOODS, type Mood } from './moods';

export interface EvalRow {
  id: string;
  expected: Mood;
  /** null if the analysis failed. */
  predicted: string | null;
  latencyMs: number | null;
}

export type Match = 'exact' | 'close' | 'miss' | 'error';

const isMood = (m: string | null): m is Mood => !!m && (MOODS as readonly string[]).includes(m);

/** exact = same mood; close = same family (e.g. stressed vs worried); miss; error = no answer. */
export function matchOf(row: Pick<EvalRow, 'expected' | 'predicted'>): Match {
  if (row.predicted === null) return 'error';
  if (row.predicted === row.expected) return 'exact';
  return isMood(row.predicted) && MOOD_FAMILY[row.predicted] === MOOD_FAMILY[row.expected] ? 'close' : 'miss';
}

export interface EvalSummary {
  total: number;
  exact: number;
  close: number;
  errors: number;
  /** exact / total */
  accuracy: number;
  /** (exact + close) / total */
  lenientAccuracy: number;
  meanLatencyMs: number | null;
}

export function summarize(rows: EvalRow[]): EvalSummary {
  const total = rows.length;
  const count = (m: Match) => rows.filter((r) => matchOf(r) === m).length;
  const exact = count('exact');
  const close = count('close');
  const latencies = rows.map((r) => r.latencyMs).filter((l): l is number => l !== null);
  return {
    total,
    exact,
    close,
    errors: count('error'),
    accuracy: total ? exact / total : 0,
    lenientAccuracy: total ? (exact + close) / total : 0,
    meanLatencyMs: latencies.length ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length) : null,
  };
}
