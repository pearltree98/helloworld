// Ad-hoc: render a synthetic progression and print what the analyser hears.
import { renderProgression } from '../src/demo/synth.js';
import { analyze } from '../src/dsp/analyze.js';
import { chordName, keyName } from '../src/dsp/names.js';
import { accuracy } from '../test/helpers.js';

const args = JSON.parse(process.argv[2] || '{}');
const vocab = args.vocab || 'basic';
const { pcm, sr, truth } = renderProgression(args);
const t0 = performance.now();
const res = analyze(pcm, sr, { vocab });
const ms = performance.now() - t0;
console.log(`dur ${(pcm.length / sr).toFixed(1)}s  analysed in ${ms.toFixed(0)}ms  bpm ${res.features.bpm}  tuning ${res.features.tuningCents}c  key ${keyName(res.key)}  beats ${res.features.beats.length}`);
console.log('pred:', res.segments.map((s) => `${chordName(s.root, s.quality, res.key)}@${s.start.toFixed(2)}`).join(' '));
console.log('true:', truth.map((s) => `${chordName(s.root, s.quality, res.key)}@${s.start.toFixed(2)}`).join(' '));
console.log('acc majmin', accuracy(res.segments, truth).toFixed(3), ' exact', accuracy(res.segments, truth, { mode: 'exact' }).toFixed(3));
