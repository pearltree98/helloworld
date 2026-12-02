// Bar layout for the chord chart (4/4 assumed).

/** Segment covering time t. */
export function segmentAt(segments, t) {
  let lo = 0, hi = segments.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const s = segments[mid];
    if (t < s.start) hi = mid - 1;
    else if (t >= s.end) lo = mid + 1;
    else return s;
  }
  return null;
}

/**
 * Tempo trackers often lock onto the eighth-note pulse of slow songs. When the
 * tracked tempo is fast and chords last 8+ tracked beats, count every other
 * beat instead. Returns 1 or 2.
 */
export function suggestBeatStep(bpm, segments, cells) {
  if (bpm < 120) return 1;
  const lens = [];
  for (const s of segments) {
    if (s.root < 0) continue;
    let n = 0;
    for (let i = 0; i < cells.length - 1; i++) if (cells[i] >= s.start - 1e-6 && cells[i] < s.end - 1e-6) n++;
    if (n) lens.push(n);
  }
  if (lens.length < 3) return 1;
  lens.sort((a, b) => a - b);
  return lens[lens.length >> 1] >= 8 ? 2 : 1;
}

/**
 * Beat times from the analysis grid. beatStep 2 counts every other cell
 * (tracker ran at double time), 0.5 splits every cell (tracker ran at half time).
 */
export function beatTimesFor(cells, beatStep = 1) {
  const out = [];
  if (beatStep === 0.5) {
    for (let i = 0; i < cells.length - 1; i++) out.push(cells[i], (cells[i] + cells[i + 1]) / 2);
  } else {
    for (let i = 0; i < cells.length - 1; i += beatStep) out.push(cells[i]);
  }
  return out;
}

/**
 * Where bar 1 most likely starts: chords tend to change on downbeats, so pick
 * the offset (0..3) at which the most chord changes land on a bar line.
 */
export function suggestOffset(cells, segments, beatStep = 1, beatsPerBar = 4) {
  const beats = beatTimesFor(cells, beatStep);
  if (beats.length < 2) return 0;
  const votes = new Array(beatsPerBar).fill(0);
  let j = 0;
  for (const s of segments) {
    if (s.root < 0) continue;
    while (j < beats.length - 1 && Math.abs(beats[j + 1] - s.start) <= Math.abs(beats[j] - s.start)) j++;
    const period = (beats[Math.min(j + 1, beats.length - 1)] - beats[Math.max(j - 1, 0)]) / 2 || 0.5;
    if (Math.abs(beats[j] - s.start) <= 0.3 * period) votes[j % beatsPerBar] += 1;
  }
  let best = 0;
  for (let o = 1; o < beatsPerBar; o++) if (votes[o] > votes[best]) best = o;
  return best;
}

/**
 * Bars of 4 beats, starting at beat `offset` (earlier beats form a pickup bar).
 * @returns {Array<{start:number, end:number, beats:Array<object|null>}>} each beat holds the segment sounding at it
 */
export function buildBars(cells, segments, { beatStep = 1, offset = 0, beatsPerBar = 4 } = {}) {
  const beatTimes = beatTimesFor(cells, beatStep);
  const end = cells[cells.length - 1];
  const o = ((offset % beatsPerBar) + beatsPerBar) % beatsPerBar;
  const bars = [];
  const mk = (from, to) => {
    const beats = [];
    for (let i = from; i < to; i++) beats.push(segmentAt(segments, beatTimes[i] + 1e-3));
    const start = beatTimes[from], stop = to < beatTimes.length ? beatTimes[to] : end;
    return { start, end: stop, beats, times: beatTimes.slice(from, to), chords: chordsIn(segments, start, stop, to - from) };
  };
  if (o > 0) bars.push(mk(0, Math.min(o, beatTimes.length)));
  for (let i = o; i < beatTimes.length; i += beatsPerBar) bars.push(mk(i, Math.min(i + beatsPerBar, beatTimes.length)));
  // Drop silent bars at the very start and end.
  const silent = (b) => b.chords.every((c) => c.seg.root < 0);
  while (bars.length && silent(bars[0])) bars.shift();
  while (bars.length && silent(bars[bars.length - 1])) bars.pop();
  return bars;
}

/**
 * Every chord sounding in [start, end), as {seg, from, to}. Slivers shorter than
 * 0.3 beat (a chord change a hair off the bar line) are dropped and the
 * neighbours stretched, so the bar reads cleanly.
 */
function chordsIn(segments, start, end, nBeats) {
  const minLen = (0.3 * (end - start)) / Math.max(1, nBeats);
  let parts = segments
    .filter((s) => s.end > start + 1e-3 && s.start < end - 1e-3)
    .map((s) => ({ seg: s, from: Math.max(s.start, start), to: Math.min(s.end, end) }));
  if (parts.length > 1) parts = parts.filter((p) => p.to - p.from >= minLen);
  // Dropping a sliver can leave the same chord twice in a row: show it once.
  parts = parts.filter((p, i) => i === 0 || p.seg.root !== parts[i - 1].seg.root || p.seg.quality !== parts[i - 1].seg.quality);
  if (!parts.length) return [];
  parts[0].from = start;
  parts[parts.length - 1].to = end;
  for (let i = 1; i < parts.length; i++) parts[i - 1].to = parts[i].from;
  return parts;
}

/**
 * The chords of a bar for display: [{seg, beat, span, time}], where beat and
 * span are in beats (fractional when a chord changes between beats).
 */
export function barChords(bar) {
  const n = bar.beats.length || 1;
  const len = bar.end - bar.start || 1;
  return (bar.chords || []).map((c) => ({
    seg: c.seg,
    beat: ((c.from - bar.start) / len) * n,
    span: ((c.to - c.from) / len) * n,
    time: Math.max(c.from, Math.min(c.seg.start, c.to)), // where an edit takes effect
  }));
}

/** Whether a bar opens with the chord the previous bar ended on. */
export function continues(bar, prevBar) {
  const first = bar.chords?.[0], last = prevBar?.chords?.[prevBar.chords.length - 1];
  return !!(first && last && first.seg === last.seg);
}
