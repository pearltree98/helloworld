// Draws the chord chart as a PNG-ready canvas (1080 px wide, phone friendly),
// so it can be sent to someone who cannot open the app at all.

import { barChords } from '../dsp/bars.js';

export const COND = '"Barlow Condensed","Roboto Condensed","sans-serif-condensed","Arial Narrow",sans-serif';
const TEXT = '"IBM Plex Sans KR","Noto Sans KR","Apple SD Gothic Neo","Malgun Gothic",sans-serif';
const MINORISH = new Set(['min', 'm7', 'dim']);

/** Light colour for a chord's underline: hue follows the circle of fifths. */
export function chordHsl(root, quality) {
  if (root < 0) return null;
  const hue = ((root * 7) % 12) * 30 + 15;
  return MINORISH.has(quality) ? `hsl(${hue} 35% 72%)` : `hsl(${hue} 80% 70%)`;
}

/**
 * @param {Array} bars           from buildBars()
 * @param {object} o
 * @param {string} o.title
 * @param {string} o.subtitle
 * @param {(seg) => string} o.label   chord name for a segment (already transposed)
 * @param {(seg) => number} o.rootOf  displayed root for colouring
 * @param {HTMLCanvasElement} [o.canvas]
 */
export function drawChart(bars, { title, subtitle, label, rootOf, canvas = document.createElement('canvas') }) {
  const W = 1080, PAD = 56, COLS = 4, ROW = 118, HEAD = 176, FOOT = 84;
  const rows = Math.max(1, Math.ceil(bars.length / COLS));
  const H = HEAD + rows * ROW + FOOT;
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d');
  const ink = '#141414', muted = '#6b6b68';
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, W, H);
  g.textBaseline = 'alphabetic';

  g.fillStyle = ink;
  g.font = `700 46px ${TEXT}`;
  g.fillText(title, PAD, 84, W - 2 * PAD);
  g.fillStyle = muted;
  g.font = `400 26px ${TEXT}`;
  g.fillText(subtitle, PAD, 128, W - 2 * PAD);
  g.fillStyle = ink;
  g.fillRect(PAD, 150, W - 2 * PAD, 3);

  const cw = (W - 2 * PAD) / COLS;
  bars.forEach((bar, i) => {
    const x = PAD + (i % COLS) * cw;
    const y = HEAD + Math.floor(i / COLS) * ROW;
    g.fillStyle = ink;
    g.fillRect(x, y + 8, 3, ROW - 22);
    g.fillStyle = muted;
    g.font = `400 20px ${TEXT}`;
    g.fillText(String(i + 1), x + 12, y + 32);
    const n = bar.beats.length || 1;
    const items = barChords(bar);
    const prev = bars[i - 1];
    items.forEach((it, j) => {
      const seg = it.seg;
      const from = x + 12 + (it.beat / n) * (cw - 20);
      const to = x + 12 + ((items[j + 1]?.beat ?? n) / n) * (cw - 20);
      const cont = j === 0 && seg && prev && prev.beats[prev.beats.length - 1] === seg;
      g.fillStyle = cont ? muted : ink;
      g.font = `${cont ? 600 : 700} ${cont ? 34 : 46}px ${COND}`;
      g.fillText(label(seg), from, y + 84, Math.max(20, to - from - 8));
      const c = seg ? chordHsl(rootOf(seg), seg.quality) : null;
      if (c) {
        g.fillStyle = c;
        g.fillRect(from, y + 94, Math.max(8, to - from - 10), 6);
      }
    });
  });

  g.fillStyle = muted;
  g.font = `400 20px ${TEXT}`;
  g.fillText('코드 따기 · 자동으로 딴 초안이니 귀로 확인하며 고쳐 쓰세요', PAD, H - 34, W - 2 * PAD);
  return canvas;
}
