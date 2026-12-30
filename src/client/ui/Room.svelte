<script lang="ts">
  import { onMount } from 'svelte';
  import type { ServerMsg } from '../../shared/protocol.ts';
  import type { GameEvent } from '../../shared/types.ts';
  import { play } from '../audio/sfx.ts';
  import { tension } from '../audio/synth.ts';
  import { game, onServerMsg, openRoom, starlightNow } from '../lib/game.svelte.ts';
  import { ERROR_TEXT } from '../lib/messages.ts';
  import type { Net } from '../lib/net.ts';
  import { isReducedMotion, onSettings } from '../lib/settings.svelte.ts';
  import { Scene } from '../scene/Scene.ts';
  import Away from './Away.svelte';
  import Settings from './Settings.svelte';
  import TopBar from './TopBar.svelte';

  let { code, name, onLeave }: { code: string; name: string; onLeave(): void } = $props();

  let host: HTMLDivElement;
  let scene = $state.raw<Scene | null>(null);
  let toast = $state('');
  let showSettings = $state(false);

  onMount(() => {
    let net: Net | null = null;
    let gone = false;
    // Events arrive before the snapshot that contains what they describe, so hold them until it lands.
    let waiting: GameEvent[] = [];

    const stopListening = onServerMsg((msg: ServerMsg) => {
      if (msg.t === 'events') {
        waiting.push(...msg.events);
      } else if (msg.t === 'presence') {
        scene?.presence(msg);
      } else if (msg.t === 'welcome' || msg.t === 'world' || msg.t === 'delta') {
        scene?.setWorld(game.world!, game.me!);
        const events = waiting;
        waiting = [];
        if (msg.t !== 'welcome') for (const e of events) show(e);
      }
    });

    function sound(e: GameEvent, mine: boolean) {
      if (game.world) play(e, { mine, world: game.world, panAt: (star) => scene?.panAt(star) ?? 0 });
    }

    function show(e: GameEvent) {
      scene?.event(e);
      const mine = 'by' in e && e.by === game.me;
      // Your own clicks were already heard the moment you made them.
      if (!((e.t === 'clicked' || e.t === 'earned') && mine)) sound(e, mine);
    }

    const stopWatching = onSettings(() => scene?.setReducedMotion(isReducedMotion()));
    const lowPower = matchMedia('(pointer: coarse)').matches;
    void Scene.create(host, {
      reducedMotion: isReducedMotion(),
      lowPower,
      onAction: (action) => {
        if (game.world) net?.act(action, game.world.prestiges);
      },
      onClick: (star, earns) => {
        if (!game.me) return;
        sound(earns ? { t: 'earned', star, by: game.me, amount: 0 } : { t: 'clicked', star, by: game.me }, true);
      },
      onStretch: tension,
      onPresence: (x, y, drag) => net?.presence(x, y, drag),
      starlight: starlightNow,
    }).then((created) => {
      if (gone) return created.destroy();
      scene = created;
      if (game.world) created.setWorld(game.world, game.me!);
    });
    net = openRoom(code, name);
    if (new URLSearchParams(location.search).has('e2e')) {
      window.__loom = { screenPos: (id) => scene!.screenPos(id), world: () => (scene ? game.world : null) };
    }

    return () => {
      gone = true;
      stopListening();
      stopWatching();
      net?.close();
      scene?.destroy();
      delete window.__loom;
    };
  });

  $effect(() => {
    scene?.setPending(game.pending);
  });

  $effect(() => {
    if (!game.errorCount || !game.lastError) return;
    toast = ERROR_TEXT[game.lastError];
    const timer = setTimeout(() => (toast = ''), 2000);
    return () => clearTimeout(timer);
  });

  const fatalText = {
    not_found: 'This sky does not exist.',
    full: 'This sky already has six weavers.',
    version: 'The game was updated. Reload to continue.',
  };
</script>

<div class="room">
  <TopBar onSettings={() => (showSettings = !showSettings)} onCentre={() => scene?.centre()} />
  <div class="sky" bind:this={host}></div>

  {#if showSettings}
    <Settings onClose={() => (showSettings = false)} />
  {/if}

  {#if game.away && !game.fatal}
    <Away away={game.away} onClose={() => (game.away = null)} />
  {/if}

  <p class="toast" role="status" aria-live="polite">{toast}</p>

  {#if game.fatal}
    <div class="cover">
      <div class="panel" role="alert">
        <p>{fatalText[game.fatal]}</p>
        <button onclick={() => location.reload()}>Reload</button>
        <button onclick={onLeave}>Back home</button>
      </div>
    </div>
  {:else if game.status !== 'open'}
    <p class="status" role="status">{game.version > 0 ? 'Reconnecting…' : 'Finding the sky…'}</p>
  {/if}
</div>

<style>
  .room { position: fixed; inset: 0; display: flex; flex-direction: column; }
  .sky {
    flex: 1;
    position: relative;
    min-height: 0;
    overflow: hidden;
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
  }
  .sky :global(canvas) { display: block; position: absolute; inset: 0; }
  .status, .toast {
    position: absolute;
    left: 50%;
    transform: translateX(-50%);
    margin: 0;
    white-space: nowrap;
    color: var(--ice);
    pointer-events: none;
  }
  .status { bottom: max(1rem, env(safe-area-inset-bottom)); }
  .toast { bottom: calc(max(1rem, env(safe-area-inset-bottom)) + 2rem); color: var(--amber); }
  .cover { position: absolute; inset: 0; display: grid; place-items: center; background: rgba(11, 10, 26, 0.8); }
  .cover .panel { display: flex; flex-direction: column; gap: 0.75rem; padding: 1.25rem; text-align: center; }
</style>
