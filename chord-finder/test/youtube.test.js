import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseYouTubeId } from '../src/ui/youtube.js';

test('YouTube links of every usual shape give the video id', () => {
  const id = 'dQw4w9WgXcQ';
  for (const link of [
    `https://www.youtube.com/watch?v=${id}`,
    `https://youtube.com/watch?v=${id}&t=42s&list=PL123`,
    `https://m.youtube.com/watch?v=${id}`,
    `https://music.youtube.com/watch?v=${id}&si=abc`,
    `https://youtu.be/${id}`,
    `https://youtu.be/${id}?si=xyz&t=10`,
    `youtu.be/${id}`,
    `https://www.youtube.com/shorts/${id}`,
    `https://www.youtube.com/embed/${id}?start=3`,
    `https://www.youtube.com/live/${id}`,
    `  ${id}  `,
  ]) assert.equal(parseYouTubeId(link), id, link);
});

test('non-YouTube or malformed links are rejected', () => {
  for (const bad of ['', 'hello', 'https://vimeo.com/123456', 'https://www.youtube.com/watch?v=short', 'https://youtube.com/channel/UC123', 'https://evil.com/watch?v=dQw4w9WgXcQ']) {
    assert.equal(parseYouTubeId(bad), null, bad);
  }
});
