// The single-file build must be self-contained: no module imports, no files
// to fetch, no network. (tools/check-offline.cjs runs it in a real browser.)

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { relative } from 'node:path';
import { buildSingle, bundle, modules, varName } from '../tools/build-single.mjs';

test('single-file build has no external references', () => {
  const html = buildSingle();
  assert.ok(html.includes('id="worker-src"'));
  assert.ok(!/<script[^>]+\bsrc=/i.test(html), 'no <script src>');
  assert.ok(!/<link[^>]+href=/i.test(html), 'no <link href>');
  assert.ok(!/^\s*(import|export)\s/m.test(html), 'no leftover import/export');
  // The only address in the code is YouTube's player API, loaded only when someone
  // opens a YouTube link (the link box is hidden in this offline copy).
  const code = html.replace(/<!--[\s\S]*?-->/g, '').replace("'https://www.youtube.com/iframe_api'", '').replace('`https://${s}`', '');
  assert.ok(!/https?:\/\/(?!www\.w3\.org)/.test(code), 'no other http(s) URLs');
});

test('bundled engine runs and matches the module version', async () => {
  const code = bundle('src/dsp/analyze.js');
  const run = new Function(`${code}\nreturn __m_src_dsp_analyze_js;`);
  const { analyze } = run();
  const { renderProgression } = await import('../src/demo/synth.js');
  const mod = await import('../src/dsp/analyze.js');
  const { pcm, sr } = renderProgression({ progression: ['C', 'G', 'Am', 'F'], repeats: 1, seed: 4 });
  const a = analyze(pcm, sr), b = mod.analyze(pcm, sr);
  assert.deepEqual(a.segments, b.segments);
  assert.deepEqual(a.key, b.key);
});

test('committed dist file is up to date', () => {
  const dist = readFileSync(new URL('../dist/chord-finder.html', import.meta.url), 'utf8');
  assert.equal(dist, buildSingle(), 'run `npm run build` and commit dist/');
});

test('every bundled module exports exactly what the ES module exports', async () => {
  const root = new URL('..', import.meta.url).pathname;
  // All modules the app uses, except app.js itself (it starts the page on load).
  const files = modules('src/ui/app.js').filter((f) => !f.endsWith('/ui/app.js'));
  assert.ok(files.length >= 12);
  for (const file of files) {
    const rel = relative(root, file);
    const bundled = new Function(`${bundle(rel)}\nreturn ${varName(file)};`)();
    const real = await import(file);
    assert.deepEqual(Object.keys(bundled).sort(), Object.keys(real).sort(), rel);
  }
});
