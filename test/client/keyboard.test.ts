import { describe, expect, it } from 'vitest';
import { neighbour } from '../../src/client/scene/keyboard.ts';

const stars = [
  { id: 1, x: 100, y: 0 }, { id: 2, x: 250, y: 0 }, { id: 3, x: 40, y: 90 }, { id: 4, x: -100, y: 10 },
];
const from = { x: 0, y: 0 };

describe('arrow keys', () => {
  it('go to the nearest star that way', () => {
    expect(neighbour(from, stars, 'ArrowRight')!.id).toBe(1);
    expect(neighbour(from, stars, 'ArrowLeft')!.id).toBe(4);
    expect(neighbour(from, stars, 'ArrowDown')!.id).toBe(3);
  });

  it('stay put when there is nothing that way', () => {
    expect(neighbour(from, stars, 'ArrowUp')).toBeNull();
  });
});
