/** Test double for Chrome's LanguageModel (Prompt API). Not bundled into the extension. */
import type {
  Availability,
  LanguageModelCreateOptions,
  LanguageModelParams,
  LanguageModelSession,
  LanguageModelStatic,
  PromptOptions,
} from '../prompt-api';

export interface MockOptions {
  availability?: Availability;
  /** Replies in order (Error = throw). Or a function of the prompt. */
  replies?: (string | Error)[] | ((prompt: string) => string);
  contextWindow?: number;
  /** Tokens used by the initial prompts. */
  baseUsage?: number;
  /** 'context' = current API names, 'input' = older inputQuota/measureInputUsage. */
  apiStyle?: 'context' | 'input';
  params?: LanguageModelParams | null;
  /** create() throws this many times first. */
  createFailures?: number;
  /** downloadprogress `loaded` values emitted during create(). */
  downloadSteps?: number[];
}

export interface MockLog {
  creates: LanguageModelCreateOptions[];
  clones: number;
  destroyed: number;
  prompts: { input: string; options?: PromptOptions }[];
  measures: number;
}

/** 1 token per 4 characters. */
export const tokensOf = (text: string) => Math.ceil(text.length / 4);

export function mockLanguageModel(opts: MockOptions = {}): { lm: LanguageModelStatic; log: MockLog } {
  const log: MockLog = { creates: [], clones: 0, destroyed: 0, prompts: [], measures: 0 };
  const replies = opts.replies ?? [];
  let replyIndex = 0;
  let createFailures = opts.createFailures ?? 0;
  const windowSize = opts.contextWindow ?? 6000;
  const style = opts.apiStyle ?? 'context';

  const nextReply = (input: string): string => {
    if (typeof replies === 'function') return replies(input);
    const r = replies[replyIndex++];
    if (r === undefined) throw new Error('mock: no more replies');
    if (r instanceof Error) throw r;
    return r;
  };

  const makeSession = (usage: number): LanguageModelSession => {
    const measure = async (input: string) => {
      log.measures++;
      return tokensOf(input);
    };
    const session: LanguageModelSession = {
      async prompt(input, options) {
        log.prompts.push({ input, options });
        return nextReply(input);
      },
      async clone() {
        log.clones++;
        return makeSession(usage);
      },
      destroy() {
        log.destroyed++;
      },
      ...(style === 'context'
        ? { measureContextUsage: measure, contextUsage: usage, contextWindow: windowSize }
        : { measureInputUsage: measure, inputUsage: usage, inputQuota: windowSize }),
    };
    return session;
  };

  const lm: LanguageModelStatic = {
    async availability() {
      return opts.availability ?? 'available';
    },
    async create(options = {}) {
      log.creates.push(options);
      if (opts.downloadSteps && options.monitor) {
        const listeners: ((e: { loaded: number }) => void)[] = [];
        options.monitor({ addEventListener: (_type: string, l: (e: { loaded: number }) => void) => void listeners.push(l) } as never);
        for (const loaded of opts.downloadSteps) for (const l of listeners) l({ loaded });
      }
      if (createFailures > 0) {
        createFailures--;
        throw new Error('mock: create failed');
      }
      return makeSession(opts.baseUsage ?? 1000);
    },
    ...(opts.params === null
      ? {}
      : { params: async () => opts.params ?? { defaultTopK: 3, maxTopK: 128, defaultTemperature: 1, maxTemperature: 2 } }),
  };
  return { lm, log };
}

export const validReply = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    mood: 'stressed',
    oneLiner: 'Ravi was stressed about results; you reassured him.',
    summary: 'Ravi is anxious about his results; you reassured him.',
    openLoop: 'results on Friday',
    confidence: 'high',
    ...over,
  });
