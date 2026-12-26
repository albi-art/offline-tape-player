const STABLE_VER = 25;
const BETA_VER = 113;
const CACHE_NAME = `offline-tape-player-s${STABLE_VER}-b${BETA_VER}`;
const APP_SHELL = [
  './',
  './index.html',
  './stable/',
  './stable/index.html',
  './stable/css/base.css',
  './stable/css/clock.css',
  './stable/css/player.css',
  './stable/css/sheets.css',
  './stable/css/overlays.css',
  './stable/js/utils.js',
  './stable/js/session.js',
  './stable/js/markdown.js',
  './stable/js/cassette.js',
  './stable/js/ui.js',
  './stable/js/obsidian.js',
  './stable/js/ambient-synth.js',
  './stable/js/keepalive.js',
  './stable/js/eq.js',
  './stable/js/spatial.js',
  './stable/js/sound.js',
  './stable/js/timers.js',
  './stable/js/clock.js',
  './stable/js/playlist.js',
  './stable/js/modes.js',
  './stable/js/player.js',
  './stable/js/gestures.js',
  './stable/js/library.js',
  './stable/js/hotkeys.js',
  './stable/js/bg-gestures.js',
  './stable/js/media-events.js',
  './stable/js/share-io.js',
  './stable/js/events.js',
  './stable/js/app.js',
  './beta/',
  './beta/index.html',
  './beta/css/base.css',
  './beta/css/clock.css',
  './beta/css/player.css',
  './beta/css/sheets.css',
  './beta/css/overlays.css',
  './beta/css/jam.css',
  './beta/js/utils.js',
  './beta/js/session.js',
  './beta/js/markdown.js',
  './beta/js/cassette.js',
  './beta/js/ui.js',
  './beta/js/obsidian.js',
  './beta/js/ambient-synth.js',
  './beta/js/keepalive.js',
  './beta/js/eq.js',
  './beta/js/spatial.js',
  './beta/js/sound.js',
  './beta/js/timers.js',
  './beta/js/clock.js',
  './beta/js/tts.js',
  './beta/js/jam-audio.js',
  './beta/js/jam.js',
  './beta/js/playlist.js',
  './beta/js/modes.js',
  './beta/js/player.js',
  './beta/js/gestures.js',
  './beta/js/library.js',
  './beta/js/hotkeys.js',
  './beta/js/bg-gestures.js',
  './beta/js/media-events.js',
  './beta/js/share-io.js',
  './beta/js/events.js',
  './beta/js/app.js',
  './assets/version.js',
  './assets/vendor/qrcode.min.js',
  './manifest.webmanifest',
  './assets/icons/icon.svg',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => Promise.all(APP_SHELL.map((url) =>
        fetch(url, { cache: 'no-cache' }).then((res) => {
          if (!res.ok) throw new Error(`SW precache failed: ${url} (${res.status})`);
          return cache.put(url, res);
        })
      )))
  );
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
  else if (event.data?.type === 'GET_VERSIONS' && event.ports?.[0]) {
    event.ports[0].postMessage({ stable: STABLE_VER, beta: BETA_VER });
  }
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Cache-first against the active atomic CACHE_NAME (instant load, no HTML/CSS mismatch);
  // updates arrive atomically when CACHE_NAME is bumped in sw.js.
  event.respondWith(
    caches.open(CACHE_NAME).then((cache) =>
      cache.match(req, { ignoreSearch: true }).then((cached) => {
        if (cached) return cached;
        return fetch(req, { cache: 'no-cache' })
          .then((res) => {
            if (res && res.ok) cache.put(req, res.clone()).catch(() => { });
            return res;
          })
          .catch(() => cache.match('./index.html'));
      })
    )
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification?.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const client of list) {
        if ('focus' in client) return client.focus();
      }
      return self.clients.openWindow?.('./');
    })
  );
});
