<script lang="ts">
  import { game } from '../lib/game.svelte.ts';
  import { cssColor, PLAYER_COLORS, PLAYER_SHAPES, shapePoints } from '../lib/players.ts';

  // The world changes in place, so each message is noticed through its version.
  const weavers = $derived.by(() => {
    const world = game.version ? game.world : null;
    if (!world) return [];
    return Object.values(world.players)
      .map((p) => ({ ...p, here: world.connected.includes(p.id), me: p.id === game.me }))
      .sort((a, b) => Number(b.here) - Number(a.here) || a.name.localeCompare(b.name));
  });

  const link = location.origin + location.pathname;
  const points = (color: number) => shapePoints(color, 7).map((v) => v.toFixed(1)).join(' ');
</script>

<ul>
  {#each weavers as w (w.id)}
    <li class={{ away: !w.here }}>
      <svg viewBox="-10 -10 20 20" width="20" height="20" role="img" aria-label={PLAYER_SHAPES[w.color]}>
        <polygon points={points(w.color)} fill={cssColor(PLAYER_COLORS[w.color]!)} />
      </svg>
      <span>{w.name}{w.me ? ' (you)' : ''}</span>
      <small>{w.here ? 'here' : 'away'}</small>
    </li>
  {/each}
</ul>

<label>
  Invite link
  <input readonly value={link} onfocus={(e) => e.currentTarget.select()} />
</label>

<style>
  ul { margin: 0.6rem 0; padding: 0; list-style: none; }
  li { display: flex; align-items: center; gap: 0.5rem; padding: 0.3rem 0; }
  li span { flex: 1; overflow-wrap: anywhere; }
  li.away { opacity: 0.55; }
  label { display: flex; flex-direction: column; gap: 0.25rem; font-size: 0.85rem; }
  input { width: 100%; min-width: 0; }
</style>
