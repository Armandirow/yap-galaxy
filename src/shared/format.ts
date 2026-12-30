const UNITS = ['', 'K', 'M', 'B', 'T'];

/** The only number formatter. `decimals` applies to values under a thousand. */
export function formatNumber(n: number, decimals = 0): string {
  let value = n;
  let unit = 0;
  while (Math.abs(value) >= 1000 && unit < UNITS.length - 1) {
    value /= 1000;
    unit++;
  }
  if (unit > 0) return value.toFixed(2) + UNITS[unit];
  return decimals > 0 ? value.toFixed(decimals) : String(Math.floor(value));
}
