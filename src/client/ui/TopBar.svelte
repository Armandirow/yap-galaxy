<script lang="ts">
  import { onMount } from 'svelte';
  import { production } from '../../shared/economy.ts';
  import { formatNumber } from '../../shared/format.ts';
  import { game, starlightNow } from '../lib/game.svelte.ts';
  import { settings, updateSettings } from '../lib/settings.svelte.ts';

  let { onSettings, onCentre }: { onSettings(): void; onCentre(): void } = $props();

  let starlight = $state(0);
  let manualLink = $state(false);
  let copied = $state(false);

  // The world changes in place, so each message is noticed through its version.
  const rate = $derived(game.version && game.world ? production(game.world) : 0);
  const unlocked = $derived(game.version && game.world ? game.world.runUnlocked : 0);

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
    <span class="rate" data-testid="rate">+{formatNumber(rate, 1)}/s</span>
  </div>
  <div class="unlocked" data-testid="unlocked">{formatNumber(unlocked)} <span class="word">{unlocked === 1 ? 'star' : 'stars'}&nbsp;</span>unlocked</div>
  <button class="sound" aria-label="Back to the centre" onclick={onCentre}>
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2">
      <circle cx="12" cy="12" r="4" /><path d="M12 2v4m0 12v4M2 12h4m12 0h4" />
    </svg>
  </button>
  <button class="copy" aria-label="Copy link" onclick={copyLink}>
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2">
      {#if copied}<path d="m5 13 4 4L19 7" />{:else}<path d="M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1" />{/if}
    </svg>
    <span class="word">{copied ? 'Copied' : 'Copy link'}</span>
  </button>
  <button
    class="sound"
    aria-label={settings.muted ? 'Turn sound on' : 'Mute sound'}
    aria-pressed={!settings.muted}
    onclick={() => updateSettings({ muted: !settings.muted })}
  >
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2">
      <path d="M4 9v6h4l5 4V5L8 9H4Z" />
      {#if settings.muted}<path d="m16 9 5 6m0-6-5 6" />{:else}<path d="M16 8.5a5 5 0 0 1 0 7M19 6a9 9 0 0 1 0 12" />{/if}
    </svg>
  </button>
  <button class="sound" aria-label="Settings" onclick={onSettings}>
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2">
      <path d="M4 7h9m4 0h3M4 17h3m4 0h9" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="17" r="2" />
    </svg>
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
  .amount, .rate, .unlocked { font-family: var(--mono); font-variant-numeric: tabular-nums; }
  .amount { font-size: 1.6rem; color: var(--amber); }
  .rate, .unlocked { font-size: 0.85rem; color: var(--ice); }
  .link { flex-basis: 100%; }
  .sound { display: grid; place-items: center; min-width: 44px; padding: 0; }
  .copy { display: flex; align-items: center; justify-content: center; gap: 0.4rem; min-width: 44px; }
  @media (max-width: 560px) {
    .bar { gap: 0.4rem; }
    .word { display: none; }
    .copy { padding: 0; }
  }
</style>
