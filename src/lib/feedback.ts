/**
 * Card feedback (👍/👎) for real-world evaluation, in IndexedDB on this device.
 *
 * Every record is anonymised BEFORE it is stored: the card's text has names replaced
 * (Me / Person1… / Group) and phone numbers, emails and URLs masked; no chat id or contact name
 * is kept. The analysed conversation is included only while "Save anonymised conversation with
 * feedback" is on, and is anonymised the same way. The export is exactly what is stored.
 */
import Dexie, { type Table } from 'dexie';
import { FEEDBACK_FORMAT, FeedbackRecord, type FeedbackExport } from './feedback-schema';

export * from './feedback-schema';

interface Meta {
  key: string;
  value: string;
}

class FeedbackDb extends Dexie {
  records!: Table<FeedbackRecord, number>;
  meta!: Table<Meta, string>;

  constructor() {
    super('chat-mood-feedback');
    this.version(1).stores({ records: '++id, at', meta: 'key' });
  }
}

let db: FeedbackDb | null = null;
function getDb(): FeedbackDb {
  db ??= new FeedbackDb();
  return db;
}

export async function saveFeedback(record: FeedbackRecord): Promise<number> {
  return getDb().records.add(FeedbackRecord.parse(record));
}

export async function listFeedback(): Promise<FeedbackRecord[]> {
  return getDb().records.orderBy('at').toArray();
}

export async function clearFeedback(): Promise<void> {
  const d = getDb();
  await Promise.all([d.records.clear(), d.meta.clear()]);
}

async function testerId(): Promise<string> {
  const d = getDb();
  const existing = await d.meta.get('testerId');
  if (existing) return existing.value;
  const value = crypto.randomUUID();
  await d.meta.put({ key: 'testerId', value });
  return value;
}

export async function buildFeedbackExport(extensionVersion: string, now = Date.now()): Promise<FeedbackExport> {
  return {
    format: FEEDBACK_FORMAT,
    exportedAt: new Date(now).toISOString(),
    testerId: await testerId(),
    extensionVersion,
    records: await listFeedback(),
  };
}

export function feedbackFileName(now = Date.now()): string {
  const d = new Date(now);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `chat-mood-feedback-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}.json`;
}
