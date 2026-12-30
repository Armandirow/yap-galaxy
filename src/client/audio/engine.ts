import { onSettings, settings } from '../lib/settings.svelte.ts';

export type Bus = 'music' | 'effects' | 'teammate';
const MAX_VOICES = 24;

let context: AudioContext | null = null;
let master: GainNode;
let buses: Record<Bus, GainNode>;
let voices = 0;

function applyVolumes(): void {
  if (!context) return;
  const at = context.currentTime;
  master.gain.setTargetAtTime(settings.muted ? 0 : settings.master, at, 0.03);
  for (const name of ['music', 'effects', 'teammate'] as const) buses[name].gain.setTargetAtTime(settings[name], at, 0.03);
}

/** Creates or wakes the audio context. Browsers only allow this from a user gesture. */
export function unlock(): void {
  if (!context) {
    context = new AudioContext();
    const limiter = context.createDynamicsCompressor();
    master = context.createGain();
    master.connect(limiter).connect(context.destination);
    const bus = () => {
      const gain = context!.createGain();
      gain.connect(master);
      return gain;
    };
    buses = { music: bus(), effects: bus(), teammate: bus() };
    onSettings(applyVolumes);
    applyVolumes();
  }
  // iOS reports "interrupted" after a call or app switch, which also needs a resume.
  if (context.state !== 'running') void context.resume().catch(() => {});
}

/** The context, once unlocked and running. */
export function audio(): AudioContext | null {
  return context?.state === 'running' ? context : null;
}

export function bus(name: Bus): GainNode {
  return buses[name];
}

export function claimVoice(): boolean {
  if (voices >= MAX_VOICES) return false;
  voices++;
  return true;
}

export function releaseVoice(): void {
  voices = Math.max(0, voices - 1);
}
