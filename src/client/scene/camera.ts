export interface Point { x: number; y: number }
export interface Size { w: number; h: number }
/** (x, y) is the world point at the centre of the view; zoom is screen pixels per world unit. */
export interface Camera { x: number; y: number; zoom: number; view: Size }
export interface Rect { x0: number; y0: number; x1: number; y1: number }

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 2;
const NARROW = 600;
const clampZoom = (zoom: number) => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom));

/** Opening view: the centre of the sky, slightly farther out on a narrow screen. */
export function frame(view: Size): Camera {
  return { x: 0, y: 0, zoom: view.w < NARROW ? 0.8 : 1, view };
}

export function toScreen(cam: Camera, p: Point): Point {
  return { x: (p.x - cam.x) * cam.zoom + cam.view.w / 2, y: (p.y - cam.y) * cam.zoom + cam.view.h / 2 };
}

export function toWorld(cam: Camera, p: Point): Point {
  return { x: (p.x - cam.view.w / 2) / cam.zoom + cam.x, y: (p.y - cam.view.h / 2) / cam.zoom + cam.y };
}

/** Moves the sky with the pointer by (dx, dy) screen pixels. */
export function pan(cam: Camera, dx: number, dy: number): Camera {
  return { ...cam, x: cam.x - dx / cam.zoom, y: cam.y - dy / cam.zoom };
}

export function zoomAt(cam: Camera, at: Point, factor: number): Camera {
  const anchor = toWorld(cam, at);
  const zoom = clampZoom(cam.zoom * factor);
  return { ...cam, zoom, x: anchor.x - (at.x - cam.view.w / 2) / zoom, y: anchor.y - (at.y - cam.view.h / 2) / zoom };
}

/** The part of the world on screen, grown by `margin` world units. */
export function visibleRect(cam: Camera, margin: number): Rect {
  const a = toWorld(cam, { x: 0, y: 0 });
  const b = toWorld(cam, { x: cam.view.w, y: cam.view.h });
  return { x0: a.x - margin, y0: a.y - margin, x1: b.x + margin, y1: b.y + margin };
}

/** Where an arrow to an off-screen point sits on the edge of the view; null when the point is on screen. */
export function edgeArrow(point: { x: number; y: number }, view: Size, inset: number): { x: number; y: number; angle: number } | null {
  if (point.x >= 0 && point.x <= view.w && point.y >= 0 && point.y <= view.h) return null;
  const centre = { x: view.w / 2, y: view.h / 2 };
  const dx = point.x - centre.x;
  const dy = point.y - centre.y;
  const scale = Math.min((centre.x - inset) / Math.abs(dx || 1e-9), (centre.y - inset) / Math.abs(dy || 1e-9));
  return { x: centre.x + dx * scale, y: centre.y + dy * scale, angle: Math.atan2(dy, dx) };
}

/** Distance on screen from a point to the line between two others. */
export function toSegment(p: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t);
}
