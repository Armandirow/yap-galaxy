<script lang="ts">
  import Home from './ui/Home.svelte';
  import Room from './ui/Room.svelte';

  let path = $state(location.pathname);
  let name = $state(localStorage.getItem('loom.name') ?? '');
  const code = $derived(/^\/r\/([A-Z2-7]{10})\/?$/i.exec(path)?.[1]?.toUpperCase() ?? null);

  function enter(roomCode: string, nickname: string) {
    localStorage.setItem('loom.name', nickname);
    name = nickname;
    const target = `/r/${roomCode}`;
    if (location.pathname !== target) history.pushState(null, '', target + location.search);
    path = target;
  }

  function leave() {
    history.pushState(null, '', '/' + location.search);
    path = '/';
  }
</script>

<svelte:window onpopstate={() => (path = location.pathname)} />

{#if code && name}
  {#key code}
    <Room {code} {name} onLeave={leave} />
  {/key}
{:else}
  <Home invited={code} {name} onEnter={enter} />
{/if}
