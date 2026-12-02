// The hosted site: the service worker must list every file the app loads, and
// the manifest's icons must exist.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const list = (dir) => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? list(join(dir, n)) : [join(dir, n)]));

test('service worker precaches every app module', () => {
  const sw = readFileSync(join(ROOT, 'sw.js'), 'utf8');
  const core = JSON.parse(sw.match(/const CORE = (\[[\s\S]*?\]);/)[1].replace(/'/g, '"').replace(/,\s*\]/, ']'));
  const modules = list(join(ROOT, 'src')).map((f) => relative(ROOT, f)).sort();
  assert.deepEqual(core.filter((f) => f.startsWith('src/')).sort(), modules);
  for (const f of core.filter((f) => f !== './')) assert.ok(existsSync(join(ROOT, f)), f);
});

test('manifest icons exist and the page links the manifest', () => {
  const m = JSON.parse(readFileSync(join(ROOT, 'manifest.webmanifest'), 'utf8'));
  assert.ok(m.icons.some((i) => i.sizes === '512x512' && i.purpose === 'maskable'));
  for (const i of m.icons) assert.ok(existsSync(join(ROOT, i.src)), i.src);
  assert.match(readFileSync(join(ROOT, 'index.html'), 'utf8'), /<link rel="manifest" href="manifest.webmanifest">/);
});

test('vercel.json headers match what direct uploads use', async () => {
  const cfg = JSON.parse(readFileSync(join(ROOT, 'vercel.json'), 'utf8'));
  const { VERCEL_HEADERS } = await import('../tools/build-site.mjs');
  assert.deepEqual(cfg.headers, VERCEL_HEADERS.headers);
  assert.equal(cfg.outputDirectory, 'site');
});
