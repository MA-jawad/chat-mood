/**
 * Where on-device analysis runs, and which analyzer the background uses.
 *
 * Chrome's Prompt API is exposed to windows/documents, not to workers, so the service worker
 * normally can't call it. We probe anyway (`LanguageModel` in the worker's global scope) and use
 * it directly if present; otherwise an offscreen document hosts the model. Messages between the
 * two stay inside the browser.
 */
import { browser } from '#imports';
import type { Analyzer, AnalyzerInput, AnalyzerOutput } from '@/analysis/analyzer';
import { GEMINI_NANO } from '@/ai/gemini-nano-analyzer';
import { GEMINI_NANO_GROUP } from '@/ai/group-analyzer';
import { PROMPT_VERSION } from '@/ai/prompt';
import { OFFSCREEN_PATH, OFFSCREEN_TARGET, type OffscreenReply, type ToOffscreen } from '@/ai/offscreen-protocol';
import { getLanguageModel } from '@/ai/prompt-api';
import { AiRunner } from '@/ai/runner';
import type { AiStatus } from '@/lib/protocol';
import type { AnalyzerSource, ChatKind } from './chat-service';

export interface AiHost {
  readonly where: AiStatus['where'];
  status(): Promise<AiStatus>;
  analyze(input: AnalyzerInput): Promise<AnalyzerOutput>;
}

/** The API is in this (service worker) scope: no offscreen document needed. */
export class LocalAiHost implements AiHost {
  readonly where = 'service-worker' as const;
  private readonly runner = new AiRunner('service-worker');
  status() {
    return this.runner.status();
  }
  analyze(input: AnalyzerInput) {
    return this.runner.analyze(input);
  }
}

/** Runs the model in an offscreen document, created on first use. */
export class OffscreenAiHost implements AiHost {
  readonly where = 'offscreen' as const;
  private creating: Promise<void> | null = null;

  async status(): Promise<AiStatus> {
    const reply = await this.send({ target: OFFSCREEN_TARGET, type: 'ai:status' });
    if (reply.ok && 'status' in reply) return reply.status;
    throw new Error(reply.ok ? 'unexpected reply' : reply.error);
  }

  async analyze(input: AnalyzerInput): Promise<AnalyzerOutput> {
    const reply = await this.send({ target: OFFSCREEN_TARGET, type: 'ai:analyze', input });
    if (reply.ok && 'output' in reply) return reply.output;
    throw new Error(reply.ok ? 'unexpected reply' : reply.error);
  }

  private async send(msg: ToOffscreen): Promise<OffscreenReply> {
    await this.ensureDocument();
    const reply = (await browser.runtime.sendMessage(msg)) as OffscreenReply | undefined;
    if (!reply) throw new Error('The offscreen document did not answer.');
    return reply;
  }

  private async ensureDocument(): Promise<void> {
    const url = browser.runtime.getURL(`/${OFFSCREEN_PATH}`);
    const existing = await browser.runtime.getContexts({
      contextTypes: [browser.runtime.ContextType.OFFSCREEN_DOCUMENT],
      documentUrls: [url],
    });
    if (existing.length) return;
    this.creating ??= browser.offscreen
      .createDocument({
        url: OFFSCREEN_PATH,
        // No offscreen reason covers "on-device AI"; WORKERS is the closest fit. The justification says what it does.
        reasons: [browser.offscreen.Reason.WORKERS],
        justification: "Runs Chrome's on-device Prompt API (Gemini Nano), which is not available to service workers.",
      })
      .finally(() => {
        this.creating = null;
      });
    await this.creating;
  }
}

export function createAiHost(scope: object = globalThis): AiHost {
  const host = getLanguageModel(scope) ? new LocalAiHost() : new OffscreenAiHost();
  console.log(
    `[Chat Mood] Prompt API in the service worker: ${host.where === 'service-worker' ? 'yes' : 'no'} → ` +
      `on-device analysis runs in the ${host.where === 'service-worker' ? 'service worker' : 'offscreen document'}`,
  );
  return host;
}

/**
 * Picks the analyzer per analysis: Gemini Nano when the model is available, otherwise the stub.
 * Status is cached briefly so a burst of triggers doesn't re-check every time.
 */
export class AiAnalyzerSource implements AnalyzerSource {
  private cached: { at: number; status: AiStatus } | null = null;

  constructor(
    private readonly host: AiHost,
    private readonly stub: Analyzer,
    private readonly ttlMs = 60_000,
    private readonly now: () => number = Date.now,
  ) {}

  async status(refresh = false): Promise<AiStatus> {
    if (!refresh && this.cached && this.now() - this.cached.at < this.ttlMs) return this.cached.status;
    let status: AiStatus;
    try {
      status = await this.host.status();
    } catch (error) {
      status = {
        where: this.host.where,
        availability: 'unavailable',
        analyzer: 'stub',
        model: null,
        reason: `Could not reach the on-device AI host: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
    this.cached = { at: this.now(), status };
    return status;
  }

  async current(kind: ChatKind = 'direct'): Promise<Analyzer> {
    const status = await this.status();
    if (status.availability !== 'available') return this.stub;
    const group = kind === 'group';
    return {
      name: group ? GEMINI_NANO_GROUP : GEMINI_NANO,
      model: status.model,
      promptVersion: PROMPT_VERSION,
      analyze: (input) => this.host.analyze({ ...input, isGroup: group }),
    };
  }
}
