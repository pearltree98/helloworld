// Iterative radix-2 FFT for real input, using the "pack N reals into N/2
// complex values" trick so a frame costs one complex FFT of half the size.

const cache = new Map();

/** Returns a reusable FFT for frames of length n (power of two, >= 4). */
export function getFFT(n) {
  let f = cache.get(n);
  if (!f) {
    f = new RealFFT(n);
    cache.set(n, f);
  }
  return f;
}

export class RealFFT {
  constructor(n) {
    if (n < 4 || (n & (n - 1)) !== 0) throw new Error(`FFT size must be a power of two >= 4, got ${n}`);
    this.n = n;
    const h = n >> 1;
    this.h = h;
    // Bit-reversal permutation for the half-size complex FFT.
    this.rev = new Uint32Array(h);
    const bits = Math.log2(h);
    for (let i = 0; i < h; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
      this.rev[i] = r;
    }
    // Twiddles for the complex FFT of size h.
    this.cosH = new Float64Array(h >> 1);
    this.sinH = new Float64Array(h >> 1);
    for (let i = 0; i < h >> 1; i++) {
      this.cosH[i] = Math.cos((-2 * Math.PI * i) / h);
      this.sinH[i] = Math.sin((-2 * Math.PI * i) / h);
    }
    // Twiddles for the final real-split step (size n).
    this.cosN = new Float64Array(h);
    this.sinN = new Float64Array(h);
    for (let i = 0; i < h; i++) {
      this.cosN[i] = Math.cos((-2 * Math.PI * i) / n);
      this.sinN[i] = Math.sin((-2 * Math.PI * i) / n);
    }
    this.re = new Float64Array(h);
    this.im = new Float64Array(h);
  }

  /**
   * Magnitude spectrum of a real frame.
   * @param {ArrayLike<number>} x  length n (already windowed)
   * @param {Float32Array} out     length n/2 + 1, receives |X[k]|
   */
  magnitudes(x, out) {
    const { h, rev, re, im } = this;
    for (let i = 0; i < h; i++) {
      const j = rev[i];
      re[j] = x[2 * i];
      im[j] = x[2 * i + 1];
    }
    // Complex radix-2 butterflies.
    for (let size = 2; size <= h; size <<= 1) {
      const half = size >> 1;
      const step = h / size;
      for (let start = 0; start < h; start += size) {
        for (let k = 0; k < half; k++) {
          const wr = this.cosH[k * step];
          const wi = this.sinH[k * step];
          const a = start + k;
          const b = a + half;
          const tr = re[b] * wr - im[b] * wi;
          const ti = re[b] * wi + im[b] * wr;
          re[b] = re[a] - tr;
          im[b] = im[a] - ti;
          re[a] += tr;
          im[a] += ti;
        }
      }
    }
    // Split the half-size result into the spectrum of the real signal.
    out[0] = Math.abs(re[0] + im[0]);
    out[h] = Math.abs(re[0] - im[0]);
    for (let k = 1; k < h; k++) {
      const ar = re[k], ai = im[k];
      const br = re[h - k], bi = -im[h - k];
      const er = 0.5 * (ar + br), ei = 0.5 * (ai + bi);
      const orr = 0.5 * (ai - bi), oi = -0.5 * (ar - br);
      const wr = this.cosN[k], wi = this.sinN[k];
      const xr = er + orr * wr - oi * wi;
      const xi = ei + orr * wi + oi * wr;
      out[k] = Math.hypot(xr, xi);
    }
    return out;
  }
}

/** Periodic Hann window. */
export function hann(n) {
  const w = new Float32Array(n);
  for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n);
  return w;
}
