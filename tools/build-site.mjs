#!/usr/bin/env node
// Assembles site/: exactly what the hosted web app serves, nothing else
// (no tests, tools or Android sources).
//
//   node tools/build-site.mjs [path/to/app.apk]
//
// Includes the single-file offline copy (dist/chord-finder.html) and, when
// built, the Android app as chord-finder.apk.

import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'site');
// A fresh local build wins; otherwise the committed copy (what a Vercel git build uses).
const APK = process.argv[2] || [join(ROOT, 'android/app/build/outputs/apk/release/app-release.apk'), join(ROOT, 'dist/chord-finder.apk')].find(existsSync);

export const SITE_FILES = ['index.html', 'manifest.webmanifest', 'sw.js', 'icons', 'src'];

export const VERCEL_HEADERS = {
  headers: [
    { source: '/sw.js', headers: [{ key: 'Cache-Control', value: 'no-cache' }] },
    {
      source: '/chord-finder.apk',
      headers: [
        { key: 'Content-Type', value: 'application/vnd.android.package-archive' },
        { key: 'Content-Disposition', value: 'attachment; filename="chord-finder.apk"' },
      ],
    },
    { source: '/chord-finder.html', headers: [{ key: 'Content-Disposition', value: 'attachment; filename="chord-finder.html"' }] },
  ],
};

function list(dir) {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? list(p) : [p];
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT);
  for (const f of SITE_FILES) cpSync(join(ROOT, f), join(OUT, f), { recursive: true });
  rmSync(join(OUT, 'icons/icon.svg'));
  cpSync(join(ROOT, 'dist/chord-finder.html'), join(OUT, 'chord-finder.html'));
  if (APK && existsSync(APK)) cpSync(APK, join(OUT, 'chord-finder.apk'));
  else console.warn('no APK found: the site will not offer the Android app');
  // Direct uploads need the headers next to the files; a Vercel git build reads the root vercel.json.
  if (!process.env.VERCEL) writeFileSync(join(OUT, 'vercel.json'), JSON.stringify(VERCEL_HEADERS, null, 2) + '\n');
  for (const f of list(OUT)) console.log(`${relative(OUT, f).padEnd(34)} ${(statSync(f).size / 1024).toFixed(1)} KB`);
}
