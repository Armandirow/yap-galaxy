import { describe, expect, it } from 'vitest';
import { idle, step, type GestureOut, type PointerIn } from '../../src/client/scene/gesture.ts';

const down = (id: number, x: number, y: number, star: number | null = null, lit = star !== null): PointerIn =>
  ({ t: 'down', id, x, y, star, lit, at: 0 });
const ticks = (from: number, to: number): PointerIn[] =>
  Array.from({ length: Math.floor((to - from) / 10) + 1 }, (_, i) => ({ t: 'tick', now: from + i * 10 }));
const move = (id: number, x: number, y: number, star: number | null = null): PointerIn => ({ t: 'move', id, x, y, star });
const up = (id: number, x: number, y: number, star: number | null = null): PointerIn => ({ t: 'up', id, x, y, star });
const cancel = (id: number): PointerIn => ({ t: 'cancel', id, x: 0, y: 0, star: null });

function play(events: PointerIn[]): GestureOut[] {
  let g = idle;
  return events.flatMap((event) => {
    const result = step(g, event);
    g = result.g;
    return result.out;
  });
}
const kinds = (out: GestureOut[]) => out.map((o) => o.t);

describe('gesture', () => {
  it('treats a press that barely moves as a tap', () => {
    expect(play([down(1, 0, 0, 3), move(1, 5, 5, 3), up(1, 5, 5, 3)])).toEqual([{ t: 'tapStar', star: 3 }]);
    expect(play([down(1, 0, 0), up(1, 0, 0)])).toEqual([{ t: 'tapEmpty' }]);
  });

  it('draws a link from a lit star to another', () => {
    const out = play([down(1, 0, 0, 3), move(1, 20, 0), up(1, 90, 0, 4)]);
    expect(out).toEqual([{ t: 'ghost', from: 3, x: 20, y: 0 }, { t: 'ghostEnd' }, { t: 'link', a: 3, b: 4 }]);
  });

  it('ends the ghost without linking when released on nothing or on the start', () => {
    expect(kinds(play([down(1, 0, 0, 3), move(1, 20, 0), up(1, 90, 0)]))).toEqual(['ghost', 'ghostEnd']);
    expect(kinds(play([down(1, 0, 0, 3), move(1, 20, 0), up(1, 1, 0, 3)]))).toEqual(['ghost', 'ghostEnd']);
  });

  it('pans when dragging empty sky or an unlit star', () => {
    expect(play([down(1, 0, 0), move(1, 10, 4), move(1, 12, 4), up(1, 12, 4, 2)])).toEqual([
      { t: 'pan', dx: 10, dy: 4 },
      { t: 'pan', dx: 2, dy: 0 },
    ]);
    expect(kinds(play([down(1, 0, 0, 5, false), move(1, 20, 0), up(1, 20, 0, 6)]))).toEqual(['pan']);
  });

  it('drops the line and never links when a second finger lands', () => {
    const out = play([down(1, 0, 0, 3), move(1, 20, 0), down(2, 100, 0), up(2, 100, 0, 4), up(1, 90, 0, 4)]);
    expect(kinds(out)).toEqual(['ghost', 'ghostEnd']);
  });

  it('drops the line and never links on cancel', () => {
    const out = play([down(1, 0, 0, 3), move(1, 20, 0), cancel(1), up(1, 90, 0, 4)]);
    expect(kinds(out)).toEqual(['ghost', 'ghostEnd']);
  });

  it('pinches with two fingers without tapping', () => {
    const out = play([down(1, 0, 0, 3), down(2, 100, 0), move(2, 200, 0), up(1, 0, 0, 3), up(2, 200, 0)]);
    expect(out).toContainEqual({ t: 'pinch', cx: 100, cy: 0, factor: 2 });
    expect(kinds(out)).not.toContain('tapStar');
  });

  it('repeats clicks while a press is held still, and does not tap on release', () => {
    const out = play([down(1, 0, 0, 3), ...ticks(0, 1000), move(1, 4, 4, 3), up(1, 4, 4, 3)]);
    expect(out).toEqual(Array(4).fill({ t: 'click', star: 3 }));
  });

  it('does not repeat before the hold delay or on empty sky', () => {
    expect(kinds(play([down(1, 0, 0, 3), ...ticks(0, 240), up(1, 0, 0, 3)]))).toEqual(['tapStar']);
    expect(kinds(play([down(1, 0, 0), ...ticks(0, 1000), up(1, 0, 0)]))).toEqual(['tapEmpty']);
  });

  it('does not burst after a stall', () => {
    expect(play([down(1, 0, 0, 3), { t: 'tick', now: 5000 }, { t: 'tick', now: 5010 }])).toHaveLength(1);
  });

  it.each([
    ['a second finger', down(2, 100, 0)],
    ['cancel', cancel(1)],
    ['a drag from a locked star', move(1, 20, 0)],
  ])('stops repeating on %s', (_, stop) => {
    const out = play([down(1, 0, 0, 3, false), ...ticks(0, 300), stop, ...ticks(310, 2000)]);
    expect(out.filter((o) => o.t === 'click')).toHaveLength(1);
  });

  it('turns a held press on an unlocked star into a link when dragged', () => {
    const out = play([down(1, 0, 0, 3), ...ticks(0, 300), move(1, 20, 0), ...ticks(310, 900), up(1, 90, 0, 4)]);
    expect(kinds(out)).toEqual(['click', 'ghost', 'ghostEnd', 'link']);
  });
});
