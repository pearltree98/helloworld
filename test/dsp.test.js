import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RealFFT } from '../src/dsp/fft.js';
import { pickPeaks, hzToMidi } from '../src/dsp/spectrum.js';
import { chordName, keyName, parseChord, transposeKey, transposeRoot } from '../src/dsp/names.js';
import { buildBars, barChords, suggestBeatStep } from '../src/dsp/bars.js';

test('FFT matches a direct DFT', () => {
  const n = 64;
  const x = Float32Array.from({ length: n }, (_, i) => Math.sin(i * 0.3) + 0.5 * Math.cos(i * 1.7) + (i % 5) * 0.1);
  const out = new Float32Array(n / 2 + 1);
  new RealFFT(n).magnitudes(x, out);
  for (let k = 0; k <= n / 2; k++) {
    let re = 0, im = 0;
    for (let i = 0; i < n; i++) { re += x[i] * Math.cos((2 * Math.PI * k * i) / n); im -= x[i] * Math.sin((2 * Math.PI * k * i) / n); }
    assert.ok(Math.abs(out[k] - Math.hypot(re, im)) < 1e-3, `bin ${k}`);
  }
});

test('peak picking finds a sine to within a few cents', () => {
  const n = 8192, sr = 22050, f = 261.63 * 2 ** (17 / 1200); // C4 + 17 cents
  const x = Float32Array.from({ length: n }, (_, i) => Math.sin((2 * Math.PI * f * i) / sr) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n)));
  const mag = new Float32Array(n / 2 + 1);
  new RealFFT(n).magnitudes(x, mag);
  const { p } = pickPeaks(mag, sr / n);
  assert.equal(p.length, 1);
  assert.ok(Math.abs(p[0] - (hzToMidi(261.63) + 0.17)) < 0.03, `got ${p[0]}`);
});

test('chord names follow the key', () => {
  assert.equal(chordName(10, 'maj', { tonic: 5, mode: 'major' }), 'Bb');
  assert.equal(chordName(10, 'maj', { tonic: 11, mode: 'major' }), 'A#');
  assert.equal(chordName(8, 'min', { tonic: 4, mode: 'major' }), 'G#m');
  assert.equal(chordName(1, 'maj', { tonic: 0, mode: 'major' }), 'C#');
  assert.equal(chordName(-1, 'N'), 'N.C.');
  assert.equal(keyName({ tonic: 1, mode: 'major' }), 'Db');
  assert.equal(keyName({ tonic: 3, mode: 'minor' }), 'Ebm');
});

test('parse and transpose round-trip', () => {
  for (const name of ['C', 'F#m', 'Bbmaj7', 'Ebm7', 'G7', 'Dsus4', 'Bdim', 'Caug']) {
    const c = parseChord(name);
    assert.equal(chordName(c.root, c.quality, { tonic: 0, mode: 'major' }), name);
  }
  assert.deepEqual(transposeKey({ tonic: 7, mode: 'major' }, 2), { tonic: 9, mode: 'major' });
  assert.equal(transposeRoot(11, 3), 2);
  assert.equal(transposeRoot(-1, 3), -1);
});

test('bars group beats and list chord changes', () => {
  const cells = Array.from({ length: 17 }, (_, i) => i * 0.5); // 16 beats of 0.5 s
  const C = { start: 0, end: 4, root: 0, quality: 'maj' };
  const G = { start: 4, end: 6, root: 7, quality: 'maj' };
  const F = { start: 6, end: 8, root: 5, quality: 'maj' };
  const bars = buildBars(cells, [C, G, F]);
  assert.equal(bars.length, 4);
  assert.deepEqual(barChords(bars[3]).map((x) => [x.seg.root, x.beat]), [[5, 0]]);
  assert.deepEqual(barChords(bars[2]).map((x) => [x.seg.root, x.beat]), [[7, 0]]);
  const shifted = buildBars(cells, [C, G, F], { offset: 1 });
  assert.equal(shifted[0].beats.length, 1); // pickup bar
  assert.equal(buildBars(cells, [C, G, F], { beatStep: 2 }).length, 2);
});

test('a chord that starts between counted beats still shows in its bar', () => {
  const cells = Array.from({ length: 17 }, (_, i) => i * 0.5); // 16 beats
  // Counting every other beat (beatStep 2), these chords start on odd beats.
  const segs = [
    { start: 0, end: 1.5, root: 0, quality: 'maj' },
    { start: 1.5, end: 2.5, root: 7, quality: 'maj' },
    { start: 2.5, end: 8, root: 9, quality: 'min' },
  ];
  const bars = buildBars(cells, segs, { beatStep: 2 });
  const first = barChords(bars[0]);
  assert.deepEqual(first.map((c) => c.seg.root), [0, 7, 9]);
  assert.equal(first[1].beat, 1.5);
  assert.equal(first[1].time, 1.5);
});

test('a chord change a hair off the bar line does not leave a sliver', () => {
  const cells = Array.from({ length: 9 }, (_, i) => i * 0.5);
  const segs = [{ start: 0, end: 2.03, root: 0, quality: 'maj' }, { start: 2.03, end: 4, root: 5, quality: 'maj' }];
  const bars = buildBars(cells, segs);
  assert.deepEqual(barChords(bars[1]).map((c) => c.seg.root), [5]);
  assert.equal(barChords(bars[1])[0].time, 2.03);
});

test('beat step halves double-time tracking only when chords are long', () => {
  const cells = Array.from({ length: 65 }, (_, i) => i * 0.4);
  const long = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => ({ start: i * 3.2, end: (i + 1) * 3.2, root: i % 4, quality: 'maj' }));
  assert.equal(suggestBeatStep(150, long, cells), 2);
  assert.equal(suggestBeatStep(100, long, cells), 1);
  const short = Array.from({ length: 16 }, (_, i) => ({ start: i * 1.6, end: (i + 1) * 1.6, root: i % 4, quality: 'maj' }));
  assert.equal(suggestBeatStep(150, short, cells), 1);
});

test('chord tones and easier stand-ins', async () => {
  const { chordTones, easyVersion } = await import('../src/dsp/names.js');
  const C = { tonic: 0, mode: 'major' }, F = { tonic: 5, mode: 'major' };
  assert.deepEqual(chordTones(9, 'm7', C), ['A', 'C', 'E', 'G']);
  assert.deepEqual(chordTones(10, 'maj7', F), ['Bb', 'D', 'F', 'A']);
  assert.deepEqual(easyVersion(9, 'm7', C), { easy: 'Am', how: 'Am에 G를 더하면 Am7' });
  assert.deepEqual(easyVersion(0, 'sus4', C), { easy: 'C', how: 'C의 E 대신 F를 치면 Csus4' });
  assert.deepEqual(easyVersion(7, '7', C), { easy: 'G', how: 'G에 F를 더하면 G7' });
  assert.equal(easyVersion(0, 'maj7', F).how, 'C에 B를 더하면 Cmaj7');
  assert.equal(easyVersion(0, '7', F).how, 'C에 Bb을 더하면 C7');
  assert.equal(easyVersion(2, 'sus4', F).how, 'D의 F# 대신 G를 치면 Dsus4');
  assert.deepEqual(chordTones(2, 'maj', F), ['D', 'F#', 'A']);
  assert.deepEqual(chordTones(0, 'aug', C), ['C', 'E', 'G#']);
  assert.deepEqual(chordTones(11, 'dim', C), ['B', 'D', 'F']);
  assert.deepEqual(chordTones(3, 'm7', { tonic: 6, mode: 'minor' }), ['D#', 'F#', 'A#', 'C#']);
  assert.equal(easyVersion(0, 'maj', C), null);
  assert.equal(easyVersion(11, 'dim', C).easy, null);
});
