// Tiny synth SFX — no audio files to download.
class Sfx {
  enabled = true;
  private ctx: AudioContext | null = null;
  private lastWall = 0;

  constructor() {
    try {
      this.enabled = localStorage.getItem('maball:sfx') !== 'off';
    } catch {}
  }

  toggle() {
    this.enabled = !this.enabled;
    try {
      localStorage.setItem('maball:sfx', this.enabled ? 'on' : 'off');
    } catch {}
    return this.enabled;
  }

  /** Call from a user gesture so mobile browsers allow audio. */
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as any).webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx?.state === 'suspended') this.ctx.resume();
  }

  private tone(freq: number, type: OscillatorType, dur: number, vol = 0.12, delay = 0) {
    const ctx = this.ctx;
    if (!this.enabled || !ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + dur);
  }

  kick() { this.tone(190, 'triangle', 0.12, 0.2); }
  wall() {
    const now = performance.now();
    if (now - this.lastWall < 60) return;
    this.lastWall = now;
    this.tone(115, 'sine', 0.07, 0.08);
  }
  bumper() { this.tone(280, 'sawtooth', 0.14, 0.18); this.tone(560, 'sine', 0.12, 0.16, 0.04); }
  power() {
    this.tone(520, 'sine', 0.1, 0.16);
    this.tone(780, 'sine', 0.18, 0.18, 0.09);
    this.tone(1040, 'triangle', 0.3, 0.16, 0.2);
  }
  tick() { this.tone(660, 'square', 0.08, 0.06); }
  /** Power-up announcement countdown: rising alarm beeps, the last one higher. */
  warn(n: number) {
    const f = n <= 1 ? 1175 : 880;
    this.tone(f, 'square', 0.09, 0.09);
    this.tone(f * 1.26, 'square', 0.09, 0.09, 0.1);
  }
  go() { this.tone(990, 'square', 0.22, 0.08); }
  goal() {
    this.tone(330, 'square', 0.14, 0.12);
    this.tone(440, 'square', 0.14, 0.12, 0.11);
    this.tone(660, 'square', 0.35, 0.16, 0.22);
  }
}

export const sfx = new Sfx();
