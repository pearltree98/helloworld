// Frame-wise comparison of decoded segments against ground truth.

const MAJMIN = { maj: 'maj', '7': 'maj', maj7: 'maj', aug: 'maj', min: 'min', m7: 'min', dim: 'min', sus4: 'maj', N: 'N' };

function labelAt(segs, t) {
  for (const s of segs) if (t >= s.start && t < s.end) return s;
  return null;
}

/**
 * Share of time (sampled every `step` s) where the predicted chord equals the truth.
 * mode 'majmin' folds qualities to maj/min; 'exact' compares qualities as-is.
 * Time within `tolerance` s of a true chord change is ignored.
 */
export function accuracy(pred, truth, { step = 0.05, mode = 'majmin', tolerance = 0.15, skipN = true } = {}) {
  let ok = 0, n = 0;
  const end = truth[truth.length - 1].end;
  const changes = truth.map((s) => s.start);
  for (let t = step / 2; t < end; t += step) {
    const tr = labelAt(truth, t);
    if (!tr || (skipN && tr.root < 0)) continue;
    if (changes.some((c) => Math.abs(c - t) < tolerance)) continue;
    const p = labelAt(pred, t);
    n++;
    if (!p) continue;
    const q = (x) => (mode === 'majmin' ? MAJMIN[x] : x);
    if (p.root === tr.root && q(p.quality) === q(tr.quality)) ok++;
  }
  return n ? ok / n : 0;
}
