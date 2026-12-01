// End-to-end accuracy on synthetic songs with known chords. The synthesiser
// adds a melody with non-chord tones, drums and noise, so these are not
// trivially clean signals — but real recordings are harder still.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderProgression } from '../src/demo/synth.js';
import { analyze } from '../src/dsp/analyze.js';
import { keyName } from '../src/dsp/names.js';
import { accuracy } from './helpers.js';

const cases = [
  { name: 'C G Am F, 100 BPM', opts: { progression: ['C', 'G', 'Am', 'F'], seed: 1 }, key: 'C' },
  { name: 'detuned +35 cents', opts: { progression: ['C', 'G', 'Am', 'F'], tuningCents: 35, seed: 2 }, key: 'C' },
  { name: 'E major, -45 cents, 128 BPM', opts: { progression: ['E', 'B', 'C#m', 'A'], tuningCents: -45, bpm: 128, seed: 3 }, key: 'E' },
  { name: 'F major ballad, 76 BPM', opts: { progression: ['F', 'Bb', 'Gm', 'C'], bpm: 76, seed: 4 }, key: 'F' },
  { name: 'D minor, noisy, 140 BPM', opts: { progression: ['Dm', 'Gm', 'A', 'Dm'], bpm: 140, noise: 0.03, seed: 6 }, key: 'Dm' },
  { name: 'two beats per chord', opts: { progression: ['C', 'Am', 'Dm', 'G'], beatsPerChord: 2, repeats: 3, bpm: 110, seed: 7 }, key: null },
  { name: 'no drums, no melody', opts: { progression: ['Eb', 'Cm', 'Ab', 'Bb'], drums: false, melody: false, seed: 10 }, key: 'Eb' },
];

for (const c of cases) {
  test(`major/minor: ${c.name}`, () => {
    const { pcm, sr, truth } = renderProgression(c.opts);
    const res = analyze(pcm, sr);
    const acc = accuracy(res.segments, truth);
    assert.ok(acc >= 0.9, `accuracy ${acc.toFixed(3)}`);
    if (c.key) assert.equal(keyName(res.key), c.key);
  });
}

test('tuning offset is measured', () => {
  const { pcm, sr } = renderProgression({ tuningCents: 30, seed: 2 });
  const res = analyze(pcm, sr);
  assert.ok(Math.abs(res.features.tuningCents - 30) <= 3, `got ${res.features.tuningCents}`);
});

test('tempo is found', () => {
  const { pcm, sr } = renderProgression({ bpm: 128, seed: 3 });
  assert.ok(Math.abs(analyze(pcm, sr).features.bpm - 128) <= 2);
});

const full = [
  { name: 'Cmaj7 Am7 Dm7 G7', opts: { progression: ['Cmaj7', 'Am7', 'Dm7', 'G7'], seed: 8 } },
  { name: 'sus4, dim, aug', opts: { progression: ['C', 'Csus4', 'C', 'G7', 'Bdim', 'Caug'], seed: 9 } },
  { name: 'Fmaj7 Em7 A7 Dm', opts: { progression: ['Fmaj7', 'Em7', 'A7', 'Dm'], bpm: 84, seed: 11 } },
];
for (const c of full) {
  test(`detailed vocabulary: ${c.name}`, () => {
    const { pcm, sr, truth } = renderProgression(c.opts);
    const acc = accuracy(analyze(pcm, sr, { vocab: 'full' }).segments, truth, { mode: 'exact' });
    assert.ok(acc >= 0.8, `exact accuracy ${acc.toFixed(3)}`);
  });
}

test('triad songs stay triads with the detailed vocabulary', () => {
  const { pcm, sr, truth } = renderProgression({ progression: ['G', 'D', 'Em', 'C'], bpm: 120, seed: 12 });
  const acc = accuracy(analyze(pcm, sr, { vocab: 'full' }).segments, truth, { mode: 'exact' });
  assert.ok(acc >= 0.9, `exact accuracy ${acc.toFixed(3)}`);
});
