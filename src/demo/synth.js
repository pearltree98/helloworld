// Small additive synthesiser that renders a chord progression with known
// ground truth: chord pad, bass, a wandering melody (non-chord tones included)
// and a drum kit. Used by the tests and by the "demo song" button.

import { QUALITIES } from '../dsp/chords.js';
import { parseChord } from '../dsp/names.js';

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const mod12 = (x) => ((x % 12) + 12) % 12;

/**
 * @param {object} o
 * @param {Array<string|{chord:string,beats:number}>} o.progression e.g. ['C','G','Am','F']
 * @returns {{pcm: Float32Array, sr: number, truth: Array<{start,end,root,quality}>}}
 */
export function renderProgression({
  progression = ['C', 'G', 'Am', 'F'],
  beatsPerChord = 4,
  repeats = 2,
  bpm = 100,
  sr = 22050,
  tuningCents = 0,
  leadIn = 0.5,
  drums = true,
  melody = true,
  noise = 0.002,
  seed = 1,
} = {}) {
  const rnd = mulberry32(seed);
  const items = [];
  for (let r = 0; r < repeats; r++) {
    for (const p of progression) {
      const { chord, beats } = typeof p === 'string' ? { chord: p, beats: beatsPerChord } : p;
      items.push({ ...parseChord(chord), beats });
    }
  }
  const spb = 60 / bpm;
  const totalBeats = items.reduce((s, x) => s + x.beats, 0);
  const duration = leadIn + totalBeats * spb + 1.5;
  const pcm = new Float32Array(Math.ceil(duration * sr));
  const tune = 2 ** (tuningCents / 1200);
  const hz = (midi) => 440 * 2 ** ((midi - 69) / 12) * tune;

  const tone = (t0, midi, amp, { dur = 1.5, decay = 0.8, harmonics = 8, tilt = 1.4 } = {}) => {
    const f0 = hz(midi);
    const s0 = Math.floor(t0 * sr);
    const n = Math.min(pcm.length - s0, Math.floor(dur * sr));
    for (let h = 1; h <= harmonics; h++) {
      const f = f0 * h;
      if (f > sr / 2 - 500) break;
      const a = amp / h ** tilt;
      const d = decay / (1 + 0.3 * (h - 1));
      const w = (2 * Math.PI * f) / sr;
      const ph = rnd() * 2 * Math.PI;
      for (let i = 0; i < n; i++) {
        const t = i / sr;
        const env = Math.min(1, t / 0.006) * Math.exp(-t / d) * (i > n - 200 ? (n - i) / 200 : 1);
        pcm[s0 + i] += a * env * Math.sin(w * i + ph);
      }
    }
  };
  const noiseHit = (t0, amp, decay, bright) => {
    const s0 = Math.floor(t0 * sr);
    const n = Math.min(pcm.length - s0, Math.floor(decay * 6 * sr));
    let prev = 0;
    for (let i = 0; i < n; i++) {
      const w = rnd() * 2 - 1;
      const v = bright ? w - prev : w; // first difference ≈ high-pass
      prev = w;
      pcm[s0 + i] += amp * v * Math.exp(-i / sr / decay);
    }
  };
  const kick = (t0) => {
    const s0 = Math.floor(t0 * sr);
    const n = Math.min(pcm.length - s0, Math.floor(0.3 * sr));
    let ph = 0;
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      ph += (2 * Math.PI * (45 + 110 * Math.exp(-t / 0.03))) / sr;
      pcm[s0 + i] += 0.8 * Math.sin(ph) * Math.exp(-t / 0.12);
    }
  };

  const truth = [];
  if (leadIn > 0) truth.push({ start: 0, end: leadIn, root: -1, quality: 'N' });
  let beat = 0;
  for (const it of items) {
    const start = leadIn + beat * spb;
    truth.push({ start, end: start + it.beats * spb, root: it.root, quality: it.quality });
    if (it.root >= 0) {
      const ivs = QUALITIES[it.quality].intervals;
      const padRoot = 55 + mod12(it.root - 55); // G3..F#4
      const bassRoot = 36 + mod12(it.root - 36); // C2..B2
      const scale = [0, 2, 4, 5, 7, 9, 11];
      for (let b = 0; b < it.beats; b++) {
        const t = start + b * spb;
        for (const iv of ivs) tone(t, padRoot + iv, 0.12, { dur: spb + 0.05, decay: 0.9 });
        if (b % 2 === 0) tone(t, bassRoot, 0.3, { dur: 2 * spb, decay: 0.6, harmonics: 6, tilt: 1.2 });
        if (melody && rnd() < 0.8) {
          // 70% chord tones, 30% scale tones relative to the chord root.
          const iv = rnd() < 0.7 ? ivs[Math.floor(rnd() * ivs.length)] : scale[Math.floor(rnd() * scale.length)];
          tone(t, 72 + mod12(it.root + iv - 72) + (rnd() < 0.3 ? 12 : 0), 0.1, { dur: spb, decay: 0.5, harmonics: 5, tilt: 2 });
        }
        if (drums) {
          const bar = (beat + b) % 4;
          if (bar === 0 || bar === 2) kick(t);
          else noiseHit(t, 0.25, 0.08, false);
          noiseHit(t, 0.08, 0.02, true);
          noiseHit(t + spb / 2, 0.06, 0.02, true);
        }
      }
    }
    beat += it.beats;
  }
  truth.push({ start: leadIn + beat * spb, end: duration, root: -1, quality: 'N' });

  let peak = 0;
  for (let i = 0; i < pcm.length; i++) {
    if (noise) pcm[i] += noise * (rnd() * 2 - 1);
    peak = Math.max(peak, Math.abs(pcm[i]));
  }
  if (peak > 0) for (let i = 0; i < pcm.length; i++) pcm[i] *= 0.9 / peak;
  return { pcm, sr, truth, bpm };
}

/** 16-bit PCM WAV bytes (for saving test files). */
export function toWav(pcm, sr) {
  const buf = new ArrayBuffer(44 + pcm.length * 2);
  const v = new DataView(buf);
  const str = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF'); v.setUint32(4, 36 + pcm.length * 2, true); str(8, 'WAVE');
  str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i])) * 32767, true);
  return new Uint8Array(buf);
}
