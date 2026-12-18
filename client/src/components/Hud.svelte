<script lang="ts">
  import { MODES, type Mode } from '@maball/shared';
  import { rulesChip } from '../lib/rules';
  import type { Session } from '../lib/session.svelte';
  import { clock } from '../lib/labels';
  import { sfx } from '../lib/audio';
  import Icon from './ui/Icon.svelte';
  import Logo from './Logo.svelte';

  let { session, onexit, onpause, slim = false, overlay = false, faded = false, phoneView, onphoneview }: {
    session: Session;
    onexit: () => void;
    onpause: () => void;
    /** Thinner bar for landscape phones, so the arena gets the height. */
    slim?: boolean;
    /** Team Up: only the icon buttons, floating over the pitch in the corner. */
    overlay?: boolean;
    /** Overlay only: dim it while nobody touches the screen. */
    faded?: boolean;
    /** Online phone only: what this phone shows, and how to switch it. */
    phoneView?: 'pad' | 'arena';
    onphoneview?: (v: 'pad' | 'arena') => void;
  } = $props();

  const view = $derived(session.view);
  const playing = $derived(!!view && view.phase !== 'lobby');
  const isHost = $derived(view?.hostId === session.myId);
  const online = $derived(view?.players.filter(p => !p.isBot && p.connected).length ?? 0);
  let sound = $state(sfx.enabled);

  // Fullscreen hides the browser bars, so a phone has more room for the arena.
  // iPhone Safari has no fullscreen for pages; the button just doesn't show there.
  const canFullscreen = typeof document !== 'undefined' && !!document.fullscreenEnabled;
  let fullscreen = $state(typeof document !== 'undefined' && !!document.fullscreenElement);
  $effect(() => {
    const sync = () => (fullscreen = !!document.fullscreenElement);
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  });
  function toggleFullscreen() {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    else void document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
  }
</script>

<header class={overlay
  ? `absolute top-1.5 right-1.5 z-20 flex items-center rounded-xl bg-bg/60 px-1 transition-opacity duration-500 hover:opacity-100 focus-within:opacity-100 ${faded ? 'opacity-0' : 'opacity-100'}`
  : `flex shrink-0 items-center gap-2 border-b border-white/10 bg-white/[0.03] px-3 sm:px-4 ${slim ? 'h-10' : 'h-12'}`}>
  {#if !overlay}
  <div class="flex min-w-0 items-center gap-2">
    <Logo size={24} />
    <span class="hidden font-display text-[15px] font-bold tracking-wide sm:inline">MA-BALL</span>
  </div>

  {#if view && playing}
    <div class="ml-1 flex min-w-0 items-center gap-1.5 text-[12px] font-semibold sm:ml-3">
      <span class="hidden rounded-md bg-raised px-2 py-1 whitespace-nowrap text-muted min-[440px]:inline">{MODES[view.mode as Mode].label}</span>
      <span class="hidden rounded-md bg-raised px-2 py-1 tabular sm:inline">{rulesChip(view.mode as Mode, view.winBy, view.target)}</span>
      {#if view.winBy === 'time'}
        {@const left = view.target * 60 - view.roundSec}
        {#if left <= 0}
          <span class="rounded-md bg-danger/15 px-2 py-1 text-danger">Sudden death</span>
        {:else}
          <span class="font-display text-[15px] tabular {left <= 15 ? 'text-danger' : 'text-text'}">{clock(left)}</span>
        {/if}
      {:else}
        <span class="font-display text-[15px] tabular text-text">{clock(view.roundSec)}</span>
      {/if}
    </div>
  {:else if session.kind === 'online'}
    <span class="ml-2 text-[12px] text-muted">Lobby</span>
  {:else}
    <span class="ml-2 text-[12px] text-muted">Offline practice</span>
  {/if}
  {/if}

  <div class="ml-auto flex items-center gap-0.5">
    {#if session.kind === 'online'}
      <span
        class="mr-1 flex h-8 items-center gap-1.5 rounded-lg border border-line px-2.5 text-[13px] font-semibold tabular"
        title="{online} {online === 1 ? 'player' : 'players'} connected"
        aria-label="{online} {online === 1 ? 'player' : 'players'} connected"
      >
        <Icon name="users" size={15} class="text-muted" />{online}
      </span>
    {/if}
    {#if phoneView && onphoneview}
      <button
        class="grid size-9 place-items-center rounded-lg text-muted hover:bg-raised hover:text-text"
        title={phoneView === 'pad' ? 'Show arena on this phone' : 'Controller only'}
        aria-label={phoneView === 'pad' ? 'Show arena on this phone' : 'Controller only'}
        onclick={() => onphoneview(phoneView === 'pad' ? 'arena' : 'pad')}
      >
        <Icon name={phoneView === 'pad' ? 'map' : 'gamepad'} />
      </button>
    {/if}
    {#if canFullscreen}
      <button
        class="grid size-9 place-items-center rounded-lg text-muted hover:bg-raised hover:text-text"
        title={fullscreen ? 'Exit fullscreen' : 'Fullscreen'}
        aria-label={fullscreen ? 'Exit fullscreen' : 'Fullscreen'}
        onclick={toggleFullscreen}
      >
        <Icon name={fullscreen ? 'minimize' : 'maximize'} />
      </button>
    {/if}
    <button
      class="grid size-9 place-items-center rounded-lg text-muted hover:bg-raised hover:text-text"
      title={sound ? 'Mute sound' : 'Unmute sound'}
      aria-label={sound ? 'Mute sound' : 'Unmute sound'}
      onclick={() => (sound = sfx.toggle())}
    >
      <Icon name={sound ? 'sound' : 'mute'} />
    </button>
    {#if playing}
      <button
        class="grid size-9 place-items-center rounded-lg text-muted hover:bg-raised hover:text-text"
        title={isHost || session.kind === 'offline' ? 'Pause (Esc)' : 'Menu (Esc)'}
        aria-label={isHost || session.kind === 'offline' ? 'Pause' : 'Menu'}
        onclick={onpause}
      >
        <Icon name="pause" />
      </button>
    {/if}
    <button
      class="grid size-9 place-items-center rounded-lg text-muted hover:bg-raised hover:text-text"
      title="Leave to menu"
      aria-label="Leave to menu"
      onclick={onexit}
    >
      <Icon name="exit" />
    </button>
  </div>
</header>
