// YouTube links. The video plays in YouTube's own embedded player (the way
// YouTube allows other sites to show videos); while it plays, the app listens:
// this tab's sound on a computer (screen-share with "share tab audio"), the
// microphone on a phone. Nothing is downloaded and the sound is not saved:
// it is analysed in memory like a file the person opened.

/** The 11-character video id from any usual YouTube link, or null. */
export function parseYouTubeId(text) {
  const s = String(text || '').trim();
  if (/^[\w-]{11}$/.test(s)) return s;
  let u;
  try {
    u = new URL(/^[a-z]+:\/\//i.test(s) ? s : `https://${s}`);
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^(www|m|music)\./, '');
  let id = null;
  if (host === 'youtu.be') id = u.pathname.split('/')[1];
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (u.pathname === '/watch') id = u.searchParams.get('v');
    else id = (u.pathname.match(/^\/(?:shorts|embed|live|v)\/([\w-]{11})/) || [])[1];
  }
  return id && /^[\w-]{11}$/.test(id) ? id : null;
}

let api = null;
/** Loads YouTube's IFrame Player API once. */
export function loadYouTubeApi() {
  if (globalThis.YT?.Player) return Promise.resolve(globalThis.YT);
  if (!api) {
    api = new Promise((resolve, reject) => {
      const prev = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => { prev?.(); resolve(window.YT); };
      const tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      tag.async = true;
      tag.onerror = () => { api = null; reject(new Error('유튜브에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요.')); };
      document.head.append(tag);
      setTimeout(() => reject(new Error('유튜브가 응답하지 않습니다. 잠시 뒤 다시 해 보세요.')), 20000);
    });
  }
  return api;
}

const PLAYER_ERRORS = {
  2: '영상 주소가 올바르지 않습니다.',
  5: '이 브라우저에서 영상을 재생하지 못했습니다.',
  100: '영상을 찾을 수 없습니다(삭제됐거나 비공개).',
  101: '이 영상은 다른 사이트에서 재생하지 못하게 설정돼 있습니다. 다른 영상(가사 영상, 커버 영상 등)을 찾아보세요.',
  150: '이 영상은 다른 사이트에서 재생하지 못하게 설정돼 있습니다. 다른 영상(가사 영상, 커버 영상 등)을 찾아보세요.',
};

/** Creates the embedded player; resolves once it is ready. onState(code), onError(message). */
export async function createPlayer(el, videoId, { onState, onError }) {
  const YT = await loadYouTubeApi();
  return new Promise((resolve) => {
    const player = new YT.Player(el, {
      videoId,
      width: '100%',
      height: '100%',
      playerVars: { playsinline: 1, rel: 0 },
      events: {
        onReady: () => resolve(player),
        onStateChange: (e) => onState(e.data),
        onError: (e) => onError(PLAYER_ERRORS[e.data] || `영상을 재생하지 못했습니다 (오류 ${e.data}).`),
      },
    });
  });
}

/** Whether this browser can listen to its own tab (desktop Chrome/Edge). */
export function canCaptureTab() {
  return !!navigator.mediaDevices?.getDisplayMedia && !matchMedia('(pointer: coarse)').matches;
}

const RAW = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };

/** Opens the sound source: 'tab' (screen-share this tab with its audio) or 'mic'. */
export async function openSource(kind) {
  if (kind === 'mic') return navigator.mediaDevices.getUserMedia({ audio: RAW });
  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: true, // browsers require it; only the sound is kept
    audio: RAW,
    preferCurrentTab: true,
    selfBrowserSurface: 'include',
    surfaceSwitching: 'exclude',
    systemAudio: 'exclude',
  });
  stream.getVideoTracks().forEach((t) => t.stop());
  if (!stream.getAudioTracks().length) {
    const err = new Error('no-audio');
    err.name = 'NoAudio';
    throw err;
  }
  return stream;
}

/**
 * Collects mono samples from a stream while `recording` is true (the page sets
 * it from the player's state, so pauses and buffering are skipped and the
 * collected sound stays in step with the video).
 */
export class PcmRecorder {
  constructor(stream) {
    this.stream = stream;
    this.ctx = new AudioContext();
    this.chunks = [];
    this.length = 0;
    this.level = 0;
    this.recording = false;
    const src = this.ctx.createMediaStreamSource(stream);
    const proc = this.ctx.createScriptProcessor(4096, 2, 1);
    const mute = this.ctx.createGain();
    mute.gain.value = 0; // keep the graph running without playing the sound twice
    src.connect(proc);
    proc.connect(mute);
    mute.connect(this.ctx.destination);
    proc.onaudioprocess = (e) => {
      const b = e.inputBuffer;
      const n = b.length;
      const out = new Float32Array(n);
      for (let c = 0; c < b.numberOfChannels; c++) {
        const d = b.getChannelData(c);
        for (let i = 0; i < n; i++) out[i] += d[i] / b.numberOfChannels;
      }
      let e2 = 0;
      for (let i = 0; i < n; i++) e2 += out[i] * out[i];
      this.level = Math.sqrt(e2 / n);
      if (this.recording) {
        this.chunks.push(out);
        this.length += n;
      }
    };
    this.proc = proc;
  }

  get sampleRate() { return this.ctx.sampleRate; }
  get seconds() { return this.length / this.ctx.sampleRate; }
  start() { return this.ctx.resume(); }

  /** Stops listening and returns everything collected. */
  async finish() {
    this.recording = false;
    this.proc.onaudioprocess = null;
    this.stream.getTracks().forEach((t) => t.stop());
    const pcm = new Float32Array(this.length);
    let o = 0;
    for (const c of this.chunks) { pcm.set(c, o); o += c.length; }
    this.chunks = [];
    const sampleRate = this.ctx.sampleRate;
    await this.ctx.close();
    return { pcm, sampleRate };
  }
}

/** Resamples mono PCM (e.g. 48 kHz from a recorder) to `to` Hz. */
export async function resample(pcm, from, to) {
  if (from === to) return pcm;
  const off = new OfflineAudioContext(1, Math.max(1, Math.ceil((pcm.length * to) / from)), to);
  const buf = off.createBuffer(1, pcm.length, from);
  buf.copyToChannel(pcm, 0);
  const src = off.createBufferSource();
  src.buffer = buf;
  src.connect(off.destination);
  src.start();
  return (await off.startRendering()).getChannelData(0);
}
