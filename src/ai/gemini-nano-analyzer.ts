/**
 * Analyzer backed by Chrome's built-in Gemini Nano (Prompt API). Runs entirely on this device:
 * no network calls carry chat data.
 *
 * One base session holds the system prompt + few-shot examples; each analysis clones it (so
 * analyses never see each other) and destroys the clone afterwards. The base session is dropped
 * after a few idle minutes so the model can be unloaded from memory.
 */
import type { Analyzer, AnalyzerInput, AnalyzerOutput } from '@/analysis/analyzer';
import { CONFIG } from '@/lib/config';
import { clampText } from '@/lib/sessions';
import { fitToBudget } from './fit';
import { MOOD_EMOJI } from './moods';
import { DIRECT_PROFILE, ONE_LINER_MAX, parseModelOutput, PROMPT_VERSION, type ModelOutput, type PromptProfile } from './prompt';
import {
  browserLabel,
  contextLeft,
  getLanguageModel,
  LANGUAGE_OPTIONS,
  measureTokens,
  type Availability,
  type LanguageModelSession,
  type LanguageModelStatic,
} from './prompt-api';

export const GEMINI_NANO = 'gemini-nano';

/** Low temperature + small topK: consistent output for the same chat. */
export const SAMPLING = { temperature: 0.2, topK: 3 };
/** Tokens kept free for the JSON reply. */
export const OUTPUT_RESERVE_TOKENS = 512;
const BASE_IDLE_MS = 5 * 60_000;

export class AnalysisError extends Error {
  constructor(
    message: string,
    readonly attempts: number,
  ) {
    super(message);
    this.name = 'AnalysisError';
  }
}

export interface GeminiNanoOptions {
  languageModel?: LanguageModelStatic | null;
  /** Destroy the base session after this long without analyses (null: never). */
  idleMs?: number | null;
  now?: () => number;
  log?: (message: string) => void;
  /** Prompt, few-shots and schema. Default: one-to-one chats. */
  profile?: PromptProfile;
  /** Analyzer name stored on cards. Default: "gemini-nano". */
  name?: string;
}

export function toAnalyzerOutput(out: ModelOutput): AnalyzerOutput {
  return {
    emoji: MOOD_EMOJI[out.mood],
    mood: out.mood,
    oneLiner: clampText(out.oneLiner, ONE_LINER_MAX),
    summary: clampText(out.summary, CONFIG.summaryMaxChars),
    openLoop: out.openLoop ? clampText(out.openLoop, CONFIG.openLoopMaxChars) : null,
    confidence: out.confidence,
  };
}

export class GeminiNanoAnalyzer implements Analyzer {
  readonly name: string;
  readonly model: string;
  readonly promptVersion = PROMPT_VERSION;
  private readonly profile: PromptProfile;
  private readonly lm: LanguageModelStatic | null;
  private readonly now: () => number;
  private readonly log: (message: string) => void;
  private base: Promise<LanguageModelSession> | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly opts: GeminiNanoOptions = {}) {
    this.lm = opts.languageModel === undefined ? getLanguageModel() : opts.languageModel;
    this.now = opts.now ?? (() => performance.now());
    this.log = opts.log ?? ((m) => console.log(`[Chat Mood] ${m}`));
    this.model = `Gemini Nano · ${browserLabel()}`;
    this.profile = opts.profile ?? DIRECT_PROFILE;
    this.name = opts.name ?? GEMINI_NANO;
  }

  async availability(): Promise<Availability | 'no-api'> {
    if (!this.lm) return 'no-api';
    return this.lm.availability({ ...LANGUAGE_OPTIONS });
  }

  async analyze(input: AnalyzerInput): Promise<AnalyzerOutput> {
    if (!this.lm) throw new AnalysisError('The Prompt API is not available here.', 0);
    this.cancelIdle();
    const started = this.now();
    let lastError = 'no output';
    try {
      for (let attempt = 1; attempt <= 2; attempt++) {
        let session: LanguageModelSession | null = null;
        try {
          session = await (await this.baseSession()).clone();
          const s = session;
          const budget = contextLeft(s) - OUTPUT_RESERVE_TOKENS;
          const schema = this.profile.schema;
          const fitted = await fitToBudget(
            input.sessions,
            (sessions, omitted) =>
              this.profile.buildPrompt({
                contactName: input.contactName,
                previousSummary: input.previousCard?.summary ?? null,
                sessions,
                omitted,
              }),
            (text) => measureTokens(s, text, { responseConstraint: schema }),
            budget,
          );
          const raw = await s.prompt(fitted.text, { responseConstraint: schema });
          const parsed = parseModelOutput(raw);
          if (parsed) {
            const ms = Math.round(this.now() - started);
            this.log(
              `${this.name} analysed ${input.sessions.reduce((n, s) => n + s.messages.length, 0)} messages in ${ms} ms (attempt ${attempt}, ` +
                `~${fitted.tokens} input tokens${fitted.omitted ? `, ${fitted.omitted} oldest messages left out` : ''})`,
            );
            return toAnalyzerOutput(parsed);
          }
          lastError = 'the model returned output that is not valid JSON of the expected shape';
        } catch (error) {
          lastError = error instanceof Error ? error.message : String(error);
          this.resetBase(); // the base session may be unusable (e.g. model unloaded); rebuild on retry
        } finally {
          session?.destroy();
        }
        this.log(`${this.name} attempt ${attempt} failed: ${lastError}`);
      }
      throw new AnalysisError(`On-device analysis failed: ${lastError}`, 2);
    } finally {
      this.scheduleIdle();
    }
  }

  /** Release the model (base session). */
  dispose(): void {
    this.cancelIdle();
    this.resetBase();
  }

  private baseSession(): Promise<LanguageModelSession> {
    this.base ??= this.createBase().catch((error: unknown) => {
      this.base = null;
      throw error;
    });
    return this.base;
  }

  private async createBase(): Promise<LanguageModelSession> {
    const lm = this.lm!;
    const params = (await lm.params?.()) ?? null;
    const topK = params ? Math.min(SAMPLING.topK, params.maxTopK) : SAMPLING.topK;
    const temperature = params ? Math.min(SAMPLING.temperature, params.maxTemperature) : SAMPLING.temperature;
    // Extensions must set both topK and temperature, or neither.
    return lm.create({ ...LANGUAGE_OPTIONS, initialPrompts: this.profile.initialPrompts(), temperature, topK });
  }

  private resetBase(): void {
    const base = this.base;
    this.base = null;
    void base?.then((s) => s.destroy()).catch(() => undefined);
  }

  private scheduleIdle(): void {
    const ms = this.opts.idleMs === undefined ? BASE_IDLE_MS : this.opts.idleMs;
    if (ms === null) return;
    this.cancelIdle();
    this.idleTimer = setTimeout(() => this.resetBase(), ms);
  }

  private cancelIdle(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = null;
  }
}
