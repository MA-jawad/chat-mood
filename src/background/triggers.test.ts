import { describe, expect, it } from 'vitest';
import { decideTrigger, nextTimerAt } from './triggers';

const base = { pendingCount: 3, lastAnalysedAt: null, now: 100_000, minIntervalMs: 30_000 };

describe('decideTrigger', () => {
  it('skips when nothing is newer than the last analysis', () => {
    expect(decideTrigger({ ...base, pendingCount: 0 })).toEqual({ action: 'skip', why: 'nothing-new' });
  });

  it('runs when there are new messages and no recent analysis', () => {
    expect(decideTrigger(base)).toEqual({ action: 'run' });
    expect(decideTrigger({ ...base, lastAnalysedAt: 60_000 })).toEqual({ action: 'run' });
  });

  it('defers to the end of the 30 s window', () => {
    expect(decideTrigger({ ...base, lastAnalysedAt: 90_000 })).toEqual({ action: 'defer', at: 120_000 });
  });
});

describe('nextTimerAt', () => {
  it('uses the idle deadline, or an earlier deferred run', () => {
    expect(nextTimerAt(1000, 120_000, null)).toBe(121_000);
    expect(nextTimerAt(1000, 120_000, 50_000)).toBe(50_000);
    expect(nextTimerAt(null, 120_000, 50_000)).toBe(50_000);
    expect(nextTimerAt(null, 120_000, null)).toBeNull();
  });
});
