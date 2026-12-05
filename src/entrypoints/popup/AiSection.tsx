import { useCallback, useEffect, useState } from 'react';
import { downloadModel, type DownloadPhase } from '@/ai/download';
import { getLanguageModel, LANGUAGE_OPTIONS, type Availability } from '@/ai/prompt-api';
import { AiStatus, ReanalyseStubResult, type ToBackground } from '@/lib/protocol';
import type { StoredCard } from '@/lib/schemas';

const LABEL: Record<AiStatus['availability'], string> = {
  available: 'Ready',
  downloadable: 'Not downloaded',
  downloading: 'Downloading',
  unavailable: 'Unavailable',
  'no-api': 'Not supported',
};

const DOT: Record<AiStatus['availability'], string> = {
  available: 'bg-emerald-500',
  downloadable: 'bg-amber-400',
  downloading: 'bg-amber-400',
  unavailable: 'bg-red-500',
  'no-api': 'bg-red-500',
};

const button =
  'w-full rounded-md border border-gray-300 px-3 py-1.5 text-xs font-medium text-gray-800 hover:bg-gray-50 disabled:opacity-50 dark:border-gray-600 dark:text-gray-100 dark:hover:bg-gray-800';

function send(msg: ToBackground): Promise<unknown> {
  return browser.runtime.sendMessage(msg);
}

export function AiSection({ cards }: { cards: StoredCard[] }) {
  const [status, setStatus] = useState<AiStatus | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [local, setLocal] = useState<Availability | null>(null);
  const [phase, setPhase] = useState<DownloadPhase | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const parsed = AiStatus.safeParse(await send({ type: 'getAiStatus', refresh: true }));
      setStatus(parsed.success ? parsed.data : null);
      setStatusError(parsed.success ? null : 'The background returned an unexpected status.');
    } catch (error) {
      setStatusError(`Could not reach the background: ${String(error)}`);
    }
    // The popup is a window, so it can use the Prompt API itself: needed to start the download on a click.
    const lm = getLanguageModel();
    setLocal(lm ? await lm.availability({ ...LANGUAGE_OPTIONS }) : null);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const download = () => {
    const lm = getLanguageModel();
    if (!lm) return;
    setDownloadError(null);
    setPhase({ kind: 'downloading', fraction: 0 });
    // Called synchronously from the click: create() needs user activation while the model is downloadable.
    downloadModel(lm, setPhase)
      .then(refresh)
      .catch((error: unknown) => {
        setPhase(null);
        setDownloadError(error instanceof Error ? error.message : String(error));
      });
  };

  const reanalyseStubs = async () => {
    const parsed = ReanalyseStubResult.safeParse(await send({ type: 'reanalyseStubCards' }));
    if (!parsed.success) return setNote('Something went wrong.');
    const { marked, aiReady } = parsed.data;
    setNote(
      !aiReady
        ? 'The on-device AI is not ready, so stub cards stay as they are.'
        : marked
          ? `${marked} stub card${marked === 1 ? '' : 's'} will be re-analysed the next time you open each chat (right away if it's open now).`
          : 'No stub cards to re-analyse.',
    );
  };

  const availability = status?.availability ?? null;
  const canDownload = local === 'downloadable' || local === 'downloading';
  const stubCount = cards.filter((c) => c.analyzer === 'stub' && !c.needsReanalysis).length;
  const busy = phase !== null && phase.kind !== 'done';

  return (
    <section className="mt-3 border-t border-gray-200 pt-3 dark:border-gray-700" data-testid="ai-section">
      <h2 className="text-sm font-semibold text-gray-900 dark:text-gray-100">AI status</h2>
      {availability ? (
        <div className="mt-1 text-xs text-gray-700 dark:text-gray-300">
          <div className="flex items-center gap-1.5">
            <span className={`inline-block h-2 w-2 rounded-full ${DOT[availability]}`} />
            <span className="font-medium" data-testid="ai-status">
              {LABEL[availability]}
            </span>
            <span className="text-gray-500 dark:text-gray-400">
              · {status!.analyzer === 'gemini-nano' ? status!.model : 'using stub heuristics'}
            </span>
          </div>
          <p className="mt-1 text-gray-500 dark:text-gray-400">{status!.reason}</p>
          <p className="mt-1 text-[10px] text-gray-400">
            Runs in: {status!.where === 'offscreen' ? 'offscreen document' : 'service worker'} · on this device only
          </p>
        </div>
      ) : (
        <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{statusError ?? 'Checking…'}</p>
      )}

      {canDownload && availability !== 'available' && (
        <div className="mt-2">
          <button type="button" className={button} disabled={busy} onClick={download}>
            {local === 'downloading' && !phase ? 'Resume AI model download' : 'Download AI model'}
          </button>
          {phase?.kind === 'downloading' && (
            <div className="mt-1.5">
              <div className="h-1.5 w-full overflow-hidden rounded bg-gray-200 dark:bg-gray-700">
                <div className="h-full bg-emerald-600 transition-all" style={{ width: `${Math.round(phase.fraction * 100)}%` }} />
              </div>
              <p className="mt-0.5 text-[10px] text-gray-500 dark:text-gray-400">
                Downloading… {Math.round(phase.fraction * 100)}%. Keep this popup open.
              </p>
            </div>
          )}
          {phase?.kind === 'preparing' && (
            <p className="mt-1 text-[10px] text-gray-500 dark:text-gray-400">Downloaded. Preparing the model…</p>
          )}
          {downloadError && <p className="mt-1 text-[10px] text-red-600 dark:text-red-400">Download failed: {downloadError}</p>}
        </div>
      )}
      {phase?.kind === 'done' && <p className="mt-1 text-[10px] text-emerald-700 dark:text-emerald-400">Model ready.</p>}

      <div className="mt-2 space-y-2">
        <button
          type="button"
          className={button}
          disabled={status?.analyzer !== 'gemini-nano' || stubCount === 0}
          onClick={() => void reanalyseStubs()}
          title={status?.analyzer !== 'gemini-nano' ? 'Needs the on-device AI to be ready' : undefined}
        >
          Re-analyse all stub cards{stubCount ? ` (${stubCount})` : ''}
        </button>
        <button
          type="button"
          className={button}
          onClick={() => void browser.tabs.create({ url: browser.runtime.getURL('/eval.html') })}
        >
          Open eval page
        </button>
        {note && <p className="text-xs text-gray-500 dark:text-gray-400">{note}</p>}
      </div>
    </section>
  );
}
