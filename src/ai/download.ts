import { LANGUAGE_OPTIONS, type LanguageModelStatic } from './prompt-api';

export type DownloadPhase = { kind: 'downloading'; fraction: number } | { kind: 'preparing' } | { kind: 'done' };

/**
 * Download the on-device model. Must be called from a user click (Chrome requires user
 * activation for create() while the model is downloadable). Only the model itself is fetched,
 * by Chrome, from Google's servers: no chat data is involved.
 */
export async function downloadModel(lm: LanguageModelStatic, onPhase: (p: DownloadPhase) => void): Promise<void> {
  const session = await lm.create({
    ...LANGUAGE_OPTIONS,
    monitor(m) {
      m.addEventListener('downloadprogress', (e) => {
        const fraction = Math.max(0, Math.min(1, e.loaded));
        // After the last byte Chrome still extracts and loads the model: show an indeterminate state.
        onPhase(fraction >= 1 ? { kind: 'preparing' } : { kind: 'downloading', fraction });
      });
    },
  });
  session.destroy();
  onPhase({ kind: 'done' });
}
