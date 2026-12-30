<script lang="ts">
  import { onMount } from 'svelte';
  import type { ServerMsg } from '../../shared/protocol.ts';
  import type { Action, GameEvent } from '../../shared/types.ts';
  import { slotsOf } from '../../shared/buildings.ts';
  import { stellarGain } from '../../shared/prestige.ts';
  import { startMusic } from '../audio/music.ts';
  import { chirp, play } from '../audio/sfx.ts';
  import { tension } from '../audio/synth.ts';
  import { game, onServerMsg, openRoom, serverNow, starlightNow } from '../lib/game.svelte.ts';
  import { EMOTES } from '../lib/players.ts';
  import { ERROR_TEXT } from '../lib/messages.ts';
  import type { Net } from '../lib/net.ts';
  import { isReducedMotion, onSettings } from '../lib/settings.svelte.ts';
  import { Scene } from '../scene/Scene.ts';
  import Away from './Away.svelte';
  import Dock from './Dock.svelte';
  import Social from './Social.svelte';
  import Settings from './Settings.svelte';
  import StructurePanel from './StructurePanel.svelte';
  import TopBar from './TopBar.svelte';

  let { code, name, onLeave }: { code: string; name: string; onLeave(): void } = $props();

  let host: HTMLDivElement;
  let scene = $state.raw<Scene | null>(null);
  let toast = $state('');
  let showSettings = $state(false);
  let picked = $state<number | null>(null);
  let docked = $state(false);
  let reborn = $state(0);
  let pinging = $state(false);
  let emotes = $state<{ id: number; who: string; text: string }[]>([]);
  let emoteSeq = 0;
  let spoken = $state('');

  $effect(() => {
    scene?.setPinging(pinging);
  });

  function emoted(playerId: string, emote: number) {
    const id = ++emoteSeq;
    const who = game.world?.players[playerId]?.name ?? 'Someone';
    emotes = [...emotes.slice(-3), { id, who, text: EMOTES[emote]! }];
    setTimeout(() => (emotes = emotes.filter((e) => e.id !== id)), 2500);
  }

  function ping(star: number) {
    pinging = false;
    net?.ping(star);
    if (game.me) scene?.ping(star, game.me);
  }
  let hint = $state('');
  let net: Net | null = null;

  const act = (action: Action) => {
    if (game.world) net?.act(action, game.world.prestiges);
  };

  // The world changes in place, so each message is noticed through its version.
  const structures = $derived(game.version && game.world ? Object.values(game.world.structures) : []);
  const freeSlots = $derived(
    game.version ? structures.reduce((n, s) => n + slotsOf(s.stars.length) - s.buildings.length, 0) : 0,
  );
  const canRebirth = $derived(game.version && game.world ? stellarGain(game.world) > 0 : false);
  const open = $derived(picked !== null && game.version && game.world?.structures[picked] ? picked : null);

  function show(structure: number) {
    docked = false;
    picked = structure;
    scene?.focus(structure);
  }

  /** The Build button: the biggest structure that still has room, or else the first. */
  function build() {
    if (open !== null) {
      picked = null;
      return;
    }
    const room = structures
      .filter((s) => s.buildings.length < slotsOf(s.stars.length))
      .sort((a, b) => b.stars.length - a.stars.length);
    const first = room[0] ?? structures[0];
    if (first) return show(first.id);
    hint = 'Close a loop of three stars, then build inside it';
    setTimeout(() => (hint = ''), 3000);
  }

  function cycle(step: number) {
    const at = structures.findIndex((s) => s.id === open);
    const next = structures[(at + step + structures.length) % structures.length];
    if (next) show(next.id);
  }

  onMount(() => {
    let gone = false;
    // Events arrive before the snapshot that contains what they describe, so hold them until it lands.
    let waiting: GameEvent[] = [];

    const stopListening = onServerMsg((msg: ServerMsg) => {
      if (msg.t === 'events') {
        waiting.push(...msg.events);
      } else if (msg.t === 'ping') {
        scene?.ping(msg.star, msg.playerId);
        chirp(scene?.panAt(msg.star) ?? 0);
      } else if (msg.t === 'emote') {
        emoted(msg.playerId, msg.emote);
      } else if (msg.t === 'presence') {
        scene?.presence(msg);
      } else if (msg.t === 'welcome' || msg.t === 'world' || msg.t === 'delta') {
        scene?.setWorld(game.world!, game.me!);
        const events = waiting;
        waiting = [];
        if (msg.t !== 'welcome') for (const e of events) announce(e);
      }
    });

    function sound(e: GameEvent, mine: boolean) {
      if (game.world) play(e, { mine, world: game.world, panAt: (star) => scene?.panAt(star) ?? 0 });
    }

    function announce(e: GameEvent) {
      scene?.event(e);
      if (e.t === 'structure') spoken = `A structure of ${game.world?.structures[e.id]?.stars.length ?? 3} stars woke`;
      if (e.t === 'prestiged') {
        reborn++;
        picked = null;
        hint = `A new sky, and ${e.gain} stellar for the team`;
        setTimeout(() => (hint = ''), 4000);
      }
      const mine = 'by' in e && e.by === game.me;
      // Your own clicks were already heard the moment you made them.
      if (!((e.t === 'clicked' || e.t === 'earned') && mine)) sound(e, mine);
    }

    const stopWatching = onSettings(() => scene?.setReducedMotion(isReducedMotion()));
    const lowPower = matchMedia('(pointer: coarse)').matches;
    void Scene.create(host, {
      reducedMotion: isReducedMotion(),
      lowPower,
      onAction: act,
      onPing: ping,
      onPick: (structure) => {
        picked = structure;
        docked = false;
      },
      now: serverNow,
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
    const stopMusic = startMusic(() => scene?.visibleStructureHeights() ?? []);
    if (new URLSearchParams(location.search).has('e2e')) {
      window.__loom = { screenPos: (id) => scene!.screenPos(id), world: () => (scene ? game.world : null) };
    }

    return () => {
      gone = true;
      stopListening();
      stopWatching();
      stopMusic();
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

  {#if open !== null}
    <StructurePanel id={open} onAct={act} onCycle={cycle} onClose={() => (picked = null)} />
  {/if}

  <button class={['build', { ready: freeSlots > 0 }]} aria-expanded={open !== null} onclick={build}>
    Build{#if freeSlots > 0}<span class="count">{freeSlots}</span>{/if}
  </button>

  {#if docked}
    <Dock {code} onAct={act} onClose={() => (docked = false)} />
  {/if}

  <button
    class={['upgrades', { ready: canRebirth }]}
    aria-expanded={docked}
    onclick={() => {
      docked = !docked;
      picked = null;
    }}
  >
    Upgrades
  </button>

  {#key reborn}
    {#if reborn > 0}<div class="rebirth" aria-hidden="true"></div>{/if}
  {/key}

  <Social
    {pinging}
    onPinging={(on) => (pinging = on)}
    onEmote={(emote) => {
      net?.emote(emote);
      if (game.me) emoted(game.me, emote);
    }}
  />

  <p class="spoken" aria-live="polite">{spoken}</p>

  <ul class="emotes" aria-live="polite">
    {#each emotes as e (e.id)}<li>{e.who} {e.text}</li>{/each}
  </ul>

  <p class="toast" role="status" aria-live="polite">{toast || hint}</p>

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
  .upgrades {
    position: absolute;
    right: max(0.75rem, env(safe-area-inset-right));
    bottom: max(0.75rem, env(safe-area-inset-bottom));
  }
  .upgrades.ready { border-color: var(--amber); color: var(--amber); }
  /* The old sky flashes out as the new one arrives. */
  .rebirth {
    position: absolute;
    inset: 0;
    z-index: 3;
    pointer-events: none;
    background: radial-gradient(circle, #f4f1ff, #7b5cff 40%, #0b0a1a 75%);
    animation: rebirth 1.6s ease-out forwards;
  }
  @keyframes rebirth {
    from { opacity: 1; transform: scale(1.4); }
    to { opacity: 0; transform: scale(1); }
  }
  @media (prefers-reduced-motion: reduce) {
    .rebirth { animation-name: rebirth-fade; }
  }
  @keyframes rebirth-fade {
    from { opacity: 0.8; }
    to { opacity: 0; }
  }
  .build {
    position: absolute;
    left: max(0.75rem, env(safe-area-inset-left));
    bottom: max(0.75rem, env(safe-area-inset-bottom));
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }
  @media (max-width: 560px) {
    .build[aria-expanded='true'] { display: none; }
    .room:has(:global(.sheet)) .upgrades:not([aria-expanded='true']) { display: none; }
    .upgrades[aria-expanded='true'] { display: none; }
    .room:has(:global(.sheet)) :global(.social), .room:has(:global(.sheet)) .toast { display: none; }
  }
  .build.ready { border-color: var(--amber); }
  .count {
    min-width: 1.5rem;
    border-radius: 999px;
    background: var(--amber);
    color: var(--void);
    font-family: var(--mono);
    font-size: 0.85rem;
  }
  .spoken { position: absolute; width: 1px; height: 1px; margin: 0; overflow: hidden; clip-path: inset(50%); }
  .emotes {
    position: absolute;
    top: 4.5rem;
    left: 0.75rem;
    margin: 0;
    padding: 0;
    list-style: none;
    pointer-events: none;
    font-size: 1.1rem;
  }
  .status, .toast {
    position: absolute;
    left: 50%;
    transform: translateX(-50%);
    margin: 0;
    white-space: nowrap;
    color: var(--ice);
    pointer-events: none;
  }
  .status { bottom: calc(max(1rem, env(safe-area-inset-bottom)) + 3.5rem); }
  .toast { z-index: 2; bottom: calc(max(1rem, env(safe-area-inset-bottom)) + 5rem); color: var(--amber); }
  .cover { position: absolute; inset: 0; display: grid; place-items: center; background: rgba(11, 10, 26, 0.8); }
  .cover .panel { display: flex; flex-direction: column; gap: 0.75rem; padding: 1.25rem; text-align: center; }
</style>
