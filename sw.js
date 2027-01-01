const STABLE_VER = 25;
const BETA_VER = 156;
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
  './beta/js/utils/common.js',
  './beta/js/utils/session.js',
  './beta/js/utils/prefs.js',
  './beta/js/utils/markdown.js',
  './beta/js/player/cassette.js',
  './beta/js/core/ui.js',
  './beta/js/player/obsidian.js',
  './beta/js/core/audio/ambient-synth.js',
  './beta/js/core/audio/keepalive.js',
  './beta/js/core/audio/eq.js',
  './beta/js/core/audio/spatial.js',
  './beta/js/core/audio/sound.js',
  './beta/js/core/timers.js',
  './beta/js/core/clock/meditation.js',
  './beta/js/core/clock/alarm.js',
  './beta/js/core/clock/main.js',
  './beta/js/player/tts.js',
  './beta/js/jam/audio/theory.js',
  './beta/js/jam/audio/patterns.js',
  './beta/js/jam/audio/synth.js',
  './beta/js/jam/audio/engine.js',
  './beta/js/jam/view.js',
  './beta/js/jam/pad.js',
  './beta/js/jam/session.js',
  './beta/js/jam/zen.js',
  './beta/js/jam/events.js',
  './beta/js/jam/main.js',
  './beta/js/player/playlist.js',
  './beta/js/player/modes.js',
  './beta/js/player/main.js',
  './beta/js/player/gestures.js',
  './beta/js/player/library/storage.js',
  './beta/js/player/library/session-sync.js',
  './beta/js/player/library/main.js',
  './beta/js/core/hotkeys.js',
  './beta/js/player/bg-gestures.js',
  './beta/js/core/media-events.js',
  './beta/js/core/share-io.js',
  './beta/js/core/events.js',
  './beta/js/player/tapper.js',
  './beta/js/core/app.js',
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
