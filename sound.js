/**
 * Synthesized Web Audio sound effects (zero external assets required)
 */

class SoundManager {
  constructor() {
    this.enabled = true;
    this.ctx = null;
  }

  ensureContext() {
    if (!this.enabled) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) this.ctx = new AudioCtx();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  toggle() {
    this.enabled = !this.enabled;
    return this.enabled;
  }

  playTone(freq, duration, type = 'sine', gainVal = 0.08, delay = 0) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(gainVal, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  select() {
    this.playTone(540, 0.05, 'triangle', 0.06);
  }

  playCard() {
    this.playTone(280, 0.07, 'triangle', 0.1);
    this.playTone(420, 0.09, 'sine', 0.07, 0.03);
  }

  pass() {
    this.playTone(220, 0.12, 'sine', 0.06);
    this.playTone(170, 0.14, 'sine', 0.05, 0.07);
  }

  chop() {
    this.playTone(330, 0.1, 'sawtooth', 0.08, 0);
    this.playTone(440, 0.1, 'sawtooth', 0.08, 0.08);
    this.playTone(660, 0.25, 'triangle', 0.11, 0.16);
  }

  win() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, idx) => this.playTone(n, 0.22, 'triangle', 0.09, idx * 0.09));
  }

  lose() {
    const notes = [392, 349.23, 311.13, 261.63];
    notes.forEach((n, idx) => this.playTone(n, 0.22, 'sine', 0.07, idx * 0.11));
  }

  error() {
    this.playTone(150, 0.14, 'sawtooth', 0.06);
  }
}

export const sound = new SoundManager();
