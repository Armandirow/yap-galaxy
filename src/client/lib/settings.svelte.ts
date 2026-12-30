export interface Settings {
  reducedMotion: 'auto' | 'on' | 'off';
  muted: boolean;
  master: number;
  music: number;
  effects: number;
  teammate: number;
}

const KEY = 'loom.settings';
const defaults: Settings = { reducedMotion: 'auto', muted: false, master: 0.8, music: 0.6, effects: 0.8, teammate: 0.6 };

function load(): Settings {
  try {
    return { ...defaults, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>) };
  } catch {
    return { ...defaults };
  }
}

export const settings = $state<Settings>(load());
const listeners = new Set<() => void>();

export function onSettings(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function updateSettings(patch: Partial<Settings>): void {
  Object.assign(settings, patch);
  localStorage.setItem(KEY, JSON.stringify(settings));
  for (const listener of listeners) listener();
}

export function isReducedMotion(): boolean {
  if (settings.reducedMotion !== 'auto') return settings.reducedMotion === 'on';
  return matchMedia('(prefers-reduced-motion: reduce)').matches;
}
