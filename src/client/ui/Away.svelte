<script lang="ts">
  import { formatNumber } from '../../shared/format.ts';

  let { away, onClose }: { away: { amount: number; unlocked: number; ms: number }; onClose(): void } = $props();

  const time = $derived.by(() => {
    const minutes = Math.max(1, Math.round(away.ms / 60_000));
    return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
  });
</script>

<div class="panel away" role="dialog" aria-label="While you were away">
  <h2>While you were away</h2>
  <p class="amount">+{formatNumber(away.amount)} Starlight</p>
  <p>{formatNumber(away.unlocked)} {away.unlocked === 1 ? 'star' : 'stars'} opened by your structures</p>
  <p class="time">Away {time}. Structures work at half speed for up to 8 hours.</p>
  <button class="primary" onclick={onClose}>Carry on</button>
</div>

<style>
  .away {
    position: absolute;
    z-index: 2;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    width: min(20rem, calc(100% - 2rem));
    padding: 1.25rem;
    text-align: center;
  }
  h2 { margin: 0 0 0.5rem; font-size: 1.1rem; }
  p { margin: 0.35rem 0; }
  .amount { font-family: var(--mono); font-size: 1.4rem; color: var(--amber); }
  .time { font-size: 0.85rem; opacity: 0.8; }
  button { margin-top: 0.75rem; }
</style>
