// Skeleton chords: the chords a song cannot do without. Play only these and the
// song still flows; the passing chords between them can be left out.
//
// 1. Every chord is reduced to its triad (Am7 → Am, Caug → C); sus4, having
//    no third, takes the major or minor that belongs to the key (Dsus4 in F →
//    Dm, in D → D); a diminished chord becomes the dominant it stands in for
//    (Bdim → G: vii° is a V7 without its root). Major and minor on the same
//    root in one bar become the one in the key.
// 2. Each bar keeps the chords that sound for at least 30% of it (so a bar
//    split "F G" keeps both, and a 3-beat chord survives even in a bar the
//    person made twice as long); one-beat passing chords (25%) go. If nothing reaches
//    30%, the longest chord stays, with a bonus for the downbeat and for
//    chords that belong to the key.
// 3. A dominant (V) that leads into the tonic (I) at the end of a bar is kept
//    even when short, so cadences still land.
// 4. Neighbours that end up the same chord are merged.

const TRIAD = { maj: 'maj', '7': 'maj', maj7: 'maj', aug: 'maj', sus4: 'maj', min: 'min', m7: 'min' };
const MAJOR_KEY = new Set(['0maj', '2min', '4min', '5maj', '7maj', '9min']);
const MINOR_KEY = new Set(['0min', '3maj', '5min', '7min', '7maj', '8maj', '10maj']);

const mod12 = (x) => ((x % 12) + 12) % 12;

function inKey(c, key) {
  if (!key || c.root < 0) return false;
  const id = `${mod12(c.root - key.tonic)}${c.quality}`;
  return (key.mode === 'minor' ? MINOR_KEY : MAJOR_KEY).has(id);
}

/**
 * The triad a chord reduces to: {root, quality} with quality maj|min, or N.
 * sus4 has no third, so it takes whichever of major/minor belongs to the key
 * (Dsus4 in F → Dm, in D → D).
 */
export function simplify(seg, key) {
  if (!seg || seg.root < 0) return { root: -1, quality: 'N' };
  if (seg.quality === 'dim') return { root: mod12(seg.root - 4), quality: 'maj' };
  if (seg.quality === 'sus4') {
    const minor = { root: seg.root, quality: 'min' };
    return inKey(minor, key) && !inKey({ root: seg.root, quality: 'maj' }, key) ? minor : { root: seg.root, quality: 'maj' };
  }
  return { root: seg.root, quality: TRIAD[seg.quality] || 'maj' };
}

const isTonic = (c, key) => key && c.root === key.tonic && c.quality === (key.mode === 'minor' ? 'min' : 'maj');
const isDominant = (c, key) => key && c.root === mod12(key.tonic + 7) && c.quality === 'maj';

/**
 * @param {Array} bars  from buildBars() (each with start, end, times, chords)
 * @param {{tonic:number, mode:string}} key
 * @returns {Array<{start,end,root,quality}>} skeleton segments
 */
export function skeletonize(bars, key) {
  // Per bar: the simplified chords with their share of the bar.
  const perBar = bars.map((bar) => {
    const len = bar.end - bar.start || 1;
    const agg = new Map();
    for (const p of bar.chords || []) {
      const c = simplify(p.seg, key);
      const id = `${c.root}:${c.quality}`;
      const a = agg.get(id) || agg.set(id, { ...c, share: 0, first: p.from, onBeat1: false }).get(id);
      a.share += (p.to - p.from) / len;
      a.first = Math.min(a.first, p.from);
      if (p.from <= bar.start + 1e-3) a.onBeat1 = true;
    }
    // Same root as major and minor in one bar (D and Dm): one chord, the one in the key.
    const byRoot = new Map();
    for (const a of agg.values()) {
      const o = byRoot.get(a.root);
      if (!o) { byRoot.set(a.root, a); continue; }
      const win = inKey(a, key) !== inKey(o, key) ? (inKey(a, key) ? a : o) : a.share > o.share ? a : o;
      byRoot.set(a.root, { ...win, share: a.share + o.share, first: Math.min(a.first, o.first), onBeat1: a.onBeat1 || o.onBeat1 });
    }
    return { bar, len, cands: [...byRoot.values()].sort((x, y) => x.first - y.first) };
  });

  const kept = perBar.map(({ bar, cands }, i) => {
    const sound = cands.filter((c) => c.root >= 0);
    if (!sound.length) return [{ root: -1, quality: 'N', first: bar.start }];
    let keep = sound.filter((c) => c.share >= 0.3);
    if (!keep.length) {
      const score = (c) => c.share + (c.onBeat1 ? 0.15 : 0) + (inKey(c, key) ? 0.1 : 0);
      keep = [sound.reduce((a, b) => (score(b) > score(a) ? b : a))];
    }
    // Cadence: a short V at the end of the bar that leads into I.
    const next = perBar[i + 1]?.cands.filter((c) => c.root >= 0).sort((a, b) => b.share - a.share)[0];
    const last = sound[sound.length - 1];
    if (!keep.includes(last) && last.share >= 0.2 && isDominant(last, key) && next && isTonic(next, key)) keep.push(last);
    return keep.sort((a, b) => a.first - b.first);
  });

  // Lay the kept chords out: each starts at its first appearance snapped to a
  // beat (the first one at the bar line) and lasts until the next.
  const out = [];
  kept.forEach((chords, i) => {
    const { bar } = perBar[i];
    chords.forEach((c, j) => {
      let start = bar.start;
      if (j > 0) {
        const t = c.first;
        start = bar.times.reduce((best, x) => (Math.abs(x - t) < Math.abs(best - t) ? x : best), bar.times[0]);
        if (start <= out[out.length - 1].start) start = c.first;
      }
      const prev = out[out.length - 1];
      if (prev && prev.root === c.root && prev.quality === c.quality) return;
      if (prev) prev.end = start;
      out.push({ start, end: bar.end, root: c.root, quality: c.quality });
    });
    if (out.length) out[out.length - 1].end = bar.end;
  });
  return out;
}

// ---------- reading the skeleton ----------

const NUMERAL = ['I', '♭II', 'II', '♭III', 'III', 'IV', '♯IV', 'V', '♭VI', 'VI', '♭VII', 'VII'];
const NUMERAL_MINOR = ['I', '♭II', 'II', 'III', '♯III', 'IV', '♯IV', 'V', 'VI', '♯VI', 'VII', '♯VII'];

/** Roman numeral of a chord in a key: G in C → V, Am in C → vi, Bb in F → IV. */
export function roman(root, quality, key) {
  if (!key || root < 0) return '';
  const n = (key.mode === 'minor' ? NUMERAL_MINOR : NUMERAL)[mod12(root - key.tonic)];
  return quality === 'min' || quality === 'm7' || quality === 'dim' ? n.toLowerCase() + (quality === 'dim' ? '°' : '') : n;
}

/**
 * The progression a song repeats most: looks at the skeleton chord of each bar
 * and finds the run of 2–8 bars that covers the most bars when repeated.
 * @param {Array<Array<{root,quality}>>} barChords  skeleton chords per bar
 * @returns {{chords: Array<{root,quality}>, bars: number, times: number} | null}
 */
export function repeatedProgression(barChords) {
  const keyOf = (cs) => cs.map((c) => `${c.root}:${c.quality}`).join(' ');
  const seq = barChords.map(keyOf);
  let best = null;
  for (const n of [4, 8, 2, 3, 6]) {
    const counts = new Map();
    for (let i = 0; i + n <= seq.length; i++) {
      const gram = seq.slice(i, i + n);
      if (gram.some((g) => !g || g.includes('-1:'))) continue;
      const id = gram.join(' | ');
      const c = counts.get(id) || counts.set(id, { first: i, hits: [] }).get(id);
      if (!c.hits.length || i >= c.hits[c.hits.length - 1] + n) c.hits.push(i); // non-overlapping
    }
    for (const [id, c] of counts) {
      if (c.hits.length < 2) continue;
      const cover = c.hits.length * n;
      const distinct = new Set(id.split(' | ')).size;
      if (distinct < 2) continue;
      if (!best || cover > best.cover) best = { id, n, times: c.hits.length, cover, first: c.first };
    }
  }
  if (!best) return null;
  const chords = [];
  for (const cs of barChords.slice(best.first, best.first + best.n)) {
    for (const c of cs) {
      const last = chords[chords.length - 1];
      if (!last || last.root !== c.root || last.quality !== c.quality) chords.push({ root: c.root, quality: c.quality });
    }
  }
  return { chords, bars: best.n, times: best.times };
}
