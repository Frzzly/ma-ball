<script lang="ts">
  import { MediaQuery } from 'svelte/reactivity';
  import { onMount } from 'svelte';
  import type { Session } from '../lib/session.svelte';
  import { Renderer } from '../lib/renderer';
  import { MANUAL_MAX, MANUAL_MIN } from '../lib/camera';
  import { bindKeyboard, view as inputView } from '../lib/input';
  import { sfx } from '../lib/audio';
  import type { Mode } from '@maball/shared';
  import Hud from './Hud.svelte';
  import Scoreboard from './Scoreboard.svelte';
  import Lobby from './Lobby.svelte';
  import Overlays from './Overlays.svelte';
  import TouchControls from './TouchControls.svelte';
  import ControllerPad from './ControllerPad.svelte';
  import PowerPanel from './PowerPanel.svelte';
  import PowerNotice from './PowerNotice.svelte';
  import MiniHud from './MiniHud.svelte';
  import PauseMenu from './PauseMenu.svelte';
  import Icon from './ui/Icon.svelte';
  import Button from './ui/Button.svelte';

  let { session, onexit }: { session: Session; onexit: () => void } = $props();

  let canvas: HTMLCanvasElement;
  let stage: HTMLDivElement;
  let arena: HTMLElement;
  let cw = $state(320);
  let ch = $state(320);
  let refit = () => {};
  let renderer: Renderer | undefined;
  const ZOOM_KEY = 'maball:zoom';
  let zoomPct = $state(100);
  function setZoom(m: number) {
    if (!renderer) return;
    m = Math.min(MANUAL_MAX, Math.max(MANUAL_MIN, m));
    renderer.cam.manual = m;
    zoomPct = Math.round(m * 100);
    try { localStorage.setItem(ZOOM_KEY, String(m)); } catch { /* storage may be blocked */ }
  }
  const zoomBy = (dir: number) => setZoom((renderer?.cam.manual ?? 1) * (dir > 0 ? 1.2 : 1 / 1.2));
  function onWheel(e: WheelEvent) {
    if (mode !== 'team') return;
    e.preventDefault();
    zoomBy(e.deltaY < 0 ? 1 : -1);
  }
  /** Narrowest a landscape control column may get (matches main.touchSides > aside). */
  const SIDE_MIN = 120;

  const view = $derived(session.view);
  const me = $derived(view?.players.find(p => p.id === session.myId));
  const playing = $derived(!!view && view.phase !== 'lobby');
  const inLobby = $derived(view?.phase === 'lobby');
  const watching = $derived(playing && !!me && !me.inMatch);
  const coarse = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;

  /**
   * Online phones are controllers by default (the arena is on the main screen).
   * "arena" draws the match on the phone too; the choice is remembered per browser.
   */
  const VIEW_KEY = 'maball:phone-view';
  let phoneView = $state<'pad' | 'arena'>(readPhoneView());
  function readPhoneView(): 'pad' | 'arena' {
    try { return localStorage.getItem(VIEW_KEY) === 'arena' ? 'arena' : 'pad'; } catch { return 'pad'; }
  }
  function setPhoneView(v: 'pad' | 'arena') {
    phoneView = v;
    try { localStorage.setItem(VIEW_KEY, v); } catch { /* Private browsing may disable storage. */ }
  }
  const phoneOnline = $derived(coarse && session.kind === 'online' && playing);
  const controller = $derived(phoneOnline && phoneView === 'pad' && view?.phase !== 'matchOver');
  /** Team Up on screen: no panels, just score and icons over a full-size pitch. */
  const minimal = $derived(view?.mode === 'team' && playing && !controller);
  const portrait = new MediaQuery('(orientation: portrait)');
  const landscapePad = $derived(controller && !!me?.inMatch);
  const sideways = $derived(landscapePad && portrait.current);

  // Browsers may only allow a native lock in fullscreen. The pad also rotates
  // in CSS so a player can use it immediately even with OS rotation disabled.
  $effect(() => {
    if (!landscapePad) return;
    const orientation = screen.orientation as ScreenOrientation & {
      lock?: (mode: 'landscape') => Promise<void>;
    };
    if (!orientation?.lock) return;
    void orientation.lock('landscape').catch(() => {});
    return () => orientation.unlock();
  });

  /** Arena on the phone: touch controls that never cover it. */
  const touchUi = $derived(coarse && !controller && playing && !!me?.inMatch && view?.phase !== 'matchOver');
  const landscape = new MediaQuery('(orientation: landscape)');
  /** Landscape phone: joystick column left of the arena, turbo column right of it. */
  const sideControls = $derived(touchUi && landscape.current);
  /** Landscape phone, classic layout: control columns beside the pitch (minimal: they float over it). */
  const colControls = $derived(sideControls && !minimal);

  // Icons fade while nobody touches the screen.
  let awake = $state(true);
  let wakeTimer: ReturnType<typeof setTimeout> | undefined;
  function wake() {
    awake = true;
    clearTimeout(wakeTimer);
    wakeTimer = setTimeout(() => (awake = false), 3000);
  }

  const mode = $derived((view?.mode ?? 'ffa') as Mode);
  const wide = new MediaQuery('(min-width: 760px) and (min-height: 440px)');
  const sideScores = $derived(wide.current && mode === 'ffa' && playing && !controller && !touchUi);
  const canControl = $derived(session.kind === 'offline' || view?.hostId === session.myId);
  let menuOpen = $state(false);
  /** The phone pad's layout editor is open; the pause menu steps aside so it doesn't cover it. */
  let padEditing = $state(false);
  const showMenu = $derived(playing && (menuOpen || view?.phase === 'paused') && !padEditing);

  // Back in the lobby (or match ended): close the menu.
  $effect(() => {
    if (!playing) menuOpen = false;
    if (!landscapePad) padEditing = false;
  });

  function togglePause() {
    if (!playing || !view) return;
    if (view.phase === 'paused') {
      if (canControl) session.send('resume');
      menuOpen = false;
    } else if (menuOpen) {
      menuOpen = false;
    } else {
      menuOpen = true;
      if (canControl && view.phase !== 'matchOver') session.send('pause');
    }
  }

  function onKey(e: KeyboardEvent) {
    if (mode === 'team' && !e.repeat && !menuOpen) {
      if (e.key === '+' || e.key === '=') return zoomBy(1);
      if (e.key === '-' || e.key === '_') return zoomBy(-1);
      if (e.key === '0') return setZoom(1);
    }
    if (e.key !== 'Escape' || e.repeat) return;
    e.preventDefault();
    togglePause();
  }

  // Re-layout when the mode (pitch shape) changes.
  $effect(() => {
    mode;
    controller;
    sideControls;
    minimal;
    refit();
  });

  onMount(() => {
    renderer = new Renderer(canvas);
    renderer.follow = coarse;
    try { setZoom(Number(localStorage.getItem(ZOOM_KEY)) || 1); } catch { setZoom(1); }
    const unbindKeys = bindKeyboard();

    const fit = () => {
      if (controller) {
        inputView.rotated = false;
        return;
      }
      const m = (session.view?.mode ?? 'ffa') as Mode;
      let avW: number, avH: number, rotated: boolean;
      if (sideControls) {
        // The arena takes what the two control columns leave over (none when they float over it).
        const r = arena.getBoundingClientRect();
        const cs = getComputedStyle(arena);
        const px = (v: string) => parseFloat(v) || 0;
        avH = r.height - px(cs.paddingTop) - px(cs.paddingBottom);
        avW = r.width - px(cs.paddingLeft) - px(cs.paddingRight) - (minimal ? 0 : 2 * (SIDE_MIN + px(cs.columnGap)));
        rotated = false;
      } else {
        const r = stage.getBoundingClientRect();
        avW = r.width;
        avH = r.height;
        // The long Team Up pitch turns 90° on portrait screens so it stays big on phones.
        rotated = m === 'team' && r.height > r.width * 1.05;
      }
      if (m === 'team') {
        // The camera decides what is visible: the canvas simply fills the space.
        cw = Math.max(160, Math.floor(avW));
        ch = Math.max(120, Math.floor(avH));
      } else {
        const aspect = Renderer.aspect(m, rotated);
        cw = Math.max(160, Math.floor(Math.min(avW, avH * aspect)));
        ch = Math.round(cw / aspect);
      }
      inputView.rotated = rotated;
      // Phones: at most 1.5x pixels; full 2x retina costs a lot of fill rate for little gain.
      renderer!.configure(cw, ch, Math.min(coarse ? 1.5 : 2, window.devicePixelRatio || 1), m, rotated);
    };
    refit = fit;
    const ro = new ResizeObserver(fit);
    ro.observe(stage);
    ro.observe(arena);
    fit();

    const offFx = session.onFx(e => {
      // Phone controllers buzz so players looking at the main screen get ready too.
      if (controller && (e.k === 'powerSoon' || e.k === 'power')) navigator.vibrate?.(e.k === 'power' ? [60, 40, 60] : 120);
      if (controller) return;
      renderer?.fx(e, (session.view?.mode ?? 'ffa') as Mode);
      if (e.k === 'kick') sfx.kick();
      else if (e.k === 'wall') sfx.wall();
      else if (e.k === 'bumper') sfx.bumper();
      else if (e.k === 'goal') sfx.goal();
      else if (e.k === 'power') sfx.power();
      else if (e.k === 'go') sfx.go();
    });

    let raf = 0;
    let last = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(50, now - last);
      last = now;
      session.update(now);
      // The canvas is hidden in the lobby and on phone controllers: don't paint it there.
      if (!controller && !inLobby) renderer?.draw(session.frame(now), now, dt);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    const unlock = () => sfx.unlock();
    window.addEventListener('pointerdown', unlock);
    for (const t of ['pointerdown', 'pointermove', 'keydown']) window.addEventListener(t, wake);
    wake();

    return () => {
      cancelAnimationFrame(raf);
      inputView.rotated = false;
      refit = () => {};
      ro.disconnect();
      unbindKeys();
      offFx();
      window.removeEventListener('pointerdown', unlock);
      for (const t of ['pointerdown', 'pointermove', 'keydown']) window.removeEventListener(t, wake);
      clearTimeout(wakeTimer);
    };
  });
</script>

<svelte:window onkeydown={onKey} />

<div class="relative flex h-dvh flex-col overflow-hidden no-select" class:sideways class:pad={landscapePad}>
  <Hud {session} {onexit} onpause={togglePause} slim={sideControls} overlay={minimal} faded={minimal && !awake && !showMenu}
    phoneView={phoneOnline ? phoneView : undefined} onphoneview={setPhoneView} />
  {#if view && playing && !controller && !sideScores && !sideControls && !minimal}
    <Scoreboard {view} myId={session.myId}>
      {#snippet notice()}<PowerNotice {session} />{/snippet}
    </Scoreboard>
  {/if}

  {#if view && playing && !controller && !sideScores && !sideControls && !minimal}
    <div class="px-2 pt-2 sm:px-4 lg:hidden"><PowerPanel {view} compact /></div>
  {/if}

  {#if inLobby && view}
    <!-- The lobby is its own page: the arena isn't drawn behind it. -->
    <Lobby {session} {view} {onexit} />
  {/if}

  {#if controller}
    {#if !landscapePad}
    <section class="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 px-5 text-center">
      <p class="lbl">{watching ? 'Spectator' : 'Controller'}</p>
      <p class="font-display text-2xl font-bold text-accent">{me?.name ?? ''}</p>
      <p class="text-sm text-muted">Watch the match on the main screen.</p>
      <Button class="mt-2" onclick={() => setPhoneView('arena')}><Icon name="map" size={16} /> Show arena on this phone</Button>
    </section>
    {/if}
    {#if showMenu}
      <PauseMenu {session} {canControl} {onexit} onclose={() => (menuOpen = false)}
        oneditcontrols={landscapePad ? () => (padEditing = true) : undefined} />
    {/if}
  {/if}

  <!-- The arena stays mounted (hidden in the lobby) so the renderer keeps its canvas. -->
  <main bind:this={arena} class:balanced={sideScores} class:touchSides={sideControls} class:floating={minimal && sideControls}
    class="relative min-h-0 flex-1 {minimal ? '' : 'gap-3 px-2 pt-2 sm:px-4'} {inLobby || controller ? 'hidden' : 'flex'} {minimal ? '' : touchUi ? 'pb-2' : 'pb-2 sm:pb-4'}">
    {#if sideControls && view && me}
      <aside class="flex min-w-0 flex-1 flex-col gap-2" aria-label="Joystick">
        {#if !minimal}<Scoreboard {view} myId={session.myId} side="left" />{/if}
        <TouchControls boost={me.boost} part="stick" />
      </aside>
    {:else if sideScores && view}
      <aside class="rail justify-self-end" aria-label="Left players">
        <Scoreboard {view} myId={session.myId} side="left" />
      </aside>
    {/if}
    <div bind:this={stage} class="relative grid min-w-0 place-items-center {colControls ? 'shrink-0' : 'flex-1'}" style:width={colControls ? `${cw}px` : undefined}>
      <!-- Team Up: the canvas fills the space (camera). 1 vs All: sized to the pitch. -->
      <div class={mode === 'team' ? 'absolute inset-0' : 'relative'} style:width={mode === 'team' ? undefined : `${cw}px`} style:height={mode === 'team' ? undefined : `${ch}px`} onwheel={onWheel}>
        <canvas bind:this={canvas} class="block" style:width="{cw}px" style:height="{ch}px" aria-label="Match arena"></canvas>
        <Overlays {session} notice={!minimal && !(mode === 'team' && !controller && !sideScores && !sideControls)} />
        {#if minimal}<MiniHud {session} />{/if}
        {#if minimal && !coarse && me?.inMatch && view?.phase !== 'matchOver'}
          <div class="pointer-events-none absolute bottom-2 left-2 z-10 flex items-center gap-2 rounded-full border border-line bg-bg/70 py-1 pr-3 pl-2 text-[11px] text-faint">
            <span class="font-display font-bold text-accent uppercase">Turbo</span>
            <span class="h-1.5 w-24 overflow-hidden rounded-full bg-raised"><span class="block h-full rounded-full bg-accent" style:width="{me.boost}%"></span></span>
            <span>WASD · Space</span>
          </div>
        {/if}
        {#if mode === 'team' && playing}
          <div class="absolute right-2 bottom-2 z-10 flex items-center gap-1 rounded-full border border-line bg-bg/70 px-1 py-0.5 text-[13px] text-muted">
            <button class="h-7 w-7 rounded-full hover:bg-raised" aria-label="Zoom out" onclick={() => zoomBy(-1)}>−</button>
            <button class="tabular h-7 min-w-10 rounded-full px-1 text-[11px] hover:bg-raised" aria-label="Automatic zoom" onclick={() => setZoom(1)}>{zoomPct === 100 ? 'Auto' : `${zoomPct}%`}</button>
            <button class="h-7 w-7 rounded-full hover:bg-raised" aria-label="Zoom in" onclick={() => zoomBy(1)}>+</button>
          </div>
        {/if}
      </div>
      {#if showMenu}
        <PauseMenu {session} {canControl} {onexit} onclose={() => (menuOpen = false)} />
      {/if}
    </div>
    {#if sideControls && view && me}
      <aside class="flex min-w-0 flex-1 flex-col gap-2" aria-label="Turbo">
        {#if !minimal}<PowerPanel {view} corner />{/if}
        {#if mode === 'ffa'}<Scoreboard {view} myId={session.myId} side="right" />{/if}
        <TouchControls boost={me.boost} part="turbo" />
      </aside>
    {:else if sideScores && view}
      <aside class="rail justify-self-start" aria-label="Right players">
        <div class="absolute inset-x-0 top-0" aria-label="Power-up">
          <PowerPanel {view} corner />
        </div>
        <Scoreboard {view} myId={session.myId} side="right" />
      </aside>
    {:else if view && playing && !controller && !minimal}
      <aside class="hidden w-64 shrink-0 overflow-y-auto lg:block" aria-label="Power-up">
        <PowerPanel {view} />
      </aside>
    {/if}
  </main>

    {#if session.status === 'connecting'}
      <div class="fixed inset-0 top-12 z-40 grid place-items-center bg-bg text-sm text-muted">Connecting to the arena…</div>
    {:else if session.status === 'reconnecting'}
      <div class="fixed top-14 left-1/2 z-40 flex -translate-x-1/2 items-center gap-2 rounded-full border border-line bg-surface px-3 py-1.5 text-[13px] text-muted">
        <Icon name="wifi" size={14} /> Connection lost, reconnecting…
      </div>
    {:else if session.status === 'error' || session.status === 'closed'}
      <div class="fixed inset-0 z-40 grid place-items-center bg-bg/90 px-4">
        <div class="w-full max-w-sm rounded-2xl border border-line bg-surface p-5 text-center">
          <p class="font-display text-lg font-semibold">{session.status === 'closed' ? 'Disconnected from the arena' : "Couldn't join the arena"}</p>
          <p class="mt-1.5 text-sm text-muted">{session.error || 'The connection to the server ended. You can rejoin any time.'}</p>
          <Button variant="primary" block class="mt-4" onclick={onexit}>Back to menu</Button>
        </div>
      </div>
    {/if}

  {#if watching}
    <footer class:balancedFooter={sideScores} class="flex items-center justify-center gap-2 border-t border-line px-4 py-2.5 text-[13px] text-muted">
      <Icon name="eye" size={15} /> You're spectating. You can play in the next match.
    </footer>
  {:else if playing && me?.inMatch && view?.phase !== 'matchOver'}
    {#if coarse}
      {#if controller}
        <ControllerPad boost={me.boost} player={me.name} {sideways} bind:editing={padEditing}
          onshowarena={() => setPhoneView('arena')} />
      {:else if !sideControls}
        <TouchControls boost={me.boost} />
      {/if}
    {:else if !minimal}
      <footer class:balancedFooter={sideScores} class="flex items-center justify-center gap-5 border-t border-line px-4 py-2 text-[12px] text-faint">
        <span><b class="kc">WASD</b> / arrows move</span>
        <span><b class="kc">Space</b> / Shift turbo</span>
        <span class="flex items-center gap-2">
          Turbo
          <span class="h-1.5 w-28 overflow-hidden rounded-full bg-raised">
            <span class="block h-full rounded-full bg-accent transition-[width] duration-100" style:width="{me.boost}%"></span>
          </span>
        </span>
      </footer>
    {/if}
  {/if}
</div>

<style>
  /* Equal side tracks keep the pitch centered regardless of panel content. */
  main.balanced {
    display: grid;
    grid-template-columns: 1fr min(calc(100dvh - 112px), calc(100% - 320px)) 1fr;
    grid-template-rows: minmax(0, 1fr);
    padding-block: 8px;
  }
  .rail {
    position: relative;
    display: grid;
    align-items: center;
    width: min(100%, 236px);
    min-width: 0;
    grid-template-columns: minmax(0, 1fr);
  }
  .balancedFooter {
    height: 48px;
    flex-shrink: 0;
  }

  /* Landscape phone: control columns hug the screen edges, clear of notches. */
  main.touchSides {
    gap: 8px;
    padding-top: 6px;
    padding-left: max(8px, env(safe-area-inset-left));
    padding-right: max(8px, env(safe-area-inset-right));
    padding-bottom: max(8px, env(safe-area-inset-bottom));
  }
  .pad {
    padding-inline: env(safe-area-inset-left) env(safe-area-inset-right);
  }
  .sideways {
    position: fixed;
    top: 0;
    left: 100dvw;
    width: 100dvh;
    height: 100dvw;
    transform-origin: top left;
    transform: rotate(90deg);
    padding-inline: env(safe-area-inset-top) env(safe-area-inset-bottom);
  }
  main.touchSides > aside {
    min-width: 120px;
  }
  /* Team Up on a landscape phone: joystick and turbo float over the pitch's lower corners. */
  main.floating {
    padding: 0;
    gap: 0;
  }
  main.floating > aside {
    position: absolute;
    z-index: 15;
    bottom: max(10px, env(safe-area-inset-bottom));
    height: 60%;
    width: 28%;
    min-width: 0;
  }
  main.floating > aside[aria-label='Joystick'] {
    left: max(8px, env(safe-area-inset-left));
  }
  main.floating > aside[aria-label='Turbo'] {
    right: max(8px, env(safe-area-inset-right));
  }
</style>
