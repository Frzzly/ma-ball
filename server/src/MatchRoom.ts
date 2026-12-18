import { Room, ServerError, type Client } from '@colyseus/core';
import {
  DEFAULT_BOTS, DEFAULT_RULES, Game, MAX_TEAM_SIZE, MODES, TARGET_MAX, TARGET_MIN, TICK_MS, buildRoster, chargeLevel, sanitizeInput,
  type GameEvent, type Input, type InputMsg, type Mode,
} from '@maball/shared';
import { BallS, MatchS, PlayerS } from './schema.ts';

const RECONNECT_SECONDS = 30;
/** Send a state patch every this many simulation ticks (60 Hz / 2 = 30 Hz). */
const PATCH_EVERY = 2;
/**
 * Inputs left waiting after a tick before the server skips ahead. Wi-Fi delivers inputs in
 * bursts; a small queue absorbs that without letting input lag build up.
 */
const INPUT_BACKLOG = 3;
/** Most inputs kept per player (about half a second); older ones are dropped. */
const INPUT_QUEUE_MAX = 30;
/** Close code sent to a tab that was replaced by a newer tab from the same device. */
const CLOSE_REPLACED = 4101;
/** Random per-browser id the client keeps in localStorage (see client/src/lib/device.ts). */
const DEVICE_ID_RE = /^[0-9a-f]{32}$/;

const PLAYER_FIELDS = [
  'name', 'isBot', 'connected', 'spectator', 'team', 'inMatch', 'side', 'num',
  'x', 'y', 'vx', 'vy', 'r', 'boost', 'frozen', 'fx', 'charge', 'goals', 'assists', 'saves', 'ownGoals', 'ack', 'order',
] as const;

function cleanDeviceId(raw: unknown): string {
  return typeof raw === 'string' && DEVICE_ID_RE.test(raw) ? raw : '';
}

function cleanName(raw: unknown): string {
  const s = String(raw ?? '')
    .replace(/[\u0000-\u001f\u007f<>]/g, '')
    .trim()
    .slice(0, 14);
  return s || 'Player';
}

function syncArray<T>(arr: { length: number; clear(): void; push(...v: T[]): number; [i: number]: T }, values: T[]) {
  if (arr.length !== values.length) {
    arr.clear();
    arr.push(...values);
    return;
  }
  for (let i = 0; i < values.length; i++) if (arr[i] !== values[i]) arr[i] = values[i];
}

/**
 * The one and only match on this server. Everybody joins this room; whoever is
 * not seated in the running match watches it as a spectator.
 */
export class MatchRoom extends Room<{ state: MatchS }> {
  maxClients = 40;
  autoDispose = false;
  state = new MatchS();

  private game = new Game();
  private orderSeq = 0;
  private tickCount = 0;
  private patchCount = 0;
  private simLast = 0;
  private simAcc = 0;
  /**
   * Inputs per human, applied one per simulation tick in the order they were sent, so every
   * input the client predicted with is simulated once (no rubber-banding) and quick turbo taps
   * are never overwritten by the next input before a tick sees them.
   */
  private pending = new Map<string, { q: { input: Input; seq: number }[]; boost: boolean }>();
  /** Humans who left for good during a match; their bot is removed at match end. */
  private departed = new Set<string>();
  /** sessionId → device id. One player per device (browser profile), so a second tab takes over. */
  private deviceOf = new Map<string, string>();

  onCreate() {
    this.state.phase = 'lobby';
    this.state.mode = 'ffa';
    this.state.matchWinner = -1;
    this.state.round = 1;
    // Unset numbers reach clients as undefined; the snapshot clock needs a real tick.
    this.state.tick = 0;
    this.state.bots.push(...DEFAULT_BOTS.ffa);
    this.state.winBy = DEFAULT_RULES.winBy;
    this.state.target = DEFAULT_RULES.target;
    this.state.sticky = !!DEFAULT_RULES.sticky;
    // Patches are sent manually from tick(), every PATCH_EVERY simulation steps.
    this.setPatchRate(null);
    // Steps are counted against real time: a plain interval rounds 16.67 ms down to 16 ms and
    // simulated ~62 steps a second, faster than the clients predicting at 60.
    this.setSimulationInterval(() => this.advance(), TICK_MS);

    this.onMessage('input', (client, msg: InputMsg) => {
      const p = this.state.players.get(client.sessionId);
      if (!p || !p.inMatch || p.isBot) return;
      let slot = this.pending.get(client.sessionId);
      if (!slot) this.pending.set(client.sessionId, (slot = { q: [], boost: false }));
      slot.q.push({ input: sanitizeInput({ x: msg?.x, y: msg?.y, boost: msg?.b }), seq: (Number(msg?.s) >>> 0) || 0 });
      if (slot.q.length > INPUT_QUEUE_MAX) slot.q.splice(0, slot.q.length - INPUT_QUEUE_MAX);
    });

    this.onMessage('setName', (client, name: unknown) => {
      const p = this.state.players.get(client.sessionId);
      if (p && !p.isBot) p.name = cleanName(name);
    });

    this.onMessage('setMode', (client, mode: Mode) => {
      if (!this.isHost(client) || this.state.phase !== 'lobby' || !(mode in MODES)) return;
      this.state.mode = mode;
      syncArray(this.state.bots, DEFAULT_BOTS[mode]);
      this.humans()
        .filter(p => !p.spectator)
        .forEach((p, k) => (p.team = mode === 'ffa' ? (k < 4 ? k : -1) : k % 2));
    });

    this.onMessage('setTeam', (client, team: number) => {
      const p = this.state.players.get(client.sessionId);
      if (!p || this.state.phase !== 'lobby') return;
      team = Number(team);
      const others = this.humans().filter(h => !h.spectator && h.id !== p.id);
      if (this.state.mode === 'ffa') {
        if (!(team >= 0 && team < 4) || others.some(h => h.team === team)) return;
      } else {
        if (team !== 0 && team !== 1) return;
        if (others.filter(h => h.team === team).length >= MAX_TEAM_SIZE) return;
      }
      p.team = team;
      p.spectator = false;
    });

    this.onMessage('setSpectator', (client, on: boolean) => {
      const p = this.state.players.get(client.sessionId);
      if (!p || this.state.phase !== 'lobby') return;
      p.spectator = !!on;
      if (!on) p.team = this.pickTeam(p.id);
    });

    this.onMessage('setBots', (client, msg: { team: number; delta: number }) => {
      if (!this.isHost(client) || this.state.phase !== 'lobby') return;
      const t = Number(msg?.team);
      if (!(t >= 0 && t < this.state.bots.length)) return;
      const cap = this.state.mode === 'ffa' ? 3 : MAX_TEAM_SIZE;
      const delta = Math.sign(Number(msg?.delta) || 0);
      this.state.bots[t] = Math.max(0, Math.min(cap, this.state.bots[t] + delta));
    });

    this.onMessage('setRules', (client, msg: { winBy?: string; delta?: number; sticky?: boolean }) => {
      if (!this.isHost(client) || this.state.phase !== 'lobby') return;
      if (typeof msg?.sticky === 'boolean') this.state.sticky = msg.sticky;
      if (msg?.winBy === 'goals' || msg?.winBy === 'time') this.state.winBy = msg.winBy;
      if (msg?.delta) {
        const t = this.state.target + Math.sign(Number(msg.delta) || 0);
        this.state.target = Math.max(TARGET_MIN, Math.min(TARGET_MAX, t));
      }
    });

    this.onMessage('pause', client => {
      if (!this.isHost(client) || this.state.phase === 'lobby') return;
      if (this.game.pause()) this.state.pausedBy = this.state.players.get(client.sessionId)?.name ?? 'Host';
    });

    this.onMessage('resume', client => {
      if (!this.isHost(client)) return;
      if (this.game.resume()) this.state.pausedBy = '';
    });

    this.onMessage('start', client => {
      if (!this.isHost(client) || this.state.phase !== 'lobby') return;
      this.startMatch();
    });

    this.onMessage('toLobby', client => {
      if (!this.isHost(client) || this.state.phase === 'lobby') return;
      this.endMatch();
    });
  }

  onJoin(client: Client, options?: { name?: string; spectate?: boolean; intent?: 'host' | 'join'; device?: string }) {
    const hosted = this.state.players.get(this.state.hostId)?.connected;
    if (options?.intent === 'host' && hosted) throw new ServerError(4201, 'Arena already hosted');
    if (options?.intent !== 'host' && !hosted) throw new ServerError(4202, 'No host yet');
    const device = cleanDeviceId(options?.device);
    // Includes people who left mid-match, so coming back reclaims their robot.
    // Without a device id (old client, storage blocked) the player is never merged.
    const existing = device
      ? [...this.state.players.values()].find(h => !h.isBot && this.deviceOf.get(h.id) === device)
      : undefined;
    if (device) this.deviceOf.set(client.sessionId, device);
    if (existing) {
      this.takeOver(existing, client, options);
      return;
    }
    const p = new PlayerS();
    p.id = client.sessionId;
    p.name = cleanName(options?.name);
    p.connected = true;
    p.isBot = false;
    p.spectator = !!options?.spectate;
    p.team = p.spectator ? -1 : this.pickTeam(p.id);
    p.inMatch = false;
    p.r = 21;
    p.order = ++this.orderSeq;
    this.state.players.set(p.id, p);
    if (!this.state.players.get(this.state.hostId)?.connected) this.state.hostId = p.id;
  }

  /**
   * Same device opened another tab: the new tab inherits the old player (team, seat,
   * robot on the pitch, host role) and the old tab is disconnected.
   */
  private takeOver(prev: PlayerS, client: Client, options?: { name?: string }) {
    const oldId = prev.id;
    const newId = client.sessionId;
    const p = new PlayerS();
    for (const k of PLAYER_FIELDS) (p as any)[k] = (prev as any)[k];
    p.id = newId;
    p.connected = true;
    if (options?.name) p.name = cleanName(options.name);
    this.state.players.delete(oldId);
    this.state.players.set(newId, p);
    this.deviceOf.delete(oldId);
    this.departed.delete(oldId);
    this.pending.delete(oldId);
    this.game.renameId(oldId, newId);
    if (p.inMatch) this.game.setBot(newId, false);
    if (this.state.hostId === oldId || !this.state.players.get(this.state.hostId)?.connected) this.state.hostId = newId;
    this.clients.find(c => c.sessionId === oldId)?.leave(CLOSE_REPLACED, 'Opened in another tab');
  }

  onDrop(client: Client) {
    const p = this.state.players.get(client.sessionId);
    if (!p) return; // replaced by another tab
    p.connected = false;
    this.pending.delete(p.id);
    if (p.inMatch) this.game.setBot(p.id, true);
    this.afterDeparture();
    this.allowReconnection(client, RECONNECT_SECONDS);
  }

  onReconnect(client: Client) {
    const p = this.state.players.get(client.sessionId);
    if (!p) {
      // This tab's player moved to a newer tab while it was away.
      client.leave(CLOSE_REPLACED, 'Opened in another tab');
      return;
    }
    p.connected = true;
    if (p.inMatch) this.game.setBot(p.id, false);
    if (!this.state.players.get(this.state.hostId)?.connected) this.state.hostId = p.id;
  }

  onLeave(client: Client) {
    this.pending.delete(client.sessionId);
    const p = this.state.players.get(client.sessionId);
    if (!p) {
      this.deviceOf.delete(client.sessionId);
      return;
    }
    if (p.inMatch && this.state.phase !== 'lobby') {
      // Keep the robot on the pitch as a bot until the match ends.
      p.connected = false;
      this.game.setBot(p.id, true);
      this.departed.add(p.id);
    } else {
      this.state.players.delete(p.id);
      this.deviceOf.delete(p.id);
    }
    this.afterDeparture();
  }

  private afterDeparture() {
    this.reassignHost();
    if (this.state.phase !== 'lobby' && !this.humans().some(p => p.connected && p.inMatch)) {
      this.endMatch();
    }
  }

  // ───────────────────────── helpers ─────────────────────────

  private isHost(client: Client) {
    return this.state.hostId === client.sessionId;
  }

  private humans(): PlayerS[] {
    return [...this.state.players.values()]
      .filter(p => !p.isBot && !this.departed.has(p.id))
      .sort((a, b) => a.order - b.order);
  }

  private reassignHost() {
    if (this.state.players.get(this.state.hostId)?.connected) return;
    const online = this.humans().filter(p => p.connected);
    const next = online.find(p => p.inMatch) ?? online.find(p => !p.spectator) ?? online[0];
    this.state.hostId = next?.id ?? '';
  }

  private pickTeam(selfId: string): number {
    const others = this.humans().filter(h => !h.spectator && h.id !== selfId);
    if (this.state.mode === 'ffa') {
      return [0, 1, 2, 3].find(t => !others.some(h => h.team === t)) ?? -1;
    }
    const a = others.filter(h => h.team === 0).length;
    const b = others.filter(h => h.team === 1).length;
    return a <= b ? 0 : 1;
  }

  private startMatch() {
    const mode = this.state.mode as Mode;
    const seated = this.humans().filter(p => !p.spectator && p.connected);
    if (!seated.length) return;
    const roster = buildRoster(mode, seated.map(p => ({ id: p.id, name: p.name, team: p.team })), [...this.state.bots]);
    this.pending.clear();
    this.game.start(mode, roster, { winBy: this.state.winBy === 'time' ? 'time' : 'goals', target: this.state.target, sticky: this.state.sticky });

    const inRoster = new Set(roster.map(r => r.id));
    this.state.players.forEach(p => {
      p.inMatch = inRoster.has(p.id);
      p.goals = p.assists = p.saves = p.ownGoals = 0;
      p.ack = 0;
    });
    for (const r of roster) {
      if (!r.isBot) continue;
      const b = new PlayerS();
      b.id = r.id;
      b.name = r.name;
      b.isBot = true;
      b.connected = false;
      b.inMatch = true;
      b.order = 10_000 + this.state.players.size;
      this.state.players.set(b.id, b);
    }
    this.sync();
  }

  private endMatch() {
    this.game.stop();
    this.pending.clear();
    this.state.phase = 'lobby';
    this.state.pausedBy = '';
    this.state.power = '';
    this.state.nextPower = '';
    this.state.balls.clear();
    for (const p of [...this.state.players.values()]) {
      if (p.isBot || this.departed.has(p.id)) {
        this.state.players.delete(p.id);
        this.deviceOf.delete(p.id);
        continue;
      }
      p.inMatch = false;
      p.frozen = false;
      p.fx = 0;
      p.charge = 0;
    }
    this.departed.clear();
    // Fix up team picks for people who joined mid-match.
    const mode = this.state.mode;
    const seated = this.humans().filter(p => !p.spectator);
    const used = new Set<number>();
    for (const p of seated) {
      if (mode === 'ffa') {
        if (p.team < 0 || p.team > 3 || used.has(p.team)) p.team = this.pickTeam(p.id);
        if (p.team >= 0) used.add(p.team);
      } else if (p.team !== 0 && p.team !== 1) {
        p.team = this.pickTeam(p.id);
      }
    }
    this.reassignHost();
  }

  /** Run as many fixed TICK_MS steps as real time calls for (a few at most after a hiccup). */
  private advance() {
    const now = performance.now();
    this.simAcc += this.simLast ? now - this.simLast : TICK_MS;
    this.simLast = now;
    let steps = 0;
    while (this.simAcc >= TICK_MS && steps < 4) {
      this.simAcc -= TICK_MS;
      this.tick();
      steps++;
    }
    if (this.simAcc >= TICK_MS) this.simAcc = 0; // long stall: drop it rather than fast-forward
  }

  private tick() {
    if (this.state.phase !== 'lobby') {
      this.tickCount++;
      this.applyInputs();
      this.game.step();
      const events: GameEvent[] = this.game.drain();
      if (events.length) this.broadcast('fx', events);
      if (this.game.phase === 'idle') this.endMatch();
      else this.sync();
    }
    // Simulate at 60 Hz but send state at 30 Hz: half the Wi-Fi packets; clients interpolate.
    if (++this.patchCount % PATCH_EVERY === 0) this.broadcastPatch();
  }

  /** Feed each human's next queued input to the simulation and acknowledge it. */
  private applyInputs() {
    for (const [id, slot] of this.pending) {
      const p = this.state.players.get(id);
      if (!p?.inMatch || !p.connected || p.isBot) {
        slot.q.length = 0;
        continue;
      }
      let next = slot.q.shift();
      if (!next) continue; // nothing new: the robot keeps its last input
      // Behind after a burst: skip ahead, but never past a turbo press or release.
      while (slot.q.length > INPUT_BACKLOG && next.input.boost === slot.boost) {
        next = slot.q.shift()!;
      }
      slot.boost = next.input.boost;
      this.game.setInput(id, next.input);
      p.ack = next.seq;
    }
  }

  private sync() {
    const g = this.game;
    const s = this.state;
    s.phase = g.phase === 'idle' ? 'lobby' : g.phase;
    s.round = g.round;
    s.roundSec = Math.floor(g.roundMs / 1000);
    s.phaseMs = Math.max(0, Math.round(g.phaseMs));
    s.power = g.power ?? '';
    s.powerMs = Math.max(0, Math.round(g.powerMs));
    s.powerTeam = g.powerTeam;
    s.tick = this.tickCount;
    s.eventMs = Math.max(0, Math.round(g.eventMs));
    s.nextPower = g.nextPower ?? '';
    s.maxHp = g.maxHp;
    s.matchWinner = g.matchWinner;
    syncArray(s.teamHp, g.teamHp);
    syncArray(s.teamWins, g.teamWins);
    syncArray(s.bumper, g.bumperFlash.map(v => (v > 0 ? 1 : 0)));

    for (const gp of g.players) {
      const p = s.players.get(gp.id);
      if (!p) continue;
      p.x = Math.round(gp.x * 10) / 10;
      p.y = Math.round(gp.y * 10) / 10;
      // Rounded so a robot cruising at a steady pace sends no velocity changes.
      p.vx = Math.round(gp.vx * 100) / 100;
      p.vy = Math.round(gp.vy * 100) / 100;
      p.r = gp.r;
      p.team = gp.team;
      p.side = gp.side;
      p.num = gp.num;
      p.boost = Math.round(gp.boost);
      p.frozen = gp.frozenMs > 0;
      p.fx = g.fxOf(gp);
      p.charge = gp.chargeMs >= 0 ? Math.round(chargeLevel(gp.chargeMs) * 100) : 0;
      p.goals = gp.goals;
      p.assists = gp.assists;
      p.saves = gp.saves;
      p.ownGoals = gp.ownGoals;
    }

    if (s.balls.length !== g.balls.length) {
      s.balls.clear();
      for (const gb of g.balls) {
        const b = new BallS();
        b.x = gb.x;
        b.y = gb.y;
        b.r = gb.r;
        s.balls.push(b);
      }
    } else {
      g.balls.forEach((gb, i) => {
        const b = s.balls[i];
        b.x = Math.round(gb.x * 10) / 10;
        b.y = Math.round(gb.y * 10) / 10;
        b.r = gb.r;
      });
    }
  }
}
