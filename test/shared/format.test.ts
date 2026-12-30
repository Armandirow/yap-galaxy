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
