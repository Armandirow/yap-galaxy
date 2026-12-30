import { audio, bus, claimVoice, releaseVoice, type Bus } from './engine.ts';

export interface Note {
  freq: number;
  /** Seconds from now. */
  delay?: number;
  gain?: number;
  length?: number;
  pan?: number;
  to?: Bus;
}

/** One voice: sources started together, feeding an envelope, freed when the first source ends. */
function voice(
  note: Required<Pick<Note, 'gain' | 'length'>> & Note, attack: number,
  build: (ctx: AudioContext, into: AudioNode, at: number, end: number) => OscillatorNode[],
): void {
  const ctx = audio();
  if (!ctx || !claimVoice()) return;
  const at = ctx.currentTime + (note.delay ?? 0);
  const end = at + note.length;
  const envelope = ctx.createGain();
  envelope.gain.setValueAtTime(0.0001, at);
  envelope.gain.exponentialRampToValueAtTime(note.gain, at + attack);
  envelope.gain.exponentialRampToValueAtTime(0.0001, end);
  const panner = ctx.createStereoPanner();
  panner.pan.value = note.pan ?? 0;
  envelope.connect(panner).connect(bus(note.to ?? 'effects'));
  const sources = build(ctx, envelope, at, end);
  for (const source of sources) {
    source.start(at);
    source.stop(end + 0.05);
  }
  sources[0]!.onended = () => {
    panner.disconnect();
    releaseVoice();
  };
}

function oscillator(ctx: AudioContext, type: OscillatorType, freq: number, detune = 0): OscillatorNode {
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.value = freq;
  osc.detune.value = detune;
  return osc;
}

/** Glassy two-operator FM bell. */
export function bell(note: Note): void {
  voice({ gain: 0.16, length: 1.4, ...note }, 0.006, (ctx, into, at, end) => {
    const carrier = oscillator(ctx, 'sine', note.freq);
    const modulator = oscillator(ctx, 'sine', note.freq * 2.76);
    const depth = ctx.createGain();
    depth.gain.setValueAtTime(note.freq * 1.3, at);
    depth.gain.exponentialRampToValueAtTime(note.freq * 0.02, end);
    modulator.connect(depth).connect(carrier.frequency);
    carrier.connect(into);
    return [carrier, modulator];
  });
}

/** Soft analog-style bass: detuned triangles through a closing low-pass. */
export function bass(note: Note): void {
  voice({ gain: 0.22, length: 2.2, ...note }, 0.12, (ctx, into, at, end) => {
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(700, at);
    filter.frequency.exponentialRampToValueAtTime(120, end);
    filter.connect(into);
    return [-7, 7].map((detune) => {
      const osc = oscillator(ctx, 'sawtooth', note.freq, detune);
      osc.connect(filter);
      return osc;
    });
  });
}

/** Slow swelling tone for ambient chords. */
export function pad(note: Note): void {
  const length = note.length ?? 8;
  voice({ gain: 0.05, to: 'music', ...note, length }, length * 0.4, (ctx, into) =>
    [-6, 5].map((detune) => {
      const osc = oscillator(ctx, detune < 0 ? 'triangle' : 'sine', note.freq, detune);
      osc.connect(into);
      return osc;
    }),
  );
}

let string: { osc: OscillatorNode; gain: GainNode } | null = null;

/** The stretched-string tone under a finger; null releases it. */
export function tension(stretch: number | null): void {
  const ctx = audio();
  if (stretch === null) {
    if (!string || !ctx) return;
    string.gain.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.04);
    string.osc.stop(ctx.currentTime + 0.3);
    string = null;
    return;
  }
  if (!ctx) return;
  if (!string) {
    if (!claimVoice()) return;
    const osc = oscillator(ctx, 'triangle', 110);
    const gain = ctx.createGain();
    gain.gain.value = 0.0001;
    osc.connect(gain).connect(bus('effects'));
    osc.onended = () => {
      gain.disconnect();
      releaseVoice();
    };
    osc.start();
    string = { osc, gain };
  }
  string.osc.frequency.setTargetAtTime(110 + Math.min(stretch, 500) * 0.7, ctx.currentTime, 0.03);
  string.gain.gain.setTargetAtTime(0.045, ctx.currentTime, 0.05);
}
