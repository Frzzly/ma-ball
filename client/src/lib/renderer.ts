import {
  ARENAS, TEAM_FIELD, FX_CHARGE, FX_ICE, FX_MIRROR, POWERUPS, quadrantSides, sideLimits, sideOwner, teamColor,
  type Limits,
  type ArenaDef, type GameEvent, type Mode, type PowerType, type Side,
} from '@maball/shared';
import type { Frame, FramePlayer } from './session.svelte';
import { Camera } from './camera';

const SELF_HIGHLIGHT = '#ffffff';
const FROZEN = '#93c5fd';

interface Particle { x: number; y: number; vx: number; vy: number; life: number; color: string; size: number }

/** Goal pocket rectangle (x, y, w, h) for a side. */
function pocket(A: ArenaDef, s: Side): [number, number, number, number] {
  const { CX, CY, HX, HY, GOAL_W: G, GOAL_DEPTH: D } = A;
  if (s === 0) return [CX - G / 2, CY + HY, G, D];
  if (s === 1) return [CX - HX - D, CY - G / 2, D, G];
  if (s === 2) return [CX - G / 2, CY - HY - D, G, D];
  return [CX + HX, CY - G / 2, D, G];
}

/** Goal-mouth segment (x1, y1, x2, y2) for a side. */
function mouth(A: ArenaDef, s: Side): [number, number, number, number] {
  const { CX, CY, HX, HY, GOAL_W: G } = A;
  if (s === 0) return [CX - G / 2, CY + HY, CX + G / 2, CY + HY];
  if (s === 1) return [CX - HX, CY - G / 2, CX - HX, CY + G / 2];
  if (s === 2) return [CX - G / 2, CY - HY, CX + G / 2, CY - HY];
  return [CX + HX, CY - G / 2, CX + HX, CY + G / 2];
}

/** The 8 corners of an octagon with half-extents hx×hy, clockwise from the top edge. */
function corners(cx: number, cy: number, hx: number, hy: number, cut: number): [number, number][] {
  return [
    [cx - hx + cut, cy - hy], [cx + hx - cut, cy - hy],
    [cx + hx, cy - hy + cut], [cx + hx, cy + hy - cut],
    [cx + hx - cut, cy + hy], [cx - hx + cut, cy + hy],
    [cx - hx, cy + hy - cut], [cx - hx, cy - hy + cut],
  ];
}

function tracePoly(ctx: CanvasRenderingContext2D, pts: [number, number][]) {
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
}

/** Which octagon edge (index into corners()) holds each side's straight wall. */
const EDGE_SIDE: (Side | null)[] = [2, null, 3, null, 0, null, 1, null];

export class Renderer {
  private previous = new Map<string, {x: number; y: number; angle?: number; moved: number}>();
  private ctx: CanvasRenderingContext2D;
  readonly cam = new Camera();
  /** Phones follow their own robot; everyone else frames all robots. */
  follow = false;
  /** Pitch rectangle currently on screen (x0, y0, x1, y1), for skipping what is off screen. */
  private vis = [0, 0, 1, 1];
  private particles: Particle[] = [];
  private trails: { x: number; y: number }[][] = [];
  private shake = 0;
  private mode: Mode = 'ffa';
  private A: ArenaDef = ARENAS.ffa;
  private rotated = false;
  private cssW = 0;
  private cssH = 0;
  private dpr = 1;

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
  }

  /** Logical aspect (width / height) as it will appear on screen. */
  static aspect(mode: Mode, rotated: boolean) {
    const A = ARENAS[mode];
    return rotated ? A.H / A.W : A.W / A.H;
  }

  /** The canvas fills cssW × cssH; the camera decides which part of the pitch it shows. */
  configure(cssW: number, cssH: number, dpr: number, mode: Mode, rotated: boolean) {
    if (cssW === this.cssW && cssH === this.cssH && dpr === this.dpr && mode === this.mode && rotated === this.rotated) return;
    this.cssW = cssW;
    this.cssH = cssH;
    this.dpr = dpr;
    this.mode = mode;
    this.A = ARENAS[mode];
    this.rotated = rotated;
    this.trails = [];
    this.canvas.width = Math.max(1, Math.round(cssW * dpr));
    this.canvas.height = Math.max(1, Math.round(cssH * dpr));
    this.cam.reset();
  }

  /** Map pitch coordinates to device pixels through the camera (with optional 90° rotation). */
  private base(ctx: CanvasRenderingContext2D, ox = 0, oy = 0) {
    const { x, y, zoom: z } = this.cam;
    const w = this.canvas.width / 2 + ox, h = this.canvas.height / 2 + oy;
    if (this.rotated) ctx.setTransform(0, z, -z, 0, w + z * y, h - z * x);
    else ctx.setTransform(z, 0, 0, z, w - z * x, h - z * y);
  }

  /** CSS pixels per pitch unit. */
  private get cssZoom() {
    return this.cam.zoom / this.dpr;
  }

  /**
   * Canvas shadows (glows) are slow on phones: with lowFx on they're skipped (the robot body
   * gets a cheap translucent halo instead).
   */
  lowFx = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
  private blur(n: number) {
    return this.lowFx ? 0 : n;
  }

  /** Name tag widths: measureText for every robot every frame adds up on phones. */
  private labelW = new Map<string, number>();

  /** Draw something that must stay upright on screen (text) at a pitch position. */
  private upright(x: number, y: number, draw: () => void, k = 1) {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(x, y);
    if (this.rotated) ctx.rotate(-Math.PI / 2);
    if (k !== 1) ctx.scale(k, k);
    draw();
    ctx.restore();
  }

  /** Table, turf, markings and walls, drawn every frame through the camera (crisp at any zoom). */
  private drawPitch() {
    const A = this.A;
    const { CX, CY, HX, HY, CUT, GOAL_W, GOAL_DEPTH } = A;
    const ctx = this.ctx;
    const vis = this.vis;

    const goalX = A.goals.includes(1) || A.goals.includes(3);
    const goalY = A.goals.includes(0) || A.goals.includes(2);
    ctx.beginPath();
    tracePoly(ctx, corners(CX, CY, HX + (goalX ? GOAL_DEPTH : 0) + 14, HY + (goalY ? GOAL_DEPTH : 0) + 14, CUT + 15));
    ctx.fillStyle = '#121820';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#1d2533';
    ctx.stroke();

    const pts = corners(CX, CY, HX, HY, CUT);
    ctx.save();
    ctx.beginPath();
    tracePoly(ctx, pts);
    ctx.clip();
    // Markings were drawn for the old 1224-wide pitch; Team Up's is TEAM_FIELD times bigger.
    const m = this.mode === 'team' ? TEAM_FIELD : 1;
    const stripe = 34 * m;
    for (let x = CX - HX, i = 0; x < CX + HX; x += stripe, i++) {
      if (x + stripe < vis[0] || x > vis[2]) continue;
      ctx.fillStyle = i % 2 ? '#1f8f4e' : '#23a058';
      ctx.fillRect(x, CY - HY, stripe, HY * 2);
    }
    const g = ctx.createRadialGradient(CX, CY, Math.min(HX, HY) * 0.3, CX, CY, Math.max(HX, HY) * 1.2);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0,0,0,0.35)');
    ctx.fillStyle = g;
    ctx.fillRect(CX - HX, CY - HY, HX * 2, HY * 2);

    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.lineWidth = 2.5 * Math.sqrt(m);
    if (this.mode === 'ffa') {
      ctx.beginPath();
      ctx.moveTo(CX - HX, CY); ctx.lineTo(CX + HX, CY);
      ctx.moveTo(CX, CY - HY); ctx.lineTo(CX, CY + HY);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(CX, CY, 48, 0, Math.PI * 2);
      ctx.stroke();
      const box = 46;
      ctx.strokeRect(CX - GOAL_W / 2 - 14, CY + HY - box, GOAL_W + 28, box);
      ctx.strokeRect(CX - GOAL_W / 2 - 14, CY - HY, GOAL_W + 28, box);
      ctx.strokeRect(CX - HX, CY - GOAL_W / 2 - 14, box, GOAL_W + 28);
      ctx.strokeRect(CX + HX - box, CY - GOAL_W / 2 - 14, box, GOAL_W + 28);
    } else {
      // Classic football markings on the long pitch.
      ctx.beginPath();
      ctx.moveTo(CX, CY - HY); ctx.lineTo(CX, CY + HY);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(CX, CY, 62 * m, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(CX, CY, 4 * m, 0, Math.PI * 2);
      ctx.fill();
      const pen = { d: 96 * m, w: GOAL_W + 130 * m };
      const six = { d: 36 * m, w: GOAL_W + 36 * m };
      for (const dir of [-1, 1]) {
        const edge = CX + dir * HX;
        ctx.strokeRect(Math.min(edge, edge - dir * pen.d), CY - pen.w / 2, pen.d, pen.w);
        ctx.strokeRect(Math.min(edge, edge - dir * six.d), CY - six.w / 2, six.d, six.w);
        ctx.beginPath();
        ctx.arc(edge - dir * 70 * m, CY, 3.5 * m, 0, Math.PI * 2);
        ctx.fill();
        // Penalty arc: only the part outside the box (the "D").
        ctx.save();
        ctx.beginPath();
        ctx.rect(dir < 0 ? edge + pen.d : CX, CY - HY, dir < 0 ? CX - edge - pen.d : edge - pen.d - CX, HY * 2);
        ctx.clip();
        ctx.beginPath();
        ctx.arc(edge - dir * 70 * m, CY, 50 * m, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }
    ctx.restore();

    // Walls, leaving the goal mouths open.
    ctx.strokeStyle = '#0b0f14';
    ctx.lineWidth = 8;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const [x1, y1] = pts[i];
      const [x2, y2] = pts[(i + 1) % 8];
      const side = EDGE_SIDE[i];
      ctx.moveTo(x1, y1);
      if (side !== null && A.goals.includes(side)) {
        const len = Math.hypot(x2 - x1, y2 - y1);
        const ux = (x2 - x1) / len, uy = (y2 - y1) / len;
        const gap = (len - GOAL_W) / 2;
        ctx.lineTo(x1 + ux * gap, y1 + uy * gap);
        ctx.moveTo(x2 - ux * gap, y2 - uy * gap);
      }
      ctx.lineTo(x2, y2);
    }
    ctx.stroke();
  }

  fx(e: GameEvent, mode: Mode) {
    if (e.k === 'kick') this.burst(e.x, e.y, teamColor(mode, e.team), 8);
    else if (e.k === 'bumper') this.burst(e.x, e.y, '#f87171', 16);
    else if (e.k === 'power') {
      this.burst(e.x, e.y, POWERUPS[e.type].color, 60);
      this.shake = Math.max(this.shake, 5);
    }
    else if (e.k === 'goal') {
      const [x, y, w, h] = pocket(ARENAS[mode], e.side);
      this.burst(x + w / 2, y + h / 2, e.own ? '#ffffff' : teamColor(mode, e.team), 45);
      this.shake = 10;
    }
  }

  private burst(x: number, y: number, color: string, n: number) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = 1.5 + Math.random() * 5;
      this.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 1, color, size: 2 + Math.random() * 3 });
    }
    if (this.particles.length > 400) this.particles.splice(0, this.particles.length - 400);
  }

  draw(frame: Frame | null, now: number, dt: number) {
    const ctx = this.ctx;
    const k = dt / (1000 / 60);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

    const mode0 = this.mode;
    this.cam.update({ A: this.A, frame, sw: this.canvas.width, sh: this.canvas.height, rotated: this.rotated, follow: this.follow, dynamic: mode0 === 'team', dt });
    const z = this.cam.zoom;
    const hx = (this.rotated ? this.canvas.height : this.canvas.width) / (2 * z);
    const hy = (this.rotated ? this.canvas.width : this.canvas.height) / (2 * z);
    this.vis = [this.cam.x - hx - 40, this.cam.y - hy - 40, this.cam.x + hx + 40, this.cam.y + hy + 40];

    let ox = 0, oy = 0;
    if (this.shake > 0.3) {
      ox = (Math.random() - 0.5) * this.shake * z;
      oy = (Math.random() - 0.5) * this.shake * z;
      this.shake *= Math.pow(0.85, k);
    }
    this.base(ctx, ox, oy);
    this.drawPitch();

    const v = frame?.view;
    const mode = this.mode;
    const live = !!v && v.phase !== 'lobby' && v.mode === mode && v.teamHp.length > 0;

    for (const s of this.A.goals) {
      const owner = sideOwner(mode, s);
      const open = !live || v!.teamHp[owner] > 0;
      // 1-vs-all dead goals: the bumper is the line across the pitch (deadWall below).
      const moved = !open && mode === 'ffa';
      this.goal(s, live ? teamColor(mode, owner) : '#334052', open, !!v?.bumper[s], moved);
    }
    if (live && mode === 'ffa') {
      this.deadWalls(sideLimits(this.A, mode, v!.teamHp), v!.bumper);
    }

    if (v?.phase !== 'playing') this.previous.clear();
    if (frame && live) {
      this.balls(frame, v!.power as PowerType | '', now);
      const alive = frame.players.filter(p => (v!.teamHp[p.team] ?? 0) > 0);
      const power = v!.power as PowerType | '';
      for (const p of alive) {
        ctx.save();
        // Phase Shift: robots turn see-through, they pass through each other.
        if (power === 'PHASE') ctx.globalAlpha = 0.45 + 0.12 * Math.sin(now / 140);
        this.robot(p, now);
        ctx.restore();
        this.robotFx(p, now, power, frame.balls, power === 'STICKY' || !!v!.sticky);
      }
    }

    const drag = Math.pow(0.95, k);
    const parts = this.particles;
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.x += p.vx * k;
      p.y += p.vy * k;
      p.vx *= drag;
      p.vy *= drag;
      p.life -= 0.028 * k;
      if (p.life <= 0) {
        // Order doesn't matter: swap with the last one instead of shifting the array.
        parts[i] = parts[parts.length - 1];
        parts.pop();
        continue;
      }
      ctx.globalAlpha = p.life;
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    ctx.globalAlpha = 1;
  }

  /**
   * 1-vs-all dead goals: bumper lines across the pitch just past the penalty box, plus the
   * moved-in diagonal where two neighbouring goals are dead (the pitch stays an octagon).
   */
  private deadWalls(lim: Limits, bumper: number[]) {
    const { CX, CY, HX, HY, DIAG } = this.A;
    const L = lim.side; // 0 bottom, 1 left, 2 top, 3 right
    // Octagon corners clockwise from the top edge; quadrant q: bit 1 = left, bit 2 = top.
    const BR = 0, BL = 1, TR = 2, TL = 3;
    const at = (q: number) => lim.diag[q];
    const yT = -L[2], yB = L[0], xL = -L[1], xR = L[3];
    const pts: [number, number][] = [
      [-Math.min(at(TL) - L[2], L[1]), yT], [Math.min(at(TR) - L[2], L[3]), yT],
      [xR, -Math.min(at(TR) - L[3], L[2])], [xR, Math.min(at(BR) - L[3], L[0])],
      [Math.min(at(BR) - L[0], L[3]), yB], [-Math.min(at(BL) - L[0], L[1]), yB],
      [xL, Math.min(at(BL) - L[1], L[0])], [xL, -Math.min(at(TL) - L[1], L[2])],
    ];
    // Edge i runs pts[i] -> pts[i+1]: even = straight side, odd = diagonal (corner quadrant).
    const edgeSide: Side[] = [2, 3, 0, 1];
    const edgeQuad = [TR, BR, BL, TL];
    const ctx = this.ctx;
    const line = (i: number, flash: boolean) => {
      const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % 8];
      ctx.save();
      ctx.strokeStyle = flash ? '#ffffff' : '#f87171';
      ctx.shadowColor = ctx.strokeStyle;
      ctx.shadowBlur = this.blur(flash ? 22 : 10);
      ctx.lineWidth = flash ? 11 : 8;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(CX + x1, CY + y1);
      ctx.lineTo(CX + x2, CY + y2);
      ctx.stroke();
      ctx.restore();
    };
    for (let k = 0; k < 4; k++) {
      const s = edgeSide[k];
      if (L[s] < (s === 1 || s === 3 ? HX : HY)) line(k * 2, !!bumper[s]);
      const q = edgeQuad[k];
      if (lim.diag[q] < DIAG) {
        const [sx, sy] = quadrantSides(q);
        line(k * 2 + 1, !!bumper[sx] || !!bumper[sy]);
      }
    }
  }

  private goal(s: Side, color: string, open: boolean, flash: boolean, moved = false) {
    const ctx = this.ctx;
    const [x, y, w, h] = pocket(this.A, s);
    ctx.fillStyle = open ? '#0b0f14' : '#1d0f12';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = open ? 'rgba(255,255,255,0.14)' : 'rgba(248,113,113,0.12)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let gx = x + 10; gx < x + w; gx += 10) { ctx.moveTo(gx, y); ctx.lineTo(gx, y + h); }
    for (let gy = y + 10; gy < y + h; gy += 10) { ctx.moveTo(x, gy); ctx.lineTo(x + w, gy); }
    ctx.stroke();
    ctx.strokeStyle = open ? color : '#3b4452';
    ctx.lineWidth = 4;
    ctx.strokeRect(x, y, w, h);

    const [x1, y1, x2, y2] = mouth(this.A, s);
    if (moved) {
      // The bumper moved out to the line across the pitch: just a dim closed mouth here.
      ctx.strokeStyle = '#3b4452';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    } else if (!open) {
      ctx.save();
      ctx.strokeStyle = flash ? '#ffffff' : '#f87171';
      ctx.shadowColor = ctx.strokeStyle;
      ctx.shadowBlur = this.blur(flash ? 22 : 10);
      ctx.lineWidth = flash ? 11 : 8;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      ctx.restore();
    } else {
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }
    for (const [px, py] of [[x1, y1], [x2, y2]]) {
      ctx.beginPath();
      ctx.arc(px, py, 5.5, 0, Math.PI * 2);
      ctx.fillStyle = '#f1f5f9';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#0b0f14';
      ctx.stroke();
    }
  }

  private balls(frame: Frame, power: PowerType | '', now: number) {
    const ctx = this.ctx;
    if (this.trails.length !== frame.balls.length) this.trails = frame.balls.map(() => []);
    frame.balls.forEach((b, i) => {
      const trail = this.trails[i];
      trail.push({ x: b.x, y: b.y });
      if (trail.length > 9) trail.shift();

      let alpha = 1;
      if (power === 'BLINK' && (now + i * 300) % 850 > 480) alpha = 0.07;
      const tint =
        power ? POWERUPS[power].color : '#ffffff';

      ctx.save();
      trail.forEach((t, j) => {
        const q = j / trail.length;
        ctx.beginPath();
        ctx.arc(t.x, t.y, b.r * q * 0.85, 0, Math.PI * 2);
        ctx.fillStyle = tint;
        ctx.globalAlpha = alpha * q * 0.28;
        ctx.fill();
      });
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.arc(b.x + 2, b.y + 3, b.r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      ctx.fillStyle = tint;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#111827';
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r * 0.38, 0, Math.PI * 2);
      ctx.fillStyle = '#1f2937';
      ctx.fill();
      ctx.restore();
    });
  }

  /** Power-up markers on a robot: reversed controls, ice, Sticky Ball holder. */
  private robotFx(p: FramePlayer, now: number, power: PowerType | '', balls: Frame['balls'], sticky: boolean) {
    const ctx = this.ctx;
    const fx = p.fx ?? 0;
    ctx.save();
    if (fx & FX_MIRROR) {
      // Own save/restore: the rotation must not leak into the rings drawn below.
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(-now / 260);
      ctx.setLineDash([5, 5]);
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = POWERUPS.MIRROR.color;
      ctx.beginPath();
      ctx.arc(0, 0, p.r + 5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      for (const a of [0, Math.PI]) {
        const x = Math.cos(a) * (p.r + 5), y = Math.sin(a) * (p.r + 5);
        ctx.beginPath();
        ctx.moveTo(x, y - 5);
        ctx.lineTo(x + (a ? -5 : 5), y + 2);
        ctx.lineTo(x - (a ? -5 : 5), y + 2);
        ctx.closePath();
        ctx.fillStyle = POWERUPS.MIRROR.color;
        ctx.fill();
      }
      ctx.restore();
    }
    if (fx & FX_ICE) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r + 4, 0, Math.PI * 2);
      ctx.lineWidth = 3;
      ctx.strokeStyle = POWERUPS.ICE.color;
      ctx.shadowColor = POWERUPS.ICE.color;
      ctx.shadowBlur = this.blur(12);
      ctx.globalAlpha = 0.75 + 0.25 * Math.sin(now / 180);
      ctx.stroke();
    }
    if ((fx & FX_CHARGE) || p.charge > 0) this.chargeBar(p, now);
    if (sticky && balls.some(b => Math.hypot(b.x - p.x, b.y - p.y) < p.r + b.r + 4)) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r + 6, 0, Math.PI * 2);
      ctx.lineWidth = 3;
      ctx.strokeStyle = POWERUPS.STICKY.color;
      ctx.shadowColor = POWERUPS.STICKY.color;
      ctx.shadowBlur = this.blur(16);
      ctx.stroke();
    }
    ctx.restore();
  }

  /**
   * Sticky Ball power shot charge: a bar above the robot filling green (slow) -> yellow -> red
   * (very fast). Drawn upright so it reads the same on a rotated pitch.
   */
  private chargeBar(p: FramePlayer, now: number) {
    const ctx = this.ctx;
    const k = Math.max(0, Math.min(1, (p.charge ?? 0) / 100));
    const w = 44, h = 7;
    this.upright(p.x, p.y, () => {
      const y = -(p.r + 18);
      ctx.fillStyle = 'rgba(8,11,16,0.85)';
      ctx.fillRect(-w / 2 - 2, y - 2, w + 4, h + 4);
      const grad = ctx.createLinearGradient(-w / 2, 0, w / 2, 0);
      grad.addColorStop(0, '#3be38a');
      grad.addColorStop(0.55, '#facc15');
      grad.addColorStop(1, '#ef4444');
      ctx.save();
      ctx.beginPath();
      ctx.rect(-w / 2, y, w * k, h);
      ctx.clip();
      ctx.fillStyle = grad;
      ctx.fillRect(-w / 2, y, w, h);
      ctx.restore();
      if (k >= 1) {
        // Full power: the frame flashes.
        ctx.strokeStyle = (now / 90) % 2 < 1 ? '#ffffff' : '#ef4444';
        ctx.lineWidth = 2;
        ctx.strokeRect(-w / 2 - 2, y - 2, w + 4, h + 4);
      }
    });
  }

  private robot(p: FramePlayer, now: number) {
    const ctx = this.ctx;
    const mode = this.mode;
    const color = teamColor(mode, p.team);
    const body = p.frozen ? FROZEN : color;

    if (p.isMe) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r + 6, 0, Math.PI * 2);
      ctx.strokeStyle = SELF_HIGHLIGHT;
      ctx.lineWidth = 2.5;
      ctx.globalAlpha = 0.65 + 0.35 * Math.sin(now / 220);
      ctx.stroke();
      ctx.restore();
    }

    ctx.beginPath();
    ctx.arc(p.x + 3, p.y + 4, p.r, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0,0,0,0.42)';
    ctx.fill();

    if (this.lowFx) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r + 4, 0, Math.PI * 2);
      ctx.globalAlpha = 0.28;
      ctx.fillStyle = body;
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.save();
    ctx.shadowColor = body;
    ctx.shadowBlur = this.blur(14);
    ctx.fillStyle = body;
    ctx.fill();
    ctx.restore();
    const prev = this.previous.get(p.id);
    const heading = prev ?? {x: p.x, y: p.y, moved: 0};
    this.previous.set(p.id, heading);
    if (!p.frozen) {
      const dx = p.x - heading.x, dy = p.y - heading.y;
      const distance = Math.hypot(dx, dy);
      if (distance >= 0.7) {
        heading.x = p.x;
        heading.y = p.y;
        if (distance >= p.r * 2) heading.angle = undefined;
        else {
          const target = Math.atan2(dy, dx);
          const angle = heading.angle ?? target;
          const delta = target - angle;
          const blend = 1 - Math.exp(-(now - heading.moved) / 55);
          heading.angle = angle + Math.atan2(Math.sin(delta), Math.cos(delta)) * blend;
          heading.moved = now;
        }
      }
      if (heading.angle !== undefined && now - heading.moved < 100) {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(heading.angle);
        ctx.beginPath();
        ctx.moveTo(p.r + 11, 0);
        ctx.lineTo(p.r + 2, -6);
        ctx.lineTo(p.r + 2, 6);
        ctx.closePath();
        ctx.fillStyle = body;
        ctx.fill();
        ctx.restore();
      }
    }

    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r * 0.72, 0, Math.PI * 2);
    ctx.fillStyle = p.frozen ? '#1d4ed8' : '#151b23';
    ctx.fill();

    if (mode === 'team') {
      this.upright(p.x, p.y, () => {
        ctx.font = `700 ${Math.round(p.r * 0.85)}px "Chakra Petch", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#fff';
        ctx.shadowColor = body;
        ctx.shadowBlur = this.blur(8);
        ctx.fillText(String(p.num), 0, 1);
      });
    } else {
      ctx.save();
      ctx.fillStyle = '#fff';
      ctx.shadowColor = body;
      ctx.shadowBlur = this.blur(12);
      ctx.fillRect(p.x - 8, p.y - 3, 16, 6);
      ctx.restore();
    }

    const away = !p.isBot && !p.connected;
    let label = p.isMe ? 'YOU' : p.name.length > 9 ? p.name.slice(0, 8) + '…' : p.name;
    if (away) label += ' · bot';
    // "Below" on screen: pitch +y normally, pitch +x when rotated.
    const off = p.r + 11;
    this.upright(this.rotated ? p.x + off : p.x, this.rotated ? p.y : p.y + off, () => {
      ctx.font = '600 10.5px ui-sans-serif, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      let tw = this.labelW.get(label);
      if (tw === undefined) {
        if (this.labelW.size > 200) this.labelW.clear();
        tw = ctx.measureText(label).width + 10;
        this.labelW.set(label, tw);
      }
      ctx.fillStyle = 'rgba(10,13,18,0.72)';
      ctx.beginPath();
      ctx.roundRect(-tw / 2, -7.5, tw, 15, 4);
      ctx.fill();
      ctx.fillStyle = p.isMe ? SELF_HIGHLIGHT : away ? '#8b98a9' : '#e8edf3';
      ctx.fillText(label, 0, 0.5);
    }, Math.min(1.5, Math.max(1, 1 / this.cssZoom)));
  }
}
