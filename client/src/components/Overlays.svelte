<script lang="ts">
  import { matchRatings } from '../lib/ratings';
  import { onMount } from 'svelte';
  import { POWERUPS, RULES, TEAM_TEAMS, teamColor, type GameEvent, type Mode, type PowerType } from '@maball/shared';
  import type { Session } from '../lib/session.svelte';
  import { teamName } from '../lib/labels';
  import { sfx } from '../lib/audio';
  import Button from './ui/Button.svelte';
  import Icon from './ui/Icon.svelte';

  let { session }: { session: Session } = $props();

  const view = $derived(session.view);
  const mode = $derived((view?.mode ?? 'ffa') as Mode);
  const isHost = $derived(view?.hostId === session.myId);
  const count = $derived(view?.phase === 'countdown' ? Math.ceil(view.phaseMs / 1000) : 0);

  let goal = $state<{ title: string; sub: string; color: string } | null>(null);
  let toast = $state<{ text: string; color: string } | null>(null);
  let go = $state(false);
  let roundWinner = $state(-1);
  let lastCount = 0;

  $effect(() => {
    if (count > 0 && count !== lastCount && count <= 3) sfx.tick();
    lastCount = count;
  });

  /** Announced power-up: shown big for the last EVENT_WARN_MS so players can get ready. */
  const soon = $derived.by(() => {
    if (!view || view.phase !== 'playing' || view.power || !view.nextPower) return null;
    if (view.eventMs <= 0 || view.eventMs > RULES.EVENT_WARN_MS) return null;
    const def = POWERUPS[view.nextPower as PowerType];
    return def ? { def, n: Math.ceil(view.eventMs / 1000) } : null;
  });
  let lastWarn = 0;
  $effect(() => {
    const n = soon?.n ?? 0;
    if (n > 0 && n !== lastWarn) sfx.warn(n);
    lastWarn = n;
  });

  /** Banner for the power that just started. */
  let started = $state<{ label: string; sub: string; color: string; path: string } | null>(null);

  const timers: ReturnType<typeof setTimeout>[] = [];
  function later(fn: () => void, ms: number) {
    timers.push(setTimeout(fn, ms));
  }

  function onFx(e: GameEvent) {
    const v = session.view;
    if (!v) return;
    if (e.k === 'goal') {
      const victim = teamName(v, e.team);
      const scorer = e.scorer ? v.players.find(p => p.id === e.scorer) : undefined;
      const by = e.own ? 'Own goal' : scorer ? `${scorer.id === session.myId ? 'You' : scorer.name} scored` : 'Goal';
      let rest: string;
      if (v.mode === 'team') {
        // Lives are goals conceded: Blue's score is what Red has lost.
        const hp = (t: number) => (t === e.team ? e.hp : v.teamHp[t]);
        rest = `${TEAM_TEAMS[0].name} ${v.maxHp - hp(1)} – ${v.maxHp - hp(0)} ${TEAM_TEAMS[1].name}`;
      } else {
        const me = v.players.find(p => p.id === session.myId);
        const you = !!me?.inMatch && me.team === e.team;
        const who = you ? 'You' : victim;
        const has = you ? 'have' : 'has';
        if (v.winBy === 'time') rest = `${who} ${has} conceded ${v.maxHp - e.hp}`;
        else rest = e.hp > 0 ? `${who} ${has} ${e.hp} ${e.hp === 1 ? 'life' : 'lives'} left`
          : you ? 'You are out, your goal is now a bumper' : `${victim} is out, their goal is now a bumper`;
      }
      goal = { title: 'GOAL!', sub: `${by} · ${rest}`, color: teamColor(v.mode as Mode, v.mode === 'team' ? 1 - e.team : e.team) };
      later(() => (goal = null), RULES.GOAL_PAUSE_MS - 100);
    } else if (e.k === 'overtime') {
      toast = { text: v.mode === 'team' ? 'Golden goal! Next goal wins' : 'Sudden death! Play on until the tie breaks', color: '#f87171' };
      later(() => (toast = null), 2600);
    } else if (e.k === 'extraBall') {
      toast = { text: 'Extra ball!', color: '#3be38a' };
      later(() => (toast = null), 1800);
    } else if (e.k === 'round') {
      roundWinner = e.winner;
    } else if (e.k === 'power') {
      const def = POWERUPS[e.type];
      const me = v.players.find(p => p.id === session.myId && p.inMatch);
      let sub = def.desc;
      if (def.rivals && me) {
        sub = me.team === e.team ? `You're immune · ${teamName(v, e.team)} owns it`
          : e.type === 'MIRROR' ? 'Your controls are reversed!' : "You're on ice!";
      } else if (def.rivals) sub = `For ${teamName(v, e.team)}`;
      started = { label: def.label, sub, color: def.color, path: def.path };
      later(() => (started = null), 1900);
    } else if (e.k === 'go') {
      go = true;
      later(() => (go = false), 650);
    }
  }

  onMount(() => {
    const off = session.onFx(onFx);
    return () => {
      off();
      timers.forEach(clearTimeout);
    };
  });

  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

  const standings = $derived.by(() => {
    if (!view) return [];
    const inMatch = view.players.filter(p => p.inMatch);
    const teams = [...Array(view.teamHp.length).keys()].filter(t => inMatch.some(p => p.team === t));
    const goalsOf = (t: number) => inMatch.filter(p => p.team === t).reduce((s, p) => s + p.goals, 0);
    return teams
      .map(t => {
        const hp = view.teamHp[t] ?? 0;
        const goals = goalsOf(t);
        let detail: string, rank: number;
        if (view.mode === 'team') {
          // Lives are goals conceded, so a team's score is what the rival lost.
          const score = view.maxHp - (view.teamHp[1 - t] ?? view.maxHp);
          detail = plural(score, 'goal', 'goals');
          rank = score;
        } else if (view.winBy === 'time') {
          detail = `${view.maxHp - hp} conceded · ${goals} scored`;
          rank = hp * 100 + goals;
        } else {
          detail = `${plural(hp, 'life', 'lives')} left · ${goals} scored`;
          rank = hp * 100 + goals;
        }
        return { t, name: teamName(view, t), detail, rank, color: teamColor(mode, t) };
      })
      .sort((a, b) => (b.t === view.matchWinner ? 1 : 0) - (a.t === view.matchWinner ? 1 : 0) || b.rank - a.rank);
  });
  // Per-player match summary, grouped by team (winners first), best performers on top.
  const summary = $derived.by(() => {
    if (!view) return [];
    const order = standings.map(s => s.t);
    return matchRatings(view.players, order, view.matchWinner);
  });
  const best = $derived({
    goals: Math.max(1, ...summary.map(p => p.goals)),
    assists: Math.max(1, ...summary.map(p => p.assists)),
    saves: Math.max(1, ...summary.map(p => p.saves)),
  });

</script>

<div class="pointer-events-none absolute inset-0 grid place-items-center overflow-hidden">
  {#if count > 0}
    {#key count}
      <div class="font-display text-[clamp(64px,22%,140px)] leading-none font-bold text-white animate-pop [text-shadow:0_4px_24px_rgba(0,0,0,0.6)]">
        {count}
      </div>
    {/key}
  {:else if go}
    <div class="font-display text-[clamp(48px,16%,110px)] leading-none font-bold text-accent animate-pop [text-shadow:0_4px_24px_rgba(0,0,0,0.6)]">
      GO!
    </div>
  {/if}

  {#if soon}
    {@const c = soon.def.color}
    <div class="warn-edge absolute inset-0" style:--c={c}></div>
    <div class="absolute top-[8%] left-1/2 flex w-[min(92%,420px)] -translate-x-1/2 flex-col items-center text-center">
      <p class="rounded-full border bg-bg/90 px-3 py-1 text-[11px] font-bold tracking-[0.2em] uppercase animate-pop" style:border-color={c} style:color={c}>
        Power-up incoming
      </p>
      <div class="mt-2 flex w-full items-center gap-3 rounded-2xl border-2 bg-bg/90 px-4 py-2.5 shadow-[0_8px_32px_rgba(0,0,0,0.5)] animate-pop" style:border-color={c}>
        <svg class="shrink-0" width="36" height="36" viewBox="0 0 24 24" fill="none" stroke={c} stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d={soon.def.path} />
        </svg>
        <div class="min-w-0 flex-1 text-left">
          <div class="font-display text-[22px] leading-tight font-bold" style:color={c}>{soon.def.label}</div>
          <div class="text-[12px] leading-snug text-muted">{soon.def.desc}</div>
        </div>
        {#key soon.n}
          <div class="font-display text-[44px] leading-none font-bold tabular animate-pop" style:color={c}>{soon.n}</div>
        {/key}
      </div>
    </div>
  {/if}

  {#if started}
    <div class="absolute top-[8%] left-1/2 flex w-[min(92%,420px)] -translate-x-1/2 items-center gap-3 rounded-2xl border-2 bg-bg/90 px-4 py-2.5 animate-pop" style:border-color={started.color}>
      <svg class="shrink-0" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke={started.color} stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d={started.path} />
      </svg>
      <div class="min-w-0 text-left">
        <div class="font-display text-[22px] leading-tight font-bold tracking-wide uppercase" style:color={started.color}>{started.label}!</div>
        <div class="text-[13px] font-semibold text-text">{started.sub}</div>
      </div>
    </div>
  {/if}

  {#if goal}
    <div class="absolute top-1/2 left-1/2 w-[min(86%,380px)] -translate-x-1/2 -translate-y-1/2 rounded-2xl border-2 bg-bg/95 px-5 py-4 text-center animate-pop" style:border-color={goal.color}>
      <div class="font-display text-[44px] leading-none font-bold tracking-wider" style:color={goal.color}>{goal.title}</div>
      <div class="mt-2 text-[13px] font-medium text-text">{goal.sub}</div>
    </div>
  {/if}

  {#if toast}
    <div class="absolute top-[14%] left-1/2 -translate-x-1/2 rounded-full border bg-bg/95 px-4 py-1.5 text-[14px] font-bold whitespace-nowrap animate-pop" style:border-color={toast.color} style:color={toast.color}>
      {toast.text}
    </div>
  {/if}

  {#if view?.phase === 'roundOver' || view?.phase === 'matchOver'}
    {@const final = view.phase === 'matchOver'}
    <div class="pointer-events-auto {final ? 'fixed z-20' : 'absolute'} inset-0 grid grid-rows-[minmax(0,1fr)] place-items-center bg-bg/80 p-3 animate-fade">
      <div class="max-h-full w-full overflow-y-auto rounded-2xl border border-line bg-surface p-3 sm:p-5 animate-pop {final ? 'max-w-[540px]' : 'max-w-[360px]'}">
        <p class="text-[12px] font-semibold tracking-[0.08em] text-faint uppercase">
          {final ? 'Match over' : `Round ${view.round} complete`}
        </p>
        {#if final}
          <p class="mt-1 font-display text-[26px] leading-tight font-bold" style:color={view.matchWinner >= 0 ? teamColor(mode, view.matchWinner) : undefined}>
            {teamName(view, view.matchWinner)} wins!
          </p>
        {:else}
          <p class="mt-1 font-display text-[24px] leading-tight font-bold" style:color={roundWinner >= 0 ? teamColor(mode, roundWinner) : undefined}>
            {roundWinner >= 0 ? `${teamName(view, roundWinner)} takes the round` : 'Round drawn'}
          </p>
        {/if}

        <ol class="mt-4 space-y-1.5">
          {#each standings as s, i}
            <li class="flex items-center gap-2.5 rounded-lg bg-raised px-3 py-2 text-sm">
              <span class="w-4 text-faint tabular">{i + 1}</span>
              <span class="size-2.5 shrink-0 rounded-full" style:background-color={s.color}></span>
              <span class="min-w-0 flex-1 truncate font-semibold">{s.name}</span>
              <span class="text-muted tabular">{s.detail}</span>
            </li>
          {/each}
        </ol>
        {#if final}
          <table class="mt-4 w-full text-[13px]">
            <caption class="mb-1.5 text-left text-[11px] font-semibold tracking-[0.08em] text-faint uppercase">Match summary</caption>
            <thead>
              <tr class="text-[11px] text-faint">
                <th class="py-1 text-left font-semibold">Player</th>
                <th class="w-7 sm:w-10 py-1 text-center font-semibold" title="Goals">G</th>
                <th class="w-7 sm:w-10 py-1 text-center font-semibold" title="Assists">A</th>
                <th class="w-7 sm:w-10 py-1 text-center font-semibold" title="Saves">S</th>
                <th class="w-7 sm:w-10 py-1 text-center font-semibold" title="Own goals">OG</th>
                <th class="w-10 text-accent">PTS</th>
              </tr>
            </thead>
            <tbody>
              {#each summary as p}
                <tr class="border-t border-line/70">
                  <td class="max-w-0 py-1.5">
                    <span class="flex items-center gap-2">
                      <span class="size-2 shrink-0 rounded-full" style:background-color={teamColor(mode, p.team)}></span>
                      <span class="truncate font-semibold" class:text-accent={p.id === session.myId}>{p.id === session.myId ? 'You' : p.name}</span>
                      {#if p.isBot}<Icon name="bot" size={12} class="shrink-0 text-faint" />{/if}
                    </span>
                    {#if p.award}
                      <span class="block font-display text-[11px] font-bold uppercase {p.award === 'MVP' ? 'text-gold' : 'text-muted'}">{p.award}</span>
                    {/if}
                  </td>
                  <td class="text-center tabular {p.goals ? (p.goals === best.goals ? 'font-bold text-accent' : 'text-text') : 'text-faint'}">{p.goals}</td>
                  <td class="text-center tabular {p.assists ? (p.assists === best.assists ? 'font-bold text-accent' : 'text-text') : 'text-faint'}">{p.assists}</td>
                  <td class="text-center tabular {p.saves ? (p.saves === best.saves ? 'font-bold text-accent' : 'text-text') : 'text-faint'}">{p.saves}</td>
                  <td class="text-center tabular {p.ownGoals ? 'text-danger' : 'text-faint'}">{p.ownGoals}</td>
                  <td class="text-center font-display font-bold text-accent tabular">{p.points}</td>
                </tr>
              {/each}
            </tbody>
          </table>
          <p class="mt-2 text-[11px] text-faint">Points · Goal +3 · Assist +2 · Save +1 · Own goal −2</p>
        {/if}

        <div class="mt-4 flex items-center justify-between gap-3">
          <span class="text-[12px] text-faint tabular">
            {final ? 'Back to lobby' : 'Next round'} in {Math.ceil(view.phaseMs / 1000)}s
          </span>
          {#if final && (isHost || session.kind === 'offline')}
            <Button size="sm" variant="primary" onclick={() => session.send('toLobby')}>Go to lobby now</Button>
          {/if}
        </div>
      </div>
    </div>
  {/if}
</div>

<style>
  /* Pulsing coloured edge round the arena while a power-up is announced. */
  .warn-edge {
    box-shadow: inset 0 0 0 3px var(--c), inset 0 0 48px var(--c);
    animation: warn 0.5s ease-in-out infinite alternate;
  }
  @keyframes warn {
    from { opacity: 0.25; }
    to { opacity: 0.9; }
  }
  @media (prefers-reduced-motion: reduce) {
    .warn-edge { animation: none; opacity: 0.6; }
  }
</style>
