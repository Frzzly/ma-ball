// Bot-vs-bot simulation: `npm run sim` (or `npm run sim -- 2v2 sticky`). Prints game tempo so a
// pitch/speed change can be compared with the previous setup (run it on both versions).
import { Game, buildRoster, DEFAULT_RULES, ARENAS, TICK_HZ, TARGET_MAX } from '../../shared/src/index.ts';

const args = process.argv.slice(2);
const sticky = args.includes('sticky');
const size = args.find(a => /^\dv\d$/.test(a)) ?? '5v5';
const n = Number(size[0]);
const MATCHES = Number(args.find(a => /^\d{2,}$/.test(a)) ?? 20);
const MINUTES = 6;

const A = ARENAS.team;
let goals = 0, kicks = 0, pops = 0, playTicks = 0, nan = 0;
const firstGoal: number[] = [];
const thirds = [0, 0, 0];
let speedMax = 0;
for (let m = 0; m < MATCHES; m++) {
  const g = new Game();
  g.start('team', buildRoster('team', [], [n, n]), { ...DEFAULT_RULES, winBy: 'goals', target: TARGET_MAX, sticky });
  let first = -1, mt = 0;
  for (let t = 0; t < MINUTES * 60 * TICK_HZ; t++) {
    g.step();
    for (const e of g.drain()) {
      if (e.k === 'goal') { goals++; if (first < 0) first = mt / TICK_HZ; } else if (e.k === 'kick') kicks++; else if (e.k === 'bumper') pops++;
    }
    if (g.phase === 'playing') {
      playTicks++;
      mt++;
      const b = g.balls[0];
      if (b) {
        thirds[Math.min(2, Math.max(0, Math.floor(((b.x - (A.CX - A.HX)) / (2 * A.HX)) * 3)))]++;
        speedMax = Math.max(speedMax, Math.hypot(b.vx, b.vy));
      }
    }
    if (g.players.some(p => !Number.isFinite(p.x + p.y)) || g.balls.some(b => !Number.isFinite(b.x + b.y))) { nan++; break; }
    if (g.phase === 'idle') break;
  }
  if (first >= 0) firstGoal.push(first);
}
const min = playTicks / TICK_HZ / 60;
const tot = thirds[0] + thirds[1] + thirds[2] || 1;
console.log(JSON.stringify({
  size, sticky, matches: MATCHES, playMinutes: +min.toFixed(1),
  goalsPerMin: +(goals / min).toFixed(2),
  kicksPerMin: +(kicks / min).toFixed(1),
  stallPopsPerMin: +(pops / min).toFixed(2),
  firstGoalMedianSec: firstGoal.length ? +firstGoal.sort((a, b) => a - b)[firstGoal.length >> 1].toFixed(0) : null,
  matchesWithGoal: `${firstGoal.length}/${MATCHES}`,
  ballThirds_pct: thirds.map(v => Math.round((v / tot) * 100)),
  ballMaxSpeed_pxPerTick: +speedMax.toFixed(1),
  nanMatches: nan,
}));
