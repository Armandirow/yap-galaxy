export type PointerIn =
  | { t: 'down'; id: number; x: number; y: number; star: number | null; lit: boolean }
  | { t: 'move' | 'up' | 'cancel'; id: number; x: number; y: number; star: number | null };

export type GestureOut =
  | { t: 'tapStar'; star: number }
  | { t: 'tapEmpty' }
  | { t: 'link'; a: number; b: number }
  | { t: 'ghost'; from: number; x: number; y: number }
  | { t: 'ghostEnd' }
  | { t: 'pan'; dx: number; dy: number }
  | { t: 'pinch'; cx: number; cy: number; factor: number };

interface Finger { id: number; x: number; y: number }
export type Gesture =
  | { kind: 'idle' }
  | { kind: 'press'; finger: Finger; star: number | null; lit: boolean }
  | { kind: 'draw'; finger: Finger; from: number }
  | { kind: 'pan'; finger: Finger }
  | { kind: 'pinch'; a: Finger; b: Finger };

export const idle: Gesture = { kind: 'idle' };
const TAP_SLOP = 8;

type Result = { g: Gesture; out: GestureOut[] };

export function step(g: Gesture, ev: PointerIn): Result {
  const finger: Finger = { id: ev.id, x: ev.x, y: ev.y };
  const same: Result = { g, out: [] };

  if (ev.t === 'down') {
    if (g.kind === 'idle') return { g: { kind: 'press', finger, star: ev.star, lit: ev.lit }, out: [] };
    if (g.kind === 'pinch') return same;
    return { g: { kind: 'pinch', a: g.finger, b: finger }, out: g.kind === 'draw' ? [{ t: 'ghostEnd' }] : [] };
  }

  if (g.kind === 'idle') return same;
  if (g.kind === 'pinch') {
    const moving = ev.id === g.a.id ? 'a' : ev.id === g.b.id ? 'b' : null;
    if (!moving) return same;
    if (ev.t !== 'move') return { g: { kind: 'pan', finger: moving === 'a' ? g.b : g.a }, out: [] };
    const next = { ...g, [moving]: finger };
    const centre = (p: { a: Finger; b: Finger }) => ({ x: (p.a.x + p.b.x) / 2, y: (p.a.y + p.b.y) / 2 });
    const spread = (p: { a: Finger; b: Finger }) => Math.hypot(p.a.x - p.b.x, p.a.y - p.b.y);
    const before = centre(g);
    const after = centre(next);
    return {
      g: next,
      out: [
        { t: 'pan', dx: after.x - before.x, dy: after.y - before.y },
        { t: 'pinch', cx: after.x, cy: after.y, factor: spread(g) > 0 ? spread(next) / spread(g) : 1 },
      ],
    };
  }

  if (ev.id !== g.finger.id) return same;

  if (ev.t === 'cancel') return { g: idle, out: g.kind === 'draw' ? [{ t: 'ghostEnd' }] : [] };

  if (ev.t === 'up') {
    if (g.kind === 'press') {
      return { g: idle, out: [g.star === null ? { t: 'tapEmpty' } : { t: 'tapStar', star: g.star }] };
    }
    if (g.kind === 'draw') {
      const out: GestureOut[] = [{ t: 'ghostEnd' }];
      if (ev.star !== null && ev.star !== g.from) out.push({ t: 'link', a: g.from, b: ev.star });
      return { g: idle, out };
    }
    return { g: idle, out: [] };
  }

  if (g.kind === 'press') {
    if (Math.hypot(ev.x - g.finger.x, ev.y - g.finger.y) < TAP_SLOP) return same;
    if (g.star !== null && g.lit) {
      return { g: { kind: 'draw', finger, from: g.star }, out: [{ t: 'ghost', from: g.star, x: ev.x, y: ev.y }] };
    }
    return { g: { kind: 'pan', finger }, out: [{ t: 'pan', dx: ev.x - g.finger.x, dy: ev.y - g.finger.y }] };
  }
  if (g.kind === 'draw') {
    return { g: { ...g, finger }, out: [{ t: 'ghost', from: g.from, x: ev.x, y: ev.y }] };
  }
  return { g: { kind: 'pan', finger }, out: [{ t: 'pan', dx: ev.x - g.finger.x, dy: ev.y - g.finger.y }] };
}
