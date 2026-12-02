// Page logic: file analysis (worker), playback-synced readout, bar chart with
// editing, export, and the live microphone mode.

import { extractFeatures, decode } from '../dsp/analyze.js';
import { chordName, keyLabelKo, transposeKey, transposeRoot, parseChord, chordTones, easyVersion, QUALITY_INFO } from '../dsp/names.js';
import { buildBars, barChords, continues, suggestBeatStep, suggestOffset, segmentAt } from '../dsp/bars.js';
import { QUALITIES } from '../dsp/chords.js';
import { renderProgression, toWav } from '../demo/synth.js';
import { LiveChordDetector } from '../live/live.js';
import { drawChartPages } from './image.js';
import { skeletonize, repeatedProgression, roman } from '../dsp/skeleton.js';
import { parseYouTubeId, createPlayer, canCaptureTab, openSource, PcmRecorder, resample } from './youtube.js';
import { renderVideo, pickMime } from './video.js';

{
const SR = 22050;
const STEPS = [2, 1, 0.5]; // beats per counted beat, from longest bars to shortest
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const fmt = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
};

const S = {
  name: '', features: null, segments: [], key: null,
  vocab: ['full', 'skeleton'].includes(store.get('cf.vocab')) ? store.get('cf.vocab') : 'basic',
  transpose: 0, beatStep: 1, offset: 0, editing: false, undo: [], bars: [], curBar: -1, busy: false,
};
const audio = $('audio');
let audioUrl = null;

// What plays the song: the <audio> element for files, or the embedded YouTube
// player (its clock minus where listening started).
const yt = { player: null, id: null, offset: 0, rec: null, t0: null, timer: 0, kind: 'mic', warned: false };
const media = {
  get youtube() { return S.media === 'youtube'; },
  time() { return this.youtube ? Math.max(0, (yt.player?.getCurrentTime?.() ?? 0) - yt.offset) : audio.currentTime || 0; },
  paused() { return this.youtube ? yt.player?.getPlayerState?.() !== 1 : audio.paused; },
  ready() { return this.youtube ? !!yt.player : !!audio.src; },
  play() { if (this.youtube) yt.player?.playVideo?.(); else audio.play().catch(() => status('재생하지 못했습니다. 다시 눌러 주세요.')); },
  pause() { if (this.youtube) yt.player?.pauseVideo?.(); else audio.pause(); },
  seek(t) { if (this.youtube) yt.player?.seekTo?.(t + yt.offset, true); else audio.currentTime = t; },
};

// ---------- naming and colour ----------
const dispKey = () => transposeKey(S.key, S.transpose);
const label = (seg) => (seg ? chordName(transposeRoot(seg.root, S.transpose), seg.quality, dispKey()) : 'N.C.');
const MINORISH = new Set(['min', 'm7', 'dim']);
function colour(seg) {
  if (!seg || seg.root < 0) return 'transparent';
  const r = transposeRoot(seg.root, S.transpose);
  const hue = ((r * 7) % 12) * 30 + 15; // neighbours on the circle of fifths get neighbouring hues
  return `oklch(var(--cl) calc(var(--cc) * ${MINORISH.has(seg.quality) ? 0.45 : 1}) ${hue})`;
}

// ---------- status ----------
function status(html, progress) {
  $('status').innerHTML = html + (progress == null ? '' : `<div class="progress"><i style="width:${Math.round(progress * 100)}%"></i></div>`);
}

// ---------- decoding and analysis ----------
async function toPcm(arrayBuffer) {
  const decoded = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(arrayBuffer);
  const off = new OfflineAudioContext(1, Math.max(1, Math.ceil(decoded.duration * SR)), SR);
  const src = off.createBufferSource();
  src.buffer = decoded;
  src.connect(off.destination); // stereo is mixed down to mono here
  src.start();
  return (await off.startRendering()).getChannelData(0);
}

// The single-file build carries the worker's code inline; the normal build loads src/worker.js.
function makeWorker() {
  const inline = document.getElementById('worker-src');
  if (inline) return new Worker(URL.createObjectURL(new Blob([inline.textContent], { type: 'text/javascript' })));
  return new Worker(new URL('../worker.js', import.meta.url), { type: 'module' });
}

function analyseInWorker(pcm, onProgress) {
  return new Promise((resolve, reject) => {
    const fallback = async () => {
      await new Promise((r) => setTimeout(r, 30)); // let the status paint first
      try { resolve(extractFeatures(pcm, SR, { onProgress })); } catch (e) { reject(e); }
    };
    let worker;
    try { worker = makeWorker(); } catch { fallback(); return; }
    worker.onmessage = ({ data }) => {
      if (data.type === 'progress') onProgress(data.value);
      else { worker.terminate(); data.type === 'done' ? resolve(data.features) : reject(new Error(data.message)); }
    };
    worker.onerror = (e) => { e.preventDefault?.(); worker.terminate(); fallback(); };
    worker.postMessage({ pcm, sr: SR }); // copied, not transferred, so the fallback still has it
  });
}

async function load({ name, pcm, blob, note }) {
  if (S.busy) return;
  S.busy = true;
  setPlaying(false);
  media.pause();
  const t0 = performance.now();
  try {
    status(`<b>${esc(name)}</b> 읽는 중…`, 0);
    if (!pcm) pcm = await toPcm(await blob.arrayBuffer());
    const features = await analyseInWorker(pcm, (p) => status(`<b>${esc(name)}</b> 듣는 중… ${Math.round(p * 100)}%`, p));
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    audioUrl = null;
    if (blob) {
      audioUrl = URL.createObjectURL(blob);
      audio.src = audioUrl;
    } else {
      audio.removeAttribute('src');
    }
    S.media = blob ? 'audio' : 'youtube';
    S.name = name;
    S.blob = blob || null;
    S.features = features;
    S.transpose = 0;
    redecode(true);
    const secs = ((performance.now() - t0) / 1000).toFixed(1);
    status(`<b>${esc(name)}</b> · ${fmt(features.duration)} · ${secs}초 만에 분석${note ? ` · ${note}` : ''}`);
  } catch (err) {
    console.error(err);
    status(`<b>${esc(name)}</b>을(를) 열지 못했습니다. 이 브라우저가 지원하지 않는 형식일 수 있어요 (mp3, m4a, wav 권장).`);
  } finally {
    S.busy = false;
  }
}

function redecode(fresh) {
  // The skeleton is built from the basic (major/minor) reading, bar by bar.
  const skeleton = S.vocab === 'skeleton';
  const { segments, key } = decode(S.features, { vocab: skeleton ? 'basic' : S.vocab });
  S.baseSegments = segments.map((s) => ({ ...s }));
  S.segments = segments.map((s) => ({ ...s }));
  S.key = key;
  S.undo = [];
  S.editing = S.editing && !skeleton;
  if (fresh) {
    S.beatStep = S.autoStep = suggestBeatStep(S.features.bpm, segments, S.features.grid);
    S.offset = suggestOffset(S.features.grid, segments, S.beatStep);
  }
  if (skeleton) {
    S.fullKinds = new Set(decode(S.features, { vocab: 'full' }).segments.filter((x) => x.root >= 0).map((x) => `${x.root}:${x.quality}`)).size;
    applySkeleton();
  }
  renderAll();
}

/** Recomputes the skeleton for the current bar layout (it is decided bar by bar). */
function applySkeleton() {
  const bars = buildBars(S.features.grid, S.baseSegments, { beatStep: S.beatStep, offset: S.offset });
  S.segments = skeletonize(bars, S.key);
}

function renderSkeletonSummary() {
  const box = $('skel');
  box.hidden = S.vocab !== 'skeleton';
  if (box.hidden) return;
  const k = dispKey();
  const kinds = new Set(S.segments.filter((x) => x.root >= 0).map((x) => `${x.root}:${x.quality}`)).size;
  const perBar = S.bars.map((b) => barChords(b).map((c) => c.seg).filter((x) => x && x.root >= 0));
  const p = repeatedProgression(perBar);
  const rep = p
    ? `자주 반복되는 진행: <b>${p.chords.map((c) => esc(label(c))).join(' → ')}</b> <span>(${p.chords.map((c) => roman(transposeRoot(c.root, S.transpose), c.quality, k)).join('–')})</span>, ${p.bars}마디 × ${p.times}번.`
    : '';
  box.innerHTML = `<p><b>뼈대 코드</b> — 자잘한 경과 코드를 빼고 마디마다 꼭 필요한 코드만 남겼습니다. 이것만 쳐도 곡이 흘러갑니다. 코드 ${S.fullKinds ? `${S.fullKinds}종(정확한 코드 중심) → ` : ''}${kinds}종.</p>${rep ? `<p>${rep}</p>` : ''}`;
}

// ---------- rendering ----------
function renderAll() {
  if (!S.features) return;
  renderMeta();
  renderControls();
  renderStrip();
  renderChart();
  renderSkeletonSummary();
  renderCards();
  update(media.time(), true);
}

function renderMeta() {
  const f = S.features;
  const k = dispKey();
  const distinct = new Set(S.segments.filter((s) => s.root >= 0).map(label)).size;
  const parts = [
    `키 <b>${esc(keyLabelKo(k))}</b>${S.transpose ? ` (원곡 ${esc(keyLabelKo(S.key))})` : ''}`,
    `템포 <b>${Math.round(f.bpm / S.beatStep)} BPM</b>`,
    `길이 <b>${fmt(f.duration)}</b>`,
    `코드 <b>${distinct}종류</b>`,
  ];
  if (Math.abs(f.tuningCents) >= 8) parts.push(`튜닝 <b>${f.tuningCents > 0 ? '+' : ''}${f.tuningCents}센트</b>`);
  $('meta').innerHTML = parts.map((p) => `<span>${p}</span>`).join('');
}

function renderControls() {
  const tp = S.transpose;
  $('tpLabel').textContent = tp ? `${tp > 0 ? '+' : ''}${tp} · ${keyLabelKo(dispKey())}` : '원래 키';
  for (const b of $('vocab').children) b.setAttribute('aria-pressed', String(b.dataset.v === S.vocab));
  // The song has one tempo; the tracker may have counted half or double beats.
  // The person corrects that by bar length, and the tempo shown follows.
  const bpm = S.features.bpm;
  $('bpmNow').textContent = Math.round(bpm / S.beatStep);
  $('bpmNote').textContent = S.beatStep === S.autoStep ? ' (자동 측정)' : ` (자동 측정 ${Math.round(bpm / S.autoStep)}에서 고침)`;
  const i = STEPS.indexOf(S.beatStep);
  $('barLonger').disabled = i <= 0;
  $('barShorter').disabled = i >= STEPS.length - 1;
  $('edit').disabled = S.vocab === 'skeleton';
  $('edit').title = S.vocab === 'skeleton' ? '뼈대 코드는 자동으로 정해집니다. 고치려면 기본·정확한 코드 중심에서 하세요.' : '';
  $('edit').setAttribute('aria-pressed', String(S.editing));
  $('edit').textContent = S.editing ? '고치기 끝' : '코드 고치기';
  $('undo').disabled = !S.undo.length;
}

function renderStrip() {
  const d = S.features.duration;
  $('strip').innerHTML = S.segments.map((s) =>
    `<div style="width:${((s.end - s.start) / d) * 100}%;background:${colour(s)}" title="${esc(label(s))} · ${fmt(s.start)}">${s.root < 0 ? '' : esc(label(s))}</div>`,
  ).join('') + '<span class="head" id="head"></span>';
}

function renderChart() {
  S.bars = buildBars(S.features.grid, S.segments, { beatStep: S.beatStep, offset: S.offset });
  S.curBar = -1;
  if (!S.bars.length) { $('chart').innerHTML = '<p class="empty">코드를 찾지 못했습니다. 음악이 들어 있는 파일인지 확인해 주세요.</p>'; return; }
  $('chart').innerHTML = S.bars.map((b, i) => {
    const items = barChords(b);
    const cells = items.map((it, j) => {
      const seg = it.seg;
      const style = `--span:${it.span.toFixed(2)};border-bottom-color:${colour(seg)}`;
      if (S.editing) return `<input style="${style}" value="${esc(label(seg))}" data-t="${it.time}" aria-label="${i + 1}마디 ${Math.floor(it.beat) + 1}박 코드" autocomplete="off" spellcheck="false">`;
      const cont = j === 0 && continues(b, S.bars[i - 1]);
      return `<span class="c${cont ? ' cont' : ''}" style="${style}">${esc(label(seg))}</span>`;
    }).join('');
    return `<div class="bar${items.length >= 3 ? ' busy' : ''}" data-i="${i}"><span class="no">${i + 1}</span>${cells}</div>`;
  }).join('');
}

// The chords of this song in order of first appearance, each with its notes,
// how it sounds and an easier chord to play instead.
function songChords() {
  const seen = new Map();
  for (const s of S.segments) {
    if (s.root < 0) continue;
    const id = `${s.root}:${s.quality}`;
    const c = seen.get(id) || seen.set(id, { seg: s, time: 0 }).get(id);
    c.time += s.end - s.start;
  }
  const k = dispKey();
  return [...seen.values()].map(({ seg, time }) => {
    const root = transposeRoot(seg.root, S.transpose);
    return { seg, time, name: label(seg), tones: chordTones(root, seg.quality, k), info: QUALITY_INFO[seg.quality], easy: easyVersion(root, seg.quality, k) };
  });
}
function renderCards() {
  $('cards').innerHTML = songChords().map((c) => `
    <div class="card">
      <div class="nm"><b style="border-bottom-color:${colour(c.seg)}">${esc(c.name)}</b><span>${esc(c.info?.ko || '')} · ${fmt(c.time)}</span></div>
      <div class="tones">구성음 <b>${c.tones.map(esc).join(' · ')}</b></div>
      <div class="snd">${esc(c.info?.sound || '')}</div>
      ${c.easy ? `<div class="easy">쉽게: ${c.easy.easy ? `<b>${esc(c.easy.easy)}</b> — ` : ''}${esc(c.easy.how)}</div>` : ''}
    </div>`).join('');
}

function nextChord(t) {
  return S.segments.find((s) => s.start > t + 1e-3 && s.root >= 0);
}

function update(t, force) {
  if (!S.features) return;
  const d = S.features.duration;
  let seg = segmentAt(S.segments, t);
  // Before the music starts, show the first chord rather than "N.C.".
  const first = S.segments.find((s) => s.root >= 0);
  if ((!seg || seg.root < 0) && first && t < first.start) seg = first;
  const now = label(seg);
  if (force || $('nowChord').textContent !== now) {
    $('nowChord').textContent = now;
    $('miniChord').textContent = now;
    const nx = nextChord(Math.max(t, seg?.start ?? t));
    $('nextChord').textContent = nx ? label(nx) : '–';
  }
  const head = $('head');
  if (head) head.style.left = `${Math.min(100, (t / d) * 100)}%`;
  $('time').textContent = `${fmt(t)} / ${fmt(d)}`;
  let bi = -1;
  for (let i = 0; i < S.bars.length; i++) if (t >= S.bars[i].start && t < S.bars[i].end) { bi = i; break; }
  if (bi !== S.curBar) {
    $('chart').querySelector('.bar.on')?.classList.remove('on');
    if (bi >= 0) $('chart').querySelector(`.bar[data-i="${bi}"]`)?.classList.add('on');
    S.curBar = bi;
  }
}

// ---------- playback ----------
let raf = 0;
function setPlaying(on) {
  $('play').innerHTML = on
    ? '<svg viewBox="0 0 24 24"><path d="M6 4h4v16H6zM14 4h4v16h-4z"/></svg>'
    : '<svg viewBox="0 0 24 24"><path d="M7 4l14 8-14 8z"/></svg>';
  $('play').setAttribute('aria-label', on ? '일시 정지' : '재생');
  cancelAnimationFrame(raf);
  if (on) { const loop = () => { update(media.time()); raf = requestAnimationFrame(loop); }; loop(); }
}
audio.addEventListener('play', () => setPlaying(true));
audio.addEventListener('pause', () => setPlaying(false));
audio.addEventListener('ended', () => setPlaying(false));
audio.addEventListener('seeked', () => update(media.time()));
function seek(t) {
  media.seek(Math.max(0, t));
  update(t);
}
function togglePlay() {
  if (!media.ready()) return;
  if (media.paused()) media.play();
  else media.pause();
}
$('play').onclick = togglePlay;
$('strip').onclick = (e) => {
  if (!S.features) return;
  const r = e.currentTarget.getBoundingClientRect();
  seek(((e.clientX - r.left) / r.width) * S.features.duration);
};
$('chart').addEventListener('click', (e) => {
  if (S.editing) return;
  const bar = e.target.closest('.bar');
  if (bar) seek(S.bars[+bar.dataset.i].start);
});
document.addEventListener('keydown', (e) => {
  if (e.code === 'Space' && !e.target.closest('input,button,textarea') && !$('file').hidden) { e.preventDefault(); togglePlay(); }
});

// ---------- controls ----------
$('tDown').onclick = () => { S.transpose = ((S.transpose + 17) % 12) - 6; renderAll(); };
$('tUp').onclick = () => { S.transpose = ((S.transpose + 19) % 12) - 6; renderAll(); };
$('vocab').onclick = (e) => {
  const v = e.target.closest('button')?.dataset.v;
  if (!v || v === S.vocab) return;
  S.vocab = v;
  store.set('cf.vocab', v);
  if (S.features) redecode(false);
};
// Longer bars count every other tracked beat (tempo halves); shorter bars split
// each tracked beat in two (tempo doubles).
function setBeatStep(step) {
  if (!S.features || step === S.beatStep) return;
  S.beatStep = step;
  S.offset = suggestOffset(S.features.grid, S.vocab === 'skeleton' ? S.baseSegments : S.segments, step);
  if (S.vocab === 'skeleton') applySkeleton();
  renderAll();
}
$('barLonger').onclick = () => setBeatStep(STEPS[STEPS.indexOf(S.beatStep) - 1] ?? S.beatStep);
$('barShorter').onclick = () => setBeatStep(STEPS[STEPS.indexOf(S.beatStep) + 1] ?? S.beatStep);
function setOffset(o) {
  if (!S.features) return;
  S.offset = o;
  if (S.vocab === 'skeleton') applySkeleton();
  renderAll();
}
$('offL').onclick = () => setOffset((S.offset + 3) % 4);
$('offR').onclick = () => setOffset((S.offset + 1) % 4);

// Editing: a corrected chord applies from that beat until the next change.
$('edit').onclick = () => { S.editing = !S.editing; renderControls(); renderChart(); update(media.time(), true); };
$('undo').onclick = () => {
  const prev = S.undo.pop();
  if (prev) { S.segments = JSON.parse(prev); renderAll(); }
};
function normalise(text) {
  let t = text.trim().replace(/\s+/g, '').replace('♯', '#').replace('♭', 'b');
  if (!t) return null;
  if (/^(n|nc|n\.c\.?)$/i.test(t)) return 'N';
  t = t[0].toUpperCase() + t.slice(1);
  return t.replace(/min$/, 'm').replace(/(M|Maj|maj|Δ)7$/, 'maj7').replace(/min7$/, 'm7').replace(/^([A-G][#b]?)M$/, '$1');
}
$('chart').addEventListener('change', (e) => {
  const input = e.target.closest('input');
  if (!input) return;
  let c;
  try { c = parseChord(normalise(input.value) ?? ''); } catch { input.classList.add('bad'); input.title = '예: C, F#m, Bb7, Am7, Dsus4, N.C.'; return; }
  const root = transposeRoot(c.root, -S.transpose);
  const t = Number(input.dataset.t);
  S.undo.push(JSON.stringify(S.segments));
  if (S.undo.length > 50) S.undo.shift();
  const i = S.segments.findIndex((s) => t >= s.start - 1e-3 && t < s.end);
  if (i < 0) return;
  let seg = S.segments[i];
  if (t > seg.start + 0.02) {
    const tail = { ...seg, start: t };
    seg.end = t;
    S.segments.splice(i + 1, 0, tail);
    seg = tail;
  }
  seg.root = root;
  seg.quality = c.quality;
  S.segments = S.segments.reduce((out, s) => {
    const last = out[out.length - 1];
    if (last && last.root === s.root && last.quality === s.quality) last.end = s.end;
    else out.push(s);
    return out;
  }, []);
  renderAll();
});
$('chart').addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('input')) e.target.blur(); });

// ---------- export ----------
function chartText() {
  const lines = [S.name + (S.vocab === 'skeleton' ? ' (뼈대 코드)' : ''), `키 ${keyLabelKo(dispKey())}${S.transpose ? ` (원곡 ${keyLabelKo(S.key)}, ${S.transpose > 0 ? '+' : ''}${S.transpose})` : ''} · ${Math.round(S.features.bpm / S.beatStep)} BPM`, ''];
  const cells = S.bars.map((b) => barChords(b).map((it) => label(it.seg)).join(' '));
  const w = Math.max(6, ...cells.map((c) => c.length));
  for (let i = 0; i < cells.length; i += 4) lines.push('| ' + cells.slice(i, i + 4).map((c) => c.padEnd(w)).join(' | ') + ' |');
  lines.push('', '이 곡에 나오는 코드 (구성음 · 쉽게 치려면)');
  for (const c of songChords()) lines.push(`${c.name.padEnd(w)}  ${c.tones.join(' ')}${c.easy ? `  · 쉽게: ${c.easy.easy ? c.easy.easy + ' — ' : ''}${c.easy.how}` : ''}`);
  lines.push('', '코드 따기로 자동 분석한 초안');
  return lines.join('\n');
}
$('copy').onclick = async () => {
  if (!S.features) return;
  try { await navigator.clipboard.writeText(chartText()); flash($('copy'), '복사됨'); } catch { flash($('copy'), '복사 안 됨'); }
};
const baseName = () => S.name.replace(/\.[^.]+$/, '') || '코드';
function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}
// Saves where this copy of the app can: the Android app's gallery/Downloads,
// claude.ai's download prompt, or a normal browser download.
async function saveFile(filename, data, type) {
  const android = window.AndroidBridge;
  if (android?.save) {
    const blob = data instanceof Blob ? data : new Blob([data], { type });
    const mime = (blob.type || type || 'application/octet-stream').split(';')[0];
    const result = android.save(filename, mime, await blobToBase64(blob));
    if (result !== 'ok') throw new Error(result);
    return;
  }
  const dl = window.claude?.use ? await window.claude.use('downloads').catch(() => null) : null;
  if (dl) { await dl.save({ filename, data }); return; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type }));
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
$('save').onclick = async () => {
  if (!S.features) return;
  try { await saveFile(`${baseName()} 코드.txt`, chartText(), 'text/plain;charset=utf-8'); flash($('save'), '저장됨'); } catch { flash($('save'), '저장 취소'); }
};
// For people whose phone cannot run a browser: pictures and a play-along video
// both open in the gallery app. Everything is frozen at the moment of the click.
function exportModel() {
  const tp = S.transpose, k = dispKey();
  const segments = S.segments.map((x) => ({ ...x }));
  return {
    title: baseName() + (S.vocab === 'skeleton' ? ' · 뼈대 코드' : ''),
    subtitle: `키 ${keyLabelKo(k)}${tp ? ` (원곡 ${keyLabelKo(S.key)})` : ''} · ${Math.round(S.features.bpm / S.beatStep)} BPM · ${fmt(S.features.duration)}`,
    segments,
    bars: buildBars(S.features.grid, segments, { beatStep: S.beatStep, offset: S.offset }),
    label: (seg) => (seg ? chordName(transposeRoot(seg.root, tp), seg.quality, k) : 'N.C.'),
    rootOf: (seg) => transposeRoot(seg.root, tp),
    duration: S.features.duration,
  };
}
$('saveImg').onclick = async () => {
  if (!S.features) return;
  try { await document.fonts?.load?.('700 46px "Barlow Condensed"'); } catch { /* system font */ }
  const m = exportModel();
  const pages = drawChartPages(m.bars, m);
  try {
    for (let i = 0; i < pages.length; i++) {
      const blob = await new Promise((r) => pages[i].toBlob(r, 'image/png'));
      const suffix = pages.length > 1 ? ` ${i + 1}` : '';
      await saveFile(`${baseName()} 코드${suffix}.png`, blob, 'image/png');
      if (i < pages.length - 1) await new Promise((r) => setTimeout(r, 500));
    }
    flash($('saveImg'), pages.length > 1 ? `${pages.length}장 저장됨` : '저장됨');
  } catch { flash($('saveImg'), '저장 취소'); }
};

let videoJob = null;
$('makeVideo').onclick = async () => {
  if (!S.features || videoJob) return;
  if (!S.blob) {
    $('vpanel').hidden = false;
    $('vstatus').textContent = '유튜브에서 들은 소리는 파일로 남기지 않아서 영상을 만들 수 없습니다. 가지고 있는 음악 파일로 열면 만들 수 있어요. 이미지 저장은 됩니다.';
    return;
  }
  if (!pickMime()) { $('vpanel').hidden = false; $('vstatus').textContent = '이 브라우저는 영상 녹화를 지원하지 않습니다. PC나 안드로이드의 Chrome에서 해 보세요.'; return; }
  media.pause();
  try { await document.fonts?.load?.('700 46px "Barlow Condensed"'); } catch { /* system font */ }
  videoJob = new AbortController();
  // Recording stops if the screen sleeps: keep it on while the video is made.
  window.AndroidBridge?.keepScreenOn?.(true);
  const wake = await navigator.wakeLock?.request?.('screen').catch(() => null);
  $('vpanel').hidden = false;
  $('vcancel').hidden = false;
  $('makeVideo').disabled = true;
  const dur = S.features.duration;
  const say = (t) => { $('vstatus').textContent = `영상 만드는 중… ${fmt(t)} / ${fmt(dur)}. 곡 길이만큼 걸립니다. 이 화면을 켜 둔 채 다른 탭으로 가지 마세요.`; };
  say(0);
  try {
    const res = await renderVideo({
      blob: S.blob, canvas: $('vcanvas'), model: exportModel(), signal: videoJob.signal,
      onProgress: (p, t) => { $('vprog').style.width = `${Math.round(p * 100)}%`; say(t); },
    });
    if (!res) { $('vstatus').textContent = '그만두었습니다.'; return; }
    const name = `${baseName()} 코드 영상.${res.ext}`;
    await saveFile(name, res.blob, res.blob.type);
    $('vstatus').textContent = `완성: ${name} (${(res.blob.size / 1e6).toFixed(1)}MB). 받는 분은 사진첩(갤러리)에서 재생하면 됩니다.`;
  } catch (err) {
    console.error(err);
    $('vstatus').textContent = `영상을 만들지 못했습니다 (${err?.message || err}).`;
  } finally {
    videoJob = null;
    window.AndroidBridge?.keepScreenOn?.(false);
    wake?.release?.().catch(() => {});
    $('vcancel').hidden = true;
    $('makeVideo').disabled = false;
  }
};
$('vcancel').onclick = () => videoJob?.abort();
function flash(btn, text) {
  const old = btn.dataset.label || btn.textContent;
  btn.dataset.label = old;
  btn.textContent = text;
  setTimeout(() => { btn.textContent = old; }, 1400);
}

// ---------- sources ----------
function leaveYouTube() {
  if (yt.rec) finishYouTube(true);
  yt.player?.pauseVideo?.();
  $('ytBox').hidden = true;
}
function openFile(file) {
  if (!file) return;
  leaveYouTube();
  load({ name: file.name, blob: file });
}
$('pick').onchange = (e) => { openFile(e.target.files[0]); e.target.value = ''; };
const drop = $('drop');
['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, () => drop.classList.remove('over')));
drop.addEventListener('drop', (e) => { e.preventDefault(); openFile(e.dataTransfer.files[0]); });
document.addEventListener('dragover', (e) => e.preventDefault());
document.addEventListener('drop', (e) => { if (!drop.contains(e.target)) { e.preventDefault(); openFile(e.dataTransfer?.files[0]); } });

const DEMO = ['G', 'D', 'Em', 'C', 'G', 'D', { chord: 'C', beats: 2 }, { chord: 'D', beats: 2 }, 'G'];
function loadDemo() {
  const { pcm, sr } = renderProgression({ progression: DEMO, repeats: 2, bpm: 96, sr: SR, seed: 5 });
  const blob = new Blob([toWav(pcm, sr)], { type: 'audio/wav' });
  leaveYouTube();
  load({ name: '데모 곡 (합성음)', pcm, blob, note: '정답: G D Em C | G D C·D G' });
}
$('demo').onclick = loadDemo;

// ---------- tabs ----------
function showTab(id) {
  for (const t of ['file', 'live']) {
    $(t).hidden = t !== id;
    $(`tab-${t}`).setAttribute('aria-selected', String(t === id));
  }
  if (id !== 'live') stopMic();
  if (id === 'live') checkMicPolicy();
  const want = id === 'live' ? '#live' : '';
  try { if (location.hash !== want) history.replaceState(null, '', want || location.pathname + location.search); } catch { /* file:// on some browsers */ }
}
$('tab-file').onclick = () => showTab('file');
$('tab-live').onclick = () => { media.pause(); if (yt.rec) finishYouTube(true); showTab('live'); };
window.addEventListener('hashchange', () => showTab(location.hash === '#live' ? 'live' : 'file'));

// ---------- live microphone ----------
const PCS = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
$('pcs').innerHTML = PCS.map((n) => `<div><i></i>${n}</div>`).join('');
let mic = null;
let liveVocab = S.vocab === 'full' ? 'full' : 'basic';
const history_ = [];

function micBlocked() {
  const p = document.permissionsPolicy || document.featurePolicy;
  try { return p?.allowsFeature?.('microphone') === false; } catch { return false; }
}
function warnMic(text) {
  $('micWarn').innerHTML = text ? `<div class="warn">${text}</div>` : '';
}
const SANDBOX_MSG = '이 화면(claude.ai 미리보기 등 다른 페이지 안에 들어 있는 창)에서는 브라우저가 마이크를 막습니다. 파일 분석은 여기서도 되고, 마이크 모드는 이 앱을 PC에서 직접 열거나(README의 실행 방법) 웹에 올린 주소에서 쓸 수 있습니다.';
const INSECURE_MSG = '이렇게 연 화면에서는 브라우저가 마이크를 허락하지 않습니다 (마이크는 https 주소나 PC에서 연 파일·localhost에서만 켜집니다). 파일 분석은 그대로 쓸 수 있습니다.';
function checkMicPolicy() {
  const reason = !window.isSecureContext ? INSECURE_MSG : (!navigator.mediaDevices?.getUserMedia || micBlocked()) ? SANDBOX_MSG : '';
  $('micBtn').disabled = !!reason;
  warnMic(reason);
}

async function startMic() {
  if (mic) return;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    const ctx = new AudioContext();
    await ctx.resume();
    const an = ctx.createAnalyser();
    an.fftSize = 16384;
    an.smoothingTimeConstant = 0;
    ctx.createMediaStreamSource(stream).connect(an);
    const det = new LiveChordDetector({ sampleRate: ctx.sampleRate, fftSize: an.fftSize, vocab: liveVocab });
    const db = new Float32Array(an.frequencyBinCount);
    const mag = new Float32Array(an.frequencyBinCount + 1);
    const td = new Float32Array(an.fftSize);
    const timer = setInterval(() => {
      an.getFloatFrequencyData(db);
      for (let i = 0; i < db.length; i++) mag[i] = Number.isFinite(db[i]) ? 10 ** (db[i] / 20) : 0;
      an.getFloatTimeDomainData(td);
      let e = 0;
      for (let i = td.length - 4096; i < td.length; i++) e += td[i] * td[i];
      renderLive(det.push(mag, Math.sqrt(e / 4096)));
    }, 100);
    mic = { stream, ctx, timer, det };
    $('micBtn').textContent = '마이크 끄기';
    $('micStatus').textContent = '듣는 중… 음악을 틀거나 악기를 쳐 보세요.';
    warnMic('');
  } catch (err) {
    const n = err?.name;
    warnMic(n === 'NotAllowedError' && window.top !== window ? SANDBOX_MSG
      : n === 'NotAllowedError' ? '마이크 권한이 거부되었습니다. 주소창 왼쪽의 사이트 설정에서 마이크를 허용한 뒤 다시 눌러 주세요.'
      : n === 'NotFoundError' ? '연결된 마이크를 찾지 못했습니다.'
      : `마이크를 켜지 못했습니다 (${esc(n || err)}).`);
  }
}
function stopMic() {
  if (!mic) return;
  clearInterval(mic.timer);
  mic.stream.getTracks().forEach((t) => t.stop());
  mic.ctx.close();
  mic = null;
  $('micBtn').textContent = '마이크 켜기';
  $('micStatus').textContent = '멈췄습니다. 다시 켜면 이어서 듣습니다.';
  $('lvl').style.width = '0';
  $('conf').style.width = '0';
}
$('micBtn').onclick = () => (mic ? stopMic() : startMic());
$('vocabLive').onclick = (e) => {
  const v = e.target.closest('button')?.dataset.v;
  if (!v) return;
  liveVocab = v;
  for (const b of $('vocabLive').children) b.setAttribute('aria-pressed', String(b.dataset.v === v));
  mic?.det.setVocab(v);
};
for (const b of $('vocabLive').children) b.setAttribute('aria-pressed', String(b.dataset.v === liveVocab));

function renderLive(r) {
  const name = chordName(r.root, r.quality, null);
  $('liveChord').textContent = name;
  $('lvl').style.width = `${Math.round(r.level * 100)}%`;
  $('conf').style.width = `${Math.round(r.confidence * 100)}%`;
  const tones = new Set(r.root < 0 ? [] : QUALITIES[r.quality].intervals.map((iv) => (r.root + iv) % 12));
  const max = Math.max(...r.treble) || 1;
  [...$('pcs').children].forEach((el, i) => {
    el.firstChild.style.height = `${(r.treble[i] / max) * 100}%`;
    el.classList.toggle('tone', tones.has(i));
  });
  if (r.root >= 0 && history_[history_.length - 1]?.name !== name) {
    history_.push({ name, seg: { root: r.root, quality: r.quality } });
    if (history_.length > 16) history_.shift();
    $('history').innerHTML = history_.map((h) => `<span style="background:${colourRaw(h.seg)}">${esc(h.name)}</span>`).join('');
  }
}
function colourRaw(seg) {
  const hue = ((seg.root * 7) % 12) * 30 + 15;
  return `oklch(var(--cl) calc(var(--cc) * ${MINORISH.has(seg.quality) ? 0.45 : 1}) ${hue})`;
}

// ---------- YouTube ----------
// Paste a link → YouTube's player appears → "듣고 코드 따기" asks for this tab's
// sound (computer) or the microphone (phone) → the video plays from the start
// and the app collects what it hears while it is actually playing → at the end
// (or "여기까지 분석") the sound is analysed like a file and the chart follows
// the video. The sound is never saved.
const ytSay = (text) => { $('ytStatus').textContent = text; };
function ytButtons(listening) {
  $('ytListen').hidden = listening;
  $('ytDone').hidden = !listening;
  $('ytCancel').hidden = !listening;
}
function onYouTubeState(state) {
  if (yt.rec) {
    if (state === 1 && yt.t0 == null) yt.t0 = yt.player.getCurrentTime();
    yt.rec.recording = state === 1; // playing; paused/buffering are skipped
    if (state === 0) finishYouTube(false);
    return;
  }
  if (media.youtube) setPlaying(state === 1);
}
$('ytForm').onsubmit = async (e) => {
  e.preventDefault();
  const id = parseYouTubeId($('ytUrl').value);
  $('ytBox').hidden = false;
  if (!id) { ytSay('유튜브 링크를 알아볼 수 없습니다. 영상 주소를 그대로 붙여 넣어 주세요.'); return; }
  if (yt.rec) finishYouTube(true);
  ytSay('영상을 불러오는 중…');
  $('ytListen').disabled = true;
  $('ytHow').textContent = canCaptureTab()
    ? '컴퓨터: ‘듣고 코드 따기’를 누르면 화면 공유 창이 뜹니다. 이 탭을 고르고 ‘탭 오디오도 공유’를 켜 주세요. 영상이 처음부터 끝까지 재생되는 동안 소리를 듣습니다(곡 길이만큼 걸림).'
    : '폰: 마이크로 영상 소리를 듣습니다. 소리를 크게 하고 조용한 곳에서 해 주세요. 곡 길이만큼 걸립니다. (PC 크롬에서는 탭 소리를 직접 들어서 더 정확합니다.)';
  try {
    if (yt.player) yt.player.cueVideoById(id);
    else yt.player = await createPlayer($('ytPlayer'), id, { onState: onYouTubeState, onError: (m) => { ytSay(m); $('ytListen').disabled = true; } });
    yt.id = id;
    $('ytListen').disabled = false;
    ytSay('영상이 준비됐습니다. ‘듣고 코드 따기’를 누르세요.');
  } catch (err) {
    ytSay(err.message || '영상을 불러오지 못했습니다.');
  }
};
$('ytListen').onclick = async () => {
  if (!yt.player || yt.rec) return;
  yt.kind = canCaptureTab() ? 'tab' : 'mic';
  let stream;
  try {
    stream = await openSource(yt.kind);
  } catch (err) {
    ytSay(err.name === 'NoAudio' ? '소리가 공유되지 않았습니다. 다시 눌러서 이 탭을 고르고 ‘탭 오디오도 공유’를 켜 주세요.'
      : err.name === 'NotAllowedError' ? (yt.kind === 'tab' ? '화면 공유를 취소하셨습니다. 다시 누르면 다시 물어봅니다.' : '마이크 권한이 없습니다. 주소창의 사이트 설정에서 마이크를 허용해 주세요.')
      : `소리를 들을 수 없습니다 (${err.name || err.message}).`);
    return;
  }
  media.pause();
  audio.pause();
  setPlaying(false);
  yt.rec = new PcmRecorder(stream);
  await yt.rec.start();
  yt.t0 = null;
  yt.warned = false;
  stream.getAudioTracks()[0]?.addEventListener('ended', () => { if (yt.rec) finishYouTube(false); }); // "공유 중지"
  ytButtons(true);
  yt.player.seekTo(0, true);
  yt.player.playVideo();
  const started = performance.now();
  yt.timer = setInterval(() => {
    const rec = yt.rec;
    if (!rec) return;
    const dur = yt.player.getDuration?.() || 0;
    $('ytProg').style.width = `${dur ? Math.min(100, (rec.seconds / dur) * 100) : 0}%`;
    if (!rec.recording) {
      ytSay(rec.seconds > 0 ? `멈춰 있습니다 (${fmt(rec.seconds)}까지 들음). 영상을 다시 재생하면 이어서 듣습니다.` : '영상의 ▶를 눌러 처음부터 재생해 주세요.');
      return;
    }
    let msg = `듣는 중… ${fmt(rec.seconds)} / ${fmt(dur)}. 끝나면 자동으로 코드를 땁니다.`;
    if (rec.seconds > 4 && rec.level < 0.002 && performance.now() - started > 5000) msg += ' 소리가 거의 들리지 않습니다: 음소거·볼륨을 확인해 주세요.';
    const drift = Math.abs(yt.player.getCurrentTime() - (yt.t0 + rec.seconds));
    if (drift > 2.5 && !yt.warned) yt.warned = true;
    if (yt.warned) msg += ' 재생 위치를 옮기셔서 코드 위치가 영상과 어긋날 수 있습니다.';
    ytSay(msg);
  }, 300);
};
async function finishYouTube(cancel) {
  const rec = yt.rec;
  if (!rec) return;
  yt.rec = null;
  clearInterval(yt.timer);
  yt.player?.pauseVideo?.();
  ytButtons(false);
  $('ytProg').style.width = '0';
  const { pcm, sampleRate } = await rec.finish();
  if (cancel) { ytSay('그만두었습니다.'); return; }
  if (pcm.length < sampleRate * 5) { ytSay('들은 소리가 너무 짧습니다. 5초 이상 들어야 코드를 딸 수 있습니다.'); return; }
  ytSay('다 들었습니다. 코드를 따는 중…');
  yt.offset = yt.t0 ?? 0;
  const title = yt.player?.getVideoData?.().title || '유튜브 영상';
  await load({ name: title, pcm: await resample(pcm, sampleRate, SR), blob: null, note: yt.kind === 'tab' ? '유튜브 · 탭 소리로 들음' : '유튜브 · 마이크로 들음' });
  ytSay('코드를 땄습니다. 아래 ▶나 영상의 재생 버튼을 누르면 코드표가 영상에 맞춰 움직입니다.');
}
$('ytDone').onclick = () => finishYouTube(false);
$('ytCancel').onclick = () => finishYouTube(true);

// ---------- installable web app ----------
// On the hosted site (https, not inside another page or the Android app):
// offline support and, if the site carries one, a link to the Android app.
const hosted = location.protocol === 'https:' && window.top === window && !window.AndroidBridge;
if (hosted && 'serviceWorker' in navigator && document.querySelector('link[rel="manifest"]')) {
  navigator.serviceWorker.register('sw.js').catch(() => { /* offline mode unavailable */ });
}
// YouTube needs the internet and a normal page: not the Android app, a file or claude.ai.
const canYouTube = (location.protocol === 'https:' || location.hostname === 'localhost') && window.top === window && !window.AndroidBridge;
$('ytForm').hidden = !canYouTube;
if (hosted) {
  fetch('chord-finder.apk', { method: 'HEAD' }).then((r) => { if (r.ok) $('getApk').hidden = false; }).catch(() => {});
}

// ---------- start ----------
showTab(location.hash === '#live' ? 'live' : 'file');
loadDemo();
}
