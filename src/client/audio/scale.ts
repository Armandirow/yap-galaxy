const ROOT_HZ = 220;
const PENTATONIC = [0, 2, 4, 7, 9];
const NOTES = PENTATONIC.length * 3;
/** The sky has no edges, so the scale starts over every so often. */
const PERIOD = 1200;

/** Each star's note: pentatonic over three octaves, higher in the sky is higher in pitch. */
export function noteFor(y: number): number {
  const height = 1 - (((y % PERIOD) + PERIOD) % PERIOD) / PERIOD;
  const step = Math.min(NOTES - 1, Math.floor(height * NOTES));
  const semitones = PENTATONIC[step % PENTATONIC.length]! + 12 * Math.floor(step / PENTATONIC.length);
  return ROOT_HZ * 2 ** (semitones / 12);
}
