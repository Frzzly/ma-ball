<script lang="ts">
  import { touch } from '../lib/input';
  import Button from './ui/Button.svelte';
  import Icon from './ui/Icon.svelte';

  let { boost, sideways, player, editing = $bindable(false), onshowarena }:
    { boost: number; sideways: boolean; player: string; editing?: boolean; onshowarena?: () => void } = $props();

  type Key = 'move' | 'turbo';
  /** zones: left half is a floating joystick, right half is turbo. custom: two placed buttons. */
  type PadMode = 'zones' | 'custom';
  type Position = { x: number; y: number; size: number };
  type Layout = { mode: PadMode; move: Position; turbo: Position };
  const keys: Key[] = ['move', 'turbo'];
  const storageKey = 'maball:pad-v2';
  const oldKey = 'maball:pad-v1';
  /** Zones joystick: ring drawn on screen, and how far the thumb travels for full speed. */
  const ZONE_STICK = 96;
  const ZONE_REACH = 30;
  const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
  const positions = () => ({
    move: { x: 0.25, y: 0.6, size: 104 },
    turbo: { x: 0.75, y: 0.6, size: 104 }
  });
  const defaults = (): Layout => ({ mode: 'zones', ...positions() });
  const valid = (d: any) => d && keys.every(k => d[k] && [d[k].x, d[k].y, d[k].size].every(Number.isFinite));

  function load(): Layout {
    try {
      const data = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
      if (valid(data)) return { ...data, mode: data.mode === 'custom' ? 'custom' : 'zones' };
      // Keep positions placed with the old single-mode pad, but start on the new default.
      const old = JSON.parse(localStorage.getItem(oldKey) ?? 'null');
      if (valid(old)) return { mode: 'zones', move: old.move, turbo: old.turbo };
    } catch { /* Private browsing may disable storage. */ }
    return defaults();
  }

  let saved = load();
  let layout = $state<Layout>(structuredClone(saved));
  let temporary = $state(false);
  let selected = $state<Key>('move');
  let width = $state(0), height = $state(0);
  let area: HTMLDivElement;
  let drag: { id: number; key: Key; dx: number; dy: number } | null = null;
  let stick: { id: number; x: number; y: number } | null = null;
  /** Where the floating joystick sits in zones mode (area coordinates). */
  let origin = $state<{ x: number; y: number } | null>(null);
  const turboIds = new Set<number>();
  let knob = $state({ x: 0, y: 0 });
  let boosting = $state(false);

  const zones = $derived(layout.mode === 'zones');

  function position(p: Position) {
    const size = Math.min(clamp(p.size, 72, 176), Math.max(0, height - 24), Math.max(0, width / 2 - 24));
    const inset = size / 2 + 12;
    return { size, x: clamp(p.x * width, inset, width - inset), y: clamp(p.y * height, inset, height - inset) };
  }
  const placed = $derived({ move: position(layout.move), turbo: position(layout.turbo) });
  const overlap = $derived(!zones && Math.hypot(placed.move.x - placed.turbo.x, placed.move.y - placed.turbo.y)
    < (placed.move.size + placed.turbo.size) / 2 + 12);
  // A smaller viewport may no longer fit the saved layout.
  const pads = $derived(!editing && overlap
    ? { move: position({...layout.move, x: 0.25}), turbo: position({...layout.turbo, x: 0.75}) }
    : placed);

  /** Screen point turned into the pad's own (possibly rotated) axes. Only deltas are meaningful. */
  function point(e: PointerEvent) {
    return sideways ? { x: e.clientY, y: -e.clientX } : { x: e.clientX, y: e.clientY };
  }
  /** Pointer position inside the touch area, in its own axes. */
  function local(e: PointerEvent) {
    const r = area.getBoundingClientRect();
    return sideways ? { x: e.clientY - r.top, y: r.right - e.clientX } : { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  function startStick(e: PointerEvent) {
    stick = { id: e.pointerId, ...point(e) };
    knob = { x: 0, y: 0 };
    touch.active = true;
    touch.x = touch.y = 0;
  }
  function startTurbo(e: PointerEvent) {
    turboIds.add(e.pointerId);
    boosting = touch.boost = true;
  }

  function down(e: PointerEvent, key: Key) {
    if (editing ? drag : key === 'move' ? stick : turboIds.size) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const pos = point(e);
    if (editing) {
      selected = key;
      drag = { id: e.pointerId, key, dx: pads[key].x - pos.x, dy: pads[key].y - pos.y };
    } else if (key === 'move') startStick(e);
    else startTurbo(e);
  }

  /** Zones mode: the joystick appears where the thumb lands; any finger on the right is turbo. */
  function zoneDown(e: PointerEvent, key: Key) {
    if (editing || (key === 'move' && stick)) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    if (key === 'move') {
      startStick(e);
      origin = local(e);
    } else startTurbo(e);
  }

  function move(e: PointerEvent) {
    const pos = point(e);
    if (drag?.id === e.pointerId) {
      const p = layout[drag.key];
      const bounded = position({ ...p, x: (pos.x + drag.dx) / width, y: (pos.y + drag.dy) / height });
      p.x = bounded.x / width;
      p.y = bounded.y / height;
    } else if (stick?.id === e.pointerId) {
      const dx = pos.x - stick.x, dy = pos.y - stick.y;
      // Zones mode uses a short throw so a small thumb move already steers.
      const radius = zones ? ZONE_REACH : pads.move.size / 2;
      const d = Math.hypot(dx, dy);
      const scale = d < radius * (zones ? 0.12 : 0.15) ? 0 : 1 / Math.max(radius, d);
      touch.x = dx * scale;
      touch.y = dy * scale;
      const show = zones ? ZONE_STICK * 0.3 : radius * 0.6;
      knob = { x: touch.x * show, y: touch.y * show };
    }
  }

  function release(id?: number) {
    if (id === undefined || id === drag?.id) drag = null;
    if (id === undefined || id === stick?.id) {
      stick = null;
      origin = null;
      touch.active = false;
      touch.x = touch.y = 0;
      knob = { x: 0, y: 0 };
    }
    if (id === undefined) turboIds.clear();
    else turboIds.delete(id);
    if (!turboIds.size) boosting = touch.boost = false;
  }

  function setMode(mode: PadMode) {
    release();
    layout.mode = mode;
  }

  function save() {
    saved = $state.snapshot(layout);
    try {
      localStorage.setItem(storageKey, JSON.stringify(saved));
      temporary = false;
    } catch { temporary = true; }
    release();
    editing = false;
  }

  function cancel() {
    release();
    layout = structuredClone(saved);
    editing = false;
  }

  // Opening the editor (here or from the pause menu) drops any held input.
  $effect(() => {
    if (editing) release();
  });

  $effect(() => {
    sideways;
    return () => release();
  });

  const hint = $derived(editing
    ? zones ? 'Left half: joystick appears where you touch · Right half: tap anywhere for turbo'
      : overlap ? 'Move the controls apart to save.' : 'Drag to move · Tap a control and use − / + to resize'
    : temporary ? 'Storage unavailable. Changes apply to this match only.' : 'Watch the match on the main screen.');
</script>

<svelte:window onblur={() => release()} />

{#snippet turboRing(stroke: number)}
  <svg class="pointer-events-none absolute inset-[-6px] -rotate-90" viewBox="0 0 100 100" aria-hidden="true">
    <circle cx="50" cy="50" r="47" fill="none" stroke="#3BE38A" stroke-width={stroke} stroke-dasharray="{boost * 2.953} 295.3" stroke-linecap="round" />
  </svg>
{/snippet}

<div class="flex min-h-0 flex-1 flex-col px-2">
  <div class="flex h-12 shrink-0 items-center justify-center gap-2 overflow-x-auto">
    {#if editing}
      <div class="flex shrink-0 rounded-lg border border-line bg-raised p-0.5" role="radiogroup" aria-label="Controller layout">
        {#each [['zones', 'Default'], ['custom', 'Custom']] as [m, label]}
          <button role="radio" aria-checked={layout.mode === m}
            class="h-7 rounded-md px-3 text-[13px] font-semibold {layout.mode === m ? 'bg-accent text-accent-ink' : 'text-muted'}"
            onclick={() => setMode(m as PadMode)}>{label}</button>
        {/each}
      </div>
      {#if !zones}
        <Button size="sm" aria-label="Smaller" disabled={layout[selected].size <= 72}
          onclick={() => layout[selected].size -= 8}>−</Button>
        <span class="min-w-24 text-center font-display text-sm font-bold uppercase tabular">{selected} · {Math.round(pads[selected].size)}px</span>
        <Button size="sm" aria-label="Larger" disabled={layout[selected].size >= Math.min(176, height - 24, width / 2 - 24)}
          onclick={() => layout[selected].size += 8}>+</Button>
        <Button size="sm" variant="ghost" onclick={() => { release(); Object.assign(layout, positions()); }}>Reset</Button>
      {/if}
      <Button size="sm" onclick={cancel}>Cancel</Button>
      <Button size="sm" variant="primary" disabled={overlap} onclick={save}>Save</Button>
    {:else}
      <span class="max-w-44 truncate font-display font-bold text-accent">{player}</span>
      <Button size="sm" onclick={() => (editing = true)}>Edit controls</Button>
      {#if onshowarena}
        <Button size="sm" onclick={onshowarena}><Icon name="map" size={14} /> Arena</Button>
      {/if}
    {/if}
  </div>
  <p class="h-6 shrink-0 truncate text-center text-xs text-muted" class:text-danger={editing && overlap}>{hint}</p>
  <div bind:this={area} bind:clientWidth={width} bind:clientHeight={height}
    class="relative mb-2 min-h-0 flex-1 overflow-hidden rounded-2xl {editing ? 'bg-white/5 outline outline-dashed outline-white/20' : ''}">
    {#if zones}
      <div class="absolute inset-y-0 left-0 w-1/2 touch-none" role="presentation" aria-label="Joystick area"
        onpointerdown={e => zoneDown(e, 'move')} onpointermove={move}
        onpointerup={e => release(e.pointerId)} onpointercancel={e => release(e.pointerId)}
        onlostpointercapture={e => release(e.pointerId)} oncontextmenu={e => e.preventDefault()}>
        {#if origin}
          <div class="pointer-events-none absolute grid -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-white/20 bg-black/25"
            style:left="{origin.x}px" style:top="{origin.y}px" style:width="{ZONE_STICK}px" style:height="{ZONE_STICK}px">
            <span class="size-[40%] rounded-full bg-white/60" style:transform="translate({knob.x}px,{knob.y}px)"></span>
          </div>
        {:else}
          <div class="pointer-events-none absolute top-1/2 left-1/2 grid -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-dashed border-white/15 font-display text-sm font-bold text-muted uppercase"
            style:width="{ZONE_STICK}px" style:height="{ZONE_STICK}px">Move</div>
        {/if}
      </div>
      <div class="pointer-events-none absolute inset-y-4 left-1/2 border-l border-dashed border-white/12"></div>
      <div class="absolute inset-y-0 right-0 w-1/2 touch-none transition-colors {boosting ? 'bg-accent/10' : ''}" role="presentation" aria-label="Turbo area"
        onpointerdown={e => zoneDown(e, 'turbo')}
        onpointerup={e => release(e.pointerId)} onpointercancel={e => release(e.pointerId)}
        onlostpointercapture={e => release(e.pointerId)} oncontextmenu={e => e.preventDefault()}>
        <div class="pointer-events-none absolute top-1/2 left-1/2 grid size-[112px] -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 font-display text-sm font-bold uppercase
          {boosting ? 'bg-accent text-accent-ink' : 'glow-accent border-accent/60 text-accent'}">
          Turbo
          {@render turboRing(3)}
        </div>
      </div>
    {:else}
      {#each keys as key}
        {@const pad = pads[key]}
        <button aria-label={key === 'move' ? 'Joystick' : 'Turbo'}
          class="absolute grid -translate-x-1/2 -translate-y-1/2 touch-none place-items-center rounded-full border-2 font-display text-sm font-bold uppercase
            {editing && selected === key ? 'z-10 outline-2 outline-offset-6 outline-white' : ''}
            {key === 'move' ? 'glass text-muted' : boosting ? 'bg-accent text-accent-ink' : 'glow-accent border-accent/60 text-accent'}"
          style:left="{pad.x}px" style:top="{pad.y}px" style:width="{pad.size}px" style:height="{pad.size}px"
          onpointerdown={e => down(e,key)} onpointermove={move}
          onpointerup={e => release(e.pointerId)} onpointercancel={e => release(e.pointerId)}
          onlostpointercapture={e => release(e.pointerId)} oncontextmenu={e => e.preventDefault()}>
          {key}
          {#if key === 'move'}
            <span class="pointer-events-none absolute size-[40%] rounded-full bg-white/15"
              style:transform="translate({knob.x}px,{knob.y}px)"></span>
          {:else}
            {@render turboRing(3)}
          {/if}
        </button>
      {/each}
    {/if}
  </div>
</div>
