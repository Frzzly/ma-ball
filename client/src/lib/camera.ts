import type { ArenaDef } from '@maball/shared';
import type { Frame } from './session.svelte';

/** Narrowest slice of the pitch (along its long axis) the camera may zoom in to. */
const MIN_VIEW_GROUP = 700;
const MIN_VIEW_FOLLOW = 900;
/** Room kept around the robots and ball when framing them. */
const MARGIN = 110;
/** Goal close-up: how much pitch to show around the ball. */
const GOAL_VIEW = 1000;
const POS_TAU = 250;
/** Zooming out is fast (nobody may leave the screen), zooming in slow (no pumping). */
const ZOOM_OUT_TAU = 150;
const ZOOM_IN_TAU = 700;
/** Ignore zoom-in changes smaller than this (log units, ≈3%). */
const ZOOM_DEADZONE = 0.03;
export const MANUAL_MIN = 0.6;
export const MANUAL_MAX = 1.6;

export interface CameraArgs {
  A: ArenaDef;
  frame: Frame | null;
  /** Canvas size in device pixels. */
  sw: number;
  sh: number;
  /** Pitch drawn turned 90° (portrait phones). */
  rotated: boolean;
  /** Follow my own robot instead of framing everybody (phones). */
  follow: boolean;
  /** false: always show the whole pitch (1 vs All). */
  dynamic: boolean;
  dt: number;
}

/**
 * Where the canvas looks at the pitch. (x, y) is the pitch point in the middle of the screen,
 * zoom is device pixels per pitch unit. The pitch itself never rotates for the camera.
 */
export class Camera {
  x = 0;
  y = 0;
  zoom = 1;
  /** Player's own zoom on top of the automatic one. */
  manual = 1;
  private ready = false;

  reset() {
    this.ready = false;
  }

  update(a: CameraArgs) {
    const { A, frame } = a;
    const sx = a.rotated ? a.sh : a.sw; // screen pixels along the pitch's x axis
    const sy = a.rotated ? a.sw : a.sh;
    const zFit = Math.min(sx / A.W, sy / A.H);
    const zMax = Math.max(zFit, sx / (a.follow ? MIN_VIEW_FOLLOW : MIN_VIEW_GROUP));
    const clampZ = (z: number) => Math.min(Math.max(z, zFit), zMax * MANUAL_MAX);
    const centre = (x: number, y: number, z: number): [number, number] => {
      const hx = sx / (2 * z), hy = sy / (2 * z);
      return [
        hx * 2 >= A.W ? A.CX : Math.min(Math.max(x, hx), A.W - hx),
        hy * 2 >= A.H ? A.CY : Math.min(Math.max(y, hy), A.H - hy),
      ];
    };

    let tz = zFit, tx = A.CX, ty = A.CY;
    if (a.dynamic && frame) {
      const phase = frame.view.phase;
      const me = frame.players.find(p => p.isMe);
      const ball = frame.balls[0];
      if (phase === 'goal' && ball) {
        tx = ball.x;
        ty = ball.y;
        tz = Math.min(sx / GOAL_VIEW, zMax);
      } else if (phase === 'playing' || phase === 'paused') {
        if (a.follow && me) {
          tx = me.x;
          ty = me.y;
          if (ball) {
            // Lean towards the ball, but never so far that my robot leaves the middle half of the screen.
            const z = clampZ(zMax * this.manual);
            const lx = 0.45 * sx / (2 * z), ly = 0.45 * sy / (2 * z);
            tx += Math.max(-lx, Math.min(lx, (ball.x - me.x) * 0.3));
            ty += Math.max(-ly, Math.min(ly, (ball.y - me.y) * 0.3));
          }
          tz = zMax;
        } else {
          let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
          const add = (x: number, y: number) => {
            if (x < x0) x0 = x;
            if (x > x1) x1 = x;
            if (y < y0) y0 = y;
            if (y > y1) y1 = y;
          };
          for (const p of frame.players) add(p.x, p.y);
          for (const b of frame.balls) add(b.x, b.y);
          if (x0 <= x1) {
            tx = (x0 + x1) / 2;
            ty = (y0 + y1) / 2;
            tz = Math.min(sx / (x1 - x0 + 2 * MARGIN), sy / (y1 - y0 + 2 * MARGIN), zMax);
          }
        }
        tz *= this.manual;
      } else {
        tz = zFit; // countdown, round/match over: the whole pitch
      }
    }
    tz = clampZ(tz);

    if (!this.ready || !a.dynamic) {
      this.zoom = tz;
      [this.x, this.y] = centre(tx, ty, tz);
      this.ready = true;
      return;
    }
    const d = Math.log(tz) - Math.log(this.zoom);
    if (d < 0 || d > ZOOM_DEADZONE) {
      this.zoom *= Math.exp(d * (1 - Math.exp(-a.dt / (d < 0 ? ZOOM_OUT_TAU : ZOOM_IN_TAU))));
    }
    const [cx, cy] = centre(tx, ty, this.zoom);
    const k = 1 - Math.exp(-a.dt / POS_TAU);
    [this.x, this.y] = centre(this.x + (cx - this.x) * k, this.y + (cy - this.y) * k, this.zoom);
  }
}
