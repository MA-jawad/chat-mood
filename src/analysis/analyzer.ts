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
  /** Group chat: `contactName` is the group's name, and messages carry `senderName`, `mentionsMe`, `quotesMe`. */
  isGroup?: boolean;
}

export interface AnalyzerOutput {
  emoji: string;
  /** Short mood label, e.g. "warm", "tense". */
  mood: string;
  /** One line for the badge (≤ 140 chars). */
  oneLiner: string;
  /** Rolling summary including earlier memory (≤ 400 chars). */
  summary: string;
  /** A pending thing to follow up on, if any. */
  openLoop?: string | null;
  confidence?: 'low' | 'medium' | 'high' | null;
}

export interface Analyzer {
  /** Stored on the card, e.g. "stub" or "gemini-nano". */
  readonly name: string;
  /** The model behind it, stored on the card (null for heuristics). */
  readonly model?: string | null;
  /** Prompt version, stored on the card (null for heuristics). */
  readonly promptVersion?: string | null;
  analyze(input: AnalyzerInput): Promise<AnalyzerOutput>;
}
