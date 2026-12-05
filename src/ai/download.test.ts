import { describe, expect, it } from 'vitest';
import { downloadModel, type DownloadPhase } from './download';
import { mockLanguageModel } from './testing/mock-language-model';

describe('downloadModel', () => {
  it('reports progress, then preparing, then done, and releases the session', async () => {
    const { lm, log } = mockLanguageModel({ availability: 'downloadable', downloadSteps: [0, 0.4, 1] });
    const phases: DownloadPhase[] = [];
    await downloadModel(lm, (p) => phases.push(p));
    expect(phases).toEqual([
      { kind: 'downloading', fraction: 0 },
      { kind: 'downloading', fraction: 0.4 },
      { kind: 'preparing' },
      { kind: 'done' },
    ]);
    expect(log.creates[0]?.expectedOutputs).toEqual([{ type: 'text', languages: ['en'] }]);
    expect(log.destroyed).toBe(1);
  });
});
