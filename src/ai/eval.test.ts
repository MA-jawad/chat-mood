import { describe, expect, it } from 'vitest';
import { matchOf, summarize } from './eval';
import { EVAL_CASES, evalInput } from './eval-dataset';
import { MOODS } from './moods';

describe('eval dataset', () => {
  it('has ~15 synthetic cases across moods and languages, all with valid expected moods', () => {
    expect(EVAL_CASES.length).toBeGreaterThanOrEqual(15);
    expect(new Set(EVAL_CASES.map((c) => c.id)).size).toBe(EVAL_CASES.length);
    for (const c of EVAL_CASES) expect(MOODS).toContain(c.expected);
    for (const mood of ['happy', 'sad', 'angry', 'stressed', 'affectionate', 'neutral']) {
      expect(EVAL_CASES.some((c) => c.expected === mood)).toBe(true);
    }
    for (const lang of ['English', 'Hinglish', 'Tenglish']) {
      expect(EVAL_CASES.filter((c) => c.language === lang).length).toBeGreaterThanOrEqual(4);
    }
  });

  it('builds analyzer input with one session per case', () => {
    const input = evalInput(EVAL_CASES[0]!);
    expect(input.sessions).toHaveLength(1);
    expect(input.sessions[0]?.messages[0]?.sender).toBe('them');
  });
});

describe('scoring', () => {
  it('classifies exact, close, miss and error', () => {
    expect(matchOf({ expected: 'sad', predicted: 'sad' })).toBe('exact');
    expect(matchOf({ expected: 'stressed', predicted: 'worried' })).toBe('close');
    expect(matchOf({ expected: 'angry', predicted: 'happy' })).toBe('miss');
    expect(matchOf({ expected: 'angry', predicted: null })).toBe('error');
  });

  it('summarizes accuracy and latency', () => {
    expect(
      summarize([
        { id: 'a', expected: 'sad', predicted: 'sad', latencyMs: 1000 },
        { id: 'b', expected: 'stressed', predicted: 'worried', latencyMs: 3000 },
        { id: 'c', expected: 'angry', predicted: 'happy', latencyMs: null },
        { id: 'd', expected: 'happy', predicted: null, latencyMs: null },
      ]),
    ).toEqual({ total: 4, exact: 1, close: 1, errors: 1, accuracy: 0.25, lenientAccuracy: 0.5, meanLatencyMs: 2000 });
  });
});
