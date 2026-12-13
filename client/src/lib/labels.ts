import { FFA_TEAMS, MODES, TEAM_TEAMS, type MatchView, type Mode } from '@maball/shared';

export function teamName(view: Pick<MatchView, 'mode' | 'players'>, team: number): string {
  if (team < 0) return 'Draw';
  if (view.mode === 'team') return `Team ${TEAM_TEAMS[team]?.name ?? '?'}`;
  const p = view.players.find(pl => pl.inMatch && pl.team === team);
  return p?.name ?? FFA_TEAMS[team]?.name ?? '?';
}

export function modeLabel(mode: Mode) {
  return MODES[mode].label;
}

export function clock(sec: number) {
  return `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
}
