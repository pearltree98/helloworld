// Short-time spectral peaks → tuning estimate → semitone spectrogram.
//
// We keep only spectral peaks (with sub-bin interpolation) rather than every
// FFT bin. Each peak is placed on a fractional MIDI pitch, which makes tuning
// estimation exact and keeps window leakage and broadband noise out of the
// pitch-class profile (the idea behind HPCP, Gómez 2006).

import { getFFT, hann } from './fft.js';

export const MIDI_LO = 24; // C1, 32.7 Hz
export const MIDI_HI = 107; // B7, 3951 Hz
export const NBINS = MIDI_HI - MIDI_LO + 1; // 84 semitones, index 0 = C1

export const hzToMidi = (f) => 12 * Math.log2(f / 440) + 69;
export const midiToHz = (m) => 440 * 2 ** ((m - 69) / 12);

const windows = new Map();
function windowFor(n) {
  let w = windows.get(n);
  if (!w) windows.set(n, (w = hann(n)));
  return w;
}

/**
 * Picks spectral peaks from one magnitude frame.
 * @param {Float32Array} mag   |X[k]|, length n/2+1
 * @param {number} binHz       sr / n
 * @returns {{p: Float32Array, a: Float32Array}} fractional MIDI pitch and amplitude per peak
 */
export function pickPeaks(mag, binHz, { fmin = 38, fmax = 5000, maxPeaks = 60, floorDb = -60, guard = 3 } = {}) {
  const kLo = Math.max(guard, Math.floor(fmin / binHz));
  const kHi = Math.min(mag.length - 1 - guard, Math.ceil(fmax / binHz));
  let max = 0;
  for (let k = kLo; k <= kHi; k++) if (mag[k] > max) max = mag[k];
  if (max <= 0) return { p: new Float32Array(0), a: new Float32Array(0) };
  const thr = max * 10 ** (floorDb / 20);
  const cand = [];
  for (let k = kLo; k <= kHi; k++) {
    const v = mag[k];
    if (v < thr) continue;
    let isMax = true;
    for (let d = 1; d <= guard; d++) {
      if (mag[k - d] > v || mag[k + d] >= v) { isMax = false; break; }
    }
    if (!isMax) continue;
    // Parabolic interpolation on log magnitude.
    const al = Math.log(mag[k - 1] + 1e-12), be = Math.log(v + 1e-12), ga = Math.log(mag[k + 1] + 1e-12);
    const den = al - 2 * be + ga;
    const d = den < 0 ? (0.5 * (al - ga)) / den : 0;
    const f = (k + d) * binHz;
    const amp = Math.exp(be - 0.25 * (al - ga) * d);
    cand.push([hzToMidi(f), amp]);
  }
  if (cand.length > maxPeaks) {
    cand.sort((x, y) => y[1] - x[1]);
    cand.length = maxPeaks;
  }
  const p = new Float32Array(cand.length), a = new Float32Array(cand.length);
  cand.forEach(([pp, aa], i) => { p[i] = pp; a[i] = aa; });
  return { p, a };
}

/**
 * Runs an STFT over the signal and returns the spectral peaks of each frame.
 * Frame i is centred on sample i*hop.
 */
export function extractPeaks(signal, sr, { n = 8192, hop = 2048, onProgress } = {}) {
  const fft = getFFT(n);
  const win = windowFor(n);
  const buf = new Float32Array(n);
  const mag = new Float32Array(n / 2 + 1);
  const nFrames = Math.floor(signal.length / hop) + 1;
  const frames = new Array(nFrames);
  const rms = new Float32Array(nFrames);
  const half = n / 2;
  const binHz = sr / n;
  for (let i = 0; i < nFrames; i++) {
    const start = i * hop - half;
    let e = 0;
    for (let j = 0; j < n; j++) {
      const s = start + j;
      const v = s >= 0 && s < signal.length ? signal[s] : 0;
      e += v * v;
      buf[j] = v * win[j];
    }
    rms[i] = Math.sqrt(e / n);
    fft.magnitudes(buf, mag);
    frames[i] = pickPeaks(mag, binHz);
    if (onProgress && (i & 63) === 0) onProgress(i / nFrames);
  }
  return { frames, rms, hop, sr, n, times: Float32Array.from({ length: nFrames }, (_, i) => (i * hop) / sr) };
}

/**
 * Global tuning offset in semitones (-0.5..0.5): the amplitude-weighted
 * circular mean of every peak's distance from the nearest equal-tempered pitch.
 */
export function estimateTuning(frames) {
  let c = 0, s = 0;
  for (const { p, a } of frames) {
    for (let i = 0; i < p.length; i++) {
      if (p[i] < 40 || p[i] > 100) continue;
      const ang = 2 * Math.PI * (p[i] - Math.round(p[i]));
      c += a[i] * Math.cos(ang);
      s += a[i] * Math.sin(ang);
    }
  }
  if (c === 0 && s === 0) return 0;
  return Math.atan2(s, c) / (2 * Math.PI);
}

/** Adds one frame's peaks to a semitone vector (length NBINS), linear split between neighbours. */
export function accumulatePeaks(p, a, tuning, out) {
  for (let i = 0; i < p.length; i++) {
    const x = p[i] - tuning - MIDI_LO;
    if (x < 0 || x > NBINS - 1) continue;
    const lo = Math.floor(x);
    const fr = x - lo;
    out[lo] += a[i] * (1 - fr);
    if (lo + 1 < NBINS) out[lo + 1] += a[i] * fr;
  }
  return out;
}

/** Semitone spectrogram: one Float32Array(NBINS) per frame. */
export function semitoneSpectrogram(frames, tuning) {
  return frames.map(({ p, a }) => accumulatePeaks(p, a, tuning, new Float32Array(NBINS)));
}
