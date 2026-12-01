#!/usr/bin/env node
// Builds dist/chord-finder.html: the whole app in ONE file that works offline,
// opened straight from the phone's or PC's storage (no server, no internet).
//
//   node tools/build-single.mjs            (npm run build)
//
// A deliberately small bundler for this codebase's own style of ES modules:
// each module is wrapped in a function scope, `import { a, b as c } from './x.js'`
// becomes a destructuring of that module's exports, and `export function|class|const`
// loses its keyword. Anything else fails the build loudly.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const IMPORT_RE = /^import\s*\{([^}]*)\}\s*from\s*'([^']+)';[ \t]*$/gm;
const EXPORT_RE = /^export\s+(async\s+)?(function\*?|class|const|let)\s+([A-Za-z_$][\w$]*)/gm;

export const varName = (file) => '__m_' + relative(ROOT, file).replace(/\W/g, '_');

/** Module files reachable from `entry`, dependencies first. */
function collect(entry, seen = new Set(), order = []) {
  if (seen.has(entry)) return order;
  seen.add(entry);
  const code = readFileSync(entry, 'utf8');
  for (const m of code.matchAll(IMPORT_RE)) collect(resolve(dirname(entry), m[2]), seen, order);
  order.push(entry);
  return order;
}

function wrap(file) {
  let code = readFileSync(file, 'utf8');
  // `export const a = 1, b = 2` would silently export only `a`.
  const multi = code.match(/^export\s+(const|let)\s+[^;\n]*?=[^;\n]*,\s*[A-Za-z_$][\w$]*\s*=(?!=)/m);
  if (multi) throw new Error(`${relative(ROOT, file)}: write one export per declaration: ${multi[0].trim()}`);
  code = code.replace(IMPORT_RE, (_, names, spec) => {
    const binding = names.split(',').map((n) => n.trim()).filter(Boolean).map((n) => n.replace(/\s+as\s+/, ': ')).join(', ');
    return `const { ${binding} } = ${varName(resolve(dirname(file), spec))};`;
  });
  const exported = [];
  code = code.replace(EXPORT_RE, (_, async_, kind, name) => {
    exported.push(name);
    return `${async_ || ''}${kind} ${name}`;
  });
  const left = code.match(/^\s*(import|export)\b.*$/m);
  if (left) throw new Error(`${relative(ROOT, file)}: unsupported module syntax: ${left[0].trim()}`);
  return `const ${varName(file)} = (() => {\n${code}\nreturn { ${exported.join(', ')} };\n})();`;
}

/** Module files (absolute) reachable from a repo-relative entry, dependencies first. */
export function modules(entry) {
  return collect(join(ROOT, entry));
}

export function bundle(entry) {
  return collect(join(ROOT, entry)).map(wrap).join('\n\n');
}

export function buildSingle() {
  const worker = bundle('src/worker.js');
  const app = bundle('src/ui/app.js');
  for (const [name, code] of [['worker', worker], ['app', app]]) {
    if (/<\/script/i.test(code)) throw new Error(`${name} code contains "</script"`);
  }
  let html = readFileSync(join(ROOT, 'index.html'), 'utf8');
  // No web fonts: the file must work with the network blocked (system fonts take over).
  html = html.replace(/^\s*<link[^>]+fonts\.googleapis\.com[^>]*>\s*$/gm, '');
  const tag = '<script type="module" src="src/ui/app.js"></script>';
  if (!html.includes(tag)) throw new Error('index.html: app script tag not found');
  const stamp = `<!-- 코드 따기 · 한 파일 오프라인판 · 인터넷 없이 이 파일만으로 동작합니다. 고치려면 저장소의 src/를 수정하고 npm run build -->`;
  html = html.replace(tag, `${stamp}\n<script type="text/plain" id="worker-src">\n${worker}\n</script>\n<script type="module">\n${app}\n</script>`);
  return html;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const html = buildSingle();
  mkdirSync(join(ROOT, 'dist'), { recursive: true });
  const out = join(ROOT, 'dist', 'chord-finder.html');
  writeFileSync(out, html);
  console.log(`${relative(ROOT, out)}  ${(Buffer.byteLength(html) / 1024).toFixed(0)} KB`);
}
