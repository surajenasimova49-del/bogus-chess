/**
 * Bogus Chess — Procedural Web Audio API Sound Engine
 * Zero external audio assets needed. Warm wooden chess tones + crisp alerts.
 */

class SoundEngine {
  constructor() {
    this.ctx = null;
    this.enabled = localStorage.getItem('bc_sound') !== 'off';
  }

  _ensureCtx() {
    if (!this.enabled) return null;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  setEnabled(val) {
    this.enabled = Boolean(val);
    localStorage.setItem('bc_sound', this.enabled ? 'on' : 'off');
  }

  toggle() {
    this.setEnabled(!this.enabled);
    if (this.enabled) this.playSelect();
    return this.enabled;
  }

  _woodTap(pitch = 180, duration = 0.085, gainAmt = 0.24, delay = 0) {
    const ctx = this._ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime + delay;

    // Resonant wood body
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(pitch * 1.45, now);
    osc.frequency.exponentialRampToValueAtTime(pitch * 0.55, now + duration);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(gainAmt, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);

    // Subtle crisp transient noise
    const bufSize = Math.floor(ctx.sampleRate * 0.02);
    const buffer = ctx.createBuffer(1, bufSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufSize * 0.22));
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1400;
    const ng = ctx.createGain();
    ng.gain.value = gainAmt * 0.4;
    noise.connect(filter);
    filter.connect(ng);
    ng.connect(ctx.destination);
    noise.start(now);
  }

  _tone(freq, startOffset, duration, type = 'sine', volume = 0.14) {
    const ctx = this._ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime + startOffset;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playSelect() {
    this._tone(520, 0, 0.045, 'sine', 0.04);
  }

  playMove() {
    this._woodTap(210, 0.075, 0.26);
  }

  playCapture() {
    this._woodTap(150, 0.11, 0.34);
    this._woodTap(310, 0.055, 0.16, 0.02);
  }

  playCastle() {
    this._woodTap(195, 0.07, 0.22, 0);
    this._woodTap(235, 0.075, 0.24, 0.09);
  }

  playPromote() {
    this._tone(440, 0, 0.14, 'triangle', 0.11);
    this._tone(660, 0.08, 0.2, 'triangle', 0.13);
  }

  playCheck() {
    this._woodTap(185, 0.08, 0.22, 0);
    this._tone(740, 0.03, 0.18, 'triangle', 0.12);
    this._tone(988, 0.11, 0.24, 'sine', 0.1);
  }

  playVictory() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => {
      this._tone(f, i * 0.1, 0.42, 'triangle', 0.13);
    });
  }

  playDefeat() {
    const notes = [392.0, 349.23, 311.13, 261.63];
    notes.forEach((f, i) => {
      this._tone(f, i * 0.13, 0.45, 'triangle', 0.11);
    });
  }

  playDraw() {
    this._tone(440, 0, 0.28, 'sine', 0.09);
    this._tone(440, 0.18, 0.32, 'sine', 0.09);
  }

  playLowTime() {
    this._tone(880, 0, 0.06, 'sine', 0.05);
  }

  playNotify() {
    this._tone(587.33, 0, 0.12, 'sine', 0.07);
    this._tone(880, 0.09, 0.18, 'sine', 0.07);
  }
}

export const sound = new SoundEngine();
