<script lang="ts">
  import { onMount } from 'svelte';
  import { game, openRoom } from '../lib/game.svelte.ts';
  import TopBar from './TopBar.svelte';

  let { code, name, onLeave }: { code: string; name: string; onLeave(): void } = $props();

  onMount(() => {
    const net = openRoom(code, name);
    return () => net.close();
  });

  const fatalText = {
    not_found: 'This sky does not exist.',
    full: 'This sky already has six weavers.',
    version: 'The game was updated. Reload to continue.',
  };
</script>

<div class="room">
  <TopBar />
  <div class="sky"></div>

  {#if game.fatal}
    <div class="cover">
      <div class="panel" role="alert">
        <p>{fatalText[game.fatal]}</p>
        <button onclick={() => location.reload()}>Reload</button>
        <button onclick={onLeave}>Back home</button>
      </div>
    </div>
  {:else if game.status !== 'open'}
    <p class="status" role="status">{game.state ? 'Reconnecting…' : 'Finding the sky…'}</p>
  {/if}
</div>

<style>
  .room { position: fixed; inset: 0; display: flex; flex-direction: column; }
  .sky { flex: 1; position: relative; min-height: 0; overflow: hidden; touch-action: none; }
  .status {
    position: absolute;
    bottom: max(1rem, env(safe-area-inset-bottom));
    left: 50%;
    transform: translateX(-50%);
    margin: 0;
    color: var(--ice);
    pointer-events: none;
  }
  .cover { position: absolute; inset: 0; display: grid; place-items: center; background: rgba(11, 10, 26, 0.8); }
  .cover .panel { display: flex; flex-direction: column; gap: 0.75rem; padding: 1.25rem; text-align: center; }
</style>
