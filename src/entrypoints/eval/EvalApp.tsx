/**
 * Eval page: runs the on-device analyzer on the built-in SYNTHETIC conversations and compares the
 * predicted mood with the expected one. Runs in this page (a window, which has the Prompt API).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { matchOf, summarize, type EvalRow, type Match } from '@/ai/eval';
import { EVAL_CASES, evalInput, type EvalCase } from '@/ai/eval-dataset';
import { GeminiNanoAnalyzer } from '@/ai/gemini-nano-analyzer';
import { GroupAnalyzer } from '@/ai/group-analyzer';
import { availabilityReason, type Availability } from '@/ai/prompt-api';
import type { AnalyzerOutput } from '@/analysis/analyzer';
import { FeedbackReport } from './FeedbackReport';

interface Result {
  output: AnalyzerOutput | null;
  latencyMs: number | null;
  error: string | null;
}

const MARK: Record<Match, string> = { exact: '✅', close: '≈', miss: '❌', error: '⚠️' };

export function EvalApp() {
  const analyzer = useMemo(() => new GeminiNanoAnalyzer({ idleMs: null }), []);
  const groupAnalyzer = useMemo(() => new GroupAnalyzer({ idleMs: null }), []);
  const [availability, setAvailability] = useState<Availability | 'no-api' | null>(null);
  const [results, setResults] = useState<Record<string, Result>>({});
  const [running, setRunning] = useState<string | null>(null);
  const stop = useRef(false);

  useEffect(() => {
    void analyzer.availability().then(setAvailability);
    return () => {
      analyzer.dispose();
      groupAnalyzer.dispose();
    };
  }, [analyzer, groupAnalyzer]);

  const run = async () => {
    stop.current = false;
    setResults({});
    for (const c of EVAL_CASES) {
      if (stop.current) break;
      setRunning(c.id);
      const started = performance.now();
      let result: Result;
      try {
        const output = await (c.group ? groupAnalyzer : analyzer).analyze(evalInput(c));
        result = { output, latencyMs: Math.round(performance.now() - started), error: null };
      } catch (error) {
        result = { output: null, latencyMs: null, error: error instanceof Error ? error.message : String(error) };
      }
      console.log(
        `[Chat Mood eval] ${c.id}: expected ${c.expected}, got ${result.output?.mood ?? 'error'} in ${result.latencyMs ?? '-'} ms` +
          (c.expectOpenLoop ? ` | open loop: ${result.output?.openLoop ?? 'MISSING'}` : ''),
      );
      setResults((r) => ({ ...r, [c.id]: result }));
    }
    setRunning(null);
    setAvailability(await analyzer.availability());
  };

  const rows: EvalRow[] = EVAL_CASES.filter((c) => results[c.id]).map((c) => ({
    id: c.id,
    expected: c.expected,
    predicted: results[c.id]!.output?.mood ?? null,
    latencyMs: results[c.id]!.latencyMs,
  }));
  const summary = summarize(rows);
  const loopCases = EVAL_CASES.filter((c) => c.expectOpenLoop && results[c.id]?.output);
  const loopsFound = loopCases.filter((c) => results[c.id]?.output?.openLoop).length;

  const exportJson = () => {
    const data = {
      model: analyzer.model,
      ranAt: new Date().toISOString(),
      summary,
      cases: EVAL_CASES.map((c) => ({ ...c, result: results[c.id] ?? null })),
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'chat-mood-eval.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };

  const pct = (x: number) => `${Math.round(x * 100)}%`;
  const ready = availability !== null && availability !== 'no-api' && availability !== 'unavailable';

  return (
    <main className="mx-auto max-w-6xl p-6 font-sans text-sm text-gray-900 dark:text-gray-100">
      <h1 className="text-xl font-semibold">Chat Mood · Eval</h1>
      <p className="mt-1 text-gray-600 dark:text-gray-400">
        Runs the on-device analyzers ({analyzer.model}; group chats use the GroupAnalyzer) on {EVAL_CASES.length} built-in synthetic
        conversations. Nothing leaves this
        device.
      </p>
      <p className="mt-2" data-testid="eval-status">
        <span className="font-medium">AI status:</span> {availability ?? 'checking…'}
        {availability && availability !== 'available' && (
          <span className="text-gray-600 dark:text-gray-400"> · {availabilityReason(availability, 'eval page')}</span>
        )}
      </p>

      <div className="mt-3 flex gap-2">
        <button
          type="button"
          className="rounded-md bg-emerald-600 px-3 py-1.5 font-medium text-white disabled:opacity-50"
          disabled={!ready || running !== null}
          onClick={() => void run()}
        >
          {running ? 'Running…' : 'Run eval'}
        </button>
        {running && (
          <button type="button" className="rounded-md border border-gray-300 px-3 py-1.5" onClick={() => (stop.current = true)}>
            Stop
          </button>
        )}
        <button
          type="button"
          className="rounded-md border border-gray-300 px-3 py-1.5 disabled:opacity-50 dark:border-gray-600"
          disabled={!rows.length || running !== null}
          onClick={exportJson}
        >
          Download results (JSON)
        </button>
      </div>

      {rows.length > 0 && (
        <p className="mt-4 text-base" data-testid="eval-summary">
          <span className="font-semibold">Accuracy: {pct(summary.accuracy)}</span> ({summary.exact}/{summary.total} exact) · lenient{' '}
          {pct(summary.lenientAccuracy)} (≈ same family, e.g. stressed vs worried) · errors {summary.errors} · mean latency{' '}
          {summary.meanLatencyMs ?? '-'} ms
          {loopCases.length > 0 && (
            <>
              {' '}
              · open loops found {loopsFound}/{loopCases.length}
            </>
          )}
        </p>
      )}

      <table className="mt-4 w-full border-collapse text-left">
        <thead>
          <tr className="border-b border-gray-300 dark:border-gray-600">
            {['#', 'Case', 'Type', 'Language', 'Expected', 'Predicted', 'Conf.', 'One-liner', 'Follow-up', 'Latency', 'Match'].map((h) => (
              <th key={h} className="px-2 py-1.5 font-semibold">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {EVAL_CASES.map((c: EvalCase, i) => {
            const r = results[c.id];
            const match = r ? matchOf({ expected: c.expected, predicted: r.output?.mood ?? null }) : null;
            return (
              <tr key={c.id} className="border-b border-gray-200 align-top dark:border-gray-700">
                <td className="px-2 py-1.5 text-gray-500">{i + 1}</td>
                <td className="px-2 py-1.5 font-mono text-xs">{c.id}</td>
                <td className="px-2 py-1.5">{c.group ? 'group' : '1:1'}</td>
                <td className="px-2 py-1.5">{c.language}</td>
                <td className="px-2 py-1.5">{c.expected}</td>
                <td className="px-2 py-1.5">
                  {running === c.id ? '…' : r?.output ? `${r.output.emoji} ${r.output.mood}` : r?.error ? 'error' : ''}
                </td>
                <td className="px-2 py-1.5">{r?.output?.confidence ?? ''}</td>
                <td className="px-2 py-1.5">{r?.output?.oneLiner ?? r?.error ?? ''}</td>
                <td className="px-2 py-1.5 text-xs">
                  {r?.output?.openLoop ?? (c.expectOpenLoop && r?.output ? '❌ expected one' : '')}
                  {c.expectOpenLoop && r?.output?.openLoop ? ' ✅' : ''}
                </td>
                <td className="px-2 py-1.5 tabular-nums">{r?.latencyMs != null ? `${r.latencyMs} ms` : ''}</td>
                <td className="px-2 py-1.5 text-base">{match ? MARK[match] : ''}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <FeedbackReport />
    </main>
  );
}
