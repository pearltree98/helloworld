#!/usr/bin/env node
// Analyse audio files from the command line (decoding needs ffmpeg).
//
//   node tools/eval.mjs song.mp3 [more files…] [--full]
//
// Prints key, tempo and a bar-by-bar chord chart. If `song.json` with a
// `truth` array sits next to the audio, accuracy against it is printed too.

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { analyze } from '../src/dsp/analyze.js';
import { chordName, keyName } from '../src/dsp/names.js';
import { buildBars, barChords, suggestBeatStep, suggestOffset } from '../src/dsp/bars.js';
import { accuracy } from '../test/helpers.js';

const SR = 22050;
const args = process.argv.slice(2);
const vocab = args.includes('--full') ? 'full' : 'basic';
const files = args.filter((a) => !a.startsWith('--'));
if (!files.length) {
  console.error('usage: node tools/eval.mjs <audio file>… [--full]');
  process.exit(2);
}

const summary = [];
for (const file of files) {
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-ac', '1', '-ar', String(SR), '-f', 'f32le', '-'], { maxBuffer: 1 << 30 });
  const pcm = new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4);
  const t0 = performance.now();
  const { features, segments, key } = analyze(pcm, SR, { vocab });
  const ms = performance.now() - t0;
  const step = suggestBeatStep(features.bpm, segments, features.grid);
  console.log(`\n${file}\n  ${(pcm.length / SR).toFixed(1)} s, analysed in ${(ms / 1000).toFixed(2)} s · key ${keyName(key)} · ${Math.round(features.bpm / step)} BPM · tuning ${features.tuningCents >= 0 ? '+' : ''}${features.tuningCents} cents`);
  const bars = buildBars(features.grid, segments, { beatStep: step, offset: suggestOffset(features.grid, segments, step) });
  const cells = bars.map((b) => barChords(b).map((c) => chordName(c.seg?.root ?? -1, c.seg?.quality ?? 'N', key)).join(' ').padEnd(10));
  for (let i = 0; i < cells.length; i += 4) console.log('  | ' + cells.slice(i, i + 4).join(' | ') + ' |');
  const truthFile = file.replace(/\.[^.]+$/, '.json');
  if (existsSync(truthFile)) {
    const gt = JSON.parse(readFileSync(truthFile, 'utf8'));
    const acc = accuracy(segments, gt.truth, { mode: vocab === 'full' ? 'exact' : 'majmin' });
    const keyOk = gt.key ? keyName(gt.key) === keyName(key) : null;
    console.log(`  accuracy ${(acc * 100).toFixed(1)}%${keyOk === null ? '' : ` · key ${keyOk ? 'correct' : `WRONG (expected ${keyName(gt.key)})`}`}`);
    summary.push(acc);
  }
}
if (summary.length > 1) console.log(`\nmean accuracy ${((summary.reduce((a, b) => a + b) / summary.length) * 100).toFixed(1)}% over ${summary.length} files`);
