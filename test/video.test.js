// What the play-along video shows at a given moment (the drawing itself is
// checked in a browser by tools/check-offline.cjs --video).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { frameState } from '../src/ui/video.js';
import { buildBars } from '../src/dsp/bars.js';

const grid = Array.from({ length: 17 }, (_, i) => 1 + i * 0.5); // beats from 1.0 s, 0.5 s apart
grid.unshift(0);
const N0 = { start: 0, end: 1, root: -1, quality: 'N' };
const C = { start: 1, end: 3, root: 0, quality: 'maj' };
const G = { start: 3, end: 5, root: 7, quality: 'maj' };
const Am = { start: 5, end: 9, root: 9, quality: 'min' };
const segs = [N0, C, G, Am];
const bars = buildBars(grid, segs, { offset: 1 }); // bar 1 starts at 1.0 s

test('before the music: shows the first chord as "about to start"', () => {
  const st = frameState(0.3, segs, bars);
  assert.equal(st.seg, C);
  assert.equal(st.preroll, true);
  assert.equal(st.next, G);
});

test('mid-chord: current, next, beat and countdown', () => {
  const st = frameState(3.6, segs, bars); // G, second beat of bar 2
  assert.equal(st.seg, G);
  assert.equal(st.next, Am);
  assert.equal(bars[st.bar].start, 3);
  assert.equal(st.beat, 1);
  assert.ok(Math.abs(st.remain - 0.7) < 1e-9);
});

test('last chord has no next', () => {
  const st = frameState(8.5, segs, bars);
  assert.equal(st.seg, Am);
  assert.equal(st.next, null);
});
