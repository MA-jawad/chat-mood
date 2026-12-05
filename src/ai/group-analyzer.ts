/**
 * GroupAnalyzer: Gemini Nano with the group-chat prompt, few-shots and JSON schema
 * (overall group vibe, topics, anyone upset or stressed, and what needs me). Same Analyzer
 * interface; on-device only.
 */
import { GeminiNanoAnalyzer, type GeminiNanoOptions } from './gemini-nano-analyzer';
import { GROUP_PROFILE } from './group-prompt';

export const GEMINI_NANO_GROUP = 'gemini-nano-group';

export class GroupAnalyzer extends GeminiNanoAnalyzer {
  constructor(opts: Omit<GeminiNanoOptions, 'profile' | 'name'> = {}) {
    super({ ...opts, profile: GROUP_PROFILE, name: GEMINI_NANO_GROUP });
  }
}
