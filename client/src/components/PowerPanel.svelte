<script lang="ts">
  import { POWERUPS, POWER_TYPES, RULES, teamColor, type MatchView, type Mode, type PowerType } from '@maball/shared';
  import { teamName } from '../lib/labels';

  let { view, compact = false, corner = false }: { view: MatchView; compact?: boolean; corner?: boolean } = $props();

  const mode = $derived(view.mode as Mode);
  const active = $derived(view.power ? (view.power as PowerType) : null);
  const def = $derived(active ? POWERUPS[active] : null);
  const ownerColor = $derived(view.powerTeam >= 0 ? teamColor(mode, view.powerTeam) : '#8b98a9');
  const owner = $derived(view.powerTeam >= 0 ? teamName(view, view.powerTeam) : '');
  const left = $derived(Math.ceil(view.powerMs / 1000));
  const next = $derived(Math.ceil(view.eventMs / 1000));
  /** Announced next power (the last EVENT_WARN_MS before it starts). */
  const soon = $derived(!active && view.nextPower && view.eventMs <= RULES.EVENT_WARN_MS ? POWERUPS[view.nextPower as PowerType] : null);
  const progress = $derived(
    active ? view.powerMs / RULES.EVENT_DURATION_MS : 1 - view.eventMs / RULES.EVENT_INTERVAL_MS,
  );
</script>

{#snippet symbol(power: typeof POWERUPS[PowerType], size: number)}
  <svg class="shrink-0" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={power.color} stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d={power.path} />
  </svg>
{/snippet}

{#if corner}
  <section class="glass relative overflow-hidden rounded-xl px-3 py-2" style:border-color={def?.color} title={def?.desc}>
    <div class="flex items-center justify-between gap-1 font-display text-sm font-bold tabular">
      {#if def}
        {@render symbol(def, 16)}
        <span class="truncate" style:color={def.color}>{def.label}</span>
      {:else}
        {#if soon}
          {@render symbol(soon, 16)}
          <span class="truncate" style:color={soon.color}>{soon.label}</span>
        {:else}
          <span class="text-xs text-muted">Next power-up</span>
        {/if}
      {/if}
      <span class="ml-auto" class:text-accent={!def && next <= 3}>{def ? left : next}s</span>
    </div>
    {#if def}<p class="truncate text-xs" style:color={ownerColor}>{owner}</p>{/if}
    <div class="absolute inset-x-0 bottom-0 h-[3px] bg-raised">
      <div class="h-full" style:width="{Math.max(0, Math.min(1, progress)) * 100}%" style:background-color={def?.color ?? '#3be38a'}></div>
    </div>
  </section>
{:else if compact}
  <!-- Phones / narrow screens: one line above the arena -->
  <div
    class="relative overflow-hidden rounded-xl glass px-3 py-2 text-[13px]"
    style:border-color={def ? def.color : '#1d2533'}
  >
    {#if def}
      <div class="flex items-center gap-2">
        {@render symbol(def, 20)}
        <span class="shrink-0 font-display font-bold whitespace-nowrap" style:color={def.color}>{def.label}</span>
        <span class="min-w-0 truncate text-muted">{def.desc}</span>
        <span class="ml-auto shrink-0 font-semibold tabular" style:color={ownerColor}>{owner} · {left}s</span>
      </div>
    {:else}
      <div class="flex items-center justify-between text-muted">
        {#if soon}
          <span class="flex items-center gap-2 font-display font-bold" style:color={soon.color}>{@render symbol(soon, 18)} {soon.label} incoming</span>
        {:else}
          <span>Next power-up</span>
        {/if}
        <span class="font-display font-semibold tabular {next <= 3 ? 'text-accent' : 'text-text'}">{next}s</span>
      </div>
    {/if}
    <div class="absolute inset-x-0 bottom-0 h-[3px] bg-raised">
      <div class="h-full transition-[width] duration-100" style:width="{Math.max(0, Math.min(1, progress)) * 100}%" style:background-color={def ? def.color : '#3be38a'}></div>
    </div>
  </div>
{:else}
  <div class="space-y-3">
    <section class="rounded-2xl glass p-4" style:border-color={def ? def.color : '#1d2533'}>
      <p class="lbl">{def ? 'Active power' : 'Next power-up'}</p>
      {#if def}
        {#key active}
          <div class="animate-pop">
            <div class="mt-2 flex items-center gap-2.5">
              {@render symbol(def, 28)}
              <span class="font-display text-[20px] leading-tight font-bold" style:color={def.color}>{def.label}</span>
            </div>
            <p class="mt-2 text-[13px] leading-snug text-text">{def.desc}</p>
            <p class="mt-1.5 text-[12.5px] text-muted">
              For <b style:color={ownerColor}>{owner}</b>
            </p>
          </div>
        {/key}
        <div class="mt-3 flex items-center gap-2">
          <div class="h-1.5 flex-1 overflow-hidden rounded-full bg-raised">
            <div class="h-full rounded-full transition-[width] duration-100" style:width="{progress * 100}%" style:background-color={def.color}></div>
          </div>
          <span class="font-display text-[15px] font-semibold tabular">{left}s</span>
        </div>
      {:else}
        {#if soon}
          <div class="mt-2 flex items-center gap-2.5 animate-pop">
            {@render symbol(soon, 24)}
            <span class="font-display text-[18px] leading-tight font-bold" style:color={soon.color}>{soon.label}</span>
          </div>
        {/if}
        <div class="mt-1 flex items-baseline gap-1.5">
          <span class="font-display text-[34px] leading-none font-bold tabular {next <= 3 ? 'text-accent' : 'text-text'}">{next}</span>
          <span class="text-[13px] text-muted">seconds</span>
        </div>
        <div class="mt-3 h-1.5 overflow-hidden rounded-full bg-raised">
          <div class="h-full rounded-full bg-accent transition-[width] duration-100" style:width="{Math.max(0, progress) * 100}%"></div>
        </div>
        <p class="mt-2 text-[12px] text-faint">A random power goes to the team that touched the ball last. Mirror and Ice hit the other teams.</p>
      {/if}
    </section>

    <section class="rounded-2xl glass p-2">
      <ul>
        {#each POWER_TYPES as t}
          {@const p = POWERUPS[t]}
          <li class="flex items-start gap-2.5 rounded-lg px-2 py-2 {active === t ? 'bg-raised' : ''}">
            {@render symbol(p, 20)}
            <span class="min-w-0">
              <span class="block text-[13px] font-semibold" style:color={active === t ? p.color : undefined}>{p.label}</span>
              <span class="block text-[12px] leading-snug text-muted">{p.desc}</span>
            </span>
          </li>
        {/each}
      </ul>
    </section>
  </div>
{/if}
