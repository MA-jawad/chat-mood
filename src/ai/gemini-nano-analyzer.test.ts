import { describe, expect, it } from 'vitest';
import type { AnalyzerInput } from '@/analysis/analyzer';
import type { Message } from '@/lib/schemas';
import { splitSessions } from '@/lib/sessions';
import { AnalysisError, GeminiNanoAnalyzer, SAMPLING } from './gemini-nano-analyzer';
import { MOOD_EMOJI } from './moods';
import { RESPONSE_SCHEMA, SYSTEM_PROMPT } from './prompt';
import { mockLanguageModel, validReply } from './testing/mock-language-model';

const T0 = new Date(2026, 11, 4, 21, 0).getTime();
const MIN = 60_000;
const msg = (i: number, text = `message number ${i}`, sender: Message['sender'] = i % 2 ? 'me' : 'them'): Message => ({
  id: `m${i}`,
  chatId: 'wa:ravi',
  platform: 'whatsapp',
  sender,
  text,
  timestamp: T0 + i * MIN,
});
const input = (messages: Message[], previousSummary: string | null = null): AnalyzerInput => ({
  contactName: 'Ravi',
  previousCard: previousSummary
    ? {
        chatId: 'wa:ravi',
        platform: 'whatsapp',
        contactName: 'Ravi',
        emoji: '😐',
        mood: 'neutral',
        oneLiner: 'x',
        summary: previousSummary,
        lastMessageId: 'old',
        updatedAt: T0,
      }
    : null,
  sessions: splitSessions(messages, 3 * 60 * MIN),
});
const make = (opts: Parameters<typeof mockLanguageModel>[0]) => {
  const { lm, log } = mockLanguageModel(opts);
  const logs: string[] = [];
  const analyzer = new GeminiNanoAnalyzer({ languageModel: lm, idleMs: null, log: (m) => logs.push(m) });
  return { analyzer, log, logs };
};

describe('GeminiNanoAnalyzer', () => {
  it('creates one base session (system prompt + few-shots, low temperature) and clones it per analysis', async () => {
    const { analyzer, log } = make({ replies: [validReply(), validReply({ mood: 'happy' })] });
    await analyzer.analyze(input([msg(1), msg(2)]));
    await analyzer.analyze(input([msg(3)]));
    expect(log.creates).toHaveLength(1);
    const created = log.creates[0]!;
    expect(created.temperature).toBe(SAMPLING.temperature);
    expect(created.topK).toBe(SAMPLING.topK);
    expect(created.initialPrompts?.[0]).toEqual({ role: 'system', content: SYSTEM_PROMPT });
    expect(created.initialPrompts?.filter((p) => p.role === 'assistant')).toHaveLength(3);
    expect(created.expectedInputs).toEqual([{ type: 'text', languages: ['en'] }]);
    expect(log.clones).toBe(2);
    expect(log.destroyed).toBe(2); // each clone destroyed; base kept
  });

  it('constrains the reply with the JSON schema and maps the mood to a fixed emoji', async () => {
    const { analyzer, log } = make({ replies: [validReply({ mood: 'worried', confidence: 'low' })] });
    const out = await analyzer.analyze(input([msg(1)]));
    expect(log.prompts[0]?.options?.responseConstraint).toBe(RESPONSE_SCHEMA);
    expect(out).toEqual({
      emoji: MOOD_EMOJI.worried,
      mood: 'worried',
      oneLiner: 'Ravi was stressed about results; you reassured him.',
      summary: 'Ravi is anxious about his results; you reassured him.',
      openLoop: 'results on Friday',
      confidence: 'low',
    });
  });

  it('ignores any emoji the model might add and clamps lengths', async () => {
    const { analyzer } = make({
      replies: [validReply({ emoji: '🔥', oneLiner: 'word '.repeat(40), summary: 'long '.repeat(200), openLoop: '' })],
    });
    // additional "emoji" key → schema-invalid? Zod strips unknown keys; the emoji still comes from the map.
    const out = await analyzer.analyze(input([msg(1)]));
    expect(out.emoji).toBe(MOOD_EMOJI.stressed);
    expect(out.oneLiner.length).toBeLessThanOrEqual(90);
    expect(out.summary.length).toBeLessThanOrEqual(400);
    expect(out.openLoop).toBeNull();
  });

  it('formats the transcript with names, times, session headers and the previous summary', async () => {
    const { analyzer, log } = make({ replies: [validReply()] });
    const later = { ...msg(9, 'kal milte hai', 'them'), timestamp: T0 + 5 * 60 * MIN };
    await analyzer.analyze(input([msg(1, 'results kal aayenge, tension hai', 'them'), msg(2, 'chill kar', 'me'), later], 'Earlier: planning a trip.'));
    const prompt = log.prompts[0]!.input;
    expect(prompt).toContain('Contact: Ravi');
    expect(prompt).toContain('Previous summary (earlier conversations, context only): Earlier: planning a trip.');
    expect(prompt).toContain('--- new conversation, 04/12/2026 ---\n[21:01] Ravi: results kal aayenge, tension hai\n[21:02] Me: chill kar');
    expect(prompt).toContain('--- new conversation, 05/12/2026 ---\n[02:00] Ravi: kal milte hai');
  });

  it('retries once on invalid output, then succeeds', async () => {
    const { analyzer, log, logs } = make({ replies: ['not json', validReply()] });
    const out = await analyzer.analyze(input([msg(1)]));
    expect(out.mood).toBe('stressed');
    expect(log.clones).toBe(2);
    expect(log.destroyed).toBe(2);
    expect(logs.some((l) => l.includes('attempt 1 failed'))).toBe(true);
  });

  it('fails with AnalysisError after two bad outputs (bad mood, then a thrown error)', async () => {
    const { analyzer, log } = make({ replies: [validReply({ mood: 'ecstatic' }), new Error('model crashed')] });
    await expect(analyzer.analyze(input([msg(1)]))).rejects.toBeInstanceOf(AnalysisError);
    expect(log.clones).toBe(2);
  });

  it('rebuilds the base session after an error', async () => {
    const { analyzer, log } = make({ createFailures: 1, replies: [validReply()] });
    const out = await analyzer.analyze(input([msg(1)]));
    expect(out.mood).toBe('stressed');
    expect(log.creates).toHaveLength(2);
  });

  it('drops the oldest messages to fit the context window, never the newest', async () => {
    const many = Array.from({ length: 200 }, (_, i) => msg(i, `this is a fairly long message with some words, number ${i}`));
    // 1500-token window − 1000 base − 512 reserve: hardly anything fits.
    const { analyzer, log, logs } = make({ replies: [validReply()], contextWindow: 3000 });
    await analyzer.analyze(input(many));
    const prompt = log.prompts[0]!.input;
    expect(prompt).toContain('number 199'); // newest kept
    expect(prompt).not.toContain('number 0\n');
    const omitted = Number(/\((\d+) older messages left out\)/.exec(prompt)?.[1]);
    expect(omitted).toBeGreaterThan(0);
    expect(prompt).toContain(`number ${omitted}\n`); // exactly the oldest ones dropped
    expect(prompt).not.toContain(`number ${omitted - 1}\n`);
    expect(log.measures).toBeLessThan(15); // binary search
    expect(logs.at(-1)).toContain(`${omitted} oldest messages left out`);
  });

  it('works with the older inputQuota / measureInputUsage names', async () => {
    const { analyzer } = make({ replies: [validReply()], apiStyle: 'input' });
    expect((await analyzer.analyze(input([msg(1)]))).mood).toBe('stressed');
  });

  it('clamps topK to the browser maximum', async () => {
    const { analyzer, log } = make({
      replies: [validReply()],
      params: { defaultTopK: 1, maxTopK: 2, defaultTemperature: 1, maxTemperature: 2 },
    });
    await analyzer.analyze(input([msg(1)]));
    expect(log.creates[0]).toMatchObject({ topK: 2, temperature: 0.2 });
  });

  it('reports no-api when the Prompt API is missing', async () => {
    const analyzer = new GeminiNanoAnalyzer({ languageModel: null, idleMs: null });
    expect(await analyzer.availability()).toBe('no-api');
    await expect(analyzer.analyze(input([msg(1)]))).rejects.toThrow(/not available/);
  });

  it('logs latency', async () => {
    const { analyzer, logs } = make({ replies: [validReply()] });
    await analyzer.analyze(input([msg(1)]));
    expect(logs.at(-1)).toMatch(/gemini-nano analysed 1 messages in \d+ ms \(attempt 1/);
    expect(logs.join(' ')).not.toContain('Ravi'); // no names in logs
  });

  it('releases the base session after being idle', async () => {
    const { lm, log } = mockLanguageModel({ replies: [validReply()] });
    const analyzer = new GeminiNanoAnalyzer({ languageModel: lm, idleMs: 5, log: () => undefined });
    await analyzer.analyze(input([msg(1)]));
    await new Promise((r) => setTimeout(r, 20));
    expect(log.destroyed).toBe(2); // clone + base
  });
});
