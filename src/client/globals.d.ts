import type { World } from '../shared/types.ts';

declare global {
  interface Window {
    __loom?: { screenPos(starId: number): { x: number; y: number }; world(): World | null };
  }
}
