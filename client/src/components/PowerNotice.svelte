<script lang="ts">
  import { onMount } from 'svelte';
  import { POWERUPS, RULES, type GameEvent, type PowerType } from '@maball/shared';
  import type { Session } from '../lib/session.svelte';

  /** Small power-up notice: the announced power with its countdown, then a short "started" tag. */
  let { session }: { session: Session } = $props();

  const view = $derived(session.view);
  const soon = $derived.by(() => {
    if (!view || view.phase !== 'playing' || view.power || !view.nextPower) return null;
    if (view.eventMs <= 0 || view.eventMs > RULES.EVENT_WARN_MS) return null;
    const def = POWERUPS[view.nextPower as PowerType];
    return def ? { def, n: Math.ceil(view.eventMs / 1000) } : null;
  });

  let started = $state<PowerType | null>(null);
  let timer: ReturnType<typeof setTimeout> | undefined;
  onMount(() => {
    const off = session.onFx((e: GameEvent) => {
      if (e.k !== 'power') return;
      started = e.type;
      clearTimeout(timer);
      timer = setTimeout(() => (started = null), 1600);
    });
    return () => {
      off();
      clearTimeout(timer);
    };
  });

  const shown = $derived(soon ? soon.def : started ? POWERUPS[started] : null);
</script>

{#if shown}
  <div
    class="pointer-events-none flex items-center gap-1.5 rounded-full border bg-bg/95 py-1 pr-2.5 pl-2 text-[12px] font-bold whitespace-nowrap animate-pop"
    class:soon={!!soon}
    style:border-color={shown.color}
    style:color={shown.color}
    role="status"
  >
    <svg class="shrink-0" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={shown.color} stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d={shown.path} />
    </svg>
    <span>{shown.label}</span>
    {#if soon}
      {#key soon.n}<span class="font-display tabular text-text animate-pop">{soon.n}</span>{/key}
    {:else}
      <span class="text-text">on!</span>
    {/if}
  </div>
{/if}

<style>
  /* Announced power: the pill pulses so it catches the eye without covering the pitch. */
  .soon {
    animation: pulse 0.5s ease-in-out infinite alternate;
  }
  @keyframes pulse {
    from { box-shadow: 0 0 0 0 transparent; }
    to { box-shadow: 0 0 12px 1px currentColor; }
  }
  @media (prefers-reduced-motion: reduce) {
    .soon { animation: none; }
  }
</style>
