// The live detector, fed the same way the browser's AnalyserNode feeds it:
// one long-window spectrum every 100 ms.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderProgression } from '../src/demo/synth.js';
import { RealFFT, hann } from '../src/dsp/fft.js';
import { LiveChordDetector } from '../src/live/live.js';
import { segmentAt } from '../src/dsp/bars.js';

function runLive(pcm, sr, { fftSize = 16384, every = 0.1, vocab = 'basic' } = {}) {
  const fft = new RealFFT(fftSize);
  const win = hann(fftSize);
  const det = new LiveChordDetector({ sampleRate: sr, fftSize, vocab });
  const buf = new Float32Array(fftSize), mag = new Float32Array(fftSize / 2 + 1);
  const out = [];
  for (let end = fftSize; end <= pcm.length; end += Math.round(every * sr)) {
    let e = 0;
    for (let i = 0; i < fftSize; i++) {
      const v = pcm[end - fftSize + i];
      buf[i] = v * win[i];
      e += v * v;
    }
    fft.magnitudes(buf, mag);
    out.push({ t: end / sr, ...det.push(mag, Math.sqrt(e / fftSize)) });
  }
  return out;
}

test('live detector follows a progression with a short lag', () => {
  const sr = 44100;
  const { pcm, truth } = renderProgression({ progression: ['C', 'G', 'Am', 'F'], sr, seed: 21 });
  const frames = runLive(pcm, sr);
  let ok = 0, n = 0;
  for (const f of frames) {
    // Judge the chord that was sounding 0.5 s earlier, away from changes.
    const tr = segmentAt(truth, f.t - 0.5);
    if (!tr || tr.root < 0 || f.t - 0.5 - tr.start < 0.3 || tr.end - (f.t - 0.5) < 0.1) continue;
    n++;
    if (f.root === tr.root && f.quality === tr.quality) ok++;
  }
  assert.ok(n > 50);
  assert.ok(ok / n >= 0.85, `live accuracy ${(ok / n).toFixed(3)}`);
});

test('silence reads as no chord', () => {
  const sr = 44100;
  const pcm = new Float32Array(sr * 2);
  for (let i = 0; i < pcm.length; i++) pcm[i] = (Math.random() * 2 - 1) * 0.0005;
  const frames = runLive(pcm, sr);
  assert.ok(frames.every((f) => f.root === -1));
});
