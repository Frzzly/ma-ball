<script lang="ts">
  import { FFA_TEAMS, MAX_TEAM_SIZE, MODES, SIDE_NAMES, TEAM_TEAMS, type MatchView, type Mode } from '@maball/shared';
  import type { Session } from '../lib/session.svelte';
  import Button from './ui/Button.svelte';
  import Icon from './ui/Icon.svelte';
  import Stepper from './ui/Stepper.svelte';
  import { rulesHint, rulesUnit } from '../lib/rules';
  import { TARGET_MAX, TARGET_MIN } from '@maball/shared';

  let { session, view, onexit }: { session: Session; view: MatchView; onexit: () => void } = $props();

  const offline = $derived(session.kind === 'offline');
  const mode = $derived(view.mode as Mode);
  const isHost = $derived(view.hostId === session.myId);
  const humans = $derived(view.players.filter(p => !p.isBot));
  const me = $derived(humans.find(p => p.id === session.myId));
  const seated = $derived(humans.filter(p => !p.spectator));
  const spectators = $derived(humans.filter(p => p.spectator));
  const reserves = $derived(mode === 'ffa' ? seated.filter(p => p.team < 0 || p.team > 3) : []);
  const host = $derived(humans.find(p => p.id === view.hostId));
  const bots = $derived(view.bots.length ? view.bots : mode === 'ffa' ? [3] : [1, 1]);

  // FFA: which empty seats get a bot (lowest free seats first, like the server does).
  const ffaHumans = $derived(offline ? 1 : seated.filter(p => p.team >= 0 && p.team < 4).length);
  const ffaBotSeats = $derived.by(() => {
    const free = [0, 1, 2, 3].filter(t => !seated.some(p => p.team === t) && !(offline && t === 0));
    return new Set(free.slice(0, Math.max(bots[0] ?? 0, 2 - ffaHumans)));
  });

  // Send +1/−1 rather than a total, so fast clicks never get lost on a stale view.
  function setBots(team: number, delta: number) {
    session.send('setBots', { team, delta });
  }

  let copied = $state(false);
  async function copyLink() {
    try {
      await navigator.clipboard.writeText(location.origin);
      copied = true;
      setTimeout(() => (copied = false), 1600);
    } catch {}
  }
</script>

<div class="min-h-0 flex-1 overflow-y-auto px-3 py-5 sm:px-4 sm:py-8">
  <section class="mx-auto w-full max-w-[560px] rounded-2xl glass p-4 animate-pop sm:p-5" aria-labelledby="lobby-title">
    {#if offline}
      <h2 id="lobby-title" class="font-display text-xl font-bold">Offline practice</h2>
      <p class="mt-1 text-sm text-muted">Pick a mode and how many bots, then play again.</p>
    {:else}
      <div class="flex items-start justify-between gap-3">
        <div class="min-w-0">
          <h2 id="lobby-title" class="font-display text-xl font-bold">Match lobby</h2>
          <p class="mt-0.5 truncate text-[13px] text-muted">
            Host: <span class="font-semibold text-text">{host?.id === session.myId ? 'You' : (host?.name ?? '—')}</span>
            · {humans.filter(h => h.connected).length} in the arena
          </p>
        </div>
        <Button size="sm" onclick={copyLink} title="Copy the address for friends">
          <Icon name={copied ? 'check' : 'copy'} size={14} /> {copied ? 'Copied' : 'Copy address'}
        </Button>
      </div>
    {/if}

    <!-- Mode -->
    <div class="mt-4 grid grid-cols-2 gap-1 rounded-xl bg-bg p-1" role="radiogroup" aria-label="Game mode">
      {#each Object.entries(MODES) as [key, m]}
        <button
          role="radio"
          aria-checked={mode === key}
          disabled={!isHost}
          onclick={() => session.send('setMode', key)}
          class="h-10 rounded-lg text-sm font-semibold transition-colors disabled:cursor-default {mode === key ? 'bg-accent/10 text-accent shadow-[inset_0_0_0_1px_#3be38a80]' : 'text-muted enabled:hover:text-text'}"
        >
          {m.label} <span class="ml-1 text-[11px] font-normal text-faint">max {m.maxPlayers}</span>
        </button>
      {/each}
    </div>
    <p class="mt-2 text-[12.5px] text-muted">{MODES[mode].desc}{isHost ? '' : ' Only the host can change the mode and bots.'}</p>

    <!-- Game type: Classic, or Sticky (the ball always sticks; power-ups still rotate) -->
    <div class="mt-4 rounded-xl border border-line p-3">
      <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <span class="lbl">Ball</span>
        <div class="grid grid-cols-2 gap-0.5 rounded-lg bg-bg p-0.5" role="radiogroup" aria-label="Ball">
          {#each [{ k: false, label: 'Classic' }, { k: true, label: 'Sticky' }] as o}
            <button
              role="radio"
              aria-checked={view.sticky === o.k}
              disabled={!isHost}
              onclick={() => session.send('setRules', { sticky: o.k })}
              class="h-8 rounded-md px-3 text-[13px] font-semibold transition-colors disabled:cursor-default {view.sticky === o.k ? 'bg-accent/10 text-accent shadow-[inset_0_0_0_1px_#3be38a80]' : 'text-muted enabled:hover:text-text'}"
            >
              {o.label}
            </button>
          {/each}
        </div>
      </div>
      <p class="mt-1.5 text-[12px] text-faint">
        {view.sticky
          ? 'The ball always sticks to whoever touches it. Touch the ball to steal it. Tap turbo to pass, hold it for a power shot. Other power-ups still come and go.'
          : 'The ball bounces off robots. Power-ups come and go.'}
      </p>
    </div>

    <!-- How the match ends -->
    <div class="mt-4 rounded-xl border border-line p-3">
      <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <span class="lbl">Match ends by</span>
        <div class="flex items-center gap-2">
          <div class="grid grid-cols-2 gap-0.5 rounded-lg bg-bg p-0.5" role="radiogroup" aria-label="Match ends by">
            {#each [{ k: 'time', label: 'Time', icon: 'timer' }, { k: 'goals', label: 'Score', icon: 'goal' }] as o}
              <button
                role="radio"
                aria-checked={view.winBy === o.k}
                disabled={!isHost}
                onclick={() => session.send('setRules', { winBy: o.k })}
                class="flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[13px] font-semibold transition-colors disabled:cursor-default {view.winBy === o.k ? 'bg-accent/10 text-accent shadow-[inset_0_0_0_1px_#3be38a80]' : 'text-muted enabled:hover:text-text'}"
              >
                <Icon name={o.icon as 'timer' | 'goal'} size={14} /> {o.label}
              </button>
            {/each}
          </div>
          <Stepper
            label={rulesUnit(mode, view.winBy, 2)}
            value={view.target}
            min={TARGET_MIN}
            max={TARGET_MAX}
            disabled={!isHost}
            onchange={d => session.send('setRules', { delta: d })}
          />
          <span class="w-14 text-[12.5px] text-muted">{rulesUnit(mode, view.winBy, view.target)}</span>
        </div>
      </div>
      <p class="mt-1.5 text-[12px] text-faint">{rulesHint(mode, view.winBy, view.target)}</p>
    </div>

    <!-- Seats -->
    {#if mode === 'ffa'}
      <div class="mt-4 flex items-center justify-between gap-3">
        <span class="lbl">Seats</span>
        <span class="flex items-center gap-2 text-[12.5px] text-muted">
          <Icon name="bot" size={14} /> Bot
          <Stepper label="bot" value={bots[0] ?? 0} min={offline ? 1 : 0} max={Math.max(0, 4 - ffaHumans)} disabled={!isHost} onchange={d => setBots(0, d)} />
        </span>
      </div>
      <div class="mt-2 grid grid-cols-2 gap-2">
        {#each FFA_TEAMS as team, t}
          {@const occ = offline ? (t === 0 ? me : undefined) : seated.find(p => p.team === t)}
          {@const mine = offline ? t === 0 : occ?.id === session.myId}
          {@const isBot = !occ && ffaBotSeats.has(t)}
          <button
            disabled={offline || !!occ}
            onclick={() => session.send('setTeam', t)}
            class="flex min-h-[58px] items-center gap-3 rounded-xl border px-3 text-left transition-colors disabled:cursor-default {mine ? 'border-accent' : 'border-line'} {occ || offline ? '' : 'border-dashed enabled:hover:border-line-strong enabled:hover:bg-raised'}"
          >
            <span class="h-8 w-1 shrink-0 rounded-full" style:background-color={occ || isBot ? team.color : '#334052'}></span>
            <span class="min-w-0">
              <span class="block text-[11px] text-faint">{team.name} · {SIDE_NAMES[t]} goal</span>
              <span class="block truncate text-sm font-semibold {occ ? '' : 'text-muted'}">
                {#if occ}{mine ? 'You' : occ.name}{occ.connected ? '' : ' (disconnected)'}
                {:else if isBot}Bot
                {:else}Empty · becomes a bumper{/if}
              </span>
            </span>
          </button>
        {/each}
      </div>
      {#if reserves.length}
        <p class="mt-2 text-[12.5px] text-muted">
          Reserves (watching for now): {reserves.map(r => (r.id === session.myId ? 'You' : r.name)).join(', ')}
        </p>
      {/if}
    {:else}
      <div class="mt-4 grid grid-cols-2 gap-2">
        {#each TEAM_TEAMS as team, t}
          {@const members = offline ? (t === 0 && me ? [me] : []) : seated.filter(p => p.team === t)}
          {@const nBots = Math.min(bots[t] ?? 0, MAX_TEAM_SIZE - members.length)}
          {@const mineHere = !offline && me && !me.spectator && me.team === t}
          <div class="rounded-xl border border-line p-3">
            <div class="flex items-center justify-between gap-2">
              <span class="font-display text-[15px] font-bold" style:color={team.color}>{team.name}</span>
              <span class="text-[11px] text-faint tabular">{members.length + nBots}/{MAX_TEAM_SIZE}</span>
            </div>
            <div class="mt-2 flex items-center justify-between rounded-md bg-bg px-2 py-1 text-[12px] text-muted">
              <span class="flex items-center gap-1.5"><Icon name="bot" size={13} /> Bot</span>
              <Stepper
                label="bot {team.name}"
                value={bots[t] ?? 0}
                min={members.length ? 0 : 1}
                max={MAX_TEAM_SIZE - members.length}
                disabled={!isHost}
                onchange={d => setBots(t, d)}
              />
            </div>
            <ul class="mt-2 space-y-1">
              {#each { length: MAX_TEAM_SIZE } as _, i}
                {@const m = members[i]}
                {@const isBot = !m && i < members.length + nBots}
                <li class="flex h-7 items-center gap-2 rounded-md px-2 text-[13px] {m ? 'bg-raised' : isBot ? 'bg-raised/50 text-muted' : 'text-faint'}">
                  {#if m}
                    <span class="truncate font-semibold" class:text-accent={m.id === session.myId}>{m.id === session.myId ? 'You' : m.name}</span>
                    {#if !offline && m.id === view.hostId}<Icon name="crown" size={12} class="shrink-0 text-faint" />{/if}
                  {:else if isBot}
                    <Icon name="bot" size={13} /> Bot
                  {:else}
                    Empty
                  {/if}
                </li>
              {/each}
            </ul>
            {#if !offline && !mineHere}
              <Button size="sm" block class="mt-2" disabled={members.length >= MAX_TEAM_SIZE} onclick={() => session.send('setTeam', t)}>
                Join {team.name}
              </Button>
            {/if}
          </div>
        {/each}
      </div>
      <p class="mt-2 text-[12px] text-faint">Bots beyond the free seats are ignored. A team with no players always gets 1 bot.</p>
    {/if}

    {#if offline}
      <div class="mt-5 flex gap-2">
        <Button variant="ghost" onclick={onexit}>Menu</Button>
        <Button variant="primary" block onclick={() => session.send('start')}><Icon name="play" size={16} /> Play</Button>
      </div>
    {:else}
      <!-- Spectators -->
      <div class="mt-4 flex items-center justify-between gap-3 border-t border-line pt-3">
        <p class="min-w-0 truncate text-[12.5px] text-muted">
          <Icon name="eye" size={13} class="mr-1 inline align-[-2px]" />
          {spectators.length ? spectators.map(s => (s.id === session.myId ? 'You' : s.name)).join(', ') : 'No spectators yet'}
        </p>
        <Button size="sm" variant="ghost" onclick={() => session.send('setSpectator', !me?.spectator)}>
          {me?.spectator ? 'Play' : 'Just watch'}
        </Button>
      </div>

      <div class="mt-4">
        {#if isHost}
          {@const ready = humans.some(p => p.connected && !p.spectator)}
          <Button variant="primary" size="lg" block disabled={!ready} onclick={() => session.send('start')}>
            <Icon name="play" size={16} /> {ready ? 'Start match' : 'Waiting for a player'}
          </Button>
        {:else}
          <div class="grid h-12 place-items-center rounded-xl border border-dashed border-line text-sm text-muted">
            Waiting for the host to start the match…
          </div>
        {/if}
      </div>
    {/if}
  </section>
</div>
