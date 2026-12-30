export type Arrow = 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown';

const HEADING: Record<Arrow, number> = { ArrowRight: 0, ArrowDown: Math.PI / 2, ArrowLeft: Math.PI, ArrowUp: -Math.PI / 2 };

/** The star an arrow key moves to: the nearest one roughly that way. */
export function neighbour<T extends { id: number; x: number; y: number }>(
  from: { x: number; y: number }, stars: T[], arrow: Arrow,
): T | null {
  let best: T | null = null;
  let score = Infinity;
  for (const star of stars) {
    const d = Math.hypot(star.x - from.x, star.y - from.y);
    if (d < 1) continue;
    const turn = Math.abs(Math.atan2(star.y - from.y, star.x - from.x) - HEADING[arrow]);
    const off = Math.min(turn, Math.PI * 2 - turn);
    if (off > Math.PI / 3) continue;
    const weighed = d * (1 + off);
    if (weighed < score) [best, score] = [star, weighed];
  }
  return best;
}
