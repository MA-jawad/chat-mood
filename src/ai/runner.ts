/**
 * Runs the on-device analyzer in whatever context has the Prompt API (the offscreen document in
 * practice). Used by src/entrypoints/offscreen and, if a future Chrome exposes LanguageModel to
 * service workers, directly by the background.
 */
import type { AnalyzerInput, AnalyzerOutput } from '@/analysis/analyzer';
import type { AiStatus } from '@/lib/protocol';
import { GEMINI_NANO, GeminiNanoAnalyzer } from './gemini-nano-analyzer';
import { GroupAnalyzer } from './group-analyzer';
import { availabilityReason } from './prompt-api';

export type AiWhere = AiStatus['where'];

export class AiRunner {
  constructor(
    readonly where: AiWhere,
    readonly analyzer: GeminiNanoAnalyzer = new GeminiNanoAnalyzer(),
    readonly groupAnalyzer: GeminiNanoAnalyzer = new GroupAnalyzer(),
  ) {}

  async status(): Promise<AiStatus> {
    let availability: AiStatus['availability'];
    try {
      availability = await this.analyzer.availability();
    } catch (error) {
      return {
        where: this.where,
        availability: 'unavailable',
        analyzer: 'stub',
        model: null,
        reason: `Checking the on-device model failed: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
    const ready = availability === 'available';
    return {
      where: this.where,
      availability,
      analyzer: ready ? GEMINI_NANO : 'stub',
      model: ready ? this.analyzer.model : null,
      reason: availabilityReason(availability, this.where === 'offscreen' ? 'offscreen document' : 'service worker'),
    };
  }

  /** Group chats go to the GroupAnalyzer (its own prompt and schema), one-to-one chats to the default. */
  analyze(input: AnalyzerInput): Promise<AnalyzerOutput> {
    return (input.isGroup ? this.groupAnalyzer : this.analyzer).analyze(input);
  }
}
