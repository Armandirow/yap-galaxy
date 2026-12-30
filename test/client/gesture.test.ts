import { describe, expect, it } from 'vitest';
import { idle, step, type GestureOut, type PointerIn } from '../../src/client/scene/gesture.ts';

const down = (id: number, x: number, y: number, star: number | null = null, lit = star !== null): PointerIn =>
  ({ t: 'down', id, x, y, star, lit });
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
});
