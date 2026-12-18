import {
  ARENAS, MAX_TEAM_SIZE, PHYS, POWER_TYPES, RULES, SIDE_NORMAL, TEAM_SIDES, TICK_MS,
  DEFAULT_RULES, TEAM_FIELD, TEAM_LEN, TEAM_SPEED, TARGET_MAX, TARGET_MIN, quadrant, quadrantSides, sideOwner, sideLimits, wallDist,
  type ArenaDef, type Limits, type MatchRules, type Mode, type PowerType, type Side,
} from './constants.ts';

export type Phase = 'idle' | 'countdown' | 'playing' | 'goal' | 'roundOver' | 'matchOver' | 'paused';

export interface Input {
  x: number; // -1..1
  y: number; // -1..1
  boost: boolean;
}

export interface SimPlayer {
  id: string;
  name: string;
  isBot: boolean;
  team: number;
  side: Side;
  num: number;
  role: 'keeper' | 'attacker';
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  boost: number;
  frozenMs: number;
  goals: number;
  assists: number;
  saves: number;
  ownGoals: number;
  input: Input;
  /** Last direction the robot moved in (unit vector): where a Sticky Ball sits. */
  hx: number;
  hy: number;
  /** Turbo was held last tick (Sticky Ball shoots on release). */
  boostHeld: boolean;
  /** Sticky Ball: ms turbo has been held for a shot (-1 = not charging). */
  chargeMs: number;
  /** Sticky Ball bot: turning to aim a pass/shot, so movement doesn't steer its facing (ms). */
  aimMs: number;
}

export interface SimBall {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  lastTouch: string | null;
  /** Player who touched it before lastTouch (for assists). */
  prevTouch: string | null;
  /** Ticks before another save can be credited on this ball. */
  saveCd: number;
  /** Ticks during which robots can't touch the ball (after a stall drop). */
  ghost: number;
  /** Sticky Ball: player carrying the ball. */
  holder: string | null;
  holdMs: number;
  /** Sticky Ball: ticks before the ball can be stolen from its holder. */
  stealCd: number;
  /** Sticky Ball: teammate a bot passed to, who runs to meet it (ms left to arrive). */
  passTo: string | null;
  passMs: number;
}

/** Per-robot power-up effects (bit flags), shared with clients for prediction and drawing. */
export const FX_MIRROR = 1;
export const FX_ICE = 2;
/** Carrying a Sticky Ball: turbo charges a shot instead of boosting. */
export const FX_CARRY = 4;
/** Charging a Sticky Ball power shot (turbo held past STICKY_TAP_MS). */
export const FX_CHARGE = 8;

export type GameEvent =
  | { k: 'kick'; x: number; y: number; team: number }
  | { k: 'wall' }
  | { k: 'bumper'; x: number; y: number; side: Side }
  | { k: 'goal'; side: Side; team: number; scorer: string | null; assist: string | null; own: boolean; hp: number }
  | { k: 'power'; type: PowerType; x: number; y: number; team: number; owner: string | null }
  | { k: 'powerSoon'; type: PowerType }
  | { k: 'round'; round: number; winner: number }
  | { k: 'match'; winner: number }
  | { k: 'countdown'; ms: number }
  | { k: 'go' }
  | { k: 'overtime' }
  | { k: 'extraBall' }
  | { k: 'pause' }
  | { k: 'resume' };

export interface RosterEntry {
  id: string;
  name: string;
  isBot: boolean;
  /** FFA: slot 0..3 (= side). Team: 0 or 1. */
  team: number;
}

const SQRT2 = Math.SQRT2;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const perpOf = (s: Side) => ({ x: -SIDE_NORMAL[s].y, y: SIDE_NORMAL[s].x });
const SIDES: Side[] = [0, 1, 2, 3];
/** 2 seconds at 60 ticks/s. */
const STALL_TICKS = 120;
/** 1-vs-all: how far past the centre line (towards the far goal) a bot may go. */
const FFA_REACH = 10;

export const EMPTY_INPUT: Input = { x: 0, y: 0, boost: false };

export function sanitizeInput(raw: unknown): Input {
  const r = (raw ?? {}) as Partial<Input>;
  let x = clamp(Number(r.x) || 0, -1, 1);
  let y = clamp(Number(r.y) || 0, -1, 1);
  const m = Math.hypot(x, y);
  if (m > 1) {
    x /= m;
    y /= m;
  }
  return { x, y, boost: !!r.boost };
}

/**
 * Keep a robot inside the pitch (never inside goal pockets).
 * Shared by the server simulation and client-side prediction.
 */
export function clampToArena(a: ArenaDef, p: { x: number; y: number; r: number }, lim?: Limits) {
  // Goal pockets: a robot past the line of an open goal's mouth may stand inside the goal
  // (between the posts, up to the back of the net).
  for (const g of a.goals) {
    const wall = wallDist(a, g);
    if (lim && lim.side[g] < wall) continue; // dead 1-vs-all goal: walled off
    const n = SIDE_NORMAL[g], perp = perpOf(g);
    const along = (p.x - a.CX) * n.x + (p.y - a.CY) * n.y;
    const lat = (p.x - a.CX) * perp.x + (p.y - a.CY) * perp.y;
    const half = a.GOAL_W / 2 - p.r;
    if (along <= wall - p.r + 1e-6 || Math.abs(lat) > half + p.r) continue;
    const al = Math.min(along, wall + a.GOAL_DEPTH - p.r);
    const la = clamp(lat, -half, half);
    p.x = a.CX + n.x * al + perp.x * la;
    p.y = a.CY + n.y * al + perp.y * la;
    return;
  }
  // lim (from sideLimits) pulls dead 1-vs-all walls in; sides: 0 bottom, 1 left, 2 top, 3 right.
  const s = lim?.side;
  p.x = clamp(p.x, a.CX - (s?.[1] ?? a.HX) + p.r, a.CX + (s?.[3] ?? a.HX) - p.r);
  p.y = clamp(p.y, a.CY - (s?.[2] ?? a.HY) + p.r, a.CY + (s?.[0] ?? a.HY) - p.r);
  let rx = p.x - a.CX;
  let ry = p.y - a.CY;
  const diag = lim?.diag[quadrant(rx, ry)] ?? a.DIAG;
  const excess = Math.abs(rx) + Math.abs(ry) - (diag - p.r * SQRT2);
  if (excess > 0) {
    rx -= Math.sign(rx) * excess / 2;
    ry -= Math.sign(ry) * excess / 2;
    p.x = a.CX + rx;
    p.y = a.CY + ry;
  }
}

/** Turn a robot's facing towards (dx, dy) (unit vector) by at most TURN_RATE per tick. */
export function turnTowards(p: { hx: number; hy: number }, dx: number, dy: number, rate: number = PHYS.TURN_RATE) {
  const cur = Math.atan2(p.hy, p.hx);
  const want = Math.atan2(dy, dx);
  let d = want - cur;
  if (d > Math.PI) d -= 2 * Math.PI;
  else if (d < -Math.PI) d += 2 * Math.PI;
  const a = cur + Math.max(-rate, Math.min(rate, d));
  p.hx = Math.cos(a);
  p.hy = Math.sin(a);
}

/** Sticky Ball: how charged a power shot is (0..1) after turbo was held `ms`; 0 = still a tap. */
export function chargeLevel(ms: number) {
  if (ms < PHYS.STICKY_TAP_MS) return 0;
  return Math.min(1, (ms - PHYS.STICKY_TAP_MS) / (PHYS.STICKY_CHARGE_MS - PHYS.STICKY_TAP_MS));
}

/** Robot top speed (px/tick) without boost, per mode. */
export function playerSpeed(mode: Mode) {
  return mode === 'team' ? PHYS.TEAM_PLAYER_SPEED : PHYS.PLAYER_SPEED;
}

/** Fastest a human robot goes without boost: its pace plus the full momentum bonus. */
export function cruiseSpeed(mode: Mode) {
  return playerSpeed(mode) + PHYS.MOMENTUM_BONUS;
}

/**
 * Velocity a human robot gets from its input, with momentum: it accelerates towards its
 * pace instead of jumping to it, and keeps building up to MOMENTUM_BONUS extra while held
 * at full pace in one direction. Ice Rink: almost no grip. Mutates boost. Shared with prediction.
 */
export function applyHumanInput(p: { vx: number; vy: number; boost: number; input: Input }, mode: Mode, fx = 0) {
  const { boost } = p.input;
  const flip = fx & FX_MIRROR ? -1 : 1;
  const x = p.input.x * flip, y = p.input.y * flip;
  const mag = Math.hypot(x, y);
  const moving = mag > 0.01;
  const boosting = boost && p.boost > 5 && !(fx & FX_CARRY);
  const mult = mode === 'team' ? PHYS.TEAM_BOOST_MULT : PHYS.BOOST_MULT;
  const pace = playerSpeed(mode) * (boosting ? mult : 1);
  if (boosting && moving) p.boost = Math.max(0, p.boost - PHYS.BOOST_DRAIN);
  else p.boost = Math.min(100, p.boost + PHYS.BOOST_REGEN);

  const ice = !!(fx & FX_ICE);
  if (ice) {
    // Ice Rink: the slide swings round to the stick easily, but its speed changes slowly.
    const sp = Math.hypot(p.vx, p.vy);
    let want = 0, rate = playerSpeed(mode) / PHYS.ICE_COAST_TICKS;
    let hx = sp > 0.01 ? p.vx / sp : 0, hy = sp > 0.01 ? p.vy / sp : 0;
    if (moving) {
      const dx = x / mag, dy = y / mag, throttle = Math.min(1, mag);
      want = pace * throttle;
      if (sp >= want - 0.05) want = Math.min(want + PHYS.MOMENTUM_BONUS * PHYS.ICE_MOMENTUM_MULT * throttle, sp + PHYS.MOMENTUM_BONUS / PHYS.MOMENTUM_TICKS);
      rate = pace / PHYS.ICE_PUSH_TICKS;
      if (sp < 0.3) { hx = dx; hy = dy; } else {
        const h = { hx, hy };
        turnTowards(h, dx, dy, PHYS.ICE_TURN_RATE);
        hx = h.hx; hy = h.hy;
      }
    }
    const nsp = sp + clamp(want - sp, -rate, rate);
    p.vx = hx * nsp;
    p.vy = hy * nsp;
    return;
  }
  let tx = 0, ty = 0, acc: number;
  if (moving) {
    const dx = x / mag, dy = y / mag, throttle = Math.min(1, mag);
    let target = pace * throttle;
    const along = p.vx * dx + p.vy * dy;
    const bonus = PHYS.MOMENTUM_BONUS;
    if (along >= target - 0.05) {
      // Up to speed in this direction: momentum creeps the top speed up.
      target = Math.min(target + bonus * throttle, along + bonus / PHYS.MOMENTUM_TICKS);
    }
    tx = dx * target;
    ty = dy * target;
    acc = pace / PHYS.ACCEL_TICKS;
    // Turning or reversing: brake and pick up in the new direction almost at once.
    if (along < pace * throttle * 0.6) acc *= PHYS.TURN_ACCEL_MULT;
  } else {
    acc = playerSpeed(mode) / PHYS.ACCEL_TICKS;
  }
  const ax = tx - p.vx, ay = ty - p.vy;
  const am = Math.hypot(ax, ay);
  const k = am > acc ? acc / am : 1;
  p.vx += ax * k;
  p.vy += ay * k;
}

/**
 * Move a robot one tick and keep it in the arena. Velocity into a wall is dropped,
 * or bounced back on ice. Shared with prediction.
 */
export function stepRobot(a: ArenaDef, p: { x: number; y: number; r: number; vx: number; vy: number }, lim: Limits | undefined, fx = 0) {
  const ux = p.x + p.vx, uy = p.y + p.vy;
  p.x = ux;
  p.y = uy;
  clampToArena(a, p, lim);
  const cx = p.x - ux, cy = p.y - uy;
  const c = Math.hypot(cx, cy);
  if (c < 0.001) return;
  const nx = cx / c, ny = cy / c;
  const vn = p.vx * nx + p.vy * ny;
  if (vn < 0) {
    const e = fx & FX_ICE ? PHYS.ICE_WALL_BOUNCE : 0;
    p.vx -= (1 + e) * vn * nx;
    p.vy -= (1 + e) * vn * ny;
  }
}

/** Push circle `a` fully out of circle `b` (b stays put). Returns true if they touched. */
export function pushOut(a: { x: number; y: number; r: number }, b: { x: number; y: number; r: number }) {
  const dx = a.x - b.x, dy = a.y - b.y;
  const d = Math.hypot(dx, dy);
  const min = a.r + b.r;
  if (d >= min) return false;
  if (d < 0.001) {
    a.x += min;
    return true;
  }
  a.x = b.x + (dx / d) * min;
  a.y = b.y + (dy / d) * min;
  return true;
}

/** Team Up formation: (along, lateral) for attackers, by attacker count. along > 0 = own half. */
const FORMATION: Record<number, [number, number][]> = {
  0: [],
  1: [[170, 0]],
  2: [[185, -95], [185, 95]],
  3: [[200, -125], [200, 125], [90, 0]],
  4: [[215, -135], [215, 135], [95, -65], [95, 65]],
};

export class Game {
  mode: Mode = 'ffa';
  rules: MatchRules = { ...DEFAULT_RULES };
  A: ArenaDef = ARENAS.ffa;
  phase: Phase = 'idle';
  phaseMs = 0;
  round = 1;
  roundMs = 0;
  eventMs: number = RULES.EVENT_INTERVAL_MS;
  power: PowerType | null = null;
  /** Announced power-up (drawn EVENT_WARN_MS before it starts). */
  nextPower: PowerType | null = null;
  powerMs = 0;
  powerTeam = -1;
  teamHp: number[] = [];
  maxHp = 0;
  teamWins: number[] = [];
  bumperFlash = [0, 0, 0, 0];
  /** Current wall distance per side (dead 1-vs-all goals pulled in), from sideLimits. */
  lim: Limits = { side: [0, 0, 0, 0], diag: [0, 0, 0, 0] };
  players: SimPlayer[] = [];
  balls: SimBall[] = [];
  matchWinner = -1;
  /** Time ran out with a tie on lives: next goal that breaks the tie wins. */
  suddenDeath = false;
  private suddenDeathMs = 0;
  /** Phase to return to when the pause ends. */
  private pausedFrom: Phase | null = null;
  /** Anti-stall bookkeeping per ball. */
  private stall = new WeakMap<SimBall, { x: number; y: number; ticks: number; contact: number }>();
  /** Shuffle bag so every power-up shows up equally often. */
  private powerBag: PowerType[] = [];
  private lastPower: PowerType | null = null;
  private events: GameEvent[] = [];
  /** Team Up scales: ball/bot speed, bot distances, pitch positions (1 in 1 vs All). */
  private vs = 1;
  private ls = 1;
  private fs = 1;

  /** Match length in ms for time matches, 0 for goal matches. */
  get timeLimitMs() {
    return this.rules.winBy === 'time' ? this.rules.target * 60_000 : 0;
  }

  /** Rename a player (a human reconnecting from a new tab gets a new session id). */
  renameId(oldId: string, newId: string) {
    const p = this.player(oldId);
    if (p) p.id = newId;
    for (const b of this.balls) if (b.lastTouch === oldId) b.lastTouch = newId;
  }

  get teamCount() {
    return this.mode === 'ffa' ? 4 : 2;
  }

  drain(): GameEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  isAlive(p: SimPlayer) {
    return (this.teamHp[p.team] ?? 0) > 0;
  }

  hasGoal(side: Side) {
    return this.A.goals.includes(side);
  }

  goalOpen(side: Side) {
    return this.hasGoal(side) && (this.teamHp[sideOwner(this.mode, side)] ?? 0) > 0;
  }

  player(id: string) {
    return this.players.find(p => p.id === id);
  }

  setInput(id: string, input: Input) {
    const p = this.player(id);
    if (p) p.input = input;
  }

  setBot(id: string, isBot: boolean, name?: string) {
    const p = this.player(id);
    if (!p) return;
    p.isBot = isBot;
    p.input = { ...EMPTY_INPUT };
    if (name) p.name = name;
  }

  pause(): boolean {
    if (this.phase === 'idle' || this.phase === 'paused' || this.phase === 'matchOver') return false;
    this.pausedFrom = this.phase;
    this.phase = 'paused';
    this.events.push({ k: 'pause' });
    return true;
  }

  /** Resume; live play restarts with a short countdown so nobody is caught off guard. */
  resume(): boolean {
    if (this.phase !== 'paused' || !this.pausedFrom) return false;
    const from = this.pausedFrom;
    this.pausedFrom = null;
    this.events.push({ k: 'resume' });
    if (from === 'playing' || from === 'countdown') {
      this.phase = 'countdown';
      this.phaseMs = RULES.COUNTDOWN_MS;
      this.events.push({ k: 'countdown', ms: this.phaseMs });
    } else {
      this.phase = from;
    }
    return true;
  }

  /** Start a new match. Caller fills bots so FFA has 4 entries and teams are balanced. */
  start(mode: Mode, roster: RosterEntry[], rules: MatchRules = DEFAULT_RULES) {
    this.mode = mode;
    this.rules = {
      winBy: rules.winBy === 'time' ? 'time' : 'goals',
      target: Math.max(TARGET_MIN, Math.min(TARGET_MAX, Math.round(rules.target) || DEFAULT_RULES.target)),
      sticky: !!rules.sticky,
    };
    this.powerBag = [];
    this.A = ARENAS[mode];
    this.vs = mode === 'team' ? TEAM_SPEED : 1;
    this.ls = mode === 'team' ? TEAM_LEN : 1;
    this.fs = mode === 'team' ? TEAM_FIELD : 1;
    // Team Up: a bot keeps goal when the team has one, so humans get to play out.
    const keeper = new Map<number, string>();
    if (mode === 'team') {
      for (const t of [0, 1]) {
        const members = roster.filter(e => e.team === t);
        const k = members.find(e => e.isBot) ?? members[0];
        if (k) keeper.set(t, k.id);
      }
    }
    const perTeam = new Map<number, number>();
    this.players = roster.map(e => {
      const k = perTeam.get(e.team) ?? 0;
      perTeam.set(e.team, k + 1);
      const side: Side = mode === 'ffa' ? (e.team as Side) : TEAM_SIDES[e.team as 0 | 1];
      return {
        id: e.id,
        name: e.name,
        isBot: e.isBot,
        team: e.team,
        side,
        num: k + 1,
        role: mode === 'ffa' || keeper.get(e.team) === e.id ? 'keeper' : 'attacker',
        x: this.A.CX,
        y: this.A.CY,
        vx: 0,
        vy: 0,
        r: mode === 'team' && roster.length > 6 ? PHYS.ROBOT_R_CROWD : PHYS.ROBOT_R,
        boost: 100,
        frozenMs: 0,
        goals: 0,
        assists: 0,
        saves: 0,
        ownGoals: 0,
        input: { ...EMPTY_INPUT },
        hx: 1,
        hy: 0,
        boostHeld: false,
        chargeMs: -1,
        aimMs: 0,
      };
    });
    this.teamWins = new Array(this.teamCount).fill(0);
    this.round = 1;
    this.matchWinner = -1;
    this.startRound();
  }

  stop() {
    this.phase = 'idle';
    this.pausedFrom = null;
    this.players = [];
    this.balls = [];
    this.clearPower();
    this.nextPower = null;
  }

  private startRound() {
    this.maxHp = this.rules.winBy === 'goals' ? this.rules.target : RULES.TIME_HP;
    // Seats nobody plays (FFA without enough bots) start closed: their goal is a bumper.
    this.teamHp = [...Array(this.teamCount).keys()].map(t => (this.players.some(p => p.team === t) ? this.maxHp : 0));
    this.roundMs = 0;
    this.suddenDeath = false;
    this.players.forEach(p => (p.boost = 100));
    this.kickoff(RULES.COUNTDOWN_MS);
  }

  private chasers = new WeakMap<SimBall, Map<number, SimPlayer>>();

  /** Every kickoff (after a goal too) ends the active power-up and restarts the power-up clock. */
  private kickoff(countdownMs: number) {
    const A = this.A;
    this.lim = sideLimits(A, this.mode, this.teamHp);
    this.clearPower();
    this.eventMs = RULES.EVENT_INTERVAL_MS;
    // Team Up kicks off along the pitch (towards a goal); FFA in any direction.
    const ang = this.mode === 'team'
      ? (Math.random() < 0.5 ? 0 : Math.PI) + (Math.random() - 0.5) * 0.9
      : Math.random() * Math.PI * 2;
    this.balls = [this.newBall(A.CX, A.CY, ang, PHYS.BALL_START_SPEED * this.vs)];

    const bySide = new Map<Side, SimPlayer[]>();
    for (const p of this.players) {
      p.vx = p.vy = 0;
      p.frozenMs = 0;
      const list = bySide.get(p.side) ?? [];
      list.push(p);
      bySide.set(p.side, list);
    }
    for (const [side, list] of bySide) {
      const n = SIDE_NORMAL[side];
      const perp = perpOf(side);
      const attackers = list.filter(p => p.role === 'attacker');
      list.forEach((p, k) => {
        let along: number, lat: number;
        if (this.mode === 'ffa') {
          along = 190;
          lat = (k - (list.length - 1) / 2) * 54;
        } else if (p.role === 'keeper') {
          along = A.HX - 45;
          lat = 0;
        } else {
          const spot = FORMATION[attackers.length]?.[attackers.indexOf(p)] ?? [120, 0];
          [along, lat] = [spot[0] * this.fs, spot[1] * this.fs];
        }
        p.x = A.CX + n.x * along + perp.x * lat;
        p.y = A.CY + n.y * along + perp.y * lat;
        clampToArena(A, p, this.lim);
      });
    }
    this.phase = 'countdown';
    this.phaseMs = countdownMs;
    this.events.push({ k: 'countdown', ms: countdownMs });
  }

  private newBall(x: number, y: number, angle: number, speed: number): SimBall {
    return { x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, r: PHYS.BALL_R, lastTouch: null, prevTouch: null, saveCd: 0, ghost: 0, holder: null, holdMs: 0, stealCd: 0, passTo: null, passMs: 0 };
  }

  step() {
    const dt = TICK_MS;
    for (let s = 0; s < 4; s++) if (this.bumperFlash[s] > 0) this.bumperFlash[s] = Math.max(0, this.bumperFlash[s] - dt);

    switch (this.phase) {
      case 'countdown':
        this.phaseMs -= dt;
        if (this.phaseMs <= 0) {
          this.phase = 'playing';
          this.events.push({ k: 'go' });
        }
        break;
      case 'playing':
        this.simulate(dt);
        break;
      case 'goal':
        this.phaseMs -= dt;
        if (this.phaseMs <= 0) this.afterGoal();
        break;
      case 'roundOver':
        this.phaseMs -= dt;
        if (this.phaseMs <= 0) {
          this.round++;
          this.startRound();
        }
        break;
      case 'matchOver':
        this.phaseMs -= dt;
        if (this.phaseMs <= 0) this.phase = 'idle';
        break;
    }
  }

  // ───────────────────────── simulation ─────────────────────────

  private simulate(dt: number) {
    const A = this.A;
    this.roundMs += dt;

    if (this.suddenDeath) {
      // No power-ups in sudden death; extra balls keep the pressure on until someone scores.
      this.suddenDeathMs += dt;
      const want = Math.min(RULES.SUDDEN_DEATH_MAX_BALLS, 1 + Math.floor(this.suddenDeathMs / RULES.SUDDEN_DEATH_BALL_MS));
      if (this.balls.length < want) {
        const A = this.A;
        this.balls.push(this.newBall(A.CX, A.CY, Math.random() * Math.PI * 2, (PHYS.BALL_START_SPEED + 1) * this.vs));
        this.events.push({ k: 'extraBall' });
      }
    } else if (this.power) {
      this.powerMs -= dt;
      if (this.powerMs <= 0) {
        this.clearPower();
        this.eventMs = RULES.EVENT_INTERVAL_MS;
      }
    } else {
      this.eventMs -= dt;
      if (this.eventMs <= RULES.EVENT_WARN_MS && !this.nextPower) {
        this.nextPower = this.drawPower();
        this.events.push({ k: 'powerSoon', type: this.nextPower });
      }
      if (this.eventMs <= 0) this.triggerPower();
    }

    const limit = this.timeLimitMs;
    if (limit && !this.suddenDeath && this.roundMs >= limit) {
      const lead = this.leader();
      if (lead >= 0) {
        this.endRound(lead);
        return;
      }
      // Tie when time runs out: sudden death with no time limit. There are no draws.
      this.clearPower();
      this.nextPower = null;
      this.suddenDeath = true;
      this.suddenDeathMs = 0;
      this.events.push({ k: 'overtime' });
    }

    const alive = this.players.filter(p => this.isAlive(p));

    for (const p of alive) {
      if (p.frozenMs > 0) p.frozenMs = Math.max(0, p.frozenMs - dt);
      if (p.frozenMs > 0) {
        p.vx = p.vy = 0;
        continue;
      }
      if (p.isBot) this.botThink(p);
      else applyHumanInput(p, this.mode, this.fxOf(p));
    }

    for (const p of alive) {
      stepRobot(A, p, this.lim, this.fxOf(p));
      const sp = Math.hypot(p.vx, p.vy);
      if (sp > 0.3 && !(p.aimMs > 0)) turnTowards(p, p.vx / sp, p.vy / sp);
    }

    if (this.stickyOn) this.stickyRelease(alive, dt);

    // Robot–robot separation. Several passes so a robot pinned against a wall or squeezed between
    // others still stops the one pushing it (a boosting robot pushes, it never plows through).
    // Phase Shift: robots pass through each other.
    for (let pass = 0; pass < (this.power === 'PHASE' ? 0 : 6); pass++) {
      for (let i = 0; i < alive.length; i++) {
        for (let j = i + 1; j < alive.length; j++) {
          const a = alive[i], b = alive[j];
          const dx = b.x - a.x, dy = b.y - a.y;
          const d = Math.hypot(dx, dy);
          const min = a.r + b.r;
          if (d < min) {
            const nx = d > 0.001 ? dx / d : 1, ny = d > 0.001 ? dy / d : 0;
            // A frozen robot is an immovable block.
            const wa = a.frozenMs > 0 ? 0 : b.frozenMs > 0 ? 1 : 0.5;
            if (pass === 0) {
              // Inelastic hit: along the line between them both take the shared speed, so the
              // pusher is slowed by what it pushes instead of keeping its full speed.
              const va = a.vx * nx + a.vy * ny, vb = b.vx * nx + b.vy * ny;
              if (va > vb) {
                const m = wa * vb + (1 - wa) * va;
                a.vx += nx * (m - va); a.vy += ny * (m - va);
                b.vx += nx * (m - vb); b.vy += ny * (m - vb);
              }
            }
            const push = min - d;
            a.x -= nx * push * wa; a.y -= ny * push * wa;
            b.x += nx * push * (1 - wa); b.y += ny * push * (1 - wa);
            clampToArena(A, a, this.lim);
            clampToArena(A, b, this.lim);
          }
        }
      }
    }

    const hyper = this.power === 'HYPER';
    const giant = this.power === 'GIANT';
    const ice = this.power === 'ICE';
    const touching = new Set<SimBall>();
    for (const p of alive) {
      for (const b of this.balls) {
        const dx = b.x - p.x, dy = b.y - p.y;
        const d = Math.hypot(dx, dy);
        const ang = Math.atan2(dy, dx);
        if (b.ghost > 0) continue;
        if (d < b.r + p.r) {
          touching.add(b);
          if (this.stickyOn) {
            this.stickyTouch(p, b);
            continue;
          }
          if (b.saveCd <= 0 && this.isSave(p, b)) {
            p.saves++;
            b.saveCd = 45;
          }
          if (giant) {
            this.heavyTouch(p, b, d);
            continue;
          }
          // Only a boosted robot hits hard (momentum alone stays below this).
          const powerHit = Math.hypot(p.vx, p.vy) > cruiseSpeed(this.mode) * 1.05;
          const force = (hyper ? PHYS.KICK_HYPER : powerHit ? PHYS.KICK_POWER : PHYS.KICK) * this.vs;
          // Ice Rink: the ball glances off robots unpredictably.
          const kick = ice ? ang + (Math.random() - 0.5) * 2 * PHYS.ICE_DEFLECT : ang;
          b.vx = Math.cos(kick) * force + p.vx * 0.4;
          b.vy = Math.sin(kick) * force + p.vy * 0.4;
          if (b.lastTouch !== p.id) b.prevTouch = b.lastTouch;
          b.lastTouch = p.id;
          const overlap = b.r + p.r - d;
          b.x += Math.cos(ang) * overlap;
          b.y += Math.sin(ang) * overlap;
          this.events.push({ k: 'kick', x: b.x, y: b.y, team: p.team });
        }
      }
    }

    for (const b of this.balls) {
      if (b.saveCd > 0) b.saveCd--;
      this.unstick(b, touching.has(b));
    }

    // Ice Rink: the ball doesn't slow down. Big Ball: heavy, so it rolls on and can come to rest.
    const minSpeed = (hyper ? 9.5 : giant ? PHYS.GIANT_MIN_SPEED : PHYS.BALL_MIN_SPEED) * this.vs;
    const friction = hyper ? 0.998 : ice ? 1 : giant ? PHYS.GIANT_FRICTION : PHYS.BALL_FRICTION;
    for (const b of this.balls) {
      if (b.holder) {
        // Sticky Ball: carried in front of the holder.
        const h = this.player(b.holder);
        if (h) {
          const off = h.r + b.r + 1;
          b.x = h.x + h.hx * off;
          b.y = h.y + h.hy * off;
          b.vx = h.vx;
          b.vy = h.vy;
          if (this.ballWalls(b)) return;
          continue;
        }
        b.holder = null;
      }
      // Sub-step fast balls so they can't skip through a robot or wall in one tick.
      const sp0 = Math.hypot(b.vx, b.vy);
      const steps = Math.max(1, Math.ceil(sp0 / (b.r * 0.8)));
      for (let s = 0; s < steps; s++) {
        b.x += b.vx / steps;
        b.y += b.vy / steps;
        if (this.ballWalls(b)) return; // goal scored
      }
      b.vx *= friction;
      b.vy *= friction;
      const sp = Math.hypot(b.vx, b.vy);
      if (sp < minSpeed && sp > 0.01) {
        b.vx *= minSpeed / sp;
        b.vy *= minSpeed / sp;
      }
    }
  }

  /**
   * Anti-stall: a ball that stays boxed in (barely moves, or is pressed against robots)
   * for 2 s gets popped out towards the middle and can't be touched for a moment.
   */
  private unstick(b: SimBall, touched: boolean) {
    if (b.ghost > 0) b.ghost--;
    if (b.stealCd > 0) b.stealCd--;
    if (b.holder) {
      this.stall.delete(b);
      return;
    }
    const st = this.stall.get(b) ?? { x: b.x, y: b.y, ticks: 0, contact: 0 };
    this.stall.set(b, st);
    st.contact = touched ? st.contact + 1 : Math.max(0, st.contact - 2);
    if (Math.hypot(b.x - st.x, b.y - st.y) > 60) {
      st.x = b.x;
      st.y = b.y;
      st.ticks = 0;
    } else {
      st.ticks++;
    }
    if (st.ticks < STALL_TICKS && st.contact < STALL_TICKS) return;
    st.ticks = st.contact = 0;
    const A = this.A;
    const dx = A.CX - b.x, dy = A.CY - b.y;
    const d = Math.hypot(dx, dy) || 1;
    b.x += (dx / d) * 30;
    b.y += (dy / d) * 30;
    st.x = b.x;
    st.y = b.y;
    const ang = Math.atan2(dy, dx) + (Math.random() - 0.5) * 0.9;
    b.vx = Math.cos(ang) * 11 * this.vs;
    b.vy = Math.sin(ang) * 11 * this.vs;
    b.lastTouch = b.prevTouch = null;
    b.ghost = 18;
    this.events.push({ k: 'bumper', x: b.x, y: b.y, side: 0 });
  }

  /** Corner/wall bounces, goals and bumpers for one ball. Returns true if a goal was scored. */
  private ballWalls(b: SimBall): boolean {
    const A = this.A;
    let rx = b.x - A.CX, ry = b.y - A.CY;
    const q = quadrant(rx, ry);
    const diag = this.lim.diag[q];
    const excess = Math.abs(rx) + Math.abs(ry) - (diag - b.r * SQRT2);
    if (excess > 0) {
      const nx = Math.sign(rx) * Math.SQRT1_2, ny = Math.sign(ry) * Math.SQRT1_2;
      const dot = b.vx * nx + b.vy * ny;
      if (diag < A.DIAG) {
        // Corner between two dead goals: the moved-in diagonal is a bumper too.
        const [sx, sy] = quadrantSides(q);
        const ang = Math.atan2(-ny, -nx) + (Math.random() - 0.5) * 0.55;
        const speed = PHYS.BUMPER_SPEED * (this.power === 'HYPER' ? 1.25 : 1);
        b.vx = Math.cos(ang) * speed;
        b.vy = Math.sin(ang) * speed;
        b.holder = null;
        this.bumperFlash[sx] = this.bumperFlash[sy] = 160;
        this.events.push({ k: 'bumper', x: b.x, y: b.y, side: sy });
      } else if (dot > 0) {
        b.vx -= 2 * dot * nx;
        b.vy -= 2 * dot * ny;
        this.events.push({ k: 'wall' });
      }
      rx -= Math.sign(rx) * excess / 2;
      ry -= Math.sign(ry) * excess / 2;
      b.x = A.CX + rx;
      b.y = A.CY + ry;
    }

    for (const s of SIDES) {
      const n = SIDE_NORMAL[s];
      const perp = perpOf(s);
      const lim = this.lim.side[s];
      const along = (b.x - A.CX) * n.x + (b.y - A.CY) * n.y;
      if (along + b.r <= lim) continue;
      const lat = (b.x - A.CX) * perp.x + (b.y - A.CY) * perp.y;
      const inMouth = this.hasGoal(s) && Math.abs(lat) < A.GOAL_W / 2 - b.r * 0.25;
      // A dead 1-vs-all goal's moved-in wall is a bumper along its whole length.
      if (lim < wallDist(A, s)) {
        this.bumper(s, b, lat);
      } else if (inMouth && this.goalOpen(s)) {
        if (along > lim + 18) {
          this.scoreGoal(s, b);
          return true;
        }
      } else if (inMouth) {
        this.bumper(s, b, lat);
      } else {
        const a = lim - b.r;
        b.x = A.CX + n.x * a + perp.x * lat;
        b.y = A.CY + n.y * a + perp.y * lat;
        const vn = b.vx * n.x + b.vy * n.y;
        if (vn > 0) {
          b.vx -= 1.95 * vn * n.x;
          b.vy -= 1.95 * vn * n.y;
          this.events.push({ k: 'wall' });
        }
      }
    }
    return false;
  }

  private closestBall(p: { x: number; y: number }) {
    let best = this.balls[0];
    let bd = Infinity;
    for (const b of this.balls) {
      const d = Math.hypot(b.x - p.x, b.y - p.y);
      if (d < bd) { bd = d; best = b; }
    }
    return best;
  }

  /** Keep the current chaser until another attacker is clearly closer. */
  private isChaser(p: SimPlayer, ball: SimBall) {
    let teamPicks = this.chasers.get(ball);
    if (!teamPicks) {
      teamPicks = new Map();
      this.chasers.set(ball, teamPicks);
    }
    const current = teamPicks.get(p.team);
    let best: SimPlayer | undefined;
    let bd = Infinity;
    for (const m of this.players) {
      if (m.team !== p.team || m.role !== 'attacker' || m.frozenMs > 0) continue;
      const d = Math.hypot(m.x - ball.x, m.y - ball.y) - (m === current ? 24 * this.ls : 0);
      if (d < bd) { bd = d; best = m; }
    }
    if (best) teamPicks.set(p.team, best);
    return best === p;
  }

  /**
   * 1-vs-all bot decision: get back when the ball threatens our goal, otherwise attack it if
   * we're one of the two closest robots (or right next to it), else roam up the pitch.
   */
  private ffaPlan(p: SimPlayer, ball: SimBall, bAlong: number, lim: number): 'defend' | 'chase' | 'support' {
    const A = this.A;
    const n = SIDE_NORMAL[p.side];
    const vAlong = ball.vx * n.x + ball.vy * n.y;
    const pAlong = (p.x - A.CX) * n.x + (p.y - A.CY) * n.y;
    const d = Math.hypot(p.x - ball.x, p.y - ball.y);
    const danger = (vAlong > 1.2 && bAlong > -40) || bAlong > lim - 110;
    // Already goal-side and on the ball: clear it forward rather than backing off.
    if (danger && !(d < 70 && pAlong > bAlong)) return 'defend';
    let closer = 0;
    for (const o of this.players) {
      if (o === p || o.frozenMs > 0 || !this.isAlive(o)) continue;
      if (Math.hypot(o.x - ball.x, o.y - ball.y) < d) closer++;
    }
    // Bots stay in their own half: a ball past the centre line is left to the others.
    if (bAlong < -FFA_REACH) return 'support';
    if (closer === 0 || d < 120 || (closer === 1 && d < 240)) return 'chase';
    return 'support';
  }

  private botThink(p: SimPlayer) {
    const A = this.A;
    const ball = this.closestBall(p);
    if (!ball) { p.vx = p.vy = 0; return; }
    const n = SIDE_NORMAL[p.side];
    const perp = perpOf(p.side);
    const bAlong = (ball.x - A.CX) * n.x + (ball.y - A.CY) * n.y;
    const bLat = (ball.x - A.CX) * perp.x + (ball.y - A.CY) * perp.y;
    const ffa = this.mode === 'ffa';
    const lim = wallDist(A, p.side);

    let tx: number, ty: number;
    // Team Up: only keepers defend. (Letting every attacker fall back created scrums that pinned
    // the ball.) 1-vs-all: every bot guards its own goal but plays out whenever it's safe.
    let plan = ffa ? this.ffaPlan(p, ball, bAlong, lim)
      : p.role === 'keeper' ? 'defend' : this.isChaser(p, ball) ? 'chase' : 'support';
    // Sticky Ball: carry it straight at the goal; leave a teammate's ball alone; go right at a
    // rival carrier's ball to steal it (no circling round it, that made bots twitch).
    const holder = this.stickyOn && ball.holder ? this.player(ball.holder) : undefined;
    if (holder && holder !== p && holder.team === p.team && plan === 'chase') plan = 'support';
    const carry = holder === p;
    const steal = !!holder && holder.team !== p.team && plan === 'chase';
    // A pass is on its way: the receiver runs to meet it, teammates leave it to them.
    const passer = !holder && ball.passTo ? this.player(ball.passTo) : undefined;
    const receive = passer === p;
    if (passer && passer !== p && passer.team === p.team && plan === 'chase') plan = 'support';
    if (plan === 'defend') {
      // Keepers only rush out when the ball is close, and track it a little loosely.
      const guard = ffa ? lim - 80 : lim - 40;
      const rush = ffa ? 95 : lim - 100 * this.ls;
      const weight = clamp((bAlong - rush + 24) / 48, 0, 1);
      const along = guard + (bAlong + 10 - guard) * weight;
      const span = ffa ? A.GOAL_W / 2 + 15 : A.GOAL_W / 2 - 22;
      const lat = clamp(bLat * (p.role === 'keeper' ? (ffa ? 0.85 : 0.6) : 1), -span, span);
      tx = A.CX + n.x * along + perp.x * lat;
      ty = A.CY + n.y * along + perp.y * lat;
    } else if (plan === 'support') {
      // Support: only one attacker per team chases; the rest spread out so robots don't pile up.
      const mates = this.players.filter(m => m.team === p.team && m.role === 'attacker' && m.id !== p.id);
      const idx = mates.filter(m => m.num < p.num).length;
      if (ffa) {
        // Roam between our goal and the ball, well out of the box, ready for a loose ball.
        const span = A.GOAL_W / 2;
        const gx = A.CX + n.x * (lim - 95) + perp.x * clamp(bLat * 0.5, -span, span);
        const gy = A.CY + n.y * (lim - 95) + perp.y * clamp(bLat * 0.5, -span, span);
        const k = bAlong > 0 ? 0.45 : 0.6;
        tx = gx + (ball.x - gx) * k;
        ty = gy + (ball.y - gy) * k;
      } else {
        // Hold a lane: a bit behind the ball (towards own goal), spread across the pitch.
        const lanes = [-1, 1, -0.4, 0.4];
        const along = clamp(bAlong + (idx < 2 ? 70 : 150) * this.ls, -lim + 120 * this.ls, lim - 110 * this.ls);
        const lat = lanes[idx % 4] * (A.HY - 60);
        tx = A.CX + n.x * along + perp.x * lat;
        ty = A.CY + n.y * along + perp.y * lat;
      }
    } else {
      // Chaser: get behind the ball and push it towards the nearest open enemy goal.
      const { x: gx, y: gy } = this.enemyGoal(p, ball);
      const dl = Math.hypot(gx - ball.x, gy - ball.y) || 1;
      const dx = (gx - ball.x) / dl, dy = (gy - ball.y) / dl;
      const ahead = (p.x - ball.x) * dx + (p.y - ball.y) * dy > 0;
      const back = ball.r + p.r - 4;
      tx = ball.x - dx * back;
      ty = ball.y - dy * back;
      if (ahead) {
        // Circle round the ball instead of pushing it backwards.
        tx = ball.x - dx * (back + 26) - dy * 30;
        ty = ball.y - dy * (back + 26) + dx * 30;
      }
    }

    if (carry) {
      const g = this.enemyGoal(p, ball);
      tx = g.x;
      ty = g.y;
      // Dribble round rivals standing in the way instead of running into them.
      const gd = Math.hypot(g.x - p.x, g.y - p.y) || 1;
      const fx = (g.x - p.x) / gd, fy = (g.y - p.y) / gd;
      for (const o of this.players) {
        if (o.team === p.team || !this.isAlive(o)) continue;
        const ox = o.x - p.x, oy = o.y - p.y;
        const ahead = ox * fx + oy * fy, side = -ox * fy + oy * fx;
        if (ahead > 0 && ahead < 140 && Math.abs(side) < 60) {
          const dir = side >= 0 ? -1 : 1; // step to the other side of the rival
          tx = p.x + fx * 80 - fy * dir * 90;
          ty = p.y + fy * 80 + fx * dir * 90;
          break;
        }
      }
    } else if (receive) {
      tx = ball.x + ball.vx * 10;
      ty = ball.y + ball.vy * 10;
    } else if (holder && holder.team === p.team && p.role !== 'keeper' && !ffa) {
      // A teammate has the sticky ball: run into space ahead of it, in its own lane, away from rivals.
      const g = this.enemyGoal(p, ball);
      const gd = Math.hypot(g.x - holder.x, g.y - holder.y) || 1;
      const fx = (g.x - holder.x) / gd, fy = (g.y - holder.y) / gd;
      const mates = this.players.filter(m => m.team === p.team && m.role === 'attacker' && m !== holder);
      const idx = mates.filter(m => m.num < p.num).length;
      const lane = [1, -1, 0.5, -0.5][idx % 4];
      const ahead = Math.min(PHYS.STICKY_SUPPORT_AHEAD * this.ls, gd - 60);
      tx = holder.x + fx * ahead - fy * lane * PHYS.STICKY_SUPPORT_WIDE * this.ls;
      ty = holder.y + fy * ahead + fx * lane * PHYS.STICKY_SUPPORT_WIDE * this.ls;
      for (const o of this.players) {
        if (o.team === p.team) continue;
        const ox = tx - o.x, oy = ty - o.y, od = Math.hypot(ox, oy);
        if (od < 90 && od > 0.01) { tx += (ox / od) * (90 - od); ty += (oy / od) * (90 - od); }
      }
    } else if (steal) {
      tx = ball.x;
      ty = ball.y;
    }

    if (ffa && plan !== 'defend' && !carry && !receive) {
      // Never wander further than half the pitch from our own goal.
      const tAlong = (tx - A.CX) * n.x + (ty - A.CY) * n.y;
      if (tAlong < -FFA_REACH) {
        tx += n.x * (-FFA_REACH - tAlong);
        ty += n.y * (-FFA_REACH - tAlong);
      }
    }

    // Don't bump the ball towards our own goal on the way: if it sits between us and our
    // goal and we're about to touch it, step round it instead.
    if (!carry && !steal && !receive) {
      const bx = ball.x - p.x, by = ball.y - p.y;
      const bd = Math.hypot(bx, by) || 1;
      const ownward = (bx * n.x + by * n.y) / bd;
      if (bd < p.r + ball.r + 28 && ownward > 0.25) {
        let wx = -by / bd, wy = bx / bd;
        if (wx * (tx - p.x) + wy * (ty - p.y) < 0) { wx = -wx; wy = -wy; }
        tx = p.x + wx * 40 - (bx / bd) * 15;
        ty = p.y + wy * 40 - (by / bd) * 15;
      }
    }

    const fx = this.fxOf(p);
    // Mirror Controls: a bot's steering is reversed too, so it heads away from where it wants to go.
    if (fx & FX_MIRROR) { tx = 2 * p.x - tx; ty = 2 * p.y - ty; }
    const dx = tx - p.x, dy = ty - p.y;
    const d = Math.hypot(dx, dy);
    // Every bot travels at the same constant pace, keepers and chasers alike.
    const speed = PHYS.BOT_SPEED * this.vs;
    // Ease into position and limit acceleration, including sudden reversals.
    const scale = d < 1 ? 0 : speed / Math.max(18, d);
    const ax = dx * scale - p.vx, ay = dy * scale - p.vy;
    const blend = Math.min(fx & FX_ICE ? PHYS.ICE_GRIP : 0.28, speed * 0.16 / (Math.hypot(ax, ay) || 1));
    p.vx += ax * blend;
    p.vy += ay * blend;
    if (d < 1 && Math.hypot(p.vx, p.vy) < 0.08 && !(fx & FX_ICE)) p.vx = p.vy = 0;
  }

  private bumper(s: Side, b: SimBall, lat: number) {
    const A = this.A;
    const n = SIDE_NORMAL[s];
    const perp = perpOf(s);
    const a = this.lim.side[s] - b.r - 4;
    b.x = A.CX + n.x * a + perp.x * lat;
    b.y = A.CY + n.y * a + perp.y * lat;
    const speed = PHYS.BUMPER_SPEED * (this.power === 'HYPER' ? 1.25 : 1);
    const base = Math.atan2(-n.y, -n.x) + (Math.random() - 0.5) * 0.55;
    b.vx = Math.cos(base) * speed;
    b.vy = Math.sin(base) * speed;
    b.holder = null;
    this.bumperFlash[s] = 160;
    this.events.push({ k: 'bumper', x: b.x, y: b.y, side: s });
  }

  /**
   * A save: p touches a ball someone else sent that was heading into p's own open goal
   * from close range.
   */
  private isSave(p: SimPlayer, b: SimBall): boolean {
    if (b.lastTouch === p.id) return false;
    const A = this.A;
    for (const s of SIDES) {
      if (!this.goalOpen(s) || sideOwner(this.mode, s) !== p.team) continue;
      const n = SIDE_NORMAL[s];
      const perp = perpOf(s);
      const lim = wallDist(A, s);
      const along = (b.x - A.CX) * n.x + (b.y - A.CY) * n.y;
      const vAlong = b.vx * n.x + b.vy * n.y;
      if (vAlong < 1.5 || along < lim - 230 * this.ls) continue;
      const t = (lim - along) / vAlong;
      const lat = (b.x - A.CX) * perp.x + (b.y - A.CY) * perp.y + (b.vx * perp.x + b.vy * perp.y) * t;
      if (Math.abs(lat) < A.GOAL_W / 2 + b.r) return true;
    }
    return false;
  }

  private scoreGoal(side: Side, ball: SimBall) {
    const team = sideOwner(this.mode, side);
    this.teamHp[team] = Math.max(0, this.teamHp[team] - 1);
    const scorer = ball.lastTouch ? this.player(ball.lastTouch) : undefined;
    const own = !scorer || scorer.team === team;
    let assist: SimPlayer | undefined;
    if (scorer && own) scorer.ownGoals++;
    if (scorer && !own) {
      scorer.goals++;
      const prev = ball.prevTouch ? this.player(ball.prevTouch) : undefined;
      if (prev && prev.id !== scorer.id && prev.team === scorer.team) {
        prev.assists++;
        assist = prev;
      }
    }
    this.events.push({ k: 'goal', side, team, scorer: scorer?.id ?? null, assist: assist?.id ?? null, own, hp: this.teamHp[team] });
    this.phase = 'goal';
    this.phaseMs = RULES.GOAL_PAUSE_MS;
  }

  private afterGoal() {
    const alive: number[] = [];
    for (let t = 0; t < this.teamCount; t++) if (this.teamHp[t] > 0) alive.push(t);
    if (alive.length > 1) {
      const lead = this.suddenDeath ? this.leader() : -1;
      if (lead >= 0) this.endRound(lead);
      else this.kickoff(1000);
      return;
    }
    this.endRound(alive[0] ?? -1);
  }

  /** Fallback tiebreak: most lives, then most goals scored, then lowest index. */
  private bestTeam(): number {
    const goalsOf = (t: number) => this.players.filter(p => p.team === t).reduce((s, p) => s + p.goals, 0);
    return [...Array(this.teamCount).keys()]
      .filter(t => this.players.some(p => p.team === t))
      .sort((a, b) => this.teamHp[b] - this.teamHp[a] || goalsOf(b) - goalsOf(a) || a - b)[0] ?? 0;
  }

  /** Alive team with strictly the most lives, or -1 on a tie. */
  private leader(): number {
    let best = -1, bestHp = 0, tie = false;
    for (let t = 0; t < this.teamCount; t++) {
      const hp = this.teamHp[t];
      if (hp <= 0) continue;
      if (hp > bestHp) { best = t; bestHp = hp; tie = false; }
      else if (hp === bestHp) tie = true;
    }
    return tie ? -1 : best;
  }

  private endRound(winner: number) {
    this.suddenDeath = false;
    if (winner < 0) winner = this.bestTeam(); // never a draw
    if (winner >= 0) this.teamWins[winner]++;
    this.events.push({ k: 'round', round: this.round, winner });
    this.clearPower();
    // One game per match: it ends as soon as the chosen time/score condition is met.
    this.matchWinner = winner;
    this.phase = 'matchOver';
    this.phaseMs = RULES.MATCH_OVER_MS;
    this.events.push({ k: 'match', winner });
  }

  // ───────────────────────── power-ups ─────────────────────────

  /** The ball sticks: during the Sticky Ball power, or always in the Sticky game type. */
  get stickyOn() {
    return this.power === 'STICKY' || !!this.rules.sticky;
  }

  /**
   * Big Ball contact: a momentum exchange with a ball GIANT_MASS times a robot. One push barely
   * moves it; once rolling, a lone robot standing in its way gets shoved back.
   */
  private heavyTouch(p: SimPlayer, b: SimBall, d: number) {
    const M = PHYS.GIANT_MASS;
    const nx = d > 0.001 ? (b.x - p.x) / d : 1, ny = d > 0.001 ? (b.y - p.y) / d : 0;
    const overlap = b.r + p.r - d;
    b.x += nx * overlap / (M + 1);
    b.y += ny * overlap / (M + 1);
    p.x -= nx * overlap * M / (M + 1);
    p.y -= ny * overlap * M / (M + 1);
    clampToArena(this.A, p, this.lim);
    const rel = (b.vx - p.vx) * nx + (b.vy - p.vy) * ny;
    if (rel >= 0) return;
    const j = -(1 + PHYS.GIANT_BOUNCE) * rel / (1 / M + 1);
    b.vx += nx * j / M;
    b.vy += ny * j / M;
    p.vx -= nx * j * PHYS.GIANT_KNOCK;
    p.vy -= ny * j * PHYS.GIANT_KNOCK;
    if (b.lastTouch !== p.id) b.prevTouch = b.lastTouch;
    b.lastTouch = p.id;
    if (j > 1) this.events.push({ k: 'kick', x: b.x, y: b.y, team: p.team });
  }

  private clearPower() {
    // A Sticky Ball still held when the power ends is shot forward (not in the Sticky game type).
    if (!this.rules.sticky) for (const b of this.balls) if (b.holder) this.shoot(b, this.player(b.holder));
    this.power = null;
    this.powerMs = 0;
    this.powerTeam = -1;
    if (this.balls.length > 1) this.balls = [this.balls[0]];
    this.balls.forEach(b => (b.r = PHYS.BALL_R));
    this.players.forEach(p => (p.frozenMs = 0));
  }

  /** Draw from a shuffled bag: each power once per cycle, never the same twice in a row. */
  private drawPower(): PowerType {
    if (!this.powerBag.length) {
      // The Sticky game type already has a sticky ball, so that power is left out.
      const bag = POWER_TYPES.filter(t => !(this.rules.sticky && t === 'STICKY'));
      for (let i = bag.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [bag[i], bag[j]] = [bag[j], bag[i]];
      }
      if (bag[bag.length - 1] === this.lastPower) [bag[0], bag[bag.length - 1]] = [bag[bag.length - 1], bag[0]];
      this.powerBag = bag;
    }
    this.lastPower = this.powerBag.pop()!;
    return this.lastPower;
  }

  private triggerPower() {
    const A = this.A;
    const type = this.nextPower ?? this.drawPower();
    this.nextPower = null;
    this.clearPower();
    const main = this.balls[0] ?? this.newBall(A.CX, A.CY, 0, PHYS.BALL_START_SPEED);
    if (!this.balls.length) this.balls.push(main);
    this.power = type;
    this.powerMs = RULES.EVENT_DURATION_MS;

    const owner = main.lastTouch ? this.player(main.lastTouch) : undefined;
    const aliveTeams = [...Array(this.teamCount).keys()].filter(t => this.teamHp[t] > 0);
    const ownerTeam = owner?.team ?? aliveTeams[Math.floor(Math.random() * aliveTeams.length)] ?? 0;
    this.powerTeam = ownerTeam;
    const D = RULES.EVENT_DURATION_MS;

    if (type === 'TRIPLE') {
      const ang = Math.atan2(main.vy, main.vx);
      const sp = Math.max(5.5 * this.vs, Math.hypot(main.vx, main.vy));
      main.vx = Math.cos(ang) * sp;
      main.vy = Math.sin(ang) * sp;
      for (const off of [-0.65, 0.65]) {
        const b = this.newBall(main.x, main.y, ang + off, sp);
        b.lastTouch = main.lastTouch;
        b.prevTouch = main.prevTouch;
        this.balls.push(b);
      }
    } else if (type === 'HYPER') {
      for (const b of this.balls) {
        const ang = Math.atan2(b.vy, b.vx);
        b.vx = Math.cos(ang) * PHYS.HYPER_SPEED * this.vs;
        b.vy = Math.sin(ang) * PHYS.HYPER_SPEED * this.vs;
      }
    } else if (type === 'GIANT') {
      this.balls.forEach(b => (b.r = PHYS.BALL_R_GIANT));

    }
    this.events.push({ k: 'power', type, x: main.x, y: main.y, team: ownerTeam, owner: owner?.id ?? null });
  }

  /** Effects of the active power on one robot (FX_* flags). Powers hit every robot alike. */
  fxOf(p: { id: string; team: number }): number {
    let fx = this.power === 'MIRROR' ? FX_MIRROR : this.power === 'ICE' ? FX_ICE : 0;
    if (this.balls.some(b => b.holder === p.id)) {
      fx |= FX_CARRY;
      const sp = this.players.find(q => q.id === p.id);
      if (sp && sp.chargeMs >= PHYS.STICKY_TAP_MS) fx |= FX_CHARGE;
    }
    return fx;
  }

  /** Sticky Ball contact: grab a free ball, or steal it from a rival holder. */
  private stickyTouch(p: SimPlayer, b: SimBall) {
    if (b.holder === p.id) return;
    const h = b.holder ? this.player(b.holder) : undefined;
    if (h) {
      if (h.team === p.team || b.stealCd > 0) return;
      b.stealCd = PHYS.STICKY_STEAL_CD;
    }
    if (b.lastTouch !== p.id) b.prevTouch = b.lastTouch;
    b.lastTouch = p.id;
    if (h) h.chargeMs = -1;
    b.passTo = null;
    b.holder = p.id;
    b.holdMs = 0;
    p.chargeMs = -1; // turbo already held when grabbing doesn't charge: press it again
    p.boostHeld = p.input.boost;
    this.events.push({ k: 'kick', x: b.x, y: b.y, team: p.team });
  }

  /**
   * Sticky Ball shots. Humans: tap turbo to pass (released before STICKY_TAP_MS), hold it for a
   * power shot that charges up to STICKY_CHARGE_MS. Bots: shoot near the goal or after a while.
   */
  private stickyRelease(alive: SimPlayer[], dt: number) {
    for (const b of this.balls) {
      if (b.passTo && (b.passMs -= dt) <= 0) b.passTo = null;
      if (!b.holder) continue;
      const h = alive.find(p => p.id === b.holder);
      if (!h) { b.holder = null; continue; }
      b.holdMs += dt;
      if (h.isBot) {
        h.aimMs = Math.max(0, h.aimMs - dt);
        const g = this.enemyGoal(h, b);
        const gd = Math.hypot(g.x - h.x, g.y - h.y) || 1;
        const facing = (h.hx * (g.x - h.x) + h.hy * (g.y - h.y)) / gd;
        if (gd < PHYS.STICKY_BOT_RANGE * this.ls && facing > 0.6 && b.holdMs >= PHYS.STICKY_BOT_MIN_HOLD_MS) {
          this.aimShot(b, h, g.x, g.y, PHYS.STICKY_BOT_SHOT);
          continue;
        }
        // Tiki-taka: under pressure, or after a short carry, pass to the best open teammate.
        // Pressed within shooting range, shoot instead (turning to the goal).
        if (b.holdMs >= PHYS.STICKY_PASS_MIN_MS) {
          const pressed = alive.some(o => o.team !== h.team && Math.hypot(o.x - h.x, o.y - h.y) < PHYS.STICKY_PRESSURE);
          if (pressed && gd < PHYS.STICKY_BOT_RANGE * this.ls) {
            this.aimShot(b, h, g.x, g.y, PHYS.STICKY_BOT_SHOT);
            continue;
          }
          if (pressed || b.holdMs >= PHYS.STICKY_PASS_MS) {
            const mate = this.passTarget(h, b, alive, g, pressed);
            if (mate) {
              // Lead the receiver a little so the ball meets it on the run.
              const lx = mate.x + mate.vx * 8, ly = mate.y + mate.vy * 8;
              const d = Math.hypot(lx - h.x, ly - h.y) || 1;
              if (this.aimShot(b, h, lx, ly, d > 300 * this.ls ? PHYS.STICKY_BOT_LONG_PASS : 0)) {
                b.passTo = mate.id;
                b.passMs = 1500;
              }
              continue;
            }
          }
        }
        if (b.holdMs >= PHYS.STICKY_BOT_HOLD_MS) this.aimShot(b, h, g.x, g.y, PHYS.STICKY_BOT_SHOT);
        continue;
      }
      const down = h.input.boost;
      if (down && !h.boostHeld) h.chargeMs = 0;
      else if (down && h.chargeMs >= 0) h.chargeMs += dt;
      else if (!down && h.boostHeld && h.chargeMs >= 0) {
        const held = h.chargeMs;
        h.chargeMs = -1;
        this.shoot(b, h, held < PHYS.STICKY_TAP_MS ? 0 : chargeLevel(held));
      }
    }
    for (const p of alive) {
      p.boostHeld = p.input.boost;
      if (!this.balls.some(b => b.holder === p.id)) p.chargeMs = -1;
    }
  }

  /**
   * Bot carrier: turn towards (tx, ty) at TURN_RATE (the ball swings round with it) and release
   * once facing within STICKY_AIM. Returns true when the ball was released.
   */
  private aimShot(b: SimBall, h: SimPlayer, tx: number, ty: number, power: number) {
    const d = Math.hypot(tx - h.x, ty - h.y) || 1;
    const dx = (tx - h.x) / d, dy = (ty - h.y) / d;
    if (h.hx * dx + h.hy * dy >= Math.cos(PHYS.STICKY_AIM)) {
      h.hx = dx;
      h.hy = dy;
      h.aimMs = 0;
      this.shoot(b, h, power);
      return true;
    }
    turnTowards(h, dx, dy);
    h.aimMs = 50;
    return false;
  }

  /**
   * Release a held ball in the holder's heading. power: 0 = pass (KICK); a charged shot
   * scales from KICK up to STICKY_SHOT_MAX at 1. Undefined = KICK_POWER.
   */
  private shoot(b: SimBall, h: SimPlayer | undefined, power?: number) {
    b.holder = null;
    b.holdMs = 0;
    if (!h) return;
    h.chargeMs = -1;
    const off = h.r + b.r + 1;
    b.x = h.x + h.hx * off;
    b.y = h.y + h.hy * off;
    const shot = (power === undefined ? PHYS.KICK_POWER
      : PHYS.KICK + (PHYS.STICKY_SHOT_MAX - PHYS.KICK) * Math.max(0, Math.min(1, power))) * this.vs;
    const force = this.power === 'HYPER' ? Math.max(PHYS.KICK_HYPER * this.vs, shot) : shot;
    b.vx = h.hx * force + h.vx * 0.4;
    b.vy = h.hy * force + h.vy * 0.4;
    b.ghost = PHYS.STICKY_RELEASE_GHOST;
    this.events.push({ k: 'kick', x: b.x, y: b.y, team: h.team });
  }

  /**
   * Sticky Ball: the teammate a bot carrier should pass to, or none. Only open teammates count
   * (no rival near the pass line or the receiver). Prefers teammates nearer the goal; under
   * pressure any open one will do, a back pass included.
   */
  private passTarget(h: SimPlayer, b: SimBall, alive: SimPlayer[], goal: { x: number; y: number }, pressed: boolean) {
    const rivals = alive.filter(o => o.team !== h.team);
    const myGoalDist = Math.hypot(goal.x - h.x, goal.y - h.y);
    let best: SimPlayer | undefined, bestScore = -Infinity;
    for (const m of alive) {
      if (m === h || m.team !== h.team || m.frozenMs > 0) continue;
      const dx = m.x - b.x, dy = m.y - b.y;
      const d = Math.hypot(dx, dy);
      if (d < PHYS.STICKY_PASS_MIN || d > PHYS.STICKY_PASS_MAX * this.ls) continue;
      let open = Infinity;
      for (const o of rivals) {
        // Distance from the rival to the pass line (segment ball -> receiver), and to the receiver.
        const t = clamp(((o.x - b.x) * dx + (o.y - b.y) * dy) / (d * d), 0, 1);
        open = Math.min(open, Math.hypot(o.x - (b.x + dx * t), o.y - (b.y + dy * t)) - o.r);
      }
      if (open < PHYS.STICKY_OPEN) continue;
      const gain = myGoalDist - Math.hypot(goal.x - m.x, goal.y - m.y);
      if (!pressed && gain < PHYS.STICKY_PASS_GAIN * this.ls) continue; // without pressure only a clearly better spot
      const score = gain + Math.min(open, 120) * 0.8 - d * 0.25 - (m.role === 'keeper' ? 120 : 0);
      if (score > bestScore) { bestScore = score; best = m; }
    }
    return best;
  }

  /** Centre of the nearest open goal p attacks, seen from the ball. */
  private enemyGoal(p: SimPlayer, ball: { x: number; y: number }) {
    const A = this.A;
    let gx = A.CX, gy = A.CY, gd = Infinity;
    for (const s of SIDES) {
      if (!this.goalOpen(s) || sideOwner(this.mode, s) === p.team) continue;
      const lim2 = wallDist(A, s);
      const ox = A.CX + SIDE_NORMAL[s].x * lim2, oy = A.CY + SIDE_NORMAL[s].y * lim2;
      const d = Math.hypot(ox - ball.x, oy - ball.y);
      if (d < gd) { gd = d; gx = ox; gy = oy; }
    }
    return { x: gx, y: gy };
  }
}

/**
 * Build the roster from the humans that want to play plus the bot counts the host picked.
 * FFA: `bots[0]` bots fill empty seats (seats left empty become bumpers).
 * Team Up: `bots[t]` bots join team t. At least two sides always take part.
 */
export function buildRoster(
  mode: Mode,
  humans: { id: string; name: string; team: number }[],
  bots: number[],
): RosterEntry[] {
  const roster: RosterEntry[] = [];
  let botN = 0;
  const bot = (team: number): RosterEntry => ({ id: `bot-${++botN}`, name: `BOT ${botN}`, isBot: true, team });

  if (mode === 'ffa') {
    const taken = new Set<number>();
    const queue: typeof humans = [];
    for (const h of humans.slice(0, 4)) {
      if (h.team >= 0 && h.team < 4 && !taken.has(h.team)) {
        taken.add(h.team);
        roster.push({ ...h, isBot: false });
      } else queue.push(h);
    }
    for (const h of queue) {
      const t = [0, 1, 2, 3].find(i => !taken.has(i))!;
      taken.add(t);
      roster.push({ ...h, team: t, isBot: false });
    }
    let want = Math.max(Math.min(bots[0] ?? 0, 4 - taken.size), 2 - taken.size);
    for (let t = 0; t < 4 && want > 0; t++) {
      if (taken.has(t)) continue;
      roster.push(bot(t));
      want--;
    }
    return roster.sort((a, b) => a.team - b.team);
  }

  const teams: RosterEntry[][] = [[], []];
  for (const h of humans) {
    const t = h.team === 1 ? 1 : 0;
    const pick = teams[t].length < MAX_TEAM_SIZE ? t : 1 - t;
    if (teams[pick].length < MAX_TEAM_SIZE) teams[pick].push({ ...h, team: pick, isBot: false });
  }
  for (const t of [0, 1]) {
    const n = Math.max(Math.min(bots[t] ?? 0, MAX_TEAM_SIZE - teams[t].length), teams[t].length ? 0 : 1);
    for (let i = 0; i < n; i++) teams[t].push(bot(t));
  }
  return [...teams[0], ...teams[1]];
}
