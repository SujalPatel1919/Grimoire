// Soft generative ambience: filtered rain noise + warm ambient pad chords.
// No audio files needed, works offline. Started from a user gesture (button click).

class MusicEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.rainGain = null;
    this.rainNodes = [];
    this.padTimer = null;
    this.padOn = false;
    this.volume = 0.7;
    this.pageSoundOn = true;
    this.chordIndex = 0;
  }

  ensureCtx() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) throw new Error('Web Audio is not supported in this browser.');
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.volume;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  }

  setVolume(v) {
    this.volume = v;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.1);
    }
  }

  // ---------- rain ----------
  setRain(on) {
    const ctx = this.ensureCtx();
    if (on) {
      if (this.rainNodes.length) return;
      const bufferSize = ctx.sampleRate * 2;
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      let last = 0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        // pink-ish noise (simple one-pole low-pass smoothing)
        last = last * 0.72 + white * 0.28;
        data[i] = last * 2.4;
      }
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;

      const low = ctx.createBiquadFilter();
      low.type = 'lowpass';
      low.frequency.value = 900;

      const high = ctx.createBiquadFilter();
      high.type = 'highpass';
      high.frequency.value = 180;

      this.rainGain = ctx.createGain();
      this.rainGain.gain.value = 0;

      // slow swell LFO so rain breathes
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.09;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 0.05;
      lfo.connect(lfoGain);
      lfoGain.connect(this.rainGain.gain);

      src.connect(low);
      low.connect(high);
      high.connect(this.rainGain);
      this.rainGain.connect(this.master);
      src.start();
      lfo.start();
      this.rainGain.gain.setTargetAtTime(0.5, ctx.currentTime, 1.2);
      this.rainNodes = [src, lfo];
    } else {
      if (this.rainGain) this.rainGain.gain.setTargetAtTime(0, ctx.currentTime, 0.4);
      const nodes = this.rainNodes;
      this.rainNodes = [];
      setTimeout(() => nodes.forEach((n) => { try { n.stop(); } catch (_) {} }), 1200);
    }
  }

  // ---------- soft music: warm ambient pads (not piano) ----------
  setSoftMusic(on) {
    const ctx = this.ensureCtx();
    this.padOn = on;
    if (on) {
      if (this.padTimer) return;
      this.playChord();
      const loop = () => {
        if (!this.padOn) return;
        this.playChord();
        this.padTimer = setTimeout(loop, 6500);
      };
      this.padTimer = setTimeout(loop, 6500);
    } else {
      clearTimeout(this.padTimer);
      this.padTimer = null;
      void ctx;
    }
  }

  playChord() {
    if (!this.ctx || !this.padOn) return;
    const ctx = this.ctx;
    // Slow crossfading major-7th pads: Cmaj7 – Am7 – Fmaj7 – G
    const chords = [
      [261.63, 329.63, 392.0, 493.88],
      [220.0, 261.63, 329.63, 392.0],
      [174.61, 220.0, 261.63, 329.63],
      [196.0, 246.94, 293.66, 392.0]
    ];
    const chord = chords[this.chordIndex % chords.length];
    this.chordIndex++;
    const t = ctx.currentTime;
    const dur = 9;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 750;
    lp.Q.value = 0.4;
    lp.connect(this.master);

    // gentle roomy echo
    const delay = ctx.createDelay(1);
    delay.delayTime.value = 0.34;
    const fb = ctx.createGain();
    fb.gain.value = 0.3;
    const wet = ctx.createGain();
    wet.gain.value = 0.22;
    lp.connect(delay);
    delay.connect(fb);
    fb.connect(delay);
    delay.connect(wet);
    wet.connect(this.master);

    for (const freq of chord) {
      for (const detune of [-4, 4]) {
        const osc = ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.value = freq;
        osc.detune.value = detune;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(0.028, t + 2.2);
        g.gain.setValueAtTime(0.028, t + dur - 2.5);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        osc.connect(g);
        g.connect(lp);
        osc.start(t);
        osc.stop(t + dur + 0.2);
      }
    }
  }

  // ---------- page turn sound ----------
  playPageTurn(direction = 1) {
    if (this.pageSoundOn === false) return;
    try {
      const ctx = this.ensureCtx();
      if (!this._noiseBuffer) {
        const len = ctx.sampleRate;
        this._noiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate);
        const d = this._noiseBuffer.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      }
      const out = ctx.createGain();
      out.gain.value = 0.35 + this.volume * 0.45;
      out.connect(ctx.destination);

      // Real paper = broadband rustle, not a tone sweep: bright noise through
      // a fixed high bandpass stack, shaped by many tiny irregular "crackle"
      // gains (individual fibres catching as the sheet bends and slides).
      const burst = (t0, dur, peak, hpFreq, bpFreq) => {
        const src = ctx.createBufferSource();
        src.buffer = this._noiseBuffer;
        src.playbackRate.value = 0.85 + Math.random() * 0.35;
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = hpFreq;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = bpFreq * (0.85 + Math.random() * 0.3);
        bp.Q.value = 0.45;
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 7800;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, t0);
        const grains = 16;
        for (let i = 1; i <= grains; i++) {
          const f = i / grains;
          const swell = Math.pow(Math.sin(Math.PI * Math.min(1, f * 1.05)), 0.8);
          const crackle = 0.45 + Math.random() * 0.85;
          const val = i === grains ? 0 : peak * swell * crackle;
          g.gain.linearRampToValueAtTime(Math.max(0.0001, val), t0 + dur * f);
        }
        src.connect(hp);
        hp.connect(bp);
        bp.connect(lp);
        lp.connect(g);
        g.connect(out);
        src.start(t0, Math.random() * 0.5);
        src.stop(t0 + dur + 0.05);
      };

      const t = ctx.currentTime;
      void direction;
      burst(t, 0.44, 0.5, 850, 3000); // main rustle as the sheet bends over
      burst(t + 0.04, 0.36, 0.22, 1800, 4600); // fine fibre crackle on top
      burst(t + 0.58, 0.16, 0.16, 420, 1500); // soft landing swish

      const thump = ctx.createOscillator();
      thump.type = 'sine';
      thump.frequency.setValueAtTime(130, t + 0.62);
      thump.frequency.exponentialRampToValueAtTime(75, t + 0.72);
      const tg = ctx.createGain();
      tg.gain.setValueAtTime(0.045, t + 0.62);
      tg.gain.exponentialRampToValueAtTime(0.0001, t + 0.76);
      thump.connect(tg);
      tg.connect(out);
      thump.start(t + 0.62);
      thump.stop(t + 0.8);
    } catch (_) {
      /* sound is decorative — never break a page turn */
    }
  }

  stopAll() {
    if (this.padOn) this.setSoftMusic(false);
    if (this.rainNodes.length) this.setRain(false);
  }
}

export const music = new MusicEngine();

// ---------- Spotify helpers ----------
export function parseSpotifyUrl(input) {
  if (!input) return null;
  const match = String(input).trim().match(/open\.spotify\.com\/(?:embed\/)?(playlist|album|track)\/([A-Za-z0-9]+)/);
  if (!match) return null;
  return { type: match[1], id: match[2] };
}

export function spotifyEmbedUrl({ type, id }) {
  return `https://open.spotify.com/embed/${type}/${id}?utm_source=grimoire&theme=0`;
}
