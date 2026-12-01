// Draws the chord chart as PNG-ready pages (1080 px wide, each page about one
// phone screen tall), for people who can only receive pictures.

import { barChords } from '../dsp/bars.js';

export const COND = '"Barlow Condensed","Roboto Condensed","sans-serif-condensed","Arial Narrow",sans-serif';
export const TEXT = '"IBM Plex Sans KR","Noto Sans KR","Apple SD Gothic Neo","Malgun Gothic",sans-serif';
export const INK = '#141414';
export const MUTED = '#6b6b68';
export const ACCENT = '#d62a17';
const MINORISH = new Set(['min', 'm7', 'dim']);
const ROWS_PER_PAGE = 12; // 48 bars: 1080×1676, roughly a phone screen

/** Light colour for a chord's underline: hue follows the circle of fifths. */
export function chordHsl(root, quality) {
  if (root < 0) return null;
  const hue = ((root * 7) % 12) * 30 + 15;
  return MINORISH.has(quality) ? `hsl(${hue} 35% 72%)` : `hsl(${hue} 80% 70%)`;
}

/**
 * One bar cell: bar line, number, chord names placed by beat, colour underline.
 * `s` scales every size (1 = 118 px tall row).
 */
export function drawBar(g, bar, prevBar, number, x, y, cw, { label, rootOf, s = 1, highlight = false }) {
  const row = 118 * s;
  if (highlight) {
    g.fillStyle = 'rgba(214,42,23,0.12)';
    g.fillRect(x, y, cw - 6 * s, row - 8 * s);
  }
  g.fillStyle = INK;
  g.fillRect(x, y + 8 * s, 3 * s, row - 22 * s);
  g.fillStyle = MUTED;
  g.font = `400 ${20 * s}px ${TEXT}`;
  g.fillText(String(number), x + 12 * s, y + 32 * s);
  const n = bar.beats.length || 1;
  const items = barChords(bar);
  const inner = cw - 20 * s;
  items.forEach((it, j) => {
    const seg = it.seg;
    const from = x + 12 * s + (it.beat / n) * inner;
    const to = x + 12 * s + ((items[j + 1]?.beat ?? n) / n) * inner;
    const cont = j === 0 && seg && prevBar && prevBar.beats[prevBar.beats.length - 1] === seg;
    g.fillStyle = cont ? MUTED : INK;
    g.font = `${cont ? 600 : 700} ${(cont ? 34 : 46) * s}px ${COND}`;
    g.fillText(label(seg), from, y + 84 * s, Math.max(20 * s, to - from - 8 * s));
    const c = seg ? chordHsl(rootOf(seg), seg.quality) : null;
    if (c) {
      g.fillStyle = c;
      g.fillRect(from, y + 94 * s, Math.max(8 * s, to - from - 10 * s), 6 * s);
    }
  });
}

/**
 * @returns {HTMLCanvasElement[]} one canvas per page
 * @param {Array} bars  from buildBars()
 * @param {{title:string, subtitle:string, label:(seg)=>string, rootOf:(seg)=>number}} o
 */
export function drawChartPages(bars, { title, subtitle, label, rootOf, makeCanvas = () => document.createElement('canvas') }) {
  const W = 1080, PAD = 56, COLS = 4, ROW = 118, HEAD = 176, FOOT = 84;
  const perPage = ROWS_PER_PAGE * COLS;
  const pages = Math.max(1, Math.ceil(bars.length / perPage));
  const out = [];
  for (let p = 0; p < pages; p++) {
    const slice = bars.slice(p * perPage, (p + 1) * perPage);
    const rows = Math.max(1, Math.ceil(slice.length / COLS));
    const H = HEAD + rows * ROW + FOOT;
    const canvas = makeCanvas();
    canvas.width = W;
    canvas.height = H;
    const g = canvas.getContext('2d');
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, W, H);
    g.fillStyle = INK;
    g.font = `700 46px ${TEXT}`;
    g.fillText(title, PAD, 84, W - 2 * PAD - (pages > 1 ? 120 : 0));
    if (pages > 1) {
      g.fillStyle = MUTED;
      g.font = `600 30px ${TEXT}`;
      g.textAlign = 'right';
      g.fillText(`${p + 1}/${pages}쪽`, W - PAD, 84);
      g.textAlign = 'left';
    }
    g.fillStyle = MUTED;
    g.font = `400 26px ${TEXT}`;
    g.fillText(subtitle, PAD, 128, W - 2 * PAD);
    g.fillStyle = INK;
    g.fillRect(PAD, 150, W - 2 * PAD, 3);
    const cw = (W - 2 * PAD) / COLS;
    slice.forEach((bar, k) => {
      const i = p * perPage + k;
      drawBar(g, bar, bars[i - 1], i + 1, PAD + (k % COLS) * cw, HEAD + Math.floor(k / COLS) * ROW, cw, { label, rootOf });
    });
    g.fillStyle = MUTED;
    g.font = `400 20px ${TEXT}`;
    g.fillText('코드 따기 · 자동으로 딴 초안이니 귀로 확인하며 고쳐 쓰세요', PAD, H - 34, W - 2 * PAD);
    out.push(canvas);
  }
  return out;
}
