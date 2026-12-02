// Offline support for the hosted site: network first (so updates show up at
// once), the cached copy when there is no connection. test/site.test.js checks
// that every file the app loads is listed here.
const CACHE = 'chord-finder-v3';
const CORE = [
  './',
  'index.html',
  'manifest.webmanifest',
  'icons/icon-180.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'src/demo/synth.js',
  'src/dsp/analyze.js',
  'src/dsp/bars.js',
  'src/dsp/beats.js',
  'src/dsp/chords.js',
  'src/dsp/chroma.js',
  'src/dsp/fft.js',
  'src/dsp/key.js',
  'src/dsp/names.js',
  'src/dsp/skeleton.js',
  'src/dsp/spectrum.js',
  'src/live/live.js',
  'src/ui/app.js',
  'src/ui/image.js',
  'src/ui/video.js',
  'src/ui/youtube.js',
  'src/worker.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  // Downloads (the APK and the single-file copy) go straight to the network.
  const download = /\/chord-finder\.(apk|html)$/.test(url.pathname);
  if (req.method !== 'GET' || url.origin !== location.origin || download) return;
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }).then((hit) => hit || caches.match('index.html'))),
  );
});
