// Key estimation: Krumhansl–Kessler profile correlation on the pitch-class
// distribution, refined by the chords actually heard: how much of the song is
// diatonic to the key, and how much time the tonic chord gets (first and last
// chords count extra).

const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

// Diatonic chords as [interval above tonic, 'maj'|'min'].
const DIATONIC = {
  major: [[0, 'maj'], [2, 'min'], [4, 'min'], [5, 'maj'], [7, 'maj'], [9, 'min']],
  // natural minor plus the major V of harmonic minor
  minor: [[0, 'min'], [3, 'maj'], [5, 'min'], [7, 'min'], [7, 'maj'], [8, 'maj'], [10, 'maj']],
};

const FAMILY = { maj: 'maj', '7': 'maj', maj7: 'maj', aug: 'maj', sus4: 'maj', min: 'min', m7: 'min', dim: 'min' };

function corr(a, b) {
  let ma = 0, mb = 0;
  for (let i = 0; i < 12; i++) { ma += a[i]; mb += b[i]; }
  ma /= 12; mb /= 12;
  let s = 0, sa = 0, sb = 0;
  for (let i = 0; i < 12; i++) {
    const x = a[i] - ma, y = b[i] - mb;
    s += x * y; sa += x * x; sb += y * y;
  }
  return sa && sb ? s / Math.sqrt(sa * sb) : 0;
}

/**
 * @param {ArrayLike<number>} profile  12-bin pitch-class weight of the whole track
 * @param {Array<{start,end,root,quality}>} segments  decoded chords (optional)
 * @returns {{tonic:number, mode:'major'|'minor', confidence:number}}
 */
export function estimateKey(profile, segments = []) {
  const chords = segments.filter((s) => s.root >= 0 && s.end > s.start);
  const total = chords.reduce((a, s) => a + s.end - s.start, 0);
  const first = chords[0], last = chords[chords.length - 1];
  const cands = [];
  for (const mode of ['major', 'minor']) {
    const base = mode === 'major' ? MAJOR : MINOR;
    const tonicFamily = mode === 'major' ? 'maj' : 'min';
    for (let t = 0; t < 12; t++) {
      const rotated = Array.from({ length: 12 }, (_, i) => base[(i - t + 12) % 12]);
      let score = corr(profile, rotated);
      if (total > 0) {
        let diatonic = 0, tonic = 0;
        for (const s of chords) {
          const d = s.end - s.start;
          const iv = (s.root - t + 12) % 12;
          const fam = FAMILY[s.quality];
          if (DIATONIC[mode].some(([i, f]) => i === iv && f === fam)) diatonic += d;
          if (iv === 0 && fam === tonicFamily) tonic += d;
        }
        score += 1.0 * (diatonic / total) + 0.4 * (tonic / total);
        const isTonic = (s) => s && s.root === t && FAMILY[s.quality] === tonicFamily;
        if (isTonic(first)) score += 0.05;
        if (isTonic(last)) score += 0.05;
      }
      cands.push({ tonic: t, mode, score });
    }
  }
  cands.sort((a, b) => b.score - a.score);
  return { tonic: cands[0].tonic, mode: cands[0].mode, confidence: Math.max(0, cands[0].score - cands[1].score) };
}
