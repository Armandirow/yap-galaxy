import { describe, expect, it } from 'vitest';
import { frame, pan, toScreen, toWorld, visibleRect, zoomAt } from '../../src/client/scene/camera.ts';

const view = { w: 800, h: 600 };
const close = (a: { x: number; y: number }, b: { x: number; y: number }) => {
  expect(a.x).toBeCloseTo(b.x);
  expect(a.y).toBeCloseTo(b.y);
};

describe('camera', () => {
  it('opens on the centre, a little farther out on a narrow screen', () => {
    const wide = frame(view);
    expect(wide.zoom).toBe(1);
    close(toScreen(wide, { x: 0, y: 0 }), { x: 400, y: 300 });
    expect(frame({ w: 390, h: 700 }).zoom).toBe(0.8);
  });

  it('round-trips between screen and world far from the origin', () => {
    const cam = zoomAt(pan(frame(view), -200_000, 150_000), { x: 100, y: 100 }, 1.7);
    close(toWorld(cam, toScreen(cam, { x: 200_321, y: -149_877 })), { x: 200_321, y: -149_877 });
  });

  it('keeps the point under the fingers while zooming', () => {
    const cam = frame(view);
    const at = { x: 500, y: 320 };
    close(toScreen(zoomAt(cam, at, 2), toWorld(cam, at)), at);
  });

  it('clamps zoom but never the position', () => {
    const cam = frame(view);
    expect(zoomAt(cam, { x: 0, y: 0 }, 100).zoom).toBe(2);
    expect(zoomAt(cam, { x: 0, y: 0 }, 0.001).zoom).toBe(0.25);
    expect(pan(cam, -10_000, 0).x).toBe(10_000);
  });

  it('gives the world rectangle on screen, with a margin', () => {
    const cam = zoomAt(frame(view), { x: 400, y: 300 }, 2);
    expect(visibleRect(cam, 10)).toEqual({ x0: -210, y0: -160, x1: 210, y1: 160 });
  });
});
