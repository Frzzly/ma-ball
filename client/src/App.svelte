<script lang="ts">
  import type { Mode } from '@maball/shared';
  import Home from './components/Home.svelte';
  import GameScreen from './components/GameScreen.svelte';
  import { OfflineSession, OnlineSession, type Session } from './lib/session.svelte';
  import { sfx } from './lib/audio';

  let session = $state<Session | null>(null);

  function play(name: string, intent: 'host' | 'join') {
    sfx.unlock();
    session = new OnlineSession(name, intent);
  }
  function practice(name: string, mode: Mode, bots: number[]) {
    sfx.unlock();
    session = new OfflineSession(name, mode, bots);
  }
  function exit() {
    session?.dispose();
    session = null;
  }
</script>

{#if session}
  {#key session}
    <GameScreen {session} onexit={exit} />
  {/key}
{:else}
  <Home onplay={play} onpractice={practice} />
{/if}
