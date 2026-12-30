export interface Point { x: number; y: number }
export interface Size { w: number; h: number }
/** (x, y) is the world point at the centre of the view; zoom is screen pixels per world unit. */
export interface Camera { x: number; y: number; zoom: number; view: Size; sky: Size }

const MAX_ZOOM = 3;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const fitZoom = (view: Size, sky: Size) => Math.min(view.w / sky.w, view.h / sky.h);

function axis(centre: number, viewPx: number, skySize: number, zoom: number): number {
  const half = viewPx / zoom / 2;
  return half * 2 >= skySize ? skySize / 2 : clamp(centre, half, skySize - half);
}

function bound(cam: Camera): Camera {
  const min = fitZoom(cam.view, cam.sky);
  const zoom = clamp(cam.zoom, min, min * MAX_ZOOM);
  return { ...cam, zoom, x: axis(cam.x, cam.view.w, cam.sky.w, zoom), y: axis(cam.y, cam.view.h, cam.sky.h, zoom) };
}

export function fit(view: Size, sky: Size): Camera {
  return { x: sky.w / 2, y: sky.h / 2, zoom: fitZoom(view, sky), view, sky };
}

/** Opening view: the sky fills the height, so portrait screens do not start as a thin strip. */
export function frame(view: Size, sky: Size): Camera {
  return bound({ ...fit(view, sky), zoom: view.h / sky.h });
}

export function toScreen(cam: Camera, p: Point): Point {
  return { x: (p.x - cam.x) * cam.zoom + cam.view.w / 2, y: (p.y - cam.y) * cam.zoom + cam.view.h / 2 };
}

export function toWorld(cam: Camera, p: Point): Point {
  return { x: (p.x - cam.view.w / 2) / cam.zoom + cam.x, y: (p.y - cam.view.h / 2) / cam.zoom + cam.y };
}

/** Moves the sky with the pointer by (dx, dy) screen pixels. */
export function pan(cam: Camera, dx: number, dy: number): Camera {
  return bound({ ...cam, x: cam.x - dx / cam.zoom, y: cam.y - dy / cam.zoom });
}

export function zoomAt(cam: Camera, at: Point, factor: number): Camera {
  const anchor = toWorld(cam, at);
  const min = fitZoom(cam.view, cam.sky);
  const zoom = clamp(cam.zoom * factor, min, min * MAX_ZOOM);
  return bound({
    ...cam,
    zoom,
    x: anchor.x - (at.x - cam.view.w / 2) / zoom,
    y: anchor.y - (at.y - cam.view.h / 2) / zoom,
  });
}
