import type { Message } from './schemas';

/**
 * In-memory, per-chat message store that dedupes by message id.
 * Never persisted: raw messages must not touch disk outside debug mode.
 */
export class MessageCache {
  private readonly byId = new Map<string, Message>();
  private maxTs = -Infinity;

  /** Add messages; returns only those not seen before, in input order. */
  addAll(messages: Iterable<Message>): Message[] {
    const added: Message[] = [];
    for (const m of messages) {
      if (this.byId.has(m.id)) continue;
      this.byId.set(m.id, m);
      if (m.timestamp > this.maxTs) this.maxTs = m.timestamp;
      added.push(m);
    }
    return added;
  }

  has(id: string): boolean {
    return this.byId.has(id);
  }

  get size(): number {
    return this.byId.size;
  }

  /** Newest timestamp seen, or null if empty. */
  get latestTimestamp(): number | null {
    return this.byId.size ? this.maxTs : null;
  }

  /** All messages, oldest first (ties keep insertion order). */
  all(): Message[] {
    return [...this.byId.values()].sort((a, b) => a.timestamp - b.timestamp);
  }
}
