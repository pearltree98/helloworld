// Runs the slow feature extraction off the main thread.
import { extractFeatures } from './dsp/analyze.js';

self.onmessage = (e) => {
  const { pcm, sr } = e.data;
  try {
    let last = 0;
    const features = extractFeatures(pcm, sr, {
      onProgress: (p) => {
        if (p - last >= 0.02 || p === 1) {
          last = p;
          self.postMessage({ type: 'progress', value: p });
        }
      },
    });
    self.postMessage({ type: 'done', features });
  } catch (err) {
    self.postMessage({ type: 'error', message: String(err?.message || err) });
  }
};
