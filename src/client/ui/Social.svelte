<script lang="ts">
  import { EMOTES } from '../lib/players.ts';

  let { pinging, onPinging, onEmote }: { pinging: boolean; onPinging(on: boolean): void; onEmote(emote: number): void } =
    $props();

  let open = $state(false);
</script>

<div class="social">
  {#if open}
    <div class="panel choices" role="group" aria-label="Emotes">
      {#each EMOTES as emote, i (i)}
        <button onclick={() => { open = false; onEmote(i); }}>{emote}</button>
      {/each}
    </div>
  {/if}
  {#if pinging}<p>Tap a star to point it out</p>{/if}
  <button aria-pressed={pinging} onclick={() => onPinging(!pinging)}>Ping</button>
  <button aria-label="Emotes" aria-expanded={open} onclick={() => (open = !open)}>☺</button>
</div>

<style>
  .social {
    position: absolute;
    bottom: max(0.75rem, env(safe-area-inset-bottom));
    left: 50%;
    transform: translateX(-50%);
    display: flex;
    gap: 0.4rem;
  }
  button { min-width: 44px; }
  button[aria-pressed='true'] { border-color: var(--amber); color: var(--amber); }
  .choices {
    position: absolute;
    bottom: calc(100% + 0.4rem);
    left: 50%;
    transform: translateX(-50%);
    display: flex;
    gap: 0.25rem;
    padding: 0.35rem;
  }
  p {
    position: absolute;
    bottom: calc(100% + 0.4rem);
    left: 50%;
    transform: translateX(-50%);
    margin: 0;
    white-space: nowrap;
    font-size: 0.85rem;
    color: var(--amber);
  }
</style>
