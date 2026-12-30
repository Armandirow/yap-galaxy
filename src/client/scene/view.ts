import { starsIn } from '../../shared/map.ts';
import type { Star, StarState, World } from '../../shared/types.ts';
import type { Rect } from './camera.ts';

/** The stars inside a world rectangle, each with its state if it has been touched. */
export function visibleStars(world: World, rect: Rect): { star: Star; state: StarState | null }[] {
  return starsIn(world.seed, rect.x0, rect.y0, rect.x1, rect.y1)
    .map((star) => ({ star, state: world.stars[star.id] ?? null }));
}
