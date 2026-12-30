import { describe, expect, it } from 'vitest';
import { edgeArrow } from '../../src/client/scene/camera.ts';

const view = { w: 800, h: 600 };

describe('an arrow to something off screen', () => {
  it('is not needed for what is on screen', () => {
    expect(edgeArrow({ x: 10, y: 590 }, view, 20)).toBeNull();
  });

  it('sits on the edge, pointing the way', () => {
    expect(edgeArrow({ x: 2000, y: 300 }, view, 20)).toEqual({ x: 780, y: 300, angle: 0 });
    const up = edgeArrow({ x: 400, y: -500 }, view, 20)!;
    expect([up.x, up.y]).toEqual([400, 20]);
    expect(up.angle).toBeCloseTo(-Math.PI / 2);
  });
});
