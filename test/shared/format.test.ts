import { describe, expect, it } from 'vitest';
import { formatNumber } from '../../src/shared/format.ts';

describe('formatNumber', () => {
  it.each([
    [0, '0'],
    [999.4, '999'],
    [1500, '1.50K'],
    [2_340_000, '2.34M'],
    [7e9, '7.00B'],
    [1.2e12, '1.20T'],
  ])('formats %s as %s', (n, text) => {
    expect(formatNumber(n)).toBe(text);
  });
});

describe('formatNumber with decimals', () => {
  it('keeps them only below a thousand', () => {
    expect(formatNumber(0.64, 1)).toBe('0.6');
    expect(formatNumber(1500, 1)).toBe('1.50K');
  });

  it('shortens the big unlock counts', () => {
    expect([200, 3200, 819_200, 3_276_800, 1e12].map((n) => formatNumber(n)))
      .toEqual(['200', '3.20K', '819.20K', '3.28M', '1.00T']);
  });
});
