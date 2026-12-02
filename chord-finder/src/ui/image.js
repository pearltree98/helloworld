// Draws the chord chart as PNG-ready pages (1080 px wide, each page about one
// phone screen tall), for people who can only receive pictures. The bar
// drawing is shared with the play-along video.

import { barChords, continues } from '../dsp/bars.js';

export const COND = '"Barlow Condensed","Roboto Condensed","sans-serif-condensed","Arial Narrow",sans-serif';
export const TEXT = '"IBM Plex Sans KR","Noto Sans KR","Apple SD Gothic Neo","Malgun Gothic",sans-serif';
export const INK = '#141414';
export const MUTED = '#6b6b68';
export const ACCENT = '#d62a17';
const MINORISH = new Set(['min', 'm7', 'dim']);
const PAGE_ROWS_HEIGHT = 12 * 118; // about 48 bars per page: 1080×1676, roughly a phone screen

/** Light colour for a chord's underline: hue follows the circle of fifths. */
export function chordHsl(root, quality) {
  if (root < 0) return null;
  const hue = ((root * 7) % 12) * 30 + 15;
  return MINORISH.has(quality) ? `hsl(${hue} 35% 72%)` : `hsl(${hue} 80% 70%)`;
}

/**
 * Where each chord name of a bar goes. Names sit at their beat on one line when
 * they fit at a readable size; otherwise they flow onto more lines at a smaller
 * size, never overlapping and never squeezed out of shape.
 * `s` scales every size (1 = 118 px tall single-line row).
 * @returns {{lines: Array<Array<{text, x, size, weight, cont, under, seg}>>, height: number}}
 */
export function layoutBar(g, bar, prevBar, cw, { label, s = 1 }) {
  const items = barChords(bar);
  const n = bar.beats.length || 1;
  const inner = cw - 20 * s;
  const measure = (text, size, weight) => { g.font = `${weight} ${size}px ${COND}`; return g.measureText(text).width; };
  const entries = items.map((it, j) => {
    const cont = j === 0 && continues(bar, prevBar);
    return { it, seg: it.seg, cont, text: label(it.seg), weight: cont ? 600 : 700 };
  });
  let fits = true;
  const one = entries.map((e) => {
    const from = (e.it.beat / n) * inner;
    const width = ((e.it.beat + e.it.span) / n) * inner - from;
    let size = (e.cont ? 34 : 46) * s;
    const w = measure(e.text, size, e.weight);
    if (w > width - 8 * s) size = (size * (width - 8 * s)) / w;
    if (size < 30 * s) fits = false;
    return { ...e, x: from, size, under: width - 10 * s };
  });
  if (fits) return { lines: [one], height: 118 * s };
  const lines = [[]];
  let x = 0;
  for (const e of entries) {
    const size = 32 * s;
    const w = Math.min(inner, measure(e.text, size, e.weight));
    if (x > 0 && x + w > inner) { lines.push([]); x = 0; }
    lines[lines.length - 1].push({ ...e, x, size, under: w });
    x += w + 16 * s;
  }
  return { lines, height: (64 + lines.length * 48) * s };
}

/** Draws a bar laid out by layoutBar into a row of height `rowH`. */
export function drawBar(g, layout, number, x, y, cw, rowH, { rootOf, s = 1, highlight = false }) {
  if (highlight) {
    g.fillStyle = 'rgba(214,42,23,0.12)';
    g.fillRect(x, y, cw - 6 * s, rowH - 8 * s);
  }
  g.fillStyle = INK;
  g.fillRect(x, y + 8 * s, 3 * s, rowH - 22 * s);
  g.fillStyle = MUTED;
  g.font = `400 ${20 * s}px ${TEXT}`;
  g.fillText(String(number), x + 12 * s, y + 32 * s);
  const inner = cw - 20 * s;
  const single = layout.lines.length === 1;
  layout.lines.forEach((line, k) => {
    const base = y + (single ? 84 : 70 + k * 48) * s;
    for (const e of line) {
      const left = x + 12 * s + e.x;
      g.font = `${e.weight} ${e.size}px ${COND}`;
      g.fillStyle = e.cont ? MUTED : INK;
      g.fillText(e.text, left, base, Math.max(10 * s, inner - e.x));
      const c = e.seg ? chordHsl(rootOf(e.seg), e.seg.quality) : null;
      if (c) {
        g.fillStyle = c;
        g.fillRect(left, base + (single ? 10 : 7) * s, Math.max(8 * s, e.under), (single ? 6 : 5) * s);
      }
    }
  });
}

/**
 * @returns {HTMLCanvasElement[]} one canvas per page
 * @param {Array} bars  from buildBars()
 * @param {{title:string, subtitle:string, label:(seg)=>string, rootOf:(seg)=>number}} o
 */
export function drawChartPages(bars, { title, subtitle, label, rootOf, makeCanvas = () => document.createElement('canvas') }) {
  const W = 1080, PAD = 56, COLS = 4, HEAD = 176, FOOT = 84;
  const cw = (W - 2 * PAD) / COLS;
  const g0 = makeCanvas().getContext('2d');
  const layouts = bars.map((b, i) => layoutBar(g0, b, bars[i - 1], cw, { label }));
  // Rows of four bars, each as tall as its tallest bar; pages break between rows.
  const rows = [];
  for (let i = 0; i < bars.length; i += COLS) {
    rows.push({ first: i, height: Math.max(...layouts.slice(i, i + COLS).map((l) => l.height)) });
  }
  const pages = [[]];
  let used = 0;
  for (const r of rows) {
    if (used + r.height > PAGE_ROWS_HEIGHT && pages[pages.length - 1].length) { pages.push([]); used = 0; }
    pages[pages.length - 1].push(r);
    used += r.height;
  }
  return pages.map((pageRows, p) => {
    const H = HEAD + Math.max(118, pageRows.reduce((a, r) => a + r.height, 0)) + FOOT;
    const canvas = makeCanvas();
    canvas.width = W;
    canvas.height = H;
    const g = canvas.getContext('2d');
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, W, H);
    g.fillStyle = INK;
    g.font = `700 46px ${TEXT}`;
    g.fillText(title, PAD, 84, W - 2 * PAD - (pages.length > 1 ? 120 : 0));
    if (pages.length > 1) {
      g.fillStyle = MUTED;
      g.font = `600 30px ${TEXT}`;
      g.textAlign = 'right';
      g.fillText(`${p + 1}/${pages.length}쪽`, W - PAD, 84);
      g.textAlign = 'left';
    }
    g.fillStyle = MUTED;
    g.font = `400 26px ${TEXT}`;
    g.fillText(subtitle, PAD, 128, W - 2 * PAD);
    g.fillStyle = INK;
    g.fillRect(PAD, 150, W - 2 * PAD, 3);
    let y = HEAD;
    for (const r of pageRows) {
      for (let c = 0; c < COLS && r.first + c < bars.length; c++) {
        const i = r.first + c;
        drawBar(g, layouts[i], i + 1, PAD + c * cw, y, cw, r.height, { rootOf });
      }
      y += r.height;
    }
    g.fillStyle = MUTED;
    g.font = `400 20px ${TEXT}`;
    g.fillText('코드 따기 · 자동으로 딴 초안이니 귀로 확인하며 고쳐 쓰세요', PAD, H - 34, W - 2 * PAD);
    return canvas;
  });
}
