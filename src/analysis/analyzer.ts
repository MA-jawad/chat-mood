/**
 * The analysis contract. Phase 3 uses StubAnalyzer; Phase 4 swaps in an on-device model
 * (Gemini Nano, fallback WebLLM) behind the same interface.
 *
 * Language-agnostic by design: message text is passed through untouched (it is often Hindi or
 * Telugu written in Latin letters, mixed with English), and there is no language parameter.
 * Implementations must not copy raw message text into the output: the card is persisted.
 */
import type { Card } from '@/lib/schemas';
import type { Session } from '@/lib/sessions';

export interface AnalyzerInput {
  contactName: string;
  /** The current card, if any. Its `summary` is the rolling memory of earlier conversations. */
  previousCard: Card | null;
  /** New (unanalysed) messages grouped into conversations, oldest first. */
  sessions: Session[];
}

export interface AnalyzerOutput {
  emoji: string;
  /** Short mood label, e.g. "warm", "tense". */
  mood: string;
  /** One line for the badge (≤ 140 chars). */
  oneLiner: string;
  /** Rolling summary including earlier memory (≤ 400 chars). */
  summary: string;
}

export interface Analyzer {
  /** Stored on the card, e.g. "stub". */
  readonly name: string;
  analyze(input: AnalyzerInput): Promise<AnalyzerOutput>;
}
