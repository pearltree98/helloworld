// Semitone spectrogram → harmonic enhancement → treble and bass chroma.

import { NBINS, MIDI_LO } from './spectrum.js';

function median(arr, len) {
  const a = arr.subarray(0, len).sort();
  return len & 1 ? a[len >> 1] : 0.5 * (a[(len >> 1) - 1] + a[len >> 1]);
}

/**
 * Median-filter harmonic/percussive separation (Fitzgerald 2010) applied to
 * the semitone spectrogram: sustained partials survive, drum hits that smear
 * across many pitches for one frame are suppressed by a soft mask.
 */
export function harmonicMask(spec, { timeRadius = 4, freqRadius = 6 } = {}) {
  const T = spec.length;
  const tmp = new Float32Array(2 * Math.max(timeRadius, freqRadius) + 1);
  const out = new Array(T);
  for (let t = 0; t < T; t++) {
    const row = spec[t];
    const o = new Float32Array(NBINS);
    for (let m = 0; m < NBINS; m++) {
      const v = row[m];
      if (v === 0) continue;
      let len = 0;
      for (let d = -timeRadius; d <= timeRadius; d++) {
        const tt = Math.min(T - 1, Math.max(0, t + d));
        tmp[len++] = spec[tt][m];
      }
      const h = median(tmp, len);
      len = 0;
      for (let d = -freqRadius; d <= freqRadius; d++) {
        const mm = m + d;
        tmp[len++] = mm >= 0 && mm < NBINS ? row[mm] : 0;
      }
      const p = median(tmp, len);
      const h2 = h * h, p2 = p * p;
      o[m] = h2 + p2 > 0 ? (v * h2) / (h2 + p2) : 0;
    }
    out[t] = o;
  }
  return out;
}

// Pitch-range weights (index = semitone bin, 0 = C1).
function ramp(midi, a, b, c, d) {
  if (midi <= a || midi >= d) return 0;
  if (midi < b) return 0.5 - 0.5 * Math.cos((Math.PI * (midi - a)) / (b - a));
  if (midi <= c) return 1;
  return 0.5 + 0.5 * Math.cos((Math.PI * (midi - c)) / (d - c));
}
export const TREBLE_W = Float32Array.from({ length: NBINS }, (_, i) => ramp(i + MIDI_LO, 40, 52, 84, 100));
export const BASS_W = Float32Array.from({ length: NBINS }, (_, i) => ramp(i + MIDI_LO, 26, 30, 47, 56));

/**
 * Log-compresses one semitone frame (relative to its own maximum) and folds it
 * into 12-bin treble and bass chroma. Index 0 = C.
 */
export function frameChroma(row, compression = 100) {
  let max = 0;
  for (let m = 0; m < NBINS; m++) if (row[m] > max) max = row[m];
  const treble = new Float32Array(12), bass = new Float32Array(12);
  if (max <= 0) return { treble, bass };
  const g = compression / max;
  for (let m = 0; m < NBINS; m++) {
    if (row[m] <= 0) continue;
    const v = Math.log1p(g * row[m]);
    const pc = m % 12; // MIDI_LO is a C
    treble[pc] += TREBLE_W[m] * v;
    bass[pc] += BASS_W[m] * v;
  }
  return { treble, bass };
}

export function chromagram(spec) {
  const treble = new Array(spec.length), bass = new Array(spec.length);
  for (let t = 0; t < spec.length; t++) {
    const c = frameChroma(spec[t]);
    treble[t] = c.treble;
    bass[t] = c.bass;
  }
  return { treble, bass };
}
