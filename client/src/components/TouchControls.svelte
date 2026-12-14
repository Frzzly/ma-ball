<script lang="ts">
  import { touch } from '../lib/input';

  /**
   * Phone controls. They never sit on top of the arena: GameScreen gives them their own
   * space, either one strip under the pitch (part="both", portrait) or a column on each
   * side of it (part="stick" left, part="turbo" right, landscape).
   */
  let { boost, part = 'both' }: { boost: number; part?: 'both' | 'stick' | 'turbo' } = $props();

  /** Full speed is reached this far from where the thumb landed. */
  const REACH = 44;
  const RING = 104;

  let zone: HTMLDivElement | undefined = $state();
  let origin = $state<{ x: number; y: number } | null>(null);
  let knob = $state({ x: 0, y: 0 });
  let stick: { id: number; x: number; y: number } | null = null;
  const turboIds = new Set<number>();
  let boosting = $state(false);

  function stickDown(e: PointerEvent) {
    if (stick) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    stick = { id: e.pointerId, x: e.clientX, y: e.clientY };
    const r = zone!.getBoundingClientRect();
    // Keep the whole ring inside the zone so it is never clipped.
    const half = RING / 2;
    origin = {
      x: Math.max(half, Math.min(r.width - half, e.clientX - r.left)),
      y: Math.max(half, Math.min(r.height - half, e.clientY - r.top)),
    };
    knob = { x: 0, y: 0 };
    touch.active = true;
    touch.x = touch.y = 0;
  }

  function stickMove(e: PointerEvent) {
    if (e.pointerId !== stick?.id) return;
    const dx = e.clientX - stick.x, dy = e.clientY - stick.y;
    const d = Math.hypot(dx, dy);
    // Small dead zone so a resting thumb doesn't drift.
    const scale = d < REACH * 0.15 ? 0 : 1 / Math.max(REACH, d);
    touch.x = dx * scale;
    touch.y = dy * scale;
    knob = { x: touch.x * RING * 0.3, y: touch.y * RING * 0.3 };
  }

  function stickUp(e: PointerEvent) {
    if (e.pointerId !== stick?.id) return;
    stick = null;
    origin = null;
    touch.active = false;
    touch.x = touch.y = 0;
  }

  function turboDown(e: PointerEvent) {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    turboIds.add(e.pointerId);
    boosting = touch.boost = true;
  }

  function turboUp(e: PointerEvent) {
    turboIds.delete(e.pointerId);
    if (!turboIds.size) boosting = touch.boost = false;
  }

  $effect(() => () => {
    if (part !== 'turbo') {
      touch.active = false;
      touch.x = touch.y = 0;
    }
    if (part !== 'stick') touch.boost = false;
  });
</script>

{#snippet stickZone()}
  <div
    bind:this={zone}
    class="relative h-full min-h-0 flex-1 touch-none overflow-hidden rounded-2xl border border-white/8 bg-white/[0.02]"
    role="presentation"
    aria-label="Joystick area"
    onpointerdown={stickDown}
    onpointermove={stickMove}
    onpointerup={stickUp}
    onpointercancel={stickUp}
    onlostpointercapture={stickUp}
    oncontextmenu={e => e.preventDefault()}
  >
    {#if origin}
      <div class="pointer-events-none absolute grid -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-white/20 bg-black/25"
        style:left="{origin.x}px" style:top="{origin.y}px" style:width="{RING}px" style:height="{RING}px">
        <span class="size-[42%] rounded-full bg-white/70" style:transform="translate({knob.x}px,{knob.y}px)"></span>
      </div>
    {:else}
      <div class="pointer-events-none absolute top-1/2 left-1/2 grid -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-dashed border-white/15 font-display text-xs font-bold text-muted uppercase"
        style:width="{RING}px" style:height="{RING}px">Move</div>
    {/if}
  </div>
{/snippet}

{#snippet turboZone()}
  <div
    class="relative grid h-full min-h-0 flex-1 touch-none place-items-center rounded-2xl border border-white/8 transition-colors {boosting ? 'bg-accent/10' : 'bg-white/[0.02]'}"
    role="presentation"
    aria-label="Turbo area"
    onpointerdown={turboDown}
    onpointerup={turboUp}
    onpointercancel={turboUp}
    onlostpointercapture={turboUp}
    oncontextmenu={e => e.preventDefault()}
  >
    <div class="pointer-events-none relative grid size-[88px] place-items-center rounded-full border-2 font-display text-[13px] font-bold uppercase
      {boosting ? 'border-accent bg-accent text-accent-ink' : 'border-accent/60 bg-black/35 text-accent'}">
      Turbo
      <svg class="absolute inset-[-6px] -rotate-90" viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r="47" fill="none" stroke="rgba(59,227,138,0.85)" stroke-width="3" stroke-dasharray="{(boost / 100) * 295.3} 295.3" stroke-linecap="round" />
      </svg>
    </div>
  </div>
{/snippet}

{#if part === 'stick'}
  {@render stickZone()}
{:else if part === 'turbo'}
  {@render turboZone()}
{:else}
  <div class="flex h-[min(200px,30dvh)] shrink-0 gap-2 px-2 pt-2 pb-[max(8px,env(safe-area-inset-bottom))] no-select">
    {@render stickZone()}
    {@render turboZone()}
  </div>
{/if}
