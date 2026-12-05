/**
 * Debug store (IndexedDB via Dexie). Written ONLY while debug mode is on: raw messages and
 * analysis runs, for evaluation. This is the single place raw messages may touch disk.
 */
import Dexie, { type Table } from 'dexie';
import type { AnalyzerInput, AnalyzerOutput } from '@/analysis/analyzer';
import type { Message } from './schemas';

export interface DebugMessage extends Message {
  savedAt: number;
}

export interface DebugRun {
  id?: number;
  chatId: string;
  at: number;
  analyzer: string;
  input: AnalyzerInput;
  output: AnalyzerOutput;
}

class ChatMoodDebugDb extends Dexie {
  messages!: Table<DebugMessage, [string, string]>;
  runs!: Table<DebugRun, number>;

  constructor() {
    super('chat-mood-debug');
    this.version(1).stores({
      messages: '[chatId+id], chatId, timestamp',
      runs: '++id, chatId, at',
    });
  }
}

let db: ChatMoodDebugDb | null = null;
function getDb(): ChatMoodDebugDb {
  db ??= new ChatMoodDebugDb();
  return db;
}

export async function saveDebugMessages(messages: Message[], now: number): Promise<void> {
  if (!messages.length) return;
  await getDb().messages.bulkPut(messages.map((m) => ({ ...m, savedAt: now })));
}

export async function saveDebugRun(run: DebugRun): Promise<void> {
  await getDb().runs.add(run);
}

export async function readDebugData(): Promise<{ messages: DebugMessage[]; runs: DebugRun[] }> {
  const d = getDb();
  return { messages: await d.messages.orderBy('timestamp').toArray(), runs: await d.runs.orderBy('at').toArray() };
}

export async function clearDebugData(): Promise<void> {
  const d = getDb();
  await Promise.all([d.messages.clear(), d.runs.clear()]);
}
