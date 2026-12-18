<script lang="ts">
  import { POWERUPS, RULES, TEAM_TEAMS, teamColor, type PowerType } from '@maball/shared';
  import type { Session } from '../lib/session.svelte';
  import { clock } from '../lib/labels';
  import PowerNotice from './PowerNotice.svelte';

  /** Team Up on screen: just the score, the clock and the running power-up, over the pitch. */
  let { session }: { session: Session } = $props();

  const view = $derived(session.view);
  const score = $derived(view ? [view.maxHp - (view.teamHp[1] ?? view.maxHp), view.maxHp - (view.teamHp[0] ?? view.maxHp)] : [0, 0]);
  const left = $derived(view && view.winBy === 'time' ? view.target * 60 - view.roundSec : 0);
  const def = $derived(view?.power ? POWERUPS[view.power as PowerType] : null);
  const ending = $derived(view?.winBy === 'time' && left > 0 && left <= 15);
</script>

{#if view}
  <div class="pointer-events-none absolute inset-x-0 top-2 z-10 flex flex-col items-center gap-1.5 select-none" aria-label="Score">
    <div class="flex items-center gap-3 rounded-2xl bg-bg/55 px-4 py-1.5">
      <span class="hidden font-display text-[12px] font-bold tracking-wider uppercase sm:inline" style:color={teamColor('team', 0)}>{TEAM_TEAMS[0].name}</span>
      <span class="font-display text-[34px] leading-none font-bold tabular" style:color={teamColor('team', 0)}>{score[0]}</span>
      <span class="flex flex-col items-center leading-none">
        <span class="font-display text-[14px] font-semibold tabular {ending ? 'text-danger' : 'text-text'}">
          {#if view.winBy === 'time'}{left <= 0 ? 'SUDDEN DEATH' : clock(left)}{:else}{clock(view.roundSec)}{/if}
        </span>
        {#if view.winBy !== 'time'}<span class="mt-1 text-[10px] text-faint">first to {view.target}</span>{/if}
      </span>
      <span class="font-display text-[34px] leading-none font-bold tabular" style:color={teamColor('team', 1)}>{score[1]}</span>
      <span class="hidden font-display text-[12px] font-bold tracking-wider uppercase sm:inline" style:color={teamColor('team', 1)}>{TEAM_TEAMS[1].name}</span>
    </div>
    {#if def}
      <div class="relative flex items-center gap-1.5 overflow-hidden rounded-full border bg-bg/80 py-1 pr-3 pl-2 text-[12px] font-bold whitespace-nowrap" style:border-color={def.color} style:color={def.color} role="status">
        <svg class="shrink-0" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={def.color} stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={def.path} /></svg>
        {def.label}
        <span class="tabular text-text">{Math.ceil(view.powerMs / 1000)}s</span>
        <span class="absolute inset-x-0 bottom-0 h-[2px]" style:background-color={def.color} style:width="{Math.max(0, Math.min(1, view.powerMs / RULES.EVENT_DURATION_MS)) * 100}%"></span>
      </div>
    {:else}
      <PowerNotice {session} />
    {/if}
  </div>
{/if}
