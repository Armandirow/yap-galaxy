<script lang="ts">
  import { onMount } from 'svelte';
  import { production, weaveProgress } from '../../shared/economy.ts';
  import { formatNumber } from '../../shared/format.ts';
  import { game, starlightNow } from '../lib/game.svelte.ts';
  import { settings, updateSettings } from '../lib/settings.svelte.ts';

  let starlight = $state(0);
  let manualLink = $state(false);
  let copied = $state(false);

  const rate = $derived(game.state ? production(game.state) : 0);
  const weave = $derived(game.state ? weaveProgress(game.state) : null);

  onMount(() => {
    const timer = setInterval(() => (starlight = starlightNow()), 100);
    return () => clearInterval(timer);
  });

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(location.origin + location.pathname);
      copied = true;
      setTimeout(() => (copied = false), 1500);
    } catch {
      // Plain http on a local network has no clipboard: offer the text to select.
      manualLink = !manualLink;
    }
  }
</script>

<header class="bar">
  <div class="pool" data-counter>
    <span class="amount" data-testid="starlight">{formatNumber(starlight)}</span>
    <span class="rate">+{formatNumber(rate, 1)}/s</span>
  </div>
  {#if weave}
    <div class="weave">woven {weave.woven} / {weave.needed}</div>
  {/if}
  <button onclick={copyLink}>{copied ? 'Copied' : 'Copy link'}</button>
  <button aria-pressed={!settings.muted} onclick={() => updateSettings({ muted: !settings.muted })}>
    {settings.muted ? 'Sound off' : 'Sound on'}
  </button>
  {#if manualLink}
    <input
      class="link"
      readonly
      value={location.origin + location.pathname}
      aria-label="Room link"
      onfocus={(e) => e.currentTarget.select()}
    />
  {/if}
</header>

<style>
  .bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem 0.75rem;
    padding: max(0.5rem, env(safe-area-inset-top)) max(0.75rem, env(safe-area-inset-right)) 0.5rem
      max(0.75rem, env(safe-area-inset-left));
    background: rgba(11, 10, 26, 0.85);
    border-bottom: 1px solid rgba(123, 92, 255, 0.35);
  }
  .pool { display: flex; align-items: baseline; gap: 0.5rem; margin-right: auto; }
  .amount, .rate, .weave { font-family: var(--mono); font-variant-numeric: tabular-nums; }
  .amount { font-size: 1.6rem; color: var(--amber); }
  .rate, .weave { font-size: 0.85rem; color: var(--ice); }
  .link { flex-basis: 100%; }
</style>
