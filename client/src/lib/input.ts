import type { Input } from '@maball/shared';

// Merges keyboard and on-screen joystick into one analog input vector.
const keys = new Set<string>();
export const touch = { x: 0, y: 0, boost: false, active: false };
/**
 * When the long Team Up pitch is drawn rotated 90° (portrait phones), screen directions
 * must be turned back into pitch directions: screen right = pitch up, screen down = pitch right.
 */
export const view = { rotated: false };

const CODES = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'ShiftLeft', 'ShiftRight'];

function isTyping(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null;
  return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
}

export function bindKeyboard() {
  const down = (e: KeyboardEvent) => {
    if (isTyping(e) || !CODES.includes(e.code)) return;
    keys.add(e.code);
    e.preventDefault();
  };
  const up = (e: KeyboardEvent) => keys.delete(e.code);
  const blur = () => keys.clear();
  window.addEventListener('keydown', down);
  window.addEventListener('keyup', up);
  window.addEventListener('blur', blur);
  return () => {
    window.removeEventListener('keydown', down);
    window.removeEventListener('keyup', up);
    window.removeEventListener('blur', blur);
  };
}

export function readInput(): Input {
  let x = 0, y = 0;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) x -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) x += 1;
  if (keys.has('KeyW') || keys.has('ArrowUp')) y -= 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) y += 1;
  let boost = keys.has('Space') || keys.has('ShiftLeft') || keys.has('ShiftRight');
  if (touch.active) {
    x = touch.x;
    y = touch.y;
  }
  boost ||= touch.boost;
  const m = Math.hypot(x, y);
  if (m > 1) { x /= m; y /= m; }
  if (view.rotated) [x, y] = [y, -x];
  return { x: x || 0, y: y || 0, boost };
}
