import test from 'node:test';
import assert from 'node:assert/strict';
import { matchRatings } from '../src/lib/ratings.ts';

function player(order, team, stats = {}) {
  return { order, team, inMatch: true, goals: 0, assists: 0, saves: 0, ownGoals: 0, ...stats };
}

test('awards are separate even when the losing side scores more points', () => {
  const rows = matchRatings([
    player(0, 0, { goals: 3 }),
    player(1, 1, { goals: 1, assists: 1, saves: 1, ownGoals: 1 }),
    player(2, 1, { goals: 1 }),
    player(3, 0, { inMatch: false, goals: 10 })
  ], [1, 0], 1);
  assert.deepEqual(rows.map(p => [p.points, p.award]), [[4, 'MVP'], [3, ''], [9, 'Losing team MVP']]);
});

test('ties use goals then assists, saves and seat order', () => {
  const rows = matchRatings([
    player(2, 0, { saves: 3 }), player(1, 0, { saves: 3 }),
    player(3, 0, { goals: 1 }), player(4, 0, { assists: 1, saves: 1 }),
    player(5, 1, { ownGoals: 1 })
  ], [0, 1], 0);
  assert.deepEqual(rows.map(p => p.order), [3, 4, 1, 2, 5]);
  assert.equal(rows.at(-1).points, -2);
});

test('four-way matches have only one MVP', () => {
  const rows = matchRatings([0,1,2,3].map(t => player(t,t)), [2,1,3,0], 2);
  assert.deepEqual(rows.map(p => p.award), ['MVP', '', '', '']);
});
