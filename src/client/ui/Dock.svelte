<script lang="ts">
  import { UPGRADES } from '../../shared/balance.ts';
  import { formatNumber } from '../../shared/format.ts';
  import { starsFor, stellarGain, upgradeCost } from '../../shared/prestige.ts';
  import type { Action, UpgradeId } from '../../shared/types.ts';
  import { game } from '../lib/game.svelte.ts';
  import Board from './Board.svelte';
  import TeamTab from './TeamTab.svelte';

  let { code, onAct, onClose }: { code: string; onAct(action: Action): void; onClose(): void } = $props();

  const TABS = { upgrades: 'Upgrades', team: 'Team', scores: 'Scores' };
  let tab = $state<keyof typeof TABS>('upgrades');
  const teamName = $derived(game.version && game.world ? game.world.teamName : '');

  let asking = $state(false);

  const UPGRADE_TEXT: Record<UpgradeId, [string, string]> = {
    click: ['Stronger clicks', 'Doubles what a click opens and earns'],
    auto: ['Faster generators', 'Doubles what click generators send'],
    yield: ['Richer structures', '+25% Starlight from structures'],
    reach: ['Longer links', '+20 link length and click reach'],
    start: ['Head start', '+4 open stars in each new sky'],
  };

  // The world changes in place, so each message is noticed through its version.
  const view = $derived.by(() => {
    const world = game.version ? game.world : null;
    if (!world) return null;
    const gain = stellarGain(world);
    return {
      stellar: world.stellar,
      gain,
      unlocked: world.runUnlocked,
      next: starsFor(gain + 1),
      upgrades: (Object.keys(UPGRADE_TEXT) as UpgradeId[]).map((id) => ({
        id, level: world.upgrades[id], cost: upgradeCost(world, id),
      })),
    };
  });
</script>

{#if view}
  <section class="panel sheet" aria-label="Team menu">
    <header>
      <nav>
        {#each Object.entries(TABS) as [key, label] (key)}
          <button aria-pressed={tab === key} onclick={() => (tab = key as keyof typeof TABS)}>{label}</button>
        {/each}
      </nav>
      <button aria-label="Close" onclick={onClose}>✕</button>
    </header>

    {#if tab === 'team'}
      <TeamTab />
    {:else if tab === 'scores'}
      <Board {code} {teamName} onRename={(name) => onAct({ t: 'name', name })} />
    {:else}
    <h2><span class="stellar">{view.stellar} stellar</span></h2>
    {#each view.upgrades as u (u.id)}
      <div class="row">
        <div class="what">
          <strong>{UPGRADE_TEXT[u.id][0]} · {u.level}/{UPGRADES[u.id]}</strong>
          <span>{UPGRADE_TEXT[u.id][1]}</span>
        </div>
        {#if u.cost === null}
          <span class="stellar">max</span>
        {:else}
          <button disabled={view.stellar < u.cost} onclick={() => onAct({ t: 'buy', upgrade: u.id })}>
            {u.cost} stellar
          </button>
        {/if}
      </div>
    {/each}

    <div class="reborn">
      {#if asking && view.gain > 0}
        <p role="alert">
          The sky, its links, structures, buildings and Starlight are lost for everyone in this room. Stellar, upgrades and
          records stay.
        </p>
        <button class="primary" onclick={() => { asking = false; onAct({ t: 'prestige' }); }}>
          Yes, rebirth for {view.gain} stellar
        </button>
        <button onclick={() => (asking = false)}>Keep this sky</button>
      {:else}
        <button class="primary" disabled={view.gain < 1} onclick={() => (asking = true)}>
          Rebirth the sky · +{view.gain} stellar
        </button>
        <p>
          {formatNumber(view.unlocked)} stars this sky. {view.gain < 1 ? 'The first stellar' : 'One more'} at
          {formatNumber(view.next)}.
        </p>
      {/if}
    </div>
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
    max-height: calc(100% - 8.5rem);
    overflow-y: auto;
    padding: 0.75rem;
  }
  header { display: flex; align-items: center; gap: 0.4rem; }
  header button { min-width: 44px; padding: 0; }
  h2 { margin: 0.6rem 0 0; font-size: 1rem; }
  nav { flex: 1; display: flex; gap: 0.4rem; }
  nav button[aria-pressed='true'] { background: #5a3fd6; border-color: var(--ice); }
  .stellar { font-family: var(--mono); color: var(--ice); }
  .row { display: flex; align-items: center; gap: 0.5rem; margin-top: 0.5rem; }
  .what { flex: 1; display: flex; flex-direction: column; }
  .what span, p { font-size: 0.8rem; opacity: 0.8; }
  .reborn { display: flex; flex-direction: column; gap: 0.4rem; margin-top: 0.75rem; }
  p { margin: 0; }
  @media (max-width: 560px) {
    .sheet {
      left: 0;
      right: 0;
      top: auto;
      bottom: 0;
      width: auto;
      max-height: 65%;
      border-radius: 16px 16px 0 0;
      padding-bottom: max(0.75rem, env(safe-area-inset-bottom));
    }
  }
</style>
