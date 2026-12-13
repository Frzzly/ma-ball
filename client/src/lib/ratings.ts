import type { PlayerView } from '@maball/shared';

export function matchRatings(players: PlayerView[], teams: number[], winner: number) {
  const ranked = players.filter(p => p.inMatch).map(p => ({
    ...p, points: 3 * p.goals + 2 * p.assists + p.saves - 2 * p.ownGoals
  })).sort((a,b) => b.points - a.points || b.goals - a.goals ||
    b.assists - a.assists || b.saves - a.saves || a.order - b.order);

  const mvp = ranked.find(p => p.team === winner);
  const runner = winner >= 0 && teams.length === 2
    ? ranked.find(p => p.team !== winner) : undefined;
  return ranked.map(p => ({
    ...p, award: p === mvp ? 'MVP' : p === runner ? 'Losing team MVP' : ''
  })).sort((a,b) => teams.indexOf(a.team) - teams.indexOf(b.team));
}
