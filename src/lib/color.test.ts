import { describe, expect, it } from 'vitest';
import { isDarkColor } from './color';

describe('isDarkColor', () => {
  it.each([
    ['rgb(255, 255, 255)', false],
    ['rgb(240, 242, 245)', false], // WhatsApp light header
    ['rgb(32, 44, 51)', true], // WhatsApp dark header
    ['rgb(17, 27, 33)', true],
    ['rgba(32, 44, 51, 1)', true],
    ['rgb(32 44 51 / 0.9)', true],
  ])('%s → %s', (color, dark) => {
    expect(isDarkColor(color)).toBe(dark);
  });

  it('returns null for transparent or unknown colors', () => {
    expect(isDarkColor('rgba(0, 0, 0, 0)')).toBeNull();
    expect(isDarkColor('transparent')).toBeNull();
    expect(isDarkColor('')).toBeNull();
  });
});
