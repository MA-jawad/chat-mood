import { describe, expect, it } from 'vitest';
import { formatDateTime, formatRelative } from './format';

const local = (y: number, mo: number, d: number, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();

describe('formatDateTime', () => {
  it('formats as dd/mm/yyyy hh:mm', () => {
    expect(formatDateTime(local(2026, 12, 4, 22, 32))).toBe('04/12/2026 22:32');
    expect(formatDateTime(local(2026, 1, 9, 7, 5))).toBe('09/01/2026 07:05');
  });
});

describe('formatRelative', () => {
  const now = local(2026, 12, 5, 12, 0);
  it.each([
    [now - 10_000, 'just now'],
    [now - 5 * 60_000, '5 min ago'],
    [now - 3 * 3_600_000, '3 h ago'],
    [now - 2 * 86_400_000, '2 d ago'],
    [local(2026, 10, 1, 9, 0), '01/10/2026'],
    [now + 60_000, 'just now'],
  ])('%s → %s', (ts, expected) => {
    expect(formatRelative(ts, now)).toBe(expected);
  });
});
