<script lang="ts">
  import type { Session } from '../lib/session.svelte';
  import { sfx } from '../lib/audio';
  import Button from './ui/Button.svelte';
  import Icon from './ui/Icon.svelte';

  let {
    session,
    canControl,
    onclose,
    onexit,
    oneditcontrols,
  }: {
    session: Session;
    canControl: boolean;
    onclose: () => void;
    onexit: () => void;
    /** Phone controller only: hide this menu and open the pad editor. */
    oneditcontrols?: () => void;
  } = $props();

  const view = $derived(session.view);
  const paused = $derived(view?.phase === 'paused');
  let sound = $state(sfx.enabled);
  let first: HTMLButtonElement | undefined = $state();

  $effect(() => {
    first?.focus();
  });

  function resume() {
    if (paused && canControl) session.send('resume');
    onclose();
  }
</script>

<div class="fixed inset-0 z-30 grid place-items-center bg-bg/85 p-4 animate-fade" role="dialog" aria-modal="true" aria-labelledby="pause-title">
  <div class="max-h-full w-full max-w-[340px] overflow-y-auto rounded-2xl border border-line bg-surface p-5 animate-pop">
    <div class="flex items-center gap-2.5">
      <span class="grid size-9 place-items-center rounded-lg bg-raised text-accent"><Icon name="pause" size={18} /></span>
      <div class="min-w-0">
        <h2 id="pause-title" class="font-display text-xl leading-tight font-bold">{paused ? 'Paused' : 'Menu'}</h2>
        <p class="truncate text-[12.5px] text-muted">
          {#if paused}
            {session.kind === 'offline' ? 'The game is on hold' : canControl ? 'You paused the match for everyone' : `Paused by ${view?.pausedBy || 'the host'}`}
          {:else}
            The match keeps running. Only the host can pause.
          {/if}
        </p>
      </div>
    </div>

    <div class="mt-5 space-y-2">
      {#if paused && !canControl}
        <div class="grid h-11 place-items-center rounded-xl border border-dashed border-line text-[13px] text-muted">
          Waiting for the host to resume…
        </div>
      {:else}
        <Button bind:ref={first} variant="primary" size="lg" block onclick={resume}>
          <Icon name="play" size={16} /> {paused ? 'Resume' : 'Back to game'}
        </Button>
      {/if}
      {#if oneditcontrols}
        <Button block onclick={oneditcontrols}>
          <Icon name="gamepad" size={16} /> Edit controller
        </Button>
      {/if}
      <Button block onclick={() => (sound = sfx.toggle())}>
        <Icon name={sound ? 'sound' : 'mute'} size={16} /> Sound: {sound ? 'On' : 'Off'}
      </Button>
      {#if canControl}
        <Button block onclick={() => { session.send('toLobby'); onclose(); }}>
          <Icon name="home" size={16} /> {session.kind === 'offline' ? 'End practice' : 'End match, back to lobby'}
        </Button>
      {/if}
      <Button variant="ghost" block onclick={onexit}>
        <Icon name="exit" size={16} /> Leave game
      </Button>
    </div>

    <p class="mt-4 text-center text-[12px] text-faint">
      Press <kbd class="rounded border border-line px-1.5 py-0.5 font-sans text-[11px] text-muted">Esc</kbd>
      {paused && !canControl ? 'to close this menu' : 'to resume'}
    </p>
  </div>
</div>
