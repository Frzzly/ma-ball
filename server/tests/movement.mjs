import assert from 'node:assert/strict';
import { Game, buildRoster, PHYS } from '@maball/shared';

for (const mode of ['ffa', 'team']) {
  const game = new Game();
  game.start(mode, buildRoster(mode, [], mode === 'ffa' ? [4] : [5,5]));
  let samples = 0, moving = 0;
  for (let tick = 0; tick < 3600; tick++) {
    const before = game.players.map(p => [p.vx,p.vy,p.frozenMs]);
    const playing = game.phase === 'playing';
    game.step();
    if (!playing || game.phase !== 'playing') continue;
    game.players.forEach((p,i) => {
      const [vx,vy,frozen] = before[i];
      if (frozen || p.frozenMs) return;
      const speed = Math.hypot(p.vx,p.vy);
      assert.ok(Number.isFinite(p.x + p.y));
      assert.ok(speed <= PHYS.PLAYER_SPEED * PHYS.BOT_SPEED + 1e-6);
      assert.ok(Math.hypot(vx-p.vx,vy-p.vy) < 0.64);
      if (speed > 1) moving++;
      samples++;
    });
  }
  assert.ok(moving > 100);
  console.log(mode, samples, 'velocity checks passed');
}
