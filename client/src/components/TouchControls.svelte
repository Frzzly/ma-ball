<script lang="ts">
  import { touch } from '../lib/input';

  let { boost }: { boost: number } = $props();

  const RADIUS = 52;
  let origin = $state<{ x: number; y: number } | null>(null);
  let knob = $state({ x: 0, y: 0 });
  let stickId: number | null = null;
  let boosting = $state(false);

  function stickDown(e: PointerEvent) {
    if (stickId !== null) return;
    stickId = e.pointerId;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    origin = { x: e.clientX, y: e.clientY };
    knob = { x: 0, y: 0 };
    touch.active = true;
    touch.x = touch.y = 0;
  }
  function stickMove(e: PointerEvent) {
    if (e.pointerId !== stickId || !origin) return;
    let dx = e.clientX - origin.x;
    let dy = e.clientY - origin.y;
    const d = Math.hypot(dx, dy);
    if (d > RADIUS) {
      dx = (dx / d) * RADIUS;
      dy = (dy / d) * RADIUS;
    }
    knob = { x: dx, y: dy };
    const m = Math.min(1, d / RADIUS);
    // small dead zone so a resting thumb doesn't drift
    const k = m < 0.15 ? 0 : m;
    touch.x = d ? (dx / Math.min(d, RADIUS)) * k : 0;
    touch.y = d ? (dy / Math.min(d, RADIUS)) * k : 0;
  }
  function stickUp(e: PointerEvent) {
    if (e.pointerId !== stickId) return;
    stickId = null;
    origin = null;
    touch.active = false;
    touch.x = touch.y = 0;
  }
  function boostDown(e: PointerEvent) {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    boosting = touch.boost = true;
  }
  function boostUp() {
    boosting = touch.boost = false;
  }

  $effect(() => () => {
    touch.active = touch.boost = false;
    touch.x = touch.y = 0;
  });
</script>

<div class="pointer-events-none z-20 flex fixed inset-x-0 bottom-0 h-[42dvh] max-h-[300px] items-end justify-between pb-[max(16px,env(safe-area-inset-bottom))]">
  <!-- Joystick zone: left half, appears where the thumb lands -->
  <div
    class="pointer-events-auto relative h-full w-1/2 touch-none"
    role="presentation"
    onpointerdown={stickDown}
    onpointermove={stickMove}
    onpointerup={stickUp}
    onpointercancel={stickUp}
  >
    {#if origin}
      <div class="pointer-events-none fixed size-[104px] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white/15 bg-black/25" style:left="{origin.x}px" style:top="{origin.y}px">
        <div class="absolute top-1/2 left-1/2 size-11 rounded-full bg-white/70" style:transform="translate(calc(-50% + {knob.x}px), calc(-50% + {knob.y}px))"></div>
      </div>
    {:else}
      <div class="absolute bottom-6 left-6 grid size-[104px] place-items-center rounded-full border-2 border-dashed border-white/12 text-[11px] font-semibold text-muted">MOVE</div>
    {/if}
  </div>

  <!-- Turbo button -->
  <div class="pointer-events-auto mr-6 mb-4">
    <button
      class="relative grid size-[84px] touch-none place-items-center rounded-full border-2 font-display text-[13px] font-bold transition-colors {boosting ? 'border-accent bg-accent text-accent-ink' : 'border-accent/60 bg-black/35 text-accent'}"
      aria-label="Turbo"
      onpointerdown={boostDown}
      onpointerup={boostUp}
      onpointercancel={boostUp}
      oncontextmenu={e => e.preventDefault()}
    >
      TURBO
      <svg class="absolute inset-[-6px] -rotate-90" viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r="47" fill="none" stroke="rgba(59,227,138,0.85)" stroke-width="3" stroke-dasharray="{(boost / 100) * 295.3} 295.3" stroke-linecap="round" />
      </svg>
    </button>
  </div>
</div>
