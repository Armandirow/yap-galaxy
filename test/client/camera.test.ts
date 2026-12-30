import { describe, expect, it } from 'vitest';
import { fit, frame, pan, toScreen, toWorld, zoomAt } from '../../src/client/scene/camera.ts';

const sky = { w: 1600, h: 1000 };
const view = { w: 800, h: 600 };
const close = (a: { x: number; y: number }, b: { x: number; y: number }) => {
  expect(a.x).toBeCloseTo(b.x);
  expect(a.y).toBeCloseTo(b.y);
};

describe('camera', () => {
  it('fits the whole sky in view, centred', () => {
    const cam = fit(view, sky);
    expect(cam.zoom).toBeCloseTo(0.5);
    close(toScreen(cam, { x: 800, y: 500 }), { x: 400, y: 300 });
  });

  it('round-trips between screen and world', () => {
    const cam = zoomAt(fit(view, sky), { x: 100, y: 100 }, 2);
    close(toWorld(cam, toScreen(cam, { x: 321, y: 123 })), { x: 321, y: 123 });
  });

  it('keeps the point under the fingers while zooming', () => {
    const cam = fit(view, sky);
    const at = { x: 500, y: 320 };
    close(toScreen(zoomAt(cam, at, 2), toWorld(cam, at)), at);
  });

  it('clamps zoom between fit and three times fit', () => {
    const cam = fit(view, sky);
    expect(zoomAt(cam, { x: 0, y: 0 }, 100).zoom).toBeCloseTo(1.5);
    expect(zoomAt(cam, { x: 0, y: 0 }, 0.01).zoom).toBeCloseTo(0.5);
  });

  it('clamps panning to the sky', () => {
    const cam = zoomAt(fit(view, sky), { x: 400, y: 300 }, 2);
    const far = pan(cam, 100_000, 100_000);
    close(toWorld(far, { x: 0, y: 0 }), { x: 0, y: 0 });
    const other = pan(cam, -100_000, -100_000);
    close(toWorld(other, { x: view.w, y: view.h }), { x: 1600, y: 1000 });
  });

  it('opens a tall screen filled vertically, not as a thin strip', () => {
    const cam = frame({ w: 390, h: 700 }, sky);
    expect(cam.zoom).toBeCloseTo(0.7);
    close(toScreen(cam, { x: 800, y: 500 }), { x: 195, y: 350 });
  });
});
