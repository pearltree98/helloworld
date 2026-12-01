// Onset envelope, global tempo and dynamic-programming beat tracking
// (Ellis 2007, "Beat Tracking by Dynamic Programming").

import { getFFT, hann } from './fft.js';

/** Spectral-flux onset strength. Returns {env, fps}. */
export function onsetEnvelope(signal, sr, { n = 1024, hop = 256, onProgress } = {}) {
  const fft = getFFT(n);
  const win = hann(n);
  const buf = new Float32Array(n);
  const half = n / 2;
  const kMax = Math.min(half, Math.round((8000 * n) / sr));
  let prev = new Float32Array(kMax + 1);
  let cur = new Float32Array(kMax + 1);
  const mag = new Float32Array(half + 1);
  const T = Math.floor(signal.length / hop) + 1;
  const flux = new Float32Array(T);
  for (let t = 0; t < T; t++) {
    const start = t * hop - half;
    for (let j = 0; j < n; j++) {
      const s = start + j;
      buf[j] = s >= 0 && s < signal.length ? signal[s] * win[j] : 0;
    }
    fft.magnitudes(buf, mag);
    let f = 0;
    for (let k = 1; k <= kMax; k++) {
      cur[k] = Math.log1p(100 * mag[k]);
      if (t > 0) {
        const d = cur[k] - prev[k];
        if (d > 0) f += d;
      }
    }
    flux[t] = f / kMax;
    [prev, cur] = [cur, prev];
    if (onProgress && (t & 255) === 0) onProgress(t / T);
  }
  // Remove the slowly varying part (~0.4 s moving average), keep positive part.
  const fps = sr / hop;
  const w = Math.max(1, Math.round(0.2 * fps));
  const env = new Float32Array(T);
  let acc = 0;
  const cs = new Float64Array(T + 1);
  for (let t = 0; t < T; t++) cs[t + 1] = cs[t] + flux[t];
  for (let t = 0; t < T; t++) {
    const a = Math.max(0, t - w), b = Math.min(T, t + w + 1);
    const mean = (cs[b] - cs[a]) / (b - a);
    env[t] = Math.max(0, flux[t] - mean);
    acc += env[t] * env[t];
  }
  const std = Math.sqrt(acc / T) || 1;
  for (let t = 0; t < T; t++) env[t] /= std;
  return { env, fps };
}

/**
 * Global tempo from the autocorrelation of the onset envelope, weighted by a
 * log-normal prior around 110 BPM. Returns {bpm, period} (period in frames).
 */
export function estimateTempo(env, fps, { minBpm = 50, maxBpm = 210, centerBpm = 110, octaveStd = 1.0 } = {}) {
  const T = env.length;
  const lagMin = Math.max(1, Math.floor((60 * fps) / maxBpm));
  const lagMax = Math.min(T - 1, Math.ceil((60 * fps) / minBpm));
  if (lagMax <= lagMin + 2) return { bpm: 120, period: (60 * fps) / 120 };
  const acMax = Math.min(T - 1, 2 * lagMax + 2);
  const ac = new Float64Array(acMax + 1);
  for (let lag = lagMin - 1; lag <= acMax; lag++) {
    let s = 0;
    for (let t = lag; t < T; t++) s += env[t] * env[t - lag];
    ac[lag] = s / (T - lag);
  }
  // Each lag also collects evidence from its double (metrical support).
  let best = lagMin, bestScore = -Infinity;
  const score = (lag) => {
    const bpm = (60 * fps) / lag;
    const prior = Math.exp(-0.5 * (Math.log2(bpm / centerBpm) / octaveStd) ** 2);
    const dbl = 2 * lag <= acMax ? ac[2 * lag] : 0;
    return prior * (ac[lag] + 0.5 * dbl);
  };
  for (let lag = lagMin; lag <= lagMax; lag++) {
    const s = score(lag);
    if (s > bestScore) { bestScore = s; best = lag; }
  }
  // Parabolic refinement of the peak position.
  let period = best;
  if (best > lagMin && best < lagMax) {
    const a = score(best - 1), b = bestScore, c = score(best + 1);
    const den = a - 2 * b + c;
    if (den < 0) period = best + (0.5 * (a - c)) / den;
  }
  return { bpm: (60 * fps) / period, period };
}

/** Dynamic-programming beat tracker. Returns beat times in seconds. */
export function trackBeats(env, fps, period, { tightness = 100 } = {}) {
  const T = env.length;
  if (T < 4) return [];
  // Smooth the onset envelope with a Gaussian ~period/16 wide.
  const sig = Math.max(1, period / 16);
  const r = Math.ceil(3 * sig);
  const local = new Float64Array(T);
  for (let t = 0; t < T; t++) {
    let s = 0;
    for (let d = -r; d <= r; d++) {
      const tt = t + d;
      if (tt >= 0 && tt < T) s += env[tt] * Math.exp(-0.5 * (d / sig) ** 2);
    }
    local[t] = s;
  }
  const cum = new Float64Array(T);
  const back = new Int32Array(T).fill(-1);
  const lo = Math.round(period / 2), hi = Math.round(2 * period);
  for (let t = 0; t < T; t++) {
    let best = -Infinity, arg = -1;
    for (let tau = t - hi; tau <= t - lo; tau++) {
      if (tau < 0) continue;
      const c = cum[tau] - tightness * Math.log((t - tau) / period) ** 2;
      if (c > best) { best = c; arg = tau; }
    }
    cum[t] = local[t] + (arg >= 0 ? best : 0);
    back[t] = arg;
  }
  // Last beat: the latest local maximum of cum that is at least half the median peak.
  const peaks = [];
  for (let t = 1; t < T - 1; t++) if (cum[t] > cum[t - 1] && cum[t] >= cum[t + 1]) peaks.push(t);
  if (!peaks.length) return [];
  const vals = peaks.map((t) => cum[t]).sort((a, b) => a - b);
  const med = vals[vals.length >> 1];
  let last = peaks[peaks.length - 1];
  for (let i = peaks.length - 1; i >= 0; i--) if (cum[peaks[i]] >= 0.5 * med) { last = peaks[i]; break; }
  const beats = [];
  for (let t = last; t >= 0; t = back[t]) beats.push(t);
  beats.reverse();
  // Trim weak beats at both ends (silence before/after the music).
  let mean = 0;
  for (const b of beats) mean += local[b];
  mean /= beats.length;
  let a = 0, b = beats.length;
  while (a < b && local[beats[a]] < 0.1 * mean) a++;
  while (b > a && local[beats[b - 1]] < 0.1 * mean) b--;
  return beats.slice(a, b).map((t) => t / fps);
}

/**
 * Turns beat times into analysis cells covering [0, duration): one cell per
 * beat, with the head/tail and any long gaps split at roughly the beat period.
 */
export function beatGrid(beats, duration, periodSec) {
  const p = Math.min(Math.max(periodSec || 0.5, 0.25), 1.2);
  const pts = [0];
  const push = (x) => { if (x - pts[pts.length - 1] > 0.05 && x < duration - 0.05) pts.push(x); };
  const fill = (from, to) => {
    const k = Math.round((to - from) / p);
    for (let i = 1; i < k; i++) push(from + ((to - from) * i) / k);
  };
  if (beats.length) {
    // Extend the grid backwards from the first beat.
    const head = [];
    for (let x = beats[0] - p; x > 0.05; x -= p) head.push(x);
    head.reverse().forEach(push);
    for (const b of beats) {
      const last = pts[pts.length - 1];
      if (b - last > 1.6 * p) fill(last, b);
      push(b);
    }
  }
  for (let x = pts[pts.length - 1] + p; x < duration - 0.05; x += p) push(x);
  pts.push(duration);
  return pts;
}
