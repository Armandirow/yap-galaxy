<script lang="ts">
  import { onMount } from 'svelte';
  import type { BoardRow } from '../../shared/board.ts';
  import { formatNumber } from '../../shared/format.ts';
  import type { RunRecord } from '../../shared/types.ts';

  let { code, teamName, onRename }: { code?: string; teamName?: string; onRename?(name: string): void } = $props();

  let rows = $state.raw<(BoardRow & { you: boolean })[] | null>(null);
  let draft = $state<string | null>(null);

  onMount(() => {
    let gone = false;
    async function load() {
      try {
        const res = await fetch(code ? `/api/board?code=${code}` : '/api/board');
        if (res.ok && !gone) rows = await res.json();
      } catch {
        // The next round tries again.
      }
    }
    void load();
    const timer = setInterval(load, 5000);
    return () => {
      gone = true;
      clearInterval(timer);
    };
  });

  function rename(event: SubmitEvent) {
    event.preventDefault();
    const name = draft?.trim();
    if (name) onRename?.(name);
    draft = null;
  }

  const run = (r: RunRecord) =>
    `${formatNumber(r.unlocked)} stars · loop of ${r.largest} · ${r.players} ${r.players === 1 ? 'weaver' : 'weavers'}`;
</script>

{#if onRename}
  <form onsubmit={rename}>
    <label>
      Team name
      <input value={draft ?? teamName} oninput={(e) => (draft = e.currentTarget.value)} maxlength="24" />
    </label>
    <button type="submit" disabled={!draft?.trim()}>Rename</button>
  </form>
{/if}

{#if rows === null}
  <p>Loading…</p>
{:else if rows.length === 0}
  <p>No team yet. Open ten stars in one sky to be listed.</p>
{:else}
  <ol>
    {#each rows as row, i (i)}
      <li class={{ you: row.you }}>
        <strong>{i + 1}. {row.team}{row.you ? ' (you)' : ''}</strong>
        <span>Best: {run(row.best)}</span>
        <span>Now: {run(row.current)}{row.prestiges > 0 ? ` · reborn ${row.prestiges}×` : ''}</span>
      </li>
    {/each}
  </ol>
{/if}

<style>
  form { display: flex; align-items: flex-end; gap: 0.4rem; margin-top: 0.6rem; }
  label { flex: 1; display: flex; flex-direction: column; gap: 0.25rem; font-size: 0.85rem; }
  input { width: 100%; min-width: 0; }
  p { font-size: 0.85rem; opacity: 0.8; }
  ol { margin: 0.6rem 0 0; padding: 0; list-style: none; }
  li { display: flex; flex-direction: column; padding: 0.4rem 0.5rem; border-radius: 8px; overflow-wrap: anywhere; }
  li.you { background: rgba(123, 92, 255, 0.25); }
  span { font-size: 0.8rem; opacity: 0.85; }
</style>
