<script lang="ts">
  import { onMount } from 'svelte';
  import { BOOST_STEP, BUILDINGS, PULSE_CLICKS, PULSE_MS } from '../../shared/balance.ts';
  import { levelCost, slotsOf } from '../../shared/buildings.ts';
  import { structureRate } from '../../shared/economy.ts';
  import { formatNumber } from '../../shared/format.ts';
  import type { Action, Building, BuildingKind } from '../../shared/types.ts';
  import { game, starlightNow } from '../lib/game.svelte.ts';

  let { id, onAct, onCycle, onClose }: {
    id: number; onAct(action: Action): void; onCycle(step: number): void; onClose(): void;
  } = $props();

  const NAMES: Record<BuildingKind, string> = {
    pulsar: 'Click generator', booster: 'Booster', prism: 'Prism', spindle: 'Spindle',
  };

  let funds = $state(0);
  onMount(() => {
    funds = starlightNow();
    const timer = setInterval(() => (funds = starlightNow()), 200);
    return () => clearInterval(timer);
  });

  // The world changes in place, so each message is noticed through its version.
  const view = $derived.by(() => {
    const world = game.version ? game.world : null;
    const s = world?.structures[id];
    if (!world || !s) return null;
    const auto = 2 ** world.upgrades.auto;
    return {
      stars: s.stars.length,
      rate: structureRate(world, s),
      slots: slotsOf(s.stars.length),
      auto,
      buildings: s.buildings.map((b) => ({ ...b })),
      count: Object.keys(world.structures).length,
    };
  });

  function effect(kind: BuildingKind, level: number, auto: number): string {
    switch (kind) {
      case 'pulsar':
        return `${formatNumber(PULSE_CLICKS * 2 ** (level - 1) * auto)} clicks every ${PULSE_MS / 1000} s on the nearest locked star`;
      case 'booster':
        return `+${100 * BOOST_STEP * level}% Starlight for every neighbour sharing a star`;
      case 'prism':
        return `+${50 * level}% Starlight from this structure`;
      case 'spindle':
        return `links from here reach ${60 * level} further`;
    }
  }

  const improveCost = (b: Building) => levelCost(b.kind, b.level + 1);
  const kinds = Object.keys(NAMES) as BuildingKind[];
</script>

{#if view}
  <section class="panel sheet" aria-label="Structure">
    <header>
      {#if view.count > 1}<button aria-label="Previous structure" onclick={() => onCycle(-1)}>‹</button>{/if}
      <h2>{view.stars} stars · <span class="rate">+{formatNumber(view.rate, 1)}/s</span></h2>
      {#if view.count > 1}<button aria-label="Next structure" onclick={() => onCycle(1)}>›</button>{/if}
      <button aria-label="Close" onclick={onClose}>✕</button>
    </header>
    <p class="slots">{view.buildings.length} of {view.slots} {view.slots === 1 ? 'slot' : 'slots'} used</p>

    {#each view.buildings as b, slot (slot)}
      <div class="row">
        <div class="what">
          <strong>{NAMES[b.kind]} · level {b.level}</strong>
          <span>{effect(b.kind, b.level, view.auto)}</span>
        </div>
        {#if b.level < BUILDINGS[b.kind].levels}
          <button class="primary" disabled={funds < improveCost(b)} onclick={() => onAct({ t: 'improve', structure: id, slot })}>
            Upgrade · {formatNumber(improveCost(b))}
          </button>
        {:else}
          <span class="max">max</span>
        {/if}
        <button
          aria-label={`Demolish ${NAMES[b.kind]}, returns ${formatNumber(b.spent / 2)}`}
          title={`Demolish, returns ${formatNumber(b.spent / 2)}`}
          onclick={() => onAct({ t: 'demolish', structure: id, slot })}
        >⌫</button>
      </div>
    {/each}

    {#if view.buildings.length < view.slots}
      {#each kinds as kind (kind)}
        <button class="row choice" disabled={funds < levelCost(kind, 1)} onclick={() => onAct({ t: 'build', structure: id, kind })}>
          <span class="what">
            <strong>Build {NAMES[kind]}</strong>
            <span>{effect(kind, 1, view.auto)}</span>
          </span>
          <span class="cost">{formatNumber(levelCost(kind, 1))}</span>
        </button>
      {/each}
    {:else}
      <p class="slots">A loop with more stars has more slots (one per three, five at most).</p>
    {/if}
  </section>
{/if}

<style>
  .sheet {
    position: absolute;
    z-index: 1;
    right: 0.75rem;
    top: 4.5rem;
    width: 21rem;
    max-height: calc(100% - 5.5rem);
    overflow-y: auto;
    padding: 0.75rem;
  }
  header { display: flex; align-items: center; gap: 0.4rem; }
  header button { min-width: 44px; padding: 0; }
  h2 { flex: 1; margin: 0; font-size: 1rem; }
  .rate, .cost { font-family: var(--mono); color: var(--amber); }
  .slots { margin: 0.4rem 0; font-size: 0.85rem; color: var(--ice); }
  .row { display: flex; align-items: center; gap: 0.5rem; width: 100%; margin-top: 0.4rem; text-align: left; }
  .what { flex: 1; display: flex; flex-direction: column; }
  .what span { font-size: 0.8rem; opacity: 0.8; }
  .max { font-family: var(--mono); font-size: 0.8rem; color: var(--ice); }
  @media (max-width: 560px) {
    .sheet {
      left: 0;
      right: 0;
      top: auto;
      bottom: 0;
      width: auto;
      max-height: 55%;
      border-radius: 16px 16px 0 0;
      padding-bottom: max(0.75rem, env(safe-area-inset-bottom));
    }
  }
</style>
