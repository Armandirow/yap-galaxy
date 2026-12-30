/** A weaver's colour is always paired with a shape and a dash style, so colour is never the only cue. */
export const PLAYER_COLORS = [0x7b5cff, 0xff4fd8, 0x9be8ff, 0xffb443, 0xf4f1ff, 0x7cffb2];
export const PLAYER_SHAPES = ['circle', 'triangle', 'square', 'diamond', 'pentagon', 'star'] as const;
/** Dash patterns in world units as on, off pairs; empty is solid. */
export const PLAYER_DASHES: number[][] = [[], [18, 8], [3, 8], [18, 6, 3, 6], [32, 5], [8, 6]];

export const cssColor = (color: number): string => `#${color.toString(16).padStart(6, '0')}`;

/** Outline of a player's shape around (0, 0), as a flat x, y list. */
export function shapePoints(index: number, radius: number): number[] {
  const polygon = (sides: number, turn: number, radii: number[] = [radius]) =>
    Array.from({ length: sides }, (_, i) => {
      const angle = turn + (i / sides) * Math.PI * 2;
      const r = radii[i % radii.length]!;
      return [Math.cos(angle) * r, Math.sin(angle) * r];
    }).flat();
  switch (PLAYER_SHAPES[index % PLAYER_SHAPES.length]) {
    case 'triangle': return polygon(3, -Math.PI / 2);
    case 'square': return polygon(4, Math.PI / 4);
    case 'diamond': return polygon(4, 0, [radius * 0.65, radius * 1.15]);
    case 'pentagon': return polygon(5, -Math.PI / 2);
    case 'star': return polygon(10, -Math.PI / 2, [radius * 1.2, radius * 0.55]);
    default: return polygon(20, 0);
  }
}

export const EMOTES = ['✨', '👏', '❤️', '😮', '👀', '🎉'];
