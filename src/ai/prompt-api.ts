/**
 * Minimal typings and compatibility helpers for Chrome's built-in Prompt API (`LanguageModel`,
 * Gemini Nano). Docs: https://developer.chrome.com/docs/extensions/ai/prompt-api
 *
 * - Exposed to windows/documents only, not to workers, so an MV3 service worker can't use it;
 *   analysis runs in an offscreen document instead (probed at runtime, see src/background/ai-host.ts).
 * - Extensions get it from Chrome 138.
 * - Current names: contextUsage / contextWindow / measureContextUsage. Older Chrome builds used
 *   inputUsage / inputQuota / measureInputUsage: both are supported here.
 * - Extensions must pass both topK and temperature, or neither.
 */

export type Availability = 'unavailable' | 'downloadable' | 'downloading' | 'available';

export interface LanguageModelExpected {
  type: 'text';
  languages?: string[];
}

export interface LanguageModelMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface DownloadProgressEvent extends Event {
  /** 0..1 */
  loaded: number;
}

export interface CreateMonitor {
  addEventListener(type: 'downloadprogress', listener: (e: DownloadProgressEvent) => void): void;
}

export interface LanguageModelCreateOptions {
  initialPrompts?: LanguageModelMessage[];
  temperature?: number;
  topK?: number;
  expectedInputs?: LanguageModelExpected[];
  expectedOutputs?: LanguageModelExpected[];
  monitor?(m: CreateMonitor): void;
  signal?: AbortSignal;
}

export interface PromptOptions {
  responseConstraint?: object;
  omitResponseConstraintInput?: boolean;
  signal?: AbortSignal;
}

export interface LanguageModelSession {
  prompt(input: string, options?: PromptOptions): Promise<string>;
  clone(options?: { signal?: AbortSignal }): Promise<LanguageModelSession>;
  destroy(): void;
  measureContextUsage?(input: string, options?: PromptOptions): Promise<number>;
  measureInputUsage?(input: string, options?: PromptOptions): Promise<number>;
  readonly contextUsage?: number;
  readonly contextWindow?: number;
  readonly inputUsage?: number;
  readonly inputQuota?: number;
}

export interface LanguageModelParams {
  defaultTopK: number;
  maxTopK: number;
  defaultTemperature: number;
  maxTemperature: number;
}

export interface LanguageModelStatic {
  availability(options?: LanguageModelCreateOptions): Promise<Availability>;
  create(options?: LanguageModelCreateOptions): Promise<LanguageModelSession>;
  params?(): Promise<LanguageModelParams | null>;
}

/** The global, if this context has it. */
export function getLanguageModel(scope: object = globalThis): LanguageModelStatic | null {
  const lm = (scope as { LanguageModel?: LanguageModelStatic }).LanguageModel;
  return lm && typeof lm.availability === 'function' ? lm : null;
}

/**
 * Chats are often Hindi/Telugu in Latin letters mixed with English. The API's supported languages
 * are en/ja/es/de/fr, so input and output are declared as English (romanised text).
 * The same options must be passed to availability() and create().
 */
export const LANGUAGE_OPTIONS: Pick<LanguageModelCreateOptions, 'expectedInputs' | 'expectedOutputs'> = {
  expectedInputs: [{ type: 'text', languages: ['en'] }],
  expectedOutputs: [{ type: 'text', languages: ['en'] }],
};

/** Tokens left in the session's context window. */
export function contextLeft(session: LanguageModelSession): number {
  const window = session.contextWindow ?? session.inputQuota ?? Infinity;
  const usage = session.contextUsage ?? session.inputUsage ?? 0;
  return window - usage;
}

/** Tokens an input would use. Falls back to a rough chars/3 estimate if the API has no measure. */
export async function measureTokens(session: LanguageModelSession, input: string, options?: PromptOptions): Promise<number> {
  if (session.measureContextUsage) return session.measureContextUsage(input, options);
  if (session.measureInputUsage) return session.measureInputUsage(input, options);
  return Math.ceil(input.length / 3);
}

/** Chrome major version from the user agent, for labelling cards ("Gemini Nano · Chrome 148"). */
export function browserLabel(ua: string = typeof navigator === 'undefined' ? '' : navigator.userAgent): string {
  const edge = /Edg\/(\d+)/.exec(ua);
  if (edge) return `Edge ${edge[1]}`;
  const chrome = /Chrome\/(\d+)/.exec(ua);
  return chrome ? `Chrome ${chrome[1]}` : 'unknown browser';
}

/** Human explanation for a status, shown in the popup. */
export function availabilityReason(status: Availability | 'no-api', where: string): string {
  switch (status) {
    case 'available':
      return 'Ready. Analysis runs on this device.';
    case 'downloadable':
      return 'The model is supported on this device but not downloaded yet. Click "Download AI model".';
    case 'downloading':
      return 'The model is downloading.';
    case 'unavailable':
      return (
        'Chrome says the on-device model is unavailable here. Usual reasons: less than 22 GB free disk on the ' +
        'Chrome profile drive, GPU with 4 GB VRAM or less (and under 16 GB RAM / 4 CPU cores), unsupported OS, ' +
        'or the model was removed for low disk space. Check chrome://on-device-internals.'
      );
    case 'no-api':
      return (
        `The Prompt API (LanguageModel) isn't exposed in the ${where}. Extensions need Chrome 138 or newer ` +
        `(this is ${browserLabel()}).`
      );
  }
}
