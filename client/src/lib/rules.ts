import type { Mode } from '@maball/shared';

/** Human wording for the match-end setting. */
export function rulesUnit(mode: Mode, winBy: string, n: number) {
  if (winBy === 'time') return n === 1 ? 'minute' : 'minutes';
  if (mode === 'ffa') return n === 1 ? 'life' : 'lives';
  return n === 1 ? 'goal' : 'goals';
}

export function rulesHint(mode: Mode, winBy: string, n: number) {
  if (winBy === 'time') {
    return mode === 'ffa'
      ? `After ${n} min, whoever conceded the fewest goals wins. A tie goes to sudden death, no draws.`
      : `After ${n} min, the team with more goals wins. A tie goes to golden goal, no draws.`;
  }
  return mode === 'ffa'
    ? `Everyone has ${n} ${n === 1 ? 'life' : 'lives'}. Last one standing wins.`
    : `First team to score ${n} ${n === 1 ? 'goal' : 'goals'} wins.`;
}

/** Short label for the HUD. */
export function rulesChip(mode: Mode, winBy: string, n: number) {
  if (winBy === 'time') return `${n} min`;
  return mode === 'ffa' ? `${n} ${n === 1 ? 'life' : 'lives'}` : `First to ${n}`;
}
