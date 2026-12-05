// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import type { Message } from '@/lib/schemas';
import { HistoryBackfill, type Scroller } from './backfill';

/**
 * A fake WhatsApp panel. Rows are 100px tall, the viewport is 500px. Scrolling to the top loads
 * a page of 10 older rows (unless the chat start is reached), keeping the view anchored like the
 * real page does. A row's message is "read" once it has been inside the viewport.
 */
const ROW = 100;
const VIEW = 500;
const NOW = new Date(2026, 11, 5, 12, 0).getTime();
const MIN = 60_000;

function makePanel(opts: { initialRows: number; totalRows: number; minutesApart: number; startScrolledUpBy?: number }) {
  let loaded = opts.initialRows;
  const seen = new Set<number>(); // row index from newest (0 = newest)
  const rowTop = (i: number) => (loaded - 1 - i) * ROW; // content coordinate
  const scroller: Scroller & { scrollTop: number } = {
    scrollTop: 0,
    get scrollHeight() {
      return loaded * ROW;
    },
    clientHeight: VIEW,
    getBoundingClientRect: () => ({ top: 0, bottom: VIEW, height: VIEW }) as DOMRect,
  };
  scroller.scrollTop = loaded * ROW - VIEW - (opts.startScrolledUpBy ?? 0);
  const markSeen = () => {
    for (let i = 0; i < loaded; i++) {
      const top = rowTop(i) - scroller.scrollTop;
      if (top + ROW > 0 && top < VIEW) seen.add(i);
    }
  };
  const msg = (i: number): Message => ({
    id: `r${i}`,
    chatId: 'c',
    platform: 'whatsapp',
    sender: i % 2 ? 'me' : 'them',
    text: 'x',
    timestamp: NOW - i * opts.minutesApart * MIN,
  });
  return {
    scroller,
    rows: () =>
      Array.from({ length: loaded }, (_, i) => ({
        id: `r${i}`,
        el: { getBoundingClientRect: () => ({ top: rowTop(i) - scroller.scrollTop, bottom: rowTop(i) - scroller.scrollTop + ROW }) as DOMRect },
      })),
    getMessages: () => [...seen].map(msg),
    readNow: markSeen,
    /** Simulates WhatsApp loading older messages while we wait at the top. */
    tick() {
      if (scroller.scrollTop <= 0 && loaded < opts.totalRows) {
        const add = Math.min(10, opts.totalRows - loaded);
        loaded += add;
        scroller.scrollTop += add * ROW;
      }
    },
  };
}

function setup(opts: Parameters<typeof makePanel>[0], timeoutMs = 45_000) {
  const panel = makePanel(opts);
  let now = NOW;
  const target = new EventTarget();
  const backfill = new HistoryBackfill({
    scroller: panel.scroller,
    rows: panel.rows,
    getMessages: panel.getMessages,
    readNow: panel.readNow,
    inputTarget: target,
    now: () => now,
    sleep: async (ms) => {
      now += ms;
      panel.tick();
    },
    config: { maxSessions: 2, maxMessages: 80, maxAgeMs: 7 * 24 * 60 * MIN, timeoutMs, stepWaitMs: 450, loadWaitMs: 3000 },
  });
  return { panel, backfill, target };
}

describe('HistoryBackfill', () => {
  it('scrolls up until 80 messages are read, then restores the bottom position', async () => {
    const { panel, backfill } = setup({ initialRows: 20, totalRows: 500, minutesApart: 1 });
    const result = await backfill.run();
    expect(result.outcome).toBe('goal');
    expect(panel.getMessages().length).toBeGreaterThanOrEqual(80);
    expect(result.restored).toBe(true);
    expect(panel.scroller.scrollTop).toBe(panel.scroller.scrollHeight); // back at the bottom
  });

  it('restores a scrolled-up position to the same message at the same offset', async () => {
    const { panel, backfill } = setup({ initialRows: 30, totalRows: 500, minutesApart: 1, startScrolledUpBy: 250 });
    const anchorBefore = panel.rows().find((r) => r.el.getBoundingClientRect().bottom > 0)!;
    const offsetBefore = anchorBefore.el.getBoundingClientRect().top;
    await backfill.run();
    const anchorAfter = panel.rows().find((r) => r.id === anchorBefore.id)!;
    expect(anchorAfter.el.getBoundingClientRect().top).toBe(offsetBefore);
  });

  it('stops at 7 days back', async () => {
    const { panel, backfill } = setup({ initialRows: 10, totalRows: 500, minutesApart: 24 * 60 });
    expect((await backfill.run()).outcome).toBe('goal');
    expect(panel.getMessages().length).toBeLessThan(80);
  });

  it('stops once two sessions are complete', async () => {
    // A 4 h gap every 5 messages → a new session every 5 rows.
    const panel = makePanel({ initialRows: 10, totalRows: 500, minutesApart: 1 });
    const base = panel.getMessages;
    const withGaps = () => base().map((m) => ({ ...m, timestamp: m.timestamp - Math.floor(Number(m.id.slice(1)) / 5) * 4 * 60 * MIN }));
    let now = NOW;
    const backfill = new HistoryBackfill({
      ...panel,
      getMessages: withGaps,
      inputTarget: new EventTarget(),
      now: () => now,
      sleep: async (ms) => {
        now += ms;
        panel.tick();
      },
    });
    expect((await backfill.run()).outcome).toBe('goal');
    expect(withGaps().length).toBeLessThan(80);
  });

  it('stops at the start of the chat', async () => {
    const { panel, backfill } = setup({ initialRows: 10, totalRows: 25, minutesApart: 1 });
    expect((await backfill.run()).outcome).toBe('top');
    expect(panel.getMessages()).toHaveLength(25);
  });

  it('stops immediately on user input and does not fight the user', async () => {
    const { panel, backfill, target } = setup({ initialRows: 20, totalRows: 500, minutesApart: 1 });
    const run = backfill.run();
    target.dispatchEvent(new Event('wheel'));
    const result = await run;
    expect(result).toMatchObject({ outcome: 'aborted', abortReason: 'user wheel', restored: false });
    expect(result.steps).toBeLessThanOrEqual(1);
    expect(panel.getMessages().length).toBeLessThan(80);
  });

  it('stops when aborted (chat switch)', async () => {
    const { backfill } = setup({ initialRows: 20, totalRows: 500, minutesApart: 1 });
    const run = backfill.run();
    backfill.abort('chat switch');
    expect(await run).toMatchObject({ outcome: 'aborted', abortReason: 'chat switch', restored: false });
  });

  it('gives up after the timeout', async () => {
    const { backfill } = setup({ initialRows: 20, totalRows: 500, minutesApart: 1 }, 1000);
    expect((await backfill.run()).outcome).toBe('timeout');
  });
});
