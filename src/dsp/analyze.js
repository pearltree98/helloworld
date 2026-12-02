// Full-track analysis: PCM → beat-synchronous chroma → chords and key.
// No DOM here: the same code runs in a Web Worker and under `node --test`.

import { extractPeaks, estimateTuning, semitoneSpectrogram } from './spectrum.js';
import { harmonicMask, chromagram } from './chroma.js';
import { onsetEnvelope, estimateTempo, trackBeats, beatGrid } from './beats.js';
import { chordStates, scoreCell, viterbi, absorbShortRuns, toSegments, DEFAULTS } from './chords.js';
import { estimateKey } from './key.js';

/**
 * Feature extraction (the slow part). The result is plain data, so it can be
 * posted from a worker and decoded again with another vocabulary.
 * @param {Float32Array} pcm mono samples
 * @param {number} sr        sample rate (22050 recommended)
 */
export function extractFeatures(pcm, sr, { onProgress = () => {} } = {}) {
  const duration = pcm.length / sr;
  const peaks = extractPeaks(pcm, sr, { hop: 1024, onProgress: (p) => onProgress(0.6 * p) });
  const tuning = estimateTuning(peaks.frames);
  const spec = harmonicMask(semitoneSpectrogram(peaks.frames, tuning));
  const { treble, bass } = chromagram(spec);
  onProgress(0.65);
  const { env, fps } = onsetEnvelope(pcm, sr, { onProgress: (p) => onProgress(0.65 + 0.3 * p) });
  const { bpm, period } = estimateTempo(env, fps);
  const beats = trackBeats(env, fps, period);
  // Beat grid for bars; chords are decoded on half beats so a change between
  // beats (or a tracker locked at half tempo) still lands in its own cell.
  const grid = beatGrid(beats, duration, period / fps);
  const cells = [];
  for (let i = 0; i < grid.length - 1; i++) cells.push(grid[i], (grid[i] + grid[i + 1]) / 2);
  cells.push(duration);

  // Average frames into cells. Frame i is centred at peaks.times[i].
  const nCells = cells.length - 1;
  const cTreble = [], cBass = [], cRms = new Float32Array(nCells);
  let f = 0;
  for (let c = 0; c < nCells; c++) {
    const tr = new Float32Array(12), ba = new Float32Array(12);
    let cnt = 0, e = 0;
    while (f < peaks.times.length && peaks.times[f] < cells[c]) f++;
    let g = f;
    for (; g < peaks.times.length && peaks.times[g] < cells[c + 1]; g++, cnt++) {
      for (let i = 0; i < 12; i++) { tr[i] += treble[g][i]; ba[i] += bass[g][i]; }
      e += peaks.rms[g] * peaks.rms[g];
    }
    if (!cnt) {
      // Cell shorter than one hop: use the nearest frame.
      const n = Math.min(peaks.times.length - 1, Math.round(((cells[c] + cells[c + 1]) / 2) * sr / peaks.hop));
      tr.set(treble[n]); ba.set(bass[n]); e = peaks.rms[n] ** 2; cnt = 1;
    }
    for (let i = 0; i < 12; i++) { tr[i] /= cnt; ba[i] /= cnt; }
    cTreble.push(tr); cBass.push(ba);
    cRms[c] = Math.sqrt(e / cnt);
  }
  // Loudness relative to the 90th percentile cell.
  const sorted = Array.from(cRms).sort((a, b) => a - b);
  const loud = sorted[Math.floor(0.9 * (sorted.length - 1))] || 1;
  const level = Array.from(cRms, (v) => v / loud);
  onProgress(1);
  return {
    duration,
    tuningCents: Math.round(tuning * 100),
    bpm: Math.round(bpm),
    beats,
    grid,
    cells,
    treble: cTreble.map((a) => Array.from(a)),
    bass: cBass.map((a) => Array.from(a)),
    level,
  };
}

/** Chords and key from features. Cheap: runs again when the vocabulary changes. */
export function decode(features, { vocab = 'basic', params = DEFAULTS } = {}) {
  const states = chordStates(vocab, params);
  const scores = features.treble.map((t, i) => scoreCell(t, features.bass[i], features.level[i], states, params));
  const path = absorbShortRuns(viterbi(scores, params), scores);
  const segments = toSegments(path, features.cells, states);
  // Pitch-class profile of the track (loud cells count more), treble plus bass.
  const profile = new Float32Array(12);
  features.treble.forEach((t, i) => {
    const w = Math.min(1, features.level[i]) * (features.cells[i + 1] - features.cells[i]);
    let tm = 0, bm = 0;
    for (let k = 0; k < 12; k++) { tm = Math.max(tm, t[k]); bm = Math.max(bm, features.bass[i][k]); }
    for (let k = 0; k < 12; k++) profile[k] += w * ((tm ? t[k] / tm : 0) + 0.5 * (bm ? features.bass[i][k] / bm : 0));
  });
  const key = estimateKey(profile, segments);
  return { segments, key };
}

export function analyze(pcm, sr, opts = {}) {
  const features = extractFeatures(pcm, sr, opts);
  return { features, ...decode(features, opts) };
}
