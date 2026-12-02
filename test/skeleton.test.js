// Skeleton chords: rules on hand-made bars, then a synthetic song with
// passing chords analysed end to end.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { skeletonize, simplify, roman, repeatedProgression } from '../src/dsp/skeleton.js';
import { buildBars, barChords, suggestBeatStep, suggestOffset } from '../src/dsp/bars.js';
import { chordName, parseChord } from '../src/dsp/names.js';
import { renderProgression } from '../src/demo/synth.js';
import { analyze } from '../src/dsp/analyze.js';

const C_MAJOR = { tonic: 0, mode: 'major' };
const grid = Array.from({ length: 21 }, (_, i) => i * 0.5); // 20 beats of 0.5 s = 5 bars
const seg = (start, end, name) => ({ start, end, ...parseChord(name) });
const show = (segs, key = C_MAJOR) => segs.map((s) => `${chordName(s.root, s.quality, key)}@${s.start}`).join(' ');

test('triads and diminished stand-ins', () => {
  assert.deepEqual(simplify({ root: 9, quality: 'm7' }), { root: 9, quality: 'min' });
  assert.deepEqual(simplify({ root: 2, quality: 'sus4' }), { root: 2, quality: 'maj' });
  assert.deepEqual(simplify({ root: 11, quality: 'dim' }), { root: 7, quality: 'maj' }); // Bdim → G
  const F = { tonic: 5, mode: 'major' };
  assert.deepEqual(simplify({ root: 2, quality: 'sus4' }, F), { root: 2, quality: 'min' }); // Dsus4 in F → Dm
  assert.deepEqual(simplify({ root: 2, quality: 'sus4' }, { tonic: 2, mode: 'major' }), { root: 2, quality: 'maj' });
});

test('passing chords go, half-bar changes stay, dim becomes its dominant', () => {
  const segs = [
    seg(0, 1.5, 'C'), seg(1.5, 2, 'G7'), // one-beat G7 leading to Am: passing
    seg(2, 4, 'Am'),
    seg(4, 5, 'F'), seg(5, 6, 'G'), // half a bar each: both stay
    seg(6, 7, 'C'), seg(7, 8, 'Bdim'), // Bdim → G
    seg(8, 10, 'Am7'),
  ];
  const sk = skeletonize(buildBars(grid, segs), C_MAJOR);
  assert.equal(show(sk), 'C@0 Am@2 F@4 G@5 C@6 G@7 Am@8');
});

test('major and minor on the same root in one bar become the one in the key', () => {
  const F = { tonic: 5, mode: 'major' };
  const segs = [seg(0, 1, 'D'), seg(1, 2, 'Dm'), seg(2, 10, 'Gm')];
  assert.equal(show(skeletonize(buildBars(grid, segs), F), F), 'Dm@0 Gm@2');
});

test('a short dominant right before the tonic is kept (cadence)', () => {
  const segs = [seg(0, 1.5, 'F'), seg(1.5, 2, 'G'), seg(2, 4, 'C'), seg(4, 10, 'Am')];
  assert.equal(show(skeletonize(buildBars(grid, segs), C_MAJOR)), 'F@0 G@1.5 C@2 Am@4');
});

test('a bar of short chords keeps the strongest one', () => {
  // Four one-beat chords: none reaches 30%; the downbeat chord in the key wins.
  const segs = [seg(0, 0.5, 'C'), seg(0.5, 1, 'Db'), seg(1, 1.5, 'Eb'), seg(1.5, 2, 'E'), seg(2, 10, 'F')];
  assert.equal(show(skeletonize(buildBars(grid, segs), C_MAJOR)), 'C@0 F@2');
});

test('bars twice too long still keep their main chords', () => {
  // 8-beat bars: C(3) Dm(1) G(4) | Am(3) E(1) F(4) → C G | Am F
  const g8 = Array.from({ length: 17 }, (_, i) => i * 0.5);
  const segs = [seg(0, 1.5, 'C'), seg(1.5, 2, 'Dm'), seg(2, 4, 'G'), seg(4, 5.5, 'Am'), seg(5.5, 6, 'E'), seg(6, 8, 'F')];
  assert.equal(show(skeletonize(buildBars(g8, segs, { beatStep: 2 }), C_MAJOR)), 'C@0 G@2 Am@4 F@6');
});

test('the same chord across bars becomes one', () => {
  const segs = [seg(0, 4, 'Cmaj7'), seg(4, 10, 'G')];
  const sk = skeletonize(buildBars(grid, segs), C_MAJOR);
  assert.equal(sk.length, 2);
  assert.deepEqual([sk[0].start, sk[0].end, sk[1].start], [0, 4, 4]);
});

test('roman numerals', () => {
  const F = { tonic: 5, mode: 'major' }, Am = { tonic: 9, mode: 'minor' };
  assert.equal(roman(7, 'maj', C_MAJOR), 'V');
  assert.equal(roman(9, 'min', C_MAJOR), 'vi');
  assert.equal(roman(10, 'maj', F), 'IV');
  assert.equal(roman(10, 'maj', C_MAJOR), '♭VII');
  assert.equal(roman(0, 'maj', Am), 'III');
  assert.equal(roman(4, 'maj', Am), 'V');
  assert.equal(roman(11, 'dim', C_MAJOR), 'vii°');
});

test('the most repeated progression', () => {
  const c = (n) => [parseChord(n)];
  const bars = ['C', 'G', 'Am', 'F', 'C', 'G', 'Am', 'F', 'C', 'G', 'Am', 'F', 'Dm', 'G'].map(c);
  const p = repeatedProgression(bars);
  assert.deepEqual(p.chords.map((x) => chordName(x.root, x.quality, C_MAJOR)), ['C', 'G', 'Am', 'F']);
  assert.equal(p.bars, 4);
  assert.equal(p.times, 3);
});

test('a song with passing chords reduces to its skeleton', () => {
  // C (Dm) | G | Am (E) | F — the bracketed chords last one beat.
  const progression = [
    { chord: 'C', beats: 3 }, { chord: 'Dm', beats: 1 }, { chord: 'G', beats: 4 },
    { chord: 'Am', beats: 3 }, { chord: 'E', beats: 1 }, { chord: 'F', beats: 4 },
  ];
  const { pcm, sr } = renderProgression({ progression, repeats: 3, bpm: 100, seed: 23 });
  const { features, segments, key } = analyze(pcm, sr);
  const names = segments.filter((s) => s.root >= 0).map((s) => chordName(s.root, s.quality, key));
  assert.ok(names.includes('Dm') && names.includes('E'), `passing chords are heard: ${names.join(' ')}`);
  const step = suggestBeatStep(features.bpm, segments, features.grid);
  const bars = buildBars(features.grid, segments, { beatStep: step, offset: suggestOffset(features.grid, segments, step) });
  const sk = skeletonize(bars, key);
  const skBars = buildBars(features.grid, sk, { beatStep: step, offset: suggestOffset(features.grid, segments, step) });
  const perBar = skBars.map((b) => barChords(b).map((c) => c.seg).filter((s) => s.root >= 0));
  const p = repeatedProgression(perBar);
  assert.deepEqual(p.chords.map((x) => chordName(x.root, x.quality, key)), ['C', 'G', 'Am', 'F'], show(sk, key));
  const skNames = new Set(sk.filter((s) => s.root >= 0).map((s) => chordName(s.root, s.quality, key)));
  assert.deepEqual([...skNames].sort(), ['Am', 'C', 'F', 'G']);
});
