import { describe, expect, it, vi } from 'vitest';
import { StubAnalyzer } from '@/analysis/stub-analyzer';
import { GeminiNanoAnalyzer } from '@/ai/gemini-nano-analyzer';
import { AiRunner } from '@/ai/runner';
import { mockLanguageModel, validReply } from '@/ai/testing/mock-language-model';
import type { AiStatus } from '@/lib/protocol';
import { AiAnalyzerSource, createAiHost, LocalAiHost, OffscreenAiHost, type AiHost } from './ai-host';

const status = (availability: AiStatus['availability']): AiStatus => ({
  where: 'offscreen',
  availability,
  analyzer: availability === 'available' ? 'gemini-nano' : 'stub',
  model: availability === 'available' ? 'Gemini Nano · Chrome 148' : null,
  reason: 'r',
});
const host = (s: AiStatus | Error): AiHost & { status: ReturnType<typeof vi.fn>; analyze: ReturnType<typeof vi.fn> } => ({
  where: 'offscreen',
  status: vi.fn(async () => {
    if (s instanceof Error) throw s;
    return s;
  }),
  analyze: vi.fn(async () => ({ emoji: '😊', mood: 'happy', oneLiner: 'o', summary: 's', confidence: 'high' as const })),
});

describe('createAiHost', () => {
  it('uses the service worker directly only if it exposes LanguageModel', () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    expect(createAiHost({})).toBeInstanceOf(OffscreenAiHost);
    expect(createAiHost({ LanguageModel: mockLanguageModel().lm })).toBeInstanceOf(LocalAiHost);
  });
});

describe('AiAnalyzerSource', () => {
  it('uses Gemini Nano when available, delegating to the host', async () => {
    const h = host(status('available'));
    const source = new AiAnalyzerSource(h, new StubAnalyzer());
    const analyzer = await source.current();
    expect(analyzer).toMatchObject({ name: 'gemini-nano', model: 'Gemini Nano · Chrome 148' });
    await analyzer.analyze({ contactName: 'A', previousCard: null, sessions: [] });
    expect(h.analyze).toHaveBeenCalledTimes(1);
  });

  it.each(['downloadable', 'downloading', 'unavailable', 'no-api'] as const)('falls back to the stub when %s', async (a) => {
    const source = new AiAnalyzerSource(host(status(a)), new StubAnalyzer());
    expect((await source.current()).name).toBe('stub');
  });

  it('reports a host failure as unavailable (stub keeps working)', async () => {
    const source = new AiAnalyzerSource(host(new Error('no offscreen')), new StubAnalyzer());
    expect(await source.status()).toMatchObject({ availability: 'unavailable', analyzer: 'stub' });
    expect((await source.status()).reason).toContain('no offscreen');
    expect((await source.current()).name).toBe('stub');
  });

  it('caches status for a minute unless refreshed', async () => {
    let now = 0;
    const h = host(status('available'));
    const source = new AiAnalyzerSource(h, new StubAnalyzer(), 60_000, () => now);
    await source.current();
    await source.current();
    expect(h.status).toHaveBeenCalledTimes(1);
    await source.status(true);
    expect(h.status).toHaveBeenCalledTimes(2);
    now = 61_000;
    await source.current();
    expect(h.status).toHaveBeenCalledTimes(3);
  });
});

describe('AiRunner', () => {
  it('reports status with a reason, and analyses', async () => {
    const { lm } = mockLanguageModel({ replies: [validReply()] });
    const runner = new AiRunner('offscreen', new GeminiNanoAnalyzer({ languageModel: lm, idleMs: null, log: () => undefined }));
    expect(await runner.status()).toMatchObject({ where: 'offscreen', availability: 'available', analyzer: 'gemini-nano' });
    expect((await runner.status()).model).toMatch(/^Gemini Nano · /);
  });

  it('explains unavailable, downloadable and missing API', async () => {
    const run = (lm: ReturnType<typeof mockLanguageModel>['lm'] | null) =>
      new AiRunner('offscreen', new GeminiNanoAnalyzer({ languageModel: lm, idleMs: null })).status();
    expect((await run(mockLanguageModel({ availability: 'unavailable' }).lm)).reason).toMatch(/22 GB/);
    expect((await run(mockLanguageModel({ availability: 'downloadable' }).lm)).reason).toMatch(/Download AI model/);
    const missing = await run(null);
    expect(missing).toMatchObject({ availability: 'no-api', analyzer: 'stub' });
    expect(missing.reason).toMatch(/Chrome 138/);
  });
});
