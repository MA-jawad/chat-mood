/**
 * Background ⇄ offscreen document messages. Both are extension contexts; messages never leave
 * the browser. The offscreen document also receives every runtime message sent by content
 * scripts, so it answers only messages carrying OFFSCREEN_TARGET.
 */
import type { AnalyzerInput, AnalyzerOutput } from '@/analysis/analyzer';
import type { AiStatus } from '@/lib/protocol';

export const OFFSCREEN_TARGET = 'chat-mood-offscreen';
export const OFFSCREEN_PATH = 'offscreen.html';

export type ToOffscreen =
  | { target: typeof OFFSCREEN_TARGET; type: 'ai:status' }
  | { target: typeof OFFSCREEN_TARGET; type: 'ai:analyze'; input: AnalyzerInput };

export type OffscreenReply =
  | { ok: true; status: AiStatus }
  | { ok: true; output: AnalyzerOutput }
  | { ok: false; error: string };

export function isToOffscreen(msg: unknown): msg is ToOffscreen {
  return typeof msg === 'object' && msg !== null && (msg as { target?: unknown }).target === OFFSCREEN_TARGET;
}
