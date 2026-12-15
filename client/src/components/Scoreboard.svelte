<script lang="ts">
  import { TEAM_TEAMS, teamColor, type MatchView, type Mode } from '@maball/shared';
  import Pips from './ui/Pips.svelte';
  import Icon from './ui/Icon.svelte';

  import type { Snippet } from 'svelte';

  /** notice: shown just left of the Team Up score (the small power-up notice). */
  let { view, myId, side, notice }: { view: MatchView; myId: string; side?: 'left' | 'right'; notice?: Snippet } = $props();
  const mode = $derived(view.mode as Mode);
  const inMatch = $derived(view.players.filter(p => p.inMatch));
</script>

{#if mode === 'ffa'}
  {@const slots = side === 'left' ? [1, 0] : side === 'right' ? [2, 3] : [0, 1, 2, 3]}
  <div class={side ? 'grid w-full gap-3' : 'grid shrink-0 grid-cols-4 gap-1.5 px-2 pt-2 sm:gap-2 sm:px-4'}>
    {#each slots as t}
      {@const p = inMatch.find(pl => pl.team === t)}
      {@const hp = view.teamHp[t] ?? 0}
      {@const color = teamColor(mode, t)}
      <div
        class="min-w-0 rounded-xl glass px-2 py-1.5 transition-opacity sm:px-3"
        class:opacity-40={hp === 0}
        style:border-color={p?.id === myId ? color : '#1d2533'}
      >
        <div class="flex items-center gap-1.5">
          <span class="size-2 shrink-0 rounded-full" style:background-color={color}></span>
          <span class="truncate text-[12px] font-semibold">{p?.id === myId ? 'You' : (p?.name ?? '—')}</span>
          {#if p?.isBot || (p && !p.connected)}<Icon name="bot" size={12} class="shrink-0 text-faint" />{/if}
        </div>
        {#if view.winBy === 'time'}
          <!-- Time match: nobody is knocked out, the fewest goals conceded wins. -->
          <div class="mt-1.5 flex items-baseline gap-1">
            <span class="font-display text-[18px] leading-none font-bold tabular" style:color={color}>{view.maxHp - hp}</span>
            <span class="text-[11px] text-muted">conceded</span>
          </div>
          <div class="mt-1 text-[11px] text-muted tabular">{p?.goals ?? 0} scored</div>
        {:else}
          <div class="mt-1.5"><Pips value={hp} max={view.maxHp} {color} /></div>
          <div class="mt-1 flex justify-between text-[11px] text-muted tabular">
            <span>{hp === 0 ? 'Bumper' : `${hp} ${hp === 1 ? 'life' : 'lives'}`}</span>
            <span>{p?.goals ?? 0} scored</span>
          </div>
        {/if}
      </div>
    {/each}
  </div>
{:else if side}
  <!-- Team Up in a narrow side column (landscape phone): just the score. -->
  {@const score = [view.maxHp - (view.teamHp[1] ?? view.maxHp), view.maxHp - (view.teamHp[0] ?? view.maxHp)]}
  <div class="shrink-0 rounded-xl glass px-3 py-2 text-center">
    <div class="flex items-center justify-between gap-2 font-display text-[13px] font-bold">
      <span style:color={teamColor(mode, 0)}>{TEAM_TEAMS[0].name}</span>
      <span style:color={teamColor(mode, 1)}>{TEAM_TEAMS[1].name}</span>
    </div>
    <div class="font-display text-[24px] leading-none font-bold tabular">
      <span style:color={teamColor(mode, 0)}>{score[0]}</span>
      <span class="mx-1 text-faint">–</span>
      <span style:color={teamColor(mode, 1)}>{score[1]}</span>
    </div>
    <div class="mt-1 text-[10.5px] text-faint">{view.winBy === 'time' ? `${view.target} min match` : `first to ${view.target}`}</div>
  </div>
{:else}
  <!-- Team Up: a normal football score. Lives are goals conceded, so score = rival's lost lives. -->
  {@const score = [view.maxHp - (view.teamHp[1] ?? view.maxHp), view.maxHp - (view.teamHp[0] ?? view.maxHp)]}
  <div class="shrink-0 px-2 pt-2 sm:px-4">
    <div class="grid grid-cols-[1fr_auto_1fr] items-center gap-3 rounded-xl glass px-3 py-2">
      {#each [0, 1] as t}
        {@const color = teamColor(mode, t)}
        <!-- Who scored for this side (own goals by the rivals count here too). -->
          {@const scorers = [
            ...inMatch.filter(p => p.team === t && p.goals > 0).map(p => ({ id: p.id, label: p.id === myId ? 'You' : p.name, n: p.goals, og: false })),
            ...inMatch.filter(p => p.team !== t && p.ownGoals > 0).map(p => ({ id: p.id, label: p.id === myId ? 'You' : p.name, n: p.ownGoals, og: true })),
          ].sort((a, b) => b.n - a.n)}
        <div class="min-w-0 {t === 1 ? 'order-3 text-right' : ''}">
          <div class="flex items-baseline gap-2 {t === 1 ? 'justify-end' : ''}">
            <span class="font-display text-[15px] font-bold" style:color={color}>{TEAM_TEAMS[t].name}</span>
          </div>
          <div class="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11.5px] {t === 1 ? 'justify-end' : ''}">
            {#if scorers.length}
              <Icon name="goal" size={12} class="shrink-0 text-faint" />
              {#each scorers as sc}
                <span class="tabular" class:text-accent={sc.id === myId} class:text-muted={sc.id !== myId}>
                  {sc.label}{sc.og ? ' (OG)' : ''}{sc.n > 1 ? ` ×${sc.n}` : ''}
                </span>
              {/each}
            {:else}
              <span class="text-faint">No goals yet</span>
            {/if}
          </div>
        </div>
      {/each}
      <div class="relative order-2 text-center">
        {#if notice}<div class="absolute top-1/2 right-full z-10 mr-2 -translate-y-1/2">{@render notice()}</div>{/if}
        <div class="font-display text-[26px] leading-none font-bold tabular">
          <span style:color={teamColor(mode, 0)}>{score[0]}</span>
          <span class="mx-1 text-faint">–</span>
          <span style:color={teamColor(mode, 1)}>{score[1]}</span>
        </div>
        <div class="mt-1 text-[10.5px] text-faint">{view.winBy === 'time' ? `${view.target} min match` : `first to ${view.target}`}</div>
      </div>
    </div>
  </div>
{/if}
