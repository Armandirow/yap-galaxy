import { audio } from './engine.ts';
import { noteFor } from './scale.ts';
import { bell, pad } from './synth.ts';

const STEP_MS = 2000;
/** A chord every four steps, each moving gently from the last. */
const CHORDS = [[110, 164.81, 220], [98, 146.83, 246.94], [130.81, 196, 261.63], [87.31, 130.81, 220]];

/**
 * The room tone: slow chords, and now and then a note from a structure on screen. Never more than
 * a few voices at once, and nothing at all while the page is hidden. Returns how to stop it.
 */
export function startMusic(visible: () => number[]): () => void {
  let step = 0;
  const timer = setInterval(() => {
    if (document.hidden || !audio()) return;
    if (step % 4 === 0) {
      for (const freq of CHORDS[(step / 4) % CHORDS.length]!) pad({ freq, length: 9, gain: 0.035 });
    }
    const heights = visible();
    if (heights.length > 0 && Math.random() < 0.7) {
      const y = heights[Math.floor(Math.random() * heights.length)]!;
      bell({ freq: noteFor(y), gain: 0.035, length: 2.4, delay: Math.random(), to: 'music' });
    }
    step++;
  }, STEP_MS);
  return () => clearInterval(timer);
}
