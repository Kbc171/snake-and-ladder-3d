/**
 * Procedural Web Audio Tabletop Sound Engine
 * Synthesizes realistic wooden dice clatter, cup rattle, pawn hops,
 * snake hiss + slide, ladder chimes, UI clicks, and victory fanfare.
 */
(function (global) {
  class SoundFX {
    constructor() {
      this.ctx = null;
      this.noiseBuffer = null;
      this.enabled = true;
      this.volume = 0.85;
      this.lastRattleAt = 0;
      this.lastClackAt = 0;
    }

    init() {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) {
          this.ctx = new AudioCtx();
          this._buildNoiseBuffer();
        }
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    }

    _buildNoiseBuffer() {
      if (!this.ctx) return;
      const sampleRate = this.ctx.sampleRate;
      const length = sampleRate * 1.5;
      const buffer = this.ctx.createBuffer(1, length, sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = buffer;
    }

    setEnabled(val) {
      this.enabled = !!val;
    }

    _canPlay() {
      if (!this.enabled) return false;
      this.init();
      return !!this.ctx;
    }

    _gainNode(level) {
      const g = this.ctx.createGain();
      g.gain.value = level * this.volume;
      g.connect(this.ctx.destination);
      return g;
    }

    /** Crisp tactile wooden click for menu buttons & selections */
    playClick() {
      if (!this._canPlay()) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(620, now);
      osc.frequency.exponentialRampToValueAtTime(220, now + 0.032);
      gain.gain.setValueAtTime(0.14 * this.volume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.036);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.04);
    }

    /** Realistic dice cup / hand rattle burst before release */
    playDiceShake() {
      if (!this._canPlay()) return;
      const now = this.ctx.currentTime;
      for (let i = 0; i < 4; i++) {
        const t = now + i * 0.055 + Math.random() * 0.015;
        this._playWoodenClackAt(t, 0.45 + Math.random() * 0.25, 900 + Math.random() * 500);
      }
    }

    /** Subtle rattle during continuous shake */
    playRattle(intensity = 0.5) {
      if (!this._canPlay()) return;
      const now = this.ctx.currentTime;
      if (now - this.lastRattleAt < 0.06) return;
      this.lastRattleAt = now;
      this._playWoodenClackAt(now, 0.35 + intensity * 0.3, 850 + Math.random() * 550);
    }

    /** Physics impact clack scaled by impact velocity (wood + ivory acrylic transient) */
    playDiceClack(impactSpeed = 5) {
      if (!this._canPlay()) return;
      const now = this.ctx.currentTime;
      if (now - this.lastClackAt < 0.025) return;
      this.lastClackAt = now;

      const norm = Math.min(1, Math.max(0.1, impactSpeed / 14));
      this._playWoodenClackAt(now, norm, 520 + Math.random() * 380);
    }

    _playWoodenClackAt(time, norm, centerFreq) {
      // 1) Short bandpass-filtered noise burst = crisp acrylic click
      if (this.noiseBuffer) {
        const src = this.ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const filter = this.ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(centerFreq * 2.2, time);
        filter.Q.setValueAtTime(3.2, time);

        const ngain = this.ctx.createGain();
        ngain.gain.setValueAtTime(0.24 * norm * this.volume, time);
        ngain.gain.exponentialRampToValueAtTime(0.001, time + 0.032);

        src.connect(filter);
        filter.connect(ngain);
        ngain.connect(this.ctx.destination);
        src.start(time);
        src.stop(time + 0.038);
      }

      // 2) Warm wooden board thud resonance
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(centerFreq * 0.55, time);
      osc.frequency.exponentialRampToValueAtTime(115, time + 0.045);

      gain.gain.setValueAtTime(0.2 * norm * this.volume, time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + 0.05);

      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(time);
      osc.stop(time + 0.055);
    }

    /** Soft marimba/woodblock pawn hop per tile */
    playHop(stepIndex = 0) {
      if (!this._canPlay()) return;
      const now = this.ctx.currentTime;
      const scale = [329.63, 369.99, 415.3, 440.0, 493.88, 554.37];
      const freq = scale[stepIndex % scale.length];

      const osc = this.ctx.createOscillator();
      const overtone = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.06, now + 0.06);

      overtone.type = 'triangle';
      overtone.frequency.setValueAtTime(freq * 2, now);

      const overGain = this.ctx.createGain();
      overGain.gain.setValueAtTime(0.045 * this.volume, now);
      overGain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);

      gain.gain.setValueAtTime(0.16 * this.volume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.095);

      osc.connect(gain);
      overtone.connect(overGain);
      overGain.connect(this.ctx.destination);
      gain.connect(this.ctx.destination);

      osc.start(now);
      overtone.start(now);
      osc.stop(now + 0.1);
      overtone.stop(now + 0.05);
    }

    /** Ascending wooden-rung steps + harp chime for ladder climb */
    playLadder() {
      if (!this._canPlay()) return;
      const notes = [392.0, 440.0, 493.88, 587.33, 659.25, 783.99, 987.77];
      const now = this.ctx.currentTime;
      notes.forEach((freq, i) => {
        const t = now + i * 0.085;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, t);

        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.16 * this.volume, t + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.3);

        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(t);
        osc.stop(t + 0.32);
      });
    }

    /** Snake hiss + descending comedic slide */
    playSnake() {
      if (!this._canPlay()) return;
      const now = this.ctx.currentTime;

      // 1) Crisp snake hiss ("ssss") via highpass filtered noise
      if (this.noiseBuffer) {
        const src = this.ctx.createBufferSource();
        src.buffer = this.noiseBuffer;

        const hp = this.ctx.createBiquadFilter();
        hp.type = 'bandpass';
        hp.frequency.setValueAtTime(4200, now);
        hp.frequency.exponentialRampToValueAtTime(2400, now + 0.45);
        hp.Q.setValueAtTime(2.5, now);

        const hGain = this.ctx.createGain();
        hGain.gain.setValueAtTime(0.001, now);
        hGain.gain.linearRampToValueAtTime(0.18 * this.volume, now + 0.04);
        hGain.gain.exponentialRampToValueAtTime(0.001, now + 0.48);

        src.connect(hp);
        hp.connect(hGain);
        hGain.connect(this.ctx.destination);
        src.start(now);
        src.stop(now + 0.5);
      }

      // 2) Smooth descending slide tone
      const osc = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const gain = this.ctx.createGain();

      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(580, now + 0.08);
      osc.frequency.exponentialRampToValueAtTime(130, now + 0.85);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1350, now + 0.08);
      filter.frequency.exponentialRampToValueAtTime(260, now + 0.85);

      gain.gain.setValueAtTime(0.001, now + 0.08);
      gain.gain.linearRampToValueAtTime(0.13 * this.volume, now + 0.14);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.88);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now + 0.08);
      osc.stop(now + 0.9);
    }

    /** Warm sparkle chime for rolling 6 or Doubles */
    playBonus() {
      if (!this._canPlay()) return;
      const now = this.ctx.currentTime;
      [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
        const t = now + idx * 0.065;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, t);
        gain.gain.setValueAtTime(0.14 * this.volume, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(t);
        osc.stop(t + 0.3);
      });
    }

    /** Grand tabletop victory fanfare */
    playVictory() {
      if (!this._canPlay()) return;
      const now = this.ctx.currentTime;
      const melody = [
        { f: 523.25, t: 0, d: 0.16 },
        { f: 659.25, t: 0.12, d: 0.16 },
        { f: 783.99, t: 0.24, d: 0.18 },
        { f: 1046.5, t: 0.4, d: 0.75 },
        { f: 783.99, t: 0.4, d: 0.75 },
        { f: 523.25, t: 0.4, d: 0.75 }
      ];
      melody.forEach((n) => {
        const t = now + n.t;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(n.f, t);
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.18 * this.volume, t + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, t + n.d);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(t);
        osc.stop(t + n.d + 0.04);
      });
    }
  }

  global.SoundFX = new SoundFX();
})(window);
