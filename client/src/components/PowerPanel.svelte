<script lang="ts">
  import { POWERUPS, RULES, type MatchView, type PowerType } from '@maball/shared';

  let { view, compact = false, corner = false }: { view: MatchView; compact?: boolean; corner?: boolean } = $props();

  /** Only the power that is running is shown; the slot stays (empty) so the arena never jumps. */
  const active = $derived(view.power ? (view.power as PowerType) : null);
  const def = $derived(active ? POWERUPS[active] : null);
  const left = $derived(Math.ceil(view.powerMs / 1000));
  const progress = $derived(Math.max(0, Math.min(1, view.powerMs / RULES.EVENT_DURATION_MS)));
</script>

{#snippet symbol(power: typeof POWERUPS[PowerType], size: number)}
  <svg class="shrink-0" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={power.color} stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d={power.path} />
  </svg>
{/snippet}

{#if corner}
  <section class="glass relative overflow-hidden rounded-xl px-3 py-2" class:invisible={!def} style:border-color={def?.color} title={def?.desc}>
    <div class="flex items-center justify-between gap-1 font-display text-sm font-bold tabular">
      {#if def}
        {@render symbol(def, 16)}
        <span class="truncate" style:color={def.color}>{def.label}</span>
        <span class="ml-auto">{left}s</span>
      {:else}
        <span>&nbsp;</span>
      {/if}
    </div>
    <div class="absolute inset-x-0 bottom-0 h-[3px] bg-raised">
      <div class="h-full" style:width="{progress * 100}%" style:background-color={def?.color}></div>
    </div>
  </section>
{:else if compact}
  <!-- Phones / narrow screens: one line above the arena -->
  <div class="relative overflow-hidden rounded-xl glass px-3 py-2 text-[13px]" class:invisible={!def} style:border-color={def?.color}>
    <div class="flex items-center gap-2">
      {#if def}
        {@render symbol(def, 20)}
        <span class="shrink-0 font-display font-bold whitespace-nowrap" style:color={def.color}>{def.label}</span>
        <span class="min-w-0 truncate text-muted">{def.desc}</span>
        <span class="ml-auto shrink-0 font-semibold tabular">{left}s</span>
      {:else}
        <span class="h-5">&nbsp;</span>
      {/if}
    </div>
    <div class="absolute inset-x-0 bottom-0 h-[3px] bg-raised">
      <div class="h-full transition-[width] duration-100" style:width="{progress * 100}%" style:background-color={def?.color}></div>
    </div>
  </div>
{:else if def}
  <section class="rounded-2xl glass p-4" style:border-color={def.color}>
    <p class="lbl">Active power</p>
    {#key active}
      <div class="animate-pop">
        <div class="mt-2 flex items-center gap-2.5">
          {@render symbol(def, 28)}
          <span class="font-display text-[20px] leading-tight font-bold" style:color={def.color}>{def.label}</span>
        </div>
        <p class="mt-2 text-[13px] leading-snug text-text">{def.desc}</p>
      </div>
    {/key}
    <div class="mt-3 flex items-center gap-2">
      <div class="h-1.5 flex-1 overflow-hidden rounded-full bg-raised">
        <div class="h-full rounded-full transition-[width] duration-100" style:width="{progress * 100}%" style:background-color={def.color}></div>
      </div>
      <span class="font-display text-[15px] font-semibold tabular">{left}s</span>
    </div>
  </section>
{/if}
