// Chord templates, per-cell scoring and HMM (Viterbi) smoothing.

export const QUALITIES = {
  maj: { intervals: [0, 4, 7], penalty: 0 },
  min: { intervals: [0, 3, 7], penalty: 0 },
  // Small penalties let a plain triad win a near-tie against a richer chord.
  '7': { intervals: [0, 4, 7, 10], penalty: 0.005 },
  maj7: { intervals: [0, 4, 7, 11], penalty: 0.005 },
  m7: { intervals: [0, 3, 7, 10], penalty: 0.005 },
  sus4: { intervals: [0, 5, 7], penalty: 0.01 },
  dim: { intervals: [0, 3, 6], penalty: 0.015 },
  aug: { intervals: [0, 4, 8], penalty: 0.015 },
};

export const VOCABS = {
  basic: ['maj', 'min'],
  full: ['maj', 'min', '7', 'maj7', 'm7', 'sus4', 'dim', 'aug'],
};

export const NO_CHORD = { root: -1, quality: 'N' };

// Default parameters, tuned on the synthetic tests (test/accuracy.test.js).
export const DEFAULTS = {
  harmonicDecay: 0.15, // weight of the 3rd harmonic (fifth above) in templates
  bassWeight: 0.25, // bonus when the bass chroma agrees with the chord root
  noChordScore: 0.15, // correlation a chord must beat to be preferred over N
  silenceRatio: 0.06, // cells quieter than this × the loud level are N
  sharpness: 14, // emission log-likelihood = sharpness × score
  stay: 0.93, // HMM self-transition probability per (half-beat) cell
};

function zscore(v) {
  const n = v.length;
  let m = 0;
  for (let i = 0; i < n; i++) m += v[i];
  m /= n;
  let s = 0;
  const o = new Float32Array(n);
  for (let i = 0; i < n; i++) { o[i] = v[i] - m; s += o[i] * o[i]; }
  s = Math.sqrt(s);
  if (s > 0) for (let i = 0; i < n; i++) o[i] /= s;
  return o;
}

/** Template for one chord: chord tones plus a little of each tone's fifth (3rd harmonic). */
export function template(root, intervals, harmonicDecay = DEFAULTS.harmonicDecay) {
  const t = new Float32Array(12);
  for (const iv of intervals) {
    t[(root + iv) % 12] += 1;
    t[(root + iv + 7) % 12] += harmonicDecay;
  }
  return zscore(t);
}

/** The chord states for a vocabulary: index 0 is N (no chord). */
export function chordStates(vocab = 'basic', params = DEFAULTS) {
  const states = [{ ...NO_CHORD, tpl: null, penalty: 0 }];
  for (const q of VOCABS[vocab] || VOCABS.basic) {
    const { intervals, penalty } = QUALITIES[q];
    for (let r = 0; r < 12; r++) states.push({ root: r, quality: q, tpl: template(r, intervals, params.harmonicDecay), penalty });
  }
  return states;
}

/**
 * Score of every chord state for one cell.
 * @param {Float32Array} treble 12-bin chroma
 * @param {Float32Array} bass   12-bin chroma
 * @param {number} level        cell loudness relative to the track's loud level (0..1+)
 */
export function scoreCell(treble, bass, level, states, params = DEFAULTS) {
  const z = zscore(treble);
  let bmax = 0;
  for (let i = 0; i < 12; i++) if (bass[i] > bmax) bmax = bass[i];
  const out = new Float32Array(states.length);
  const silent = level < params.silenceRatio;
  for (let s = 0; s < states.length; s++) {
    const st = states[s];
    if (!st.tpl) {
      out[s] = silent ? 2 : params.noChordScore;
      continue;
    }
    let r = 0;
    for (let i = 0; i < 12; i++) r += z[i] * st.tpl[i];
    const b = bmax > 0 ? bass[st.root] / bmax : 0;
    out[s] = r + params.bassWeight * b - st.penalty - (silent ? 2 : 0);
  }
  return out;
}

/** Viterbi decoding with a "stay or jump anywhere" transition model. */
export function viterbi(scores, params = DEFAULTS) {
  const T = scores.length;
  if (!T) return [];
  const S = scores[0].length;
  const k = params.sharpness;
  const stay = Math.log(params.stay);
  const jump = Math.log((1 - params.stay) / (S - 1));
  let prev = new Float64Array(S);
  for (let s = 0; s < S; s++) prev[s] = k * scores[0][s];
  const back = [];
  for (let t = 1; t < T; t++) {
    let bestPrev = 0;
    for (let s = 1; s < S; s++) if (prev[s] > prev[bestPrev]) bestPrev = s;
    const cur = new Float64Array(S);
    const bp = new Int16Array(S);
    for (let s = 0; s < S; s++) {
      const a = prev[s] + stay;
      const b = prev[bestPrev] + jump;
      if (a >= b) { cur[s] = a; bp[s] = s; } else { cur[s] = b; bp[s] = bestPrev; }
      cur[s] += k * scores[t][s];
    }
    back.push(bp);
    prev = cur;
  }
  let s = 0;
  for (let i = 1; i < S; i++) if (prev[i] > prev[s]) s = i;
  const path = new Int32Array(T);
  path[T - 1] = s;
  for (let t = T - 1; t > 0; t--) { s = back[t - 1][s]; path[t - 1] = s; }
  return path;
}

/**
 * A chord heard for less than `minCells` cells (default: one beat = two
 * half-beat cells) is almost always noise: give those cells to the neighbouring
 * chord that scores better on them.
 */
export function absorbShortRuns(path, scores, minCells = 2) {
  const p = Int32Array.from(path);
  for (;;) {
    let a = 0, found = -1;
    const runs = [];
    for (let i = 1; i <= p.length; i++) {
      if (i === p.length || p[i] !== p[a]) { runs.push([a, i]); a = i; }
    }
    if (runs.length < 2) return p;
    for (let r = 0; r < runs.length; r++) if (runs[r][1] - runs[r][0] < minCells) { found = r; break; }
    if (found < 0) return p;
    const [from, to] = runs[found];
    const prev = found > 0 ? p[runs[found - 1][0]] : -1;
    const next = found < runs.length - 1 ? p[runs[found + 1][0]] : -1;
    const total = (st) => { let t = 0; for (let k = from; k < to; k++) t += scores[k][st]; return t; };
    const pick = prev < 0 ? next : next < 0 ? prev : total(prev) >= total(next) ? prev : next;
    p.fill(pick, from, to);
  }
}

/** Collapses a per-cell state path into [{start, end, root, quality}] segments. */
export function toSegments(path, cellTimes, states) {
  const segs = [];
  for (let i = 0; i < path.length; i++) {
    const st = states[path[i]];
    const last = segs[segs.length - 1];
    if (last && last.root === st.root && last.quality === st.quality) last.end = cellTimes[i + 1];
    else segs.push({ start: cellTimes[i], end: cellTimes[i + 1], root: st.root, quality: st.quality });
  }
  return segs;
}
