const UNITS = ['', 'K', 'M', 'B', 'T'];

export function formatNumber(n: number): string {
  let value = n;
  let unit = 0;
  while (Math.abs(value) >= 1000 && unit < UNITS.length - 1) {
    value /= 1000;
    unit++;
  }
  return unit === 0 ? String(Math.floor(value)) : value.toFixed(2) + UNITS[unit];
}
