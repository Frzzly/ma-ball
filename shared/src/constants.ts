export type Mode = 'ffa' | 'team';
export type Side = 0 | 1 | 2 | 3; // bottom, left, top, right

/**
 * Arena geometry per mode, in logical canvas units.
 * The pitch is a rectangle (half-extents HX×HY) with 45° cut corners.
 * FFA: square octagon, a goal on every side. Team Up: long octagon, a goal at each end.
 */
export interface ArenaDef {
  W: number;
  H: number;
  CX: number;
  CY: number;
  HX: number;
  HY: number;
  CUT: number;
  GOAL_W: number;
  GOAL_DEPTH: number;
  goals: Side[];
  /** Diagonal wall line: |x| + |y| = DIAG (relative to centre). */
  DIAG: number;
}

function arena(a: Omit<ArenaDef, 'DIAG'>): ArenaDef {
  return { ...a, DIAG: a.HX + a.HY - a.CUT };
}

export const ARENAS: Record<Mode, ArenaDef> = {
  ffa: arena({ W: 700, H: 700, CX: 350, CY: 350, HX: 292, HY: 292, CUT: 135, GOAL_W: 140, GOAL_DEPTH: 44, goals: [0, 1, 2, 3] }),
  team: arena({ W: 1064, H: 600, CX: 532, CY: 300, HX: 470, HY: 284, CUT: 110, GOAL_W: 190, GOAL_DEPTH: 46, goals: [1, 3] }),
};

/** Distance from centre to the straight wall on a side. */
export function wallDist(a: ArenaDef, s: Side) {
  return s === 1 || s === 3 ? a.HX : a.HY;
}

/**
 * 1-vs-all: once a goal is dead its wall moves in to just past the penalty box
 * (box depth 46 + a little), so the pitch shrinks as players drop out.
 */
export const DEAD_WALL_IN = 62;

/**
 * Current walls: `side[s]` = distance from centre to side s's straight wall, `diag[q]` = the
 * diagonal wall |x| + |y| = diag[q] in corner quadrant q (see quadrant()).
 */
export interface Limits {
  side: number[];
  diag: number[];
}

/** Corner quadrant of a point relative to the centre: bit 1 = left (x < 0), bit 2 = top (y < 0). */
export function quadrant(rx: number, ry: number) {
  return (rx < 0 ? 1 : 0) | (ry < 0 ? 2 : 0);
}

/** The two straight sides that meet at corner quadrant q: [left/right side, bottom/top side]. */
export function quadrantSides(q: number): [Side, Side] {
  return [q & 1 ? 1 : 3, q & 2 ? 2 : 0];
}

/**
 * Walls right now: dead 1-vs-all goals are pulled in. When two neighbouring sides are both
 * dead, their corner's diagonal moves in too (same cut) so the pitch stays an octagon.
 */
export function sideLimits(a: ArenaDef, mode: Mode, teamHp: ArrayLike<number>): Limits {
  const dead = ([0, 1, 2, 3] as Side[]).map(s => mode === 'ffa' && a.goals.includes(s) && (teamHp[sideOwner(mode, s)] ?? 1) <= 0);
  const side = ([0, 1, 2, 3] as Side[]).map(s => wallDist(a, s) - (dead[s] ? DEAD_WALL_IN : 0));
  const diag = [0, 1, 2, 3].map(q => {
    const [sx, sy] = quadrantSides(q);
    return dead[sx] && dead[sy] ? side[sx] + side[sy] - a.CUT : a.DIAG;
  });
  return { side, diag };
}

export const TICK_HZ = 60;
export const TICK_MS = 1000 / TICK_HZ;
/** The server sends one state patch per simulation tick (60/s): cheap on a LAN, lowest latency. */

export const RULES = {
  /** In time matches nobody gets knocked out: lives are effectively unlimited. */
  TIME_HP: 99,
  /** During sudden death another ball joins every this-many ms (max SUDDEN_DEATH_MAX_BALLS). */
  SUDDEN_DEATH_BALL_MS: 30_000,
  SUDDEN_DEATH_MAX_BALLS: 3,
  COUNTDOWN_MS: 3000,
  GOAL_PAUSE_MS: 1750,
  ROUND_OVER_MS: 5000,
  MATCH_OVER_MS: 20000,
  EVENT_INTERVAL_MS: 15000,
  EVENT_DURATION_MS: 5000,
} as const;

export const PHYS = {
  /** Human top speed in px/tick: 250 px/s at TICK_HZ. */
  PLAYER_SPEED: 250 / TICK_HZ,
  /** Robot radius (FFA / Team Up up to 3v3) and on crowded Team Up pitches. */
  ROBOT_R: 17,
  ROBOT_R_CROWD: 15.5,
  BOOST_MULT: 1.55,
  BOOST_DRAIN: 1.4,
  BOOST_REGEN: 0.55,
  BOT_SPEED: 0.9,
  BALL_R: 11,
  BALL_R_GIANT: 22,
  /** Ball speeds are px/tick. Normal play is tuned slow; Hyper Ball keeps its own pace. */
  BALL_START_SPEED: 3.5,
  BALL_MIN_SPEED: 1.6,
  BALL_FRICTION: 0.99,
  KICK: 6.5,
  KICK_POWER: 8.5,
  KICK_HYPER: 13.5,
  HYPER_SPEED: 11.8,
  /** Ball speed off a bumper (dead 1-vs-all goal line); Hyper Ball adds 25%. */
  BUMPER_SPEED: 7.0,
  /** Team Up (outside Hyper Ball): the ball rolls at a constant 150 px/s... */
  TEAM_BALL_SPEED: 150 / TICK_HZ,
  /** ...and a boosted hit doubles that until the next unboosted touch. */
  TEAM_BALL_BOOST_MULT: 2,
} as const;

export const SIDE_NAMES = ['bottom', 'left', 'top', 'right'] as const;

/** Unit vector from the centre towards each side's goal. */
export const SIDE_NORMAL: Record<Side, { x: number; y: number }> = {
  0: { x: 0, y: 1 },
  1: { x: -1, y: 0 },
  2: { x: 0, y: -1 },
  3: { x: 1, y: 0 },
};

export const MODES: Record<Mode, { label: string; short: string; maxPlayers: number; desc: string }> = {
  ffa: {
    label: '1 vs All',
    short: 'FFA',
    maxPlayers: 4,
    desc: 'Up to 4 players, each guarding their own goal.',
  },
  team: {
    label: 'Team Up',
    short: 'TEAM',
    maxPlayers: 10,
    desc: 'Long pitch, two teams up to 5 vs 5, one goal each.',
  },
};

/** FFA: one colour per side. */
export const FFA_TEAMS = [
  { name: 'Purple', color: '#BF80FF' },
  { name: 'Red', color: '#FF4D5E' },
  { name: 'Blue', color: '#3DA9FF' },
  { name: 'Yellow', color: '#FFC83D' },
] as const;

/** Team Up: two teams. Team 0 defends the left goal, team 1 the right goal. */
export const TEAM_TEAMS = [
  { name: 'Blue', color: '#3DA9FF' },
  { name: 'Red', color: '#FF4D5E' },
] as const;

export const TEAM_SIDES: Record<0 | 1, Side> = { 0: 1, 1: 3 };
export const MAX_TEAM_SIZE = 5;

/**
 * How a match ends, chosen in the lobby.
 * goals: Team Up = first to N goals; FFA = everyone has N lives, last one standing wins.
 * time:  N minutes; most goals (Team Up) / fewest conceded (FFA) wins, ties go to sudden death.
 */
export type WinBy = 'goals' | 'time';
export interface MatchRules {
  winBy: WinBy;
  target: number;
}
export const TARGET_MIN = 1;
export const TARGET_MAX = 10;
export const DEFAULT_RULES: MatchRules = { winBy: 'goals', target: 5 };

/** Default bots per team chosen in the lobby (FFA: one number = bots in empty seats). */
export const DEFAULT_BOTS: Record<Mode, number[]> = { ffa: [3], team: [1, 1] };

export function teamsFor(mode: Mode) {
  return mode === 'ffa' ? FFA_TEAMS : TEAM_TEAMS;
}

/** Which team owns the goal on a given side. */
export function sideOwner(mode: Mode, side: Side): number {
  if (mode === 'ffa') return side;
  return side === 1 ? 0 : side === 3 ? 1 : -1;
}

export function teamColor(mode: Mode, team: number): string {
  return teamsFor(mode)[team]?.color ?? '#ffffff';
}

export type PowerType = 'TRIPLE' | 'HYPER' | 'BLINK' | 'GIANT';

/** `path` is a 24×24 stroke icon (rendered in the UI); `icon` is a text fallback. */
export const POWERUPS: Record<PowerType, { label: string; icon: string; color: string; desc: string; path: string }> = {
  TRIPLE: {
    label: 'Triple Ball', icon: '⚡', color: '#F472B6', desc: 'The ball splits into three. Any of them can score.',
    path: 'M16 7a4 4 0 1 1-8 0a4 4 0 1 1 8 0M11 16.5a4 4 0 1 1-8 0a4 4 0 1 1 8 0M21 16.5a4 4 0 1 1-8 0a4 4 0 1 1 8 0',
  },
  HYPER: {
    label: 'Hyper Ball', icon: '🔥', color: '#22D3EE', desc: 'The ball flies much faster.',
    path: 'M21.5 12a5 5 0 1 1-10 0a5 5 0 1 1 10 0M2 8h7M4 12h5M2 16h7',
  },
  BLINK: {
    label: 'Ghost Ball', icon: '👻', color: '#A78BFA', desc: 'The ball blinks in and out of sight.',
    path: 'M5 20.5V11a7 7 0 0 1 14 0v9.5l-2.4-1.8-2.3 1.8-2.3-1.8-2.3 1.8-2.3-1.8zM9.5 11.2h.01M14.5 11.2h.01',
  },
  GIANT: {
    label: 'Big Ball', icon: '🔮', color: '#FB923C', desc: 'The ball doubles in size: easier to hit, harder to block.',
    path: 'M17 12a5 5 0 1 1-10 0a5 5 0 1 1 10 0M3 8V3h5M21 8V3h-5M3 16v5h5M21 16v5h-5',
  },
};
export const POWER_TYPES = Object.keys(POWERUPS) as PowerType[];
