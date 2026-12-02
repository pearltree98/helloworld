// Play-along video: the song's own audio with the current chord drawn large,
// the beat, a countdown to the next chord and the bars scrolling by. It plays
// in a phone's gallery app, so it reaches people who cannot run a browser.
//
// Recorded in real time (canvas.captureStream + MediaRecorder), so making it
// takes as long as the song.

import { segmentAt } from '../dsp/bars.js';
import { layoutBar, drawBar, chordHsl, COND, TEXT, INK, MUTED, ACCENT } from './image.js';

export const W = 720;
export const H = 1280;
export const FPS = 15;
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const fmt = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

/** What the video shows at time t. Pure, so it is unit-tested. */
export function frameState(t, segments, bars) {
  let seg = segmentAt(segments, t);
  const first = segments.find((s) => s.root >= 0);
  const preroll = !!first && t < first.start && (!seg || seg.root < 0);
  if (preroll) seg = first;
  const from = seg ? seg.start : t;
  const next = segments.find((s) => s.start > from + 1e-3 && s.root >= 0) || null;
  let bar = -1, beat = -1;
  for (let i = 0; i < bars.length; i++) if (t >= bars[i].start && t < bars[i].end) { bar = i; break; }
  if (bar >= 0) {
    const times = bars[bar].times;
    for (let j = times.length - 1; j >= 0; j--) if (t >= times[j]) { beat = j; break; }
  }
  const remain = seg && !preroll && seg.root >= 0 ? clamp01((seg.end - t) / (seg.end - seg.start)) : 1;
  return { seg, next, bar, beat, beatsInBar: bar >= 0 ? bars[bar].beats.length : 4, remain, preroll };
}

/** Draws one frame. model: {title, subtitle, segments, bars, label, rootOf, duration} */
export function drawFrame(g, t, model) {
  const { title, subtitle, segments, bars, label, rootOf, duration } = model;
  const st = frameState(t, segments, bars);
  const L = 40, CW = W - 2 * L;
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, W, H);
  g.textAlign = 'left';
  g.fillStyle = INK;
  g.font = `700 34px ${TEXT}`;
  g.fillText(title, L, 70, CW);
  g.fillStyle = MUTED;
  g.font = `400 22px ${TEXT}`;
  g.fillText(subtitle, L, 106, CW);
  g.fillStyle = INK;
  g.fillRect(L, 130, CW, 3);

  // The chord sounding now, as large as fits.
  const now = label(st.seg);
  let size = 240;
  g.font = `700 ${size}px ${COND}`;
  const wNow = g.measureText(now).width;
  if (wNow > CW) { size = Math.floor((size * CW) / wNow); g.font = `700 ${size}px ${COND}`; }
  g.fillStyle = INK;
  g.fillText(now, L - 6, 390);
  const col = st.seg ? chordHsl(rootOf(st.seg), st.seg.quality) : null;
  if (col) { g.fillStyle = col; g.fillRect(L, 418, CW, 14); }

  // Beats of the current bar.
  for (let i = 0; i < st.beatsInBar; i++) {
    g.beginPath();
    g.arc(L + 18 + i * 58, 486, 17, 0, 2 * Math.PI);
    if (i === st.beat) { g.fillStyle = ACCENT; g.fill(); } else { g.lineWidth = 3; g.strokeStyle = '#c9c9c5'; g.stroke(); }
  }
  if (st.preroll) {
    g.fillStyle = MUTED;
    g.font = `400 24px ${TEXT}`;
    g.fillText('곧 시작', L + 18 + 4 * 58, 494);
  }

  // Next chord with a bar that empties until the change.
  g.fillStyle = MUTED;
  g.font = `400 28px ${TEXT}`;
  g.fillText('다음', L, 586);
  g.fillStyle = INK;
  g.font = `700 92px ${COND}`;
  g.fillText(st.next ? label(st.next) : '끝', L + 80, 600, CW - 80);
  g.fillStyle = '#ebebe8';
  g.fillRect(L, 624, CW, 10);
  g.fillStyle = INK;
  g.fillRect(L, 624, CW * st.remain, 10);

  // Rows of bars from the one being played, as many as fit above the progress bar.
  // Layouts are measured once per video, not every frame.
  const s = 0.72, cw = CW / 4;
  const layouts = model.layouts || (model.layouts = bars.map((b, i) => layoutBar(g, b, bars[i - 1], cw, { label, s })));
  let y = 690;
  for (let r = st.bar >= 0 ? Math.floor(st.bar / 4) : 0; r * 4 < bars.length; r++) {
    const idx = [0, 1, 2, 3].map((c) => r * 4 + c).filter((i) => i < bars.length);
    const rowH = Math.max(...idx.map((i) => layouts[i].height));
    if (y + rowH > 1136 && y > 690) break;
    idx.forEach((i, c) => drawBar(g, layouts[i], i + 1, L + c * cw, y, cw, rowH, { rootOf, s, highlight: i === st.bar }));
    y += rowH + 8;
  }

  // Whole-song progress.
  const p = duration ? clamp01(t / duration) : 0;
  g.fillStyle = '#ebebe8';
  g.fillRect(L, 1150, CW, 8);
  g.fillStyle = ACCENT;
  g.fillRect(L, 1150, CW * p, 8);
  g.fillStyle = MUTED;
  g.font = `400 24px ${TEXT}`;
  g.fillText(`${fmt(Math.min(t, duration))} / ${fmt(duration)}`, L, 1200);
  g.textAlign = 'right';
  g.fillText('코드 따기 · 자동 분석 초안', W - L, 1200);
  g.textAlign = 'left';
}

/** Best recording format this browser offers; MP4 (H.264/AAC) plays everywhere. */
export function pickMime() {
  const candidates = [
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4;codecs=avc1,mp4a.40.2',
    'video/mp4;codecs=avc1,opus',
    'video/mp4',
    'video/webm;codecs=vp8,opus',
    'video/webm',
  ];
  const MR = globalThis.MediaRecorder;
  return (MR && candidates.find((m) => MR.isTypeSupported(m))) || null;
}

/**
 * Records the video. Resolves {blob, ext} or null if aborted.
 * @param {{blob: Blob, canvas: HTMLCanvasElement, model: object, onProgress?: Function, signal?: AbortSignal}} o
 */
export async function renderVideo({ blob, canvas, model, onProgress, signal }) {
  const mime = pickMime();
  if (!mime || !canvas.captureStream) throw new Error('이 브라우저는 영상 녹화를 지원하지 않습니다');
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d');
  const ctx = new AudioContext();
  let timer = 0, vtrack = null;
  try {
    const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
    await ctx.resume();
    drawFrame(g, 0, model);
    vtrack = canvas.captureStream(FPS).getVideoTracks()[0];
    const dest = ctx.createMediaStreamDestination();
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(dest);
    const rec = new MediaRecorder(new MediaStream([vtrack, ...dest.stream.getAudioTracks()]), {
      mimeType: mime, videoBitsPerSecond: 1_200_000, audioBitsPerSecond: 128_000,
    });
    const chunks = [];
    rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    const stopped = new Promise((res, rej) => { rec.onstop = res; rec.onerror = (e) => rej(e.error || e); });
    const ended = new Promise((res) => { src.onended = res; });
    rec.start(1000);
    const t0 = ctx.currentTime + 0.2;
    src.start(t0);
    let aborted = false;
    timer = setInterval(() => {
      const t = Math.max(0, ctx.currentTime - t0);
      drawFrame(g, t, model);
      onProgress?.(clamp01(t / buf.duration), t, buf.duration);
      if (signal?.aborted && !aborted) { aborted = true; src.stop(); }
    }, 1000 / FPS);
    await ended;
    clearInterval(timer);
    drawFrame(g, buf.duration, model);
    await new Promise((r) => setTimeout(r, 400));
    rec.stop();
    await stopped;
    if (aborted) return null;
    return { blob: new Blob(chunks, { type: mime.split(';')[0] }), ext: mime.startsWith('video/mp4') ? 'mp4' : 'webm' };
  } finally {
    clearInterval(timer);
    vtrack?.stop();
    ctx.close();
  }
}
