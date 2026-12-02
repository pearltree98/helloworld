#!/usr/bin/env node
// Deploys site/ (see tools/build-site.mjs) to Vercel as a static site, through
// the REST API: upload each file, then create a production deployment.
//
//   VERCEL_TOKEN=… node tools/deploy-vercel.mjs [--team team_…] [--project chord-finder]
//
// Uses curl, so HTTPS_PROXY and a proxy that injects the token both work
// (without VERCEL_TOKEN a placeholder is sent for such a proxy to replace).

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SITE = join(ROOT, 'site');
const arg = (name, dflt) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : dflt; };
const team = arg('--team', process.env.VERCEL_TEAM_ID || '');
const project = arg('--project', 'chord-finder');
const auth = `Authorization: Bearer ${process.env.VERCEL_TOKEN || 'proxy-injected'}`;
const q = team ? `?teamId=${encodeURIComponent(team)}` : '';

function curl(args, input) {
  const out = execFileSync('curl', ['-sS', '--fail-with-body', '-H', auth, ...args], { input, maxBuffer: 1 << 26 });
  return out.length ? JSON.parse(out.toString()) : {};
}

const list = (dir) => readdirSync(dir).flatMap((n) => {
  const p = join(dir, n);
  return statSync(p).isDirectory() ? list(p) : [p];
});

const files = list(SITE).map((p) => {
  const data = readFileSync(p);
  return { file: relative(SITE, p).split('\\').join('/'), sha: createHash('sha1').update(data).digest('hex'), size: data.length, data };
});
for (const f of files) {
  curl(['-X', 'POST', `https://api.vercel.com/v2/files${q}`, '-H', 'Content-Type: application/octet-stream',
    '-H', `x-vercel-digest: ${f.sha}`, '--data-binary', '@-'], f.data);
  console.log(`uploaded ${f.file} (${f.size} bytes)`);
}
const body = JSON.stringify({
  name: project,
  project,
  target: 'production',
  files: files.map(({ file, sha, size }) => ({ file, sha, size })),
  projectSettings: { framework: null, buildCommand: null, installCommand: null, outputDirectory: null },
});
const sep = q ? '&' : '?';
const dep = curl(['-X', 'POST', `https://api.vercel.com/v13/deployments${q}${sep}skipAutoDetectionConfirmation=1`,
  '-H', 'Content-Type: application/json', '--data-binary', '@-'], body);
console.log(JSON.stringify({ id: dep.id, url: dep.url, readyState: dep.readyState, alias: dep.alias }, null, 2));
