<script lang="ts">
  import { onMount } from 'svelte';
  import type { Mode } from '@maball/shared';
  import Button from './ui/Button.svelte';
  import Icon from './ui/Icon.svelte';
  import Logo from './Logo.svelte';

  let { onplay, onpractice }: { onplay: (name: string, intent: 'host' | 'join') => void; onpractice: (name: string, mode: Mode, bots: number[]) => void } = $props();

  let name = $state(load());
  let touched = $state(false);
  const valid = $derived(name.trim().length > 0);

  let arena = $state<{ hosted: boolean; playing: boolean } | null>(null);
  onMount(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const response = await fetch('/arena-status', { signal: controller.signal });
        arena = response.ok ? await response.json() : null;
      } catch {
        arena = null;
      }
      if (!controller.signal.aborted) timer = setTimeout(refresh, 3000);
    }
    void refresh();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  });

  function load() {
    try {
      return localStorage.getItem('maball:name') ?? '';
    } catch {
      return '';
    }
  }
  function save() {
    try {
      localStorage.setItem('maball:name', name.trim());
    } catch {}
  }
  function submit(e: SubmitEvent) {
    e.preventDefault();
    touched = true;
    if (!valid) return;
    save();
    const intent = e.submitter?.getAttribute('value') === 'host' ? 'host' : 'join';
    onplay(name.trim(), intent);
  }
  function practice(mode: Mode, bots: number[]) {
    save();
    onpractice(name.trim() || 'You', mode, bots);
  }

  // Bot counts per team (Team Up: [your team's bots, rival bots]). Adjustable again after a match.
  const drills: { mode: Mode; bots: number[]; title: string; sub: string }[] = [
    { mode: 'ffa', bots: [3], title: '1 vs All', sub: 'You vs 3 bots' },
    { mode: 'team', bots: [1, 2], title: 'Team 2v2', sub: 'You + 1 bot' },
    { mode: 'team', bots: [4, 5], title: 'Team 5v5', sub: 'You + 4 bots' },
  ];
</script>

<main class="mx-auto flex min-h-dvh w-full max-w-[420px] flex-col justify-center px-4 py-10">
  <header class="mb-8 flex items-center gap-3">
    <Logo size={44} />
    <div>
      <h1 class="font-display text-[28px] leading-none font-bold tracking-wide">MA-BALL</h1>
      <p class="mt-1 text-[13px] text-muted">RC robot soccer in an octagon arena</p>
    </div>
  </header>

  <form class="rounded-2xl glass p-5" onsubmit={submit} novalidate>
    <label for="name" class="mb-1.5 block text-[13px] font-semibold text-text">Player name</label>
    <input
      id="name"
      bind:value={name}
      onblur={() => (touched = true)}
      oninput={() => touched && valid && (touched = false)}
      maxlength="14"
      autocomplete="nickname"
      spellcheck="false"
      aria-invalid={touched && !valid}
      aria-describedby="name-hint"
      class="h-11 w-full rounded-xl border bg-bg px-3 text-[15px] text-text transition-colors outline-none placeholder:text-faint focus:border-accent {touched && !valid ? 'border-danger' : 'border-line'}"
      placeholder="e.g. Jokowi"
    />
    <p id="name-hint" class="mt-1.5 min-h-[18px] text-[12px] {touched && !valid ? 'text-danger' : 'text-faint'}">
      {touched && !valid ? 'Enter a name so your friends know who you are.' : 'Up to 14 characters.'}
    </p>

    {#if arena}
      <p class="lbl mb-3" aria-live="polite">
        <span class="text-accent">●</span>
        {arena.playing ? 'Match in progress' : arena.hosted ? 'Lobby open' : 'Waiting for a host'}
      </p>
    {/if}
    <div class="mt-2 grid grid-cols-2 gap-3">
      <Button type="submit" value="join" disabled={arena?.hosted === false} variant="primary" size="lg">
        <Icon name="play" size={16} /> Join Game
      </Button>
      <Button type="submit" value="host" disabled={arena?.hosted} variant={arena?.hosted === false ? 'primary' : 'secondary'} size="lg">Host Game</Button>
    </div>
    <p class="mt-3 text-center text-[12px] leading-relaxed text-muted">
      Host opens the shared lobby. Join connects to it. During a match, new players wait for the next kickoff.
    </p>
  </form>

  <section class="mt-6" aria-labelledby="practice-title">
    <h2 id="practice-title" class="mb-2.5 lbl">Offline practice</h2>
    <div class="grid grid-cols-3 gap-2">
      {#each drills as d}
        <button
          type="button"
          onclick={() => practice(d.mode, d.bots)}
          class="rounded-xl glass px-2 py-3 text-left transition-colors hover:border-line-strong hover:bg-raised"
        >
          <span class="block font-display text-[15px] font-semibold">{d.title}</span>
          <span class="mt-0.5 block text-[11.5px] text-muted">{d.sub}</span>
        </button>
      {/each}
    </div>
  </section>

  <footer class="mt-8 flex flex-wrap justify-center gap-x-4 gap-y-1 text-[12px] text-faint">
    <span><kbd class="font-sans text-muted">WASD</kbd> / arrows to move</span>
    <span><kbd class="font-sans text-muted">Space</kbd> / Shift for turbo</span>
    <span>On phones: joystick + turbo button</span>
  </footer>
</main>
