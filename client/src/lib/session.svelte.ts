import { Client, type Room } from '@colyseus/sdk';
import {
  ARENAS, DEFAULT_BOTS, DEFAULT_RULES, MAX_TEAM_SIZE, TARGET_MAX, TARGET_MIN, EMPTY_INPUT, type MatchRules, Game, TICK_MS, applyHumanInput, buildRoster, chargeLevel, clampToArena, pushOut, sideLimits, stepRobot,
  type BallView, type GameEvent, type Input, type MatchView, type Mode, type PlayerView,
} from '@maball/shared';
import { readInput } from './input';
import { deviceId } from './device';

export interface FramePlayer extends PlayerView {
  isMe: boolean;
}

/** Everything the canvas needs for one frame. */
export interface Frame {
  view: Omit<MatchView, 'players' | 'balls'>;
  players: FramePlayer[];
  balls: BallView[];
}

export type Status = 'connecting' | 'online' | 'reconnecting' | 'closed' | 'error';
type FxHandler = (e: GameEvent) => void;

const UI_REFRESH_MS = 100;

const PLAYER_FIELDS = [
  'id', 'name', 'isBot', 'connected', 'spectator', 'team', 'inMatch', 'side', 'num',
  'x', 'y', 'vx', 'vy', 'r', 'boost', 'frozen', 'fx', 'charge', 'goals', 'assists', 'saves', 'ownGoals', 'ack', 'order',
] as const;

function copyPlayer(p: any): PlayerView {
  const o: any = {};
  for (const k of PLAYER_FIELDS) o[k] = p[k];
  return o as PlayerView;
}

function scalarView(s: any): Omit<MatchView, 'players' | 'balls'> {
  return {
    phase: s.phase,
    mode: s.mode,
    hostId: s.hostId,
    round: s.round,
    roundSec: s.roundSec,
    phaseMs: s.phaseMs,
    power: s.power,
    powerMs: s.powerMs,
    powerTeam: s.powerTeam ?? -1,
    tick: s.tick ?? 0,
    eventMs: s.eventMs,
    nextPower: s.nextPower ?? '',
    maxHp: s.maxHp,
    teamHp: Array.from(s.teamHp ?? []),
    teamWins: Array.from(s.teamWins ?? []),
    bumper: Array.from(s.bumper ?? []),
    matchWinner: s.matchWinner,
    bots: Array.from(s.bots ?? []),
    pausedBy: s.pausedBy ?? '',
    winBy: s.winBy || 'goals',
    target: s.target || 5,
    sticky: !!s.sticky,
  };
}

export abstract class Session {
  abstract readonly kind: 'online' | 'offline';
  myId = '';
  /** HUD/lobby snapshot, refreshed ~10×/s. Canvas uses frame() instead. */
  view = $state.raw<MatchView | null>(null);
  status = $state<Status>('connecting');
  error = $state('');

  private fx = new Set<FxHandler>();

  onFx(h: FxHandler) {
    this.fx.add(h);
    return () => this.fx.delete(h);
  }

  protected emit(events: GameEvent[]) {
    for (const e of events) for (const h of this.fx) h(e);
  }

  me(): PlayerView | undefined {
    return this.view?.players.find(p => p.id === this.myId);
  }

  abstract send(type: string, payload?: unknown): void;
  abstract update(now: number): void;
  abstract frame(now: number): Frame | null;
  abstract dispose(): void;
}

// ───────────────────────── online ─────────────────────────

interface Snapshot {
  t: number;
  tick: number;
  p: Map<string, { x: number; y: number; r: number }>;
  b: BallView[];
}

/** Never extrapolate further than this (ticks) past the newest snapshot. */
const MAX_EXTRAP_TICKS = 3;
/**
 * Other robots and the ball are drawn a little in the past and interpolated between buffered
 * snapshots, so Wi-Fi jitter (patches arriving late and then in a bunch) doesn't make them
 * stall and jump. The delay adapts: one patch interval plus the recent arrival jitter.
 */
const INTERP_MIN_MS = 30;
const INTERP_MAX_MS = 110;
const SNAPSHOT_KEEP = 40;
/** Anything moving faster than this between snapshots was teleported (kickoff), not moving. */
const TELEPORT = 40;

export class OnlineSession extends Session {
  readonly kind = 'online';
  private room?: Room;
  private disposed = false;
  private last?: Snapshot;
  /** Recent snapshots, oldest first, for interpolation. */
  private snaps: Snapshot[] = [];
  /** Arrival time minus server time (tick × TICK_MS) of recent snapshots: network delay + clock offset. */
  private lags: number[] = [];
  private delayMs = INTERP_MIN_MS + 10;
  private lastNow = 0;
  private acc = 0;
  private lastUi = 0;

  // Own-robot prediction
  private seq = 0;
  private history: { seq: number; input: Input }[] = [];
  private predicting = false;
  private pred = { x: 0, y: 0, r: 21, vx: 0, vy: 0, boost: 100, input: { ...EMPTY_INPUT } };
  private corr = { x: 0, y: 0 };

  constructor(private name: string, private intent: 'host' | 'join') {
    super();
    void this.connect();
  }

  private async connect() {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const host = import.meta.env.DEV ? `${location.hostname}:1234` : location.host;
    try {
      const room = await new Client(`${proto}://${host}`).join('match', { name: this.name, intent: this.intent, device: deviceId() });
      if (this.disposed) {
        room.leave();
        return;
      }
      this.room = room;
      this.myId = room.sessionId;
      this.status = 'online';
      room.onStateChange(s => this.onState(s));
      room.onMessage('fx', (events: GameEvent[]) => this.emit(events));
      room.onDrop(() => (this.status = 'reconnecting'));
      room.onReconnect(() => (this.status = 'online'));
      room.onLeave(code => {
        if (this.disposed) return;
        if (code === 4101) this.error = 'MA-BALL was opened in another tab or window on this device. Keep playing there.';
        this.status = 'closed';
      });
      room.onError((_c, msg) => (this.error = msg ?? 'Connection error'));
    } catch (e: any) {
      this.status = 'error';
      const msg = String(e?.message ?? e);
      if (e?.code === 4201 || msg.includes('Arena already hosted')) {
        this.error = 'There is already a host. Choose Join Game to enter the same arena.';
        return;
      }
      if (e?.code === 4202 || msg.includes('No host yet')) {
        this.error = 'No one is hosting yet. Choose Host Game to open the lobby.';
        return;
      }
      this.error = /full|locked/i.test(msg)
        ? 'The arena is full. Try again in a moment.'
        : "Couldn't reach the server. Check your connection and try again.";
    }
  }

  private mode() {
    return ((this.room?.state as any)?.mode ?? 'ffa') as Mode;
  }

  private arena() {
    return ARENAS[this.mode()];
  }

  /** Wall distances per side, with dead 1-vs-all goals pulled in (matches the server). */
  private limits() {
    const st = this.room?.state as any;
    const mode = (st?.mode ?? 'ffa') as Mode;
    return sideLimits(ARENAS[mode], mode, Array.from(st?.teamHp ?? []) as number[]);
  }

  private onState(s: any) {
    const p = new Map<string, { x: number; y: number; r: number }>();
    s.players.forEach((pl: any, id: string) => {
      if (pl.inMatch) p.set(id, { x: pl.x, y: pl.y, r: pl.r });
    });
    const b: BallView[] = [];
    s.balls.forEach((bl: any) => b.push({ x: bl.x, y: bl.y, r: bl.r }));
    if (s.phase === 'lobby' || !Number.isFinite(s.tick)) {
      // No clock to buffer against (a fresh server has no tick yet): nothing is drawn here anyway.
      this.resetSnapshots();
    } else if (!this.last || s.tick !== this.last.tick) {
      const now = performance.now();
      const lag = now - s.tick * TICK_MS;
      // Server restarted, or its tick clock stood still (between matches): start over.
      if (this.last && (s.tick < this.last.tick || Math.abs(lag - this.lags[this.lags.length - 1]) > 500)) {
        this.resetSnapshots();
      }
      this.last = { t: now, tick: s.tick, p, b };
      this.snaps.push(this.last);
      if (this.snaps.length > SNAPSHOT_KEEP) this.snaps.shift();
      this.lags.push(lag);
      if (this.lags.length > SNAPSHOT_KEEP) this.lags.shift();
      this.updateDelay();
    } else {
      this.last.p = p;
      this.last.b = b;
    }

    // Reconcile prediction: server position + replay of inputs it hasn't applied yet.
    const me = s.players.get(this.myId);
    if (this.predicting && me) {
      const A = this.arena();
      const lim = this.limits();
      this.history = this.history.filter(h => h.seq > me.ack);
      // Robots have momentum, so the replay starts from the server's velocity too.
      const fx = me.fx ?? 0;
      const tmp = { x: me.x, y: me.y, r: me.r, vx: me.vx ?? 0, vy: me.vy ?? 0, boost: me.boost, input: EMPTY_INPUT };
      for (const h of this.history) {
        tmp.input = h.input;
        applyHumanInput(tmp, this.mode(), fx);
        stepRobot(A, tmp, lim, fx);
      }
      this.pred.vx = tmp.vx;
      this.pred.vy = tmp.vy;
      const dx = tmp.x - this.pred.x, dy = tmp.y - this.pred.y;
      if (Math.hypot(dx, dy) > 40) {
        this.pred.x = tmp.x;
        this.pred.y = tmp.y;
        this.corr.x = this.corr.y = 0;
      } else {
        this.corr.x = dx;
        this.corr.y = dy;
      }
      this.pred.boost = me.boost;
    }
  }

  private localTick() {
    const room = this.room;
    if (!room) return;
    const s: any = room.state;
    const me = s.players?.get(this.myId);
    const input = readInput();
    this.seq++;

    const canPredict = !!me && me.inMatch && s.phase === 'playing' && !me.frozen;
    if (canPredict) {
      const A = this.arena();
      const lim = this.limits();
      if (!this.predicting) {
        this.pred.x = me.x;
        this.pred.y = me.y;
        this.pred.vx = me.vx ?? 0;
        this.pred.vy = me.vy ?? 0;
        this.pred.boost = me.boost;
        this.history = [];
        this.corr.x = this.corr.y = 0;
        this.predicting = true;
      }
      this.pred.r = me.r;
      this.pred.input = input;
      applyHumanInput(this.pred, this.mode(), me.fx ?? 0);
      stepRobot(A, this.pred, lim, me.fx ?? 0);
      this.pred.x += this.corr.x * 0.25;
      this.pred.y += this.corr.y * 0.25;
      this.corr.x *= 0.75;
      this.corr.y *= 0.75;
      clampToArena(A, this.pred, lim);
      // Robots are solid (except in Phase Shift): don't let the predicted robot slide through anyone.
      if (this.last && s.power !== 'PHASE') {
        for (const [id, o] of this.last.p) if (id !== this.myId) pushOut(this.pred, o);
        clampToArena(A, this.pred, lim);
      }
      this.history.push({ seq: this.seq, input });
      if (this.history.length > 120) this.history.shift();
    } else {
      this.predicting = false;
    }

    // One input per tick: the server's ack then lines up with its simulation steps.
    if (me?.inMatch) room.send('input', { x: input.x, y: input.y, b: input.boost, s: this.seq });
  }

  send(type: string, payload?: unknown) {
    this.room?.send(type, payload);
  }

  update(now: number) {
    const dt = this.lastNow ? Math.min(100, now - this.lastNow) : 0;
    this.lastNow = now;
    this.acc += dt;
    while (this.acc >= TICK_MS) {
      this.acc -= TICK_MS;
      this.localTick();
    }
    const s: any = this.room?.state;
    if (s?.players && now - this.lastUi > UI_REFRESH_MS) {
      this.lastUi = now;
      const players: PlayerView[] = [];
      s.players.forEach((p: any) => players.push(copyPlayer(p)));
      players.sort((a, b) => a.order - b.order);
      const balls: BallView[] = [];
      s.balls.forEach((b: any) => balls.push({ x: b.x, y: b.y, r: b.r }));
      this.view = { ...scalarView(s), players, balls } as MatchView;
    }
  }

  private resetSnapshots() {
    this.last = undefined;
    this.snaps = [];
    this.lags = [];
    this.delayMs = INTERP_MIN_MS + 10;
  }

  /** Render delay: the gap between patches plus how late the slowest recent patches came. */
  private updateDelay() {
    const n = this.snaps.length;
    if (n < 3) return;
    const base = Math.min(...this.lags);
    const late = this.lags.map(l => l - base).sort((a, b) => a - b);
    const jitter = late[Math.floor(late.length * 0.9)];
    const gap = ((this.snaps[n - 1].tick - this.snaps[0].tick) / (n - 1)) * TICK_MS;
    const want = Math.max(INTERP_MIN_MS, Math.min(INTERP_MAX_MS, gap + jitter + 4));
    if (!Number.isFinite(want)) return;
    // Grow at once (stop stalls), shrink slowly (no visible speed-ups).
    this.delayMs = want > this.delayMs ? want : this.delayMs + (want - this.delayMs) * 0.05;
  }

  /** Server tick (fractional) to draw others at right now. */
  private renderTick(now: number) {
    const base = this.lags.length ? Math.min(...this.lags) : now;
    return (now - base - this.delayMs) / TICK_MS;
  }

  /** Position of one robot/ball at server time `rt` from the snapshot buffer. */
  private sample(get: (s: Snapshot) => { x: number; y: number } | undefined, rt: number) {
    const snaps = this.snaps;
    for (let i = snaps.length - 1; i > 0; i--) {
      const a = snaps[i - 1], b = snaps[i];
      if (a.tick > rt) continue;
      const pa = get(a), pb = get(b);
      if (!pb) return undefined;
      if (!pa) return { x: pb.x, y: pb.y };
      const span = b.tick - a.tick;
      // A jump between snapshots (kickoff, anti-stall pop) is shown as a jump.
      if (Math.hypot(pb.x - pa.x, pb.y - pa.y) > TELEPORT * span) return rt >= b.tick ? { x: pb.x, y: pb.y } : { x: pa.x, y: pa.y };
      // Past the newest snapshot: carry on along the last motion for a few ticks at most.
      const k = Math.min((rt - a.tick) / span, 1 + MAX_EXTRAP_TICKS / span);
      return { x: pa.x + (pb.x - pa.x) * k, y: pa.y + (pb.y - pa.y) * k };
    }
    const first = snaps[0] && get(snaps[0]);
    return first ? { x: first.x, y: first.y } : undefined;
  }

  frame(now: number): Frame | null {
    const s: any = this.room?.state;
    if (!s?.players) return null;
    const view = scalarView(s);
    const last = this.last;
    const rt = this.renderTick(now);

    const players: FramePlayer[] = [];
    let mine: FramePlayer | undefined;
    s.players.forEach((pl: any, id: string) => {
      if (!pl.inMatch) return;
      const fp = copyPlayer(pl) as FramePlayer;
      fp.isMe = id === this.myId;
      if (fp.isMe && this.predicting) {
        fp.x = this.pred.x;
        fp.y = this.pred.y;
        mine = fp;
      } else if (last?.p.has(id)) {
        const pos = this.sample(snap => snap.p.get(id), rt);
        if (pos) { fp.x = pos.x; fp.y = pos.y; }
      }
      players.push(fp);
    });

    // Others are drawn slightly in the past, my robot is predicted up to date: at full boost
    // they would look stacked. Draw mine pushed out of them (the server never lets robots overlap).
    if (mine && (s.power as string) !== 'PHASE') {
      for (const o of players) if (!o.isMe) pushOut(mine, o);
    }

    // My robot is drawn up to date, the ball a little in the past: a ball I'm carrying or dribbling
    // would trail behind. While it touches my robot (server view) it moves with my prediction lead.
    const meS = s.players.get(this.myId);
    const lead = mine && meS && this.predicting ? { x: this.pred.x - meS.x, y: this.pred.y - meS.y } : null;
    if (lead) {
      const m = Math.hypot(lead.x, lead.y);
      if (m > 80) { lead.x *= 80 / m; lead.y *= 80 / m; }
    }
    const balls: BallView[] = (last?.b ?? []).map((b, i) => {
      const n = last!.b.length;
      const pos = this.sample(snap => (snap.b.length === n ? snap.b[i] : undefined), rt) ?? b;
      const out = { x: pos.x, y: pos.y, r: b.r };
      if (lead && meS && Math.hypot(b.x - meS.x, b.y - meS.y) < meS.r + b.r + 10) {
        out.x = b.x + lead.x;
        out.y = b.y + lead.y;
      }
      // The server will kick it on contact; never draw the ball inside our own robot meanwhile.
      if (mine) pushOut(out, mine);
      return out;
    });
    return { view, players, balls };
  }

  dispose() {
    this.disposed = true;
    this.room?.leave();
  }
}

// ───────────────────────── offline practice ─────────────────────────

export class OfflineSession extends Session {
  readonly kind = 'offline';
  private game = new Game();
  private lastNow = 0;
  private acc = 0;
  private lastUi = 0;
  mode: Mode;
  bots: number[];
  rules: MatchRules = { ...DEFAULT_RULES };

  constructor(private name: string, mode: Mode, bots: number[]) {
    super();
    this.myId = 'me';
    this.mode = mode;
    this.bots = [...bots];
    this.status = 'online';
    this.start();
  }

  private start() {
    const roster = buildRoster(this.mode, [{ id: 'me', name: this.name, team: 0 }], this.bots);
    this.game.start(this.mode, roster, this.rules);
    this.refresh();
  }

  send(type: string, payload?: unknown) {
    if (type === 'start') this.start();
    else if (type === 'pause') this.game.pause();
    else if (type === 'resume') this.game.resume();
    else if (type === 'toLobby') this.game.stop();
    else if (type === 'setMode') {
      this.mode = payload as Mode;
      this.bots = [...DEFAULT_BOTS[this.mode]];
    } else if (type === 'setRules') {
      const { winBy, delta, sticky } = payload as { winBy?: 'goals' | 'time'; delta?: number; sticky?: boolean };
      if (winBy) this.rules.winBy = winBy;
      if (typeof sticky === 'boolean') this.rules.sticky = sticky;
      if (delta) this.rules.target = Math.max(TARGET_MIN, Math.min(TARGET_MAX, this.rules.target + Math.sign(delta)));
    } else if (type === 'setBots') {
      const { team, delta } = payload as { team: number; delta: number };
      const cap = this.mode === 'ffa' ? 3 : MAX_TEAM_SIZE - (team === 0 ? 1 : 0);
      if (team >= 0 && team < this.bots.length) this.bots[team] = Math.max(0, Math.min(cap, this.bots[team] + Math.sign(delta)));
    }
    this.refresh();
  }

  update(now: number) {
    const dt = this.lastNow ? Math.min(100, now - this.lastNow) : 0;
    this.lastNow = now;
    this.acc += dt;
    let steps = 0;
    while (this.acc >= TICK_MS && steps++ < 6) {
      this.acc -= TICK_MS;
      if (this.game.phase === 'idle') continue;
      this.game.setInput('me', readInput());
      this.game.step();
      const ev = this.game.drain();
      if (ev.length) this.emit(ev);
    }
    if (now - this.lastUi > UI_REFRESH_MS) {
      this.lastUi = now;
      this.refresh();
    }
  }

  private players(): PlayerView[] {
    return this.game.players.map((p, i) => ({
      id: p.id,
      name: p.name,
      isBot: p.isBot,
      connected: !p.isBot,
      spectator: false,
      team: p.team,
      inMatch: true,
      side: p.side,
      num: p.num,
      x: p.x,
      y: p.y,
      vx: p.vx,
      vy: p.vy,
      r: p.r,
      boost: Math.round(p.boost),
      frozen: p.frozenMs > 0,
      fx: this.game.fxOf(p),
      charge: p.chargeMs >= 0 ? Math.round(chargeLevel(p.chargeMs) * 100) : 0,
      goals: p.goals,
      assists: p.assists,
      saves: p.saves,
      ownGoals: p.ownGoals,
      ack: 0,
      order: i,
    }));
  }

  private scalars(): Omit<MatchView, 'players' | 'balls'> {
    const g = this.game;
    return {
      phase: g.phase === 'idle' ? 'lobby' : g.phase,
      mode: g.phase === 'idle' ? this.mode : g.mode,
      hostId: 'me',
      round: g.round,
      roundSec: Math.floor(g.roundMs / 1000),
      phaseMs: Math.max(0, g.phaseMs),
      power: g.power ?? '',
      powerMs: Math.max(0, g.powerMs),
      powerTeam: g.powerTeam,
      tick: 0,
      eventMs: Math.max(0, g.eventMs),
      nextPower: g.nextPower ?? '',
      maxHp: g.maxHp,
      teamHp: [...g.teamHp],
      teamWins: [...g.teamWins],
      bumper: g.bumperFlash.map(v => (v > 0 ? 1 : 0)),
      matchWinner: g.matchWinner,
      bots: [...this.bots],
      pausedBy: g.phase === 'paused' ? this.name : '',
      winBy: this.rules.winBy,
      target: this.rules.target,
      sticky: !!this.rules.sticky,
    };
  }

  private refresh() {
    const players = this.game.phase === 'idle'
      ? [{ ...EMPTY_ME, name: this.name }]
      : this.players();
    this.view = { ...this.scalars(), players, balls: this.game.balls.map(b => ({ x: b.x, y: b.y, r: b.r })) };
  }

  frame(): Frame {
    return {
      view: this.scalars(),
      players: this.players().map(p => ({ ...p, isMe: p.id === 'me' })),
      balls: this.game.balls.map(b => ({ x: b.x, y: b.y, r: b.r })),
    };
  }

  dispose() {
    this.game.stop();
  }
}

const EMPTY_ME: PlayerView = {
  id: 'me', name: '', isBot: false, connected: true, spectator: false, team: 0, inMatch: false,
  side: 0, num: 1, x: 0, y: 0, vx: 0, vy: 0, r: 21, boost: 100, frozen: false, fx: 0, charge: 0, goals: 0, assists: 0, saves: 0, ownGoals: 0, ack: 0, order: 0,
};
