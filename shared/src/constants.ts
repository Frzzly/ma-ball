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

/**
 * 2026-12-18: the Team Up pitch is TEAM_FIELD times the old one (1224×690) in each direction and
 * its goals TEAM_GOAL× wider; robots and ball keep their size, and everything moves TEAM_SPEED faster
 * so crossing the pitch doesn't take ages. Bot distances scale with TEAM_LEN.
 */
export const TEAM_FIELD = 2;
export const TEAM_SPEED = 1.6;
export const TEAM_LEN = 1.5;
/** Team Up goal width vs the old pitch. */
export const TEAM_GOAL = 1.75;

export const ARENAS: Record<Mode, ArenaDef> = {
  // 2026-12-15: 1 vs All ~15% bigger (robots and ball keep their size).
  ffa: arena({ W: 806, H: 806, CX: 403, CY: 403, HX: 336, HY: 336, CUT: 155, GOAL_W: 160, GOAL_DEPTH: 50, goals: [0, 1, 2, 3] }),
  team: arena({
    W: 1224 * TEAM_FIELD, H: 690 * TEAM_FIELD, CX: 612 * TEAM_FIELD, CY: 345 * TEAM_FIELD,
    HX: 540 * TEAM_FIELD, HY: 326 * TEAM_FIELD, CUT: 126 * TEAM_FIELD,
    GOAL_W: Math.round(218 * TEAM_GOAL), GOAL_DEPTH: 52, goals: [1, 3],
  }),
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
  EVENT_INTERVAL_MS: 5000,
  EVENT_DURATION_MS: 10000,
  /** The next power-up is announced this long before it starts. */
  EVENT_WARN_MS: 3000,
} as const;

export const PHYS = {
  /** Human top speed in px/tick: 250 px/s at TICK_HZ. */
  PLAYER_SPEED: 250 / TICK_HZ,
  /** Robot radius (FFA / Team Up up to 3v3) and on crowded Team Up pitches. */
  ROBOT_R: 17,
  ROBOT_R_CROWD: 15.5,
  BOOST_MULT: 1.55,
  /** Team Up robots: 150 px/s (×TEAM_SPEED on the big pitch), and boost multiplies it by 2.5. */
  TEAM_PLAYER_SPEED: (150 * TEAM_SPEED) / TICK_HZ,
  TEAM_BOOST_MULT: 2.5,
  /**
   * Robot momentum (humans). Robots reach their pace in ACCEL_TICKS and, held in one
   * direction at full pace, creep up to MOMENTUM_BONUS above it over MOMENTUM_TICKS.
   */
  ACCEL_TICKS: 6,
  /** Turning or reversing (moving against the current velocity) accelerates this much harder. */
  TURN_ACCEL_MULT: 3,
  MOMENTUM_BONUS: 50 / TICK_HZ,
  MOMENTUM_TICKS: 90,
  /**
   * Ice Rink: turning is light, moving is heavy. The slide turns towards the stick at up to
   * ICE_TURN_RATE rad/tick, but speeding up or braking takes ICE_PUSH_TICKS, letting go coasts
   * for ICE_COAST_TICKS, and momentum builds twice as high.
   */
  ICE_TURN_RATE: 0.15,
  ICE_PUSH_TICKS: 90,
  ICE_COAST_TICKS: 420,
  ICE_MOMENTUM_MULT: 2,
  /** Ice Rink: robots bounce off walls, the ball keeps its speed and glances off robots. */
  ICE_WALL_BOUNCE: 0.6,
  ICE_DEFLECT: 0.45,
  /** Bots on ice: share of the gap to their wanted velocity closed per tick. */
  ICE_GRIP: 0.02,
  /** Big Ball: mass vs a robot (1). Hard to get going, hard to stop. */
  GIANT_MASS: 6,
  GIANT_BOUNCE: 0.2,
  /** Share of a Big Ball impact that knocks the robot back. */
  GIANT_KNOCK: 1,
  GIANT_FRICTION: 0.996,
  GIANT_MIN_SPEED: 0.6,
  /** Sticky Ball: ticks after a steal before it can be stolen back. */
  STICKY_STEAL_CD: 30,
  /** Sticky Ball: ticks after a release before anyone can grab it again. */
  STICKY_RELEASE_GHOST: 12,
  /** Sticky Ball: turbo tapped shorter than this passes (KICK); held longer is a power shot. */
  STICKY_TAP_MS: 250,
  /**
   * Sticky Ball: holding turbo charges the shot from KICK (slow) up to STICKY_SHOT_MAX
   * (very fast, 960 px/s), full after STICKY_CHARGE_MS.
   */
  STICKY_CHARGE_MS: 1000,
  STICKY_SHOT_MAX: 16,
  /** Sticky Ball: charge level of bot shots and long bot passes (bots keep their old pace). */
  STICKY_BOT_SHOT: 0.5,
  STICKY_BOT_LONG_PASS: 0.3,
  /** Sticky Ball: bots shoot within this range of the goal, or after holding STICKY_BOT_HOLD_MS. */
  STICKY_BOT_RANGE: 360,
  STICKY_BOT_HOLD_MS: 1800,
  /** Sticky Ball: bots carry the ball at least this long before shooting. */
  STICKY_BOT_MIN_HOLD_MS: 450,
  /**
   * Sticky Ball bot passing (tiki-taka): after STICKY_PASS_MIN_MS a carrier passes to an open
   * teammate when a rival closes within STICKY_PRESSURE px, or after STICKY_PASS_MS to one in a
   * better spot. Open = no rival within STICKY_OPEN px of the pass line or of the receiver.
   */
  STICKY_PASS_MIN_MS: 250,
  STICKY_PASS_MS: 900,
  STICKY_PRESSURE: 70,
  STICKY_OPEN: 24,
  STICKY_PASS_MIN: 70,
  STICKY_PASS_MAX: 460,
  /** Sticky Ball: without pressure a bot only passes to a teammate this much nearer the goal. */
  STICKY_PASS_GAIN: 150,
  /** Sticky Ball: teammates of a bot carrier run into space this far ahead of it. */
  STICKY_SUPPORT_AHEAD: 150,
  STICKY_SUPPORT_WIDE: 140,
  /** Sticky Ball: a bot turns to face its pass/shot first; it releases once within this angle (rad). */
  STICKY_AIM: 0.35,
  /** Most a robot's facing (where a Sticky Ball sits) turns per tick, in radians. */
  TURN_RATE: 0.22,
  BOOST_DRAIN: 1.4,
  BOOST_REGEN: 0.55,
  /** Bots move at one constant pace in every mode and role (no boost, no momentum). */
  BOT_SPEED: 180 / TICK_HZ,
  BALL_R: 11,
  BALL_R_GIANT: 22,
  /** Ball speeds are px/tick (+30 px/s = +0.5 on 2026-12-15). Hyper Ball keeps its own pace. */
  BALL_START_SPEED: 4.0,
  BALL_MIN_SPEED: 2.1,
  BALL_FRICTION: 0.99,
  KICK: 7.0,
  KICK_POWER: 9.0,
  KICK_HYPER: 13.5,
  HYPER_SPEED: 11.8,
  /** Ball speed off a bumper (dead 1-vs-all goal line); Hyper Ball adds 25%. */
  BUMPER_SPEED: 7.5,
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
  /** Sticky Ball game type: the ball always sticks; the other power-ups still come and go. */
  sticky?: boolean;
}
export const TARGET_MIN = 1;
export const TARGET_MAX = 10;
export const DEFAULT_RULES: MatchRules = { winBy: 'goals', target: 5, sticky: false };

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

export type PowerType = 'TRIPLE' | 'HYPER' | 'BLINK' | 'GIANT' | 'STICKY' | 'PHASE' | 'MIRROR' | 'ICE';

/**
 * `path` is a 24×24 stroke icon (rendered in the UI); `icon` is a text fallback.
 * Every power affects everyone alike, so none of them hands one team the match.
 */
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
  STICKY: {
    label: 'Sticky Ball', icon: '🧲', color: '#FACC15', desc: 'The ball sticks to whoever touches it. Touch the ball to steal it. Tap turbo to pass, hold it for a power shot.',
    path: 'M6 4v8a6 6 0 0 0 12 0V4h-4v8a2 2 0 0 1-4 0V4zM6 8h4M14 8h4',
  },
  PHASE: {
    label: 'Phase Shift', icon: '🌀', color: '#2DD4BF', desc: 'Robots pass through each other. The ball still hits them.',
    path: 'M14 12a5 5 0 1 1-10 0a5 5 0 1 1 10 0M20 12a5 5 0 1 1-10 0a5 5 0 1 1 10 0',
  },
  MIRROR: {
    label: 'Mirror Controls', icon: '🔄', color: '#E879F9', desc: "Everyone's controls are reversed: up is down, left is right.",
    path: 'M4 8h13l-3-3M20 16H7l3 3',
  },
  ICE: {
    label: 'Ice Rink', icon: '❄️', color: '#7DD3FC', desc: 'Everyone slides like on ice: slow to start, slow to stop.',
    path: 'M12 2v20M4 7l16 10M4 17l16-10M9 3l3 3 3-3M9 21l3-3 3 3',
  },
};
export const POWER_TYPES = Object.keys(POWERUPS) as PowerType[];
