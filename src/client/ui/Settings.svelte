<script lang="ts">
  import { settings, updateSettings, type Settings } from '../lib/settings.svelte.ts';

  let { onClose }: { onClose(): void } = $props();

  const sliders = [
    ['master', 'Master'],
    ['music', 'Music'],
    ['effects', 'Effects'],
    ['teammate', 'Teammates'],
  ] as const;
</script>

<div class="panel settings" role="dialog" aria-label="Settings">
  <label class="row">
    <input type="checkbox" checked={settings.muted} onchange={(e) => updateSettings({ muted: e.currentTarget.checked })} />
    Mute
  </label>
  {#each sliders as [key, label] (key)}
    <label>
      {label}
      <input
        type="range" min="0" max="1" step="0.05" value={settings[key]}
        oninput={(e) => updateSettings({ [key]: Number(e.currentTarget.value) })}
      />
    </label>
  {/each}
  <label>
    Reduced motion
    <select
      value={settings.reducedMotion}
      onchange={(e) => updateSettings({ reducedMotion: e.currentTarget.value as Settings['reducedMotion'] })}
    >
      <option value="auto">Follow my device</option>
      <option value="on">On</option>
      <option value="off">Off</option>
    </select>
  </label>
  <button onclick={onClose}>Close</button>
</div>

<style>
  .settings {
    position: absolute;
    z-index: 2;
    top: calc(max(0.5rem, env(safe-area-inset-top)) + 56px);
    right: max(0.75rem, env(safe-area-inset-right));
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    width: min(18rem, calc(100% - 1.5rem));
    padding: 1rem;
  }
  label { display: flex; flex-direction: column; gap: 0.2rem; font-size: 0.9rem; }
  .row { flex-direction: row; align-items: center; gap: 0.6rem; min-height: 44px; }
  input[type='checkbox'] { width: 24px; min-height: 24px; accent-color: var(--violet); }
  input[type='range'] { border: 0; background: none; padding: 0; accent-color: var(--violet); }
  select { min-height: 44px; border-radius: 10px; border: 1px solid var(--violet); background: #16142e; color: var(--text); }
</style>
