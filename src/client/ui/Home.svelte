<script lang="ts">
  import Board from './Board.svelte';

  let { invited, name, onEnter }: { invited: string | null; name: string; onEnter(code: string, name: string): void } =
    $props();

  // The fields start from the props once and are then the player's to edit.
  // svelte-ignore state_referenced_locally
  let nickname = $state(name);
  let joinCode = $state('');
  let problem = $state('');
  let busy = $state(false);

  function ready(): string | null {
    const trimmed = nickname.trim();
    problem = trimmed ? '' : 'Choose a nickname first.';
    return trimmed || null;
  }

  async function create() {
    const who = ready();
    if (!who) return;
    busy = true;
    try {
      const res = await fetch('/api/rooms', { method: 'POST' });
      if (res.status === 429) problem = 'Too many new skies from here. Try again later.';
      else if (!res.ok) problem = 'Could not create a sky. Try again.';
      else onEnter(((await res.json()) as { code: string }).code, who);
    } catch {
      problem = 'The server cannot be reached.';
    } finally {
      busy = false;
    }
  }

  function join(event: SubmitEvent) {
    event.preventDefault();
    const who = ready();
    if (!who) return;
    const code = invited ?? /[A-Z2-7]{10}/.exec(joinCode.toUpperCase())?.[0];
    if (code) onEnter(code, who);
    else problem = 'A room code is ten letters and numbers.';
  }
</script>

<main class="home">
  <h1>Constellation Loom</h1>
  <p class="lede">Open stars. Weave them together. Wake what sleeps between.</p>

  <form class="panel" onsubmit={join}>
    <label>
      Nickname
      <input bind:value={nickname} maxlength="16" autocomplete="nickname" />
    </label>

    {#if invited}
      <button class="primary" type="submit">Join this sky</button>
    {:else}
      <button class="primary" type="button" onclick={create} disabled={busy}>Weave a new sky</button>
      <label>
        Or enter a room code or link
        <input bind:value={joinCode} autocapitalize="characters" autocomplete="off" spellcheck="false" />
      </label>
      <button type="submit">Join</button>
    {/if}

    <p class="note">Anyone with the link can play.</p>
    <p class="problem" role="alert">{problem}</p>
  </form>

  <section class="panel scores" aria-label="Scoreboard">
    <h2>Best skies</h2>
    <Board />
  </section>
</main>

<style>
  .home {
    min-height: 100dvh;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 1rem;
    padding: max(1.5rem, env(safe-area-inset-top)) 1rem max(1.5rem, env(safe-area-inset-bottom));
    text-align: center;
  }
  h1 {
    font-size: clamp(2rem, 8vw, 3.5rem);
    margin: 0;
    text-shadow: 0 0 24px var(--violet);
  }
  .lede { margin: 0; color: var(--ice); }
  form {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    width: min(22rem, 100%);
    padding: 1.25rem;
    text-align: left;
  }
  .scores { width: min(22rem, 100%); padding: 1rem 1.25rem; text-align: left; }
  .scores h2 { margin: 0 0 0.5rem; font-size: 1.1rem; }
  label { display: flex; flex-direction: column; gap: 0.35rem; font-size: 0.9rem; }
  .note { margin: 0; font-size: 0.85rem; opacity: 0.8; }
  .problem { margin: 0; min-height: 1.2em; color: var(--amber); font-size: 0.9rem; }
</style>
