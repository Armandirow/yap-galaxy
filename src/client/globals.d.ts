import type { RoomState } from '../shared/types.ts';

declare global {
  interface Window {
    __loom?: { screenPos(starId: number): { x: number; y: number }; state(): RoomState | null };
  }
}
