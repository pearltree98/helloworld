// Real-time chord detection from successive magnitude spectra (microphone).
// Pure logic: the browser feeds it AnalyserNode frames, the tests feed it FFTs.

import { pickPeaks, accumulatePeaks, NBINS } from '../dsp/spectrum.js';
import { frameChroma } from '../dsp/chroma.js';
import { chordStates, scoreCell, DEFAULTS } from '../dsp/chords.js';

export class LiveChordDetector {
  /**
   * @param {object} o
   * @param {number} o.sampleRate
   * @param {number} o.fftSize
   * @param {'basic'|'full'} [o.vocab]
   * @param {number} [o.smoothing]  weight of the past in the chroma average (per update)
   * @param {number} [o.hold]       updates a new chord must win in a row before it is shown
   */
  constructor({ sampleRate, fftSize, vocab = 'basic', smoothing = 0.65, hold = 2, params = DEFAULTS }) {
    this.binHz = sampleRate / fftSize;
    this.smoothing = smoothing;
    this.hold = hold;
    this.params = params;
    this.setVocab(vocab);
    this.reset();
  }

  setVocab(vocab) {
    this.states = chordStates(vocab, this.params);
    this.current = 0;
    this.candidate = 0;
    this.count = 0;
  }

  reset() {
    this.treble = new Float32Array(12);
    this.bass = new Float32Array(12);
    this.loud = 0;
    this.tc = 0;
    this.ts = 0;
    this.current = 0;
    this.candidate = 0;
    this.count = 0;
  }

  /** Tuning offset (semitones) learned so far from the peaks heard. */
  get tuning() {
    return this.tc || this.ts ? Math.atan2(this.ts, this.tc) / (2 * Math.PI) : 0;
  }

  /**
   * @param {Float32Array} mag  linear magnitudes, bins 0..fftSize/2
   * @param {number} rms        time-domain RMS of the same block
   */
  push(mag, rms) {
    const { p, a } = pickPeaks(mag, this.binHz);
    // Slowly learn the tuning from what is heard.
    let c = 0, s = 0;
    for (let i = 0; i < p.length; i++) {
      if (p[i] < 40 || p[i] > 100) continue;
      const ang = 2 * Math.PI * (p[i] - Math.round(p[i]));
      c += a[i] * Math.cos(ang);
      s += a[i] * Math.sin(ang);
    }
    const norm = Math.hypot(c, s) > 0 ? 1 / a.reduce((x, y) => x + y, 0) : 0;
    this.tc = 0.97 * this.tc + c * norm;
    this.ts = 0.97 * this.ts + s * norm;

    const semi = accumulatePeaks(p, a, this.tuning, new Float32Array(NBINS));
    const { treble, bass } = frameChroma(semi);
    const k = this.smoothing;
    const tMax = Math.max(...treble) || 1, bMax = Math.max(...bass) || 1;
    for (let i = 0; i < 12; i++) {
      this.treble[i] = k * this.treble[i] + (1 - k) * (treble[i] / tMax);
      this.bass[i] = k * this.bass[i] + (1 - k) * (bass[i] / bMax);
    }
    this.loud = Math.max(rms, this.loud * 0.995);
    const level = rms < 0.002 ? 0 : rms / (this.loud || 1);

    const scores = scoreCell(this.treble, this.bass, level, this.states, this.params);
    let best = 0, second = -Infinity;
    for (let i = 1; i < scores.length; i++) if (scores[i] > scores[best]) best = i;
    for (let i = 0; i < scores.length; i++) if (i !== best && scores[i] > second) second = scores[i];

    if (best === this.current) {
      this.count = 0;
    } else if (best === this.candidate) {
      if (++this.count >= this.hold) { this.current = best; this.count = 0; }
    } else {
      this.candidate = best;
      this.count = 1;
      if (this.hold <= 1) { this.current = best; this.count = 0; }
    }
    const st = this.states[this.current];
    return {
      root: st.root,
      quality: st.quality,
      confidence: Math.max(0, Math.min(1, (scores[best] - second) * 5)),
      level: Math.min(1, level),
      treble: this.treble,
    };
  }
}
