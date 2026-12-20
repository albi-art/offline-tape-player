import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { ROOT, readRepoFile, checkHtmlAssets, loadPlayerModule, registerCorePlayerTests } from './harness.mjs';

test('index.html, stable/index.html, sw.js, assets/vendor/qrcode.min.js, and manifest.webmanifest integrity', () => {
  checkHtmlAssets('index.html');
  checkHtmlAssets('stable/index.html');
  checkHtmlAssets('beta/index.html');

  for (const jsRel of ['sw.js', 'assets/vendor/qrcode.min.js', 'beta/js/ui.js', 'beta/js/modes.js', 'beta/js/app.js', 'beta/js/events.js']) {
    assert.doesNotThrow(() => new Function(readRepoFile(jsRel)), `Syntax error in ${jsRel}`);
  }

  const manifest = JSON.parse(readRepoFile('manifest.webmanifest'));
  assert.equal(manifest.display, 'standalone');
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 2);
  for (const icon of manifest.icons) {
    assert.ok(fs.existsSync(path.join(ROOT, icon.src)), `Missing manifest icon: ${icon.src}`);
  }

  const swSrc = readRepoFile('sw.js');
  const shellMatch = swSrc.match(/const APP_SHELL = \[([\s\S]*?)\];/);
  assert.ok(shellMatch, 'APP_SHELL not found in sw.js');
  const shellEntries = [...shellMatch[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  assert.ok(shellEntries.length >= 5);
  for (const entry of shellEntries) {
    const diskPath = entry.endsWith('/') ? path.join(ROOT, entry, 'index.html') : path.join(ROOT, entry);
    assert.ok(fs.existsSync(diskPath), `Missing APP_SHELL entry: ${entry} (${diskPath})`);
  }
});

test('v1/index.html archived snapshot preserves v2 prefs and removes version switcher and SW', () => {
  checkHtmlAssets('v1/index.html');
  const v1Html = readRepoFile('v1/index.html');
  assert.match(v1Html, /const PREFIX = 'tape_';/);
  assert.doesNotMatch(v1Html, /launcherVerBar|data-ver|betaOn|serviceWorker\.register/);
  assert.doesNotMatch(readRepoFile('sw.js'), /\bv1\//);

  const { api, window } = loadPlayerModule('v1/index.html');
  window.localStorage.setItem('tape_prefs', JSON.stringify({ beta: true, clock: true, minimal: true, vol: 0.8 }));
  api.setVolume(0.5, true);
  const saved = JSON.parse(window.localStorage.getItem('tape_prefs'));
  assert.equal(saved.beta, true);
  assert.equal(saved.clock, true);
  assert.equal(saved.minimal, true);
  assert.equal(saved.vol, 0.5);
});

registerCorePlayerTests(test, 'stable/index.html');

test('both player snapshots load the shared, cached version switcher', () => {
  for (const channel of ['stable', 'beta']) {
    const html = readRepoFile(`${channel}/index.html`);
    assert.match(html, /src="\.\.\/assets\/version\.js"/);
  }
  assert.match(readRepoFile('sw.js'), /'\.\/assets\/version\.js'/);
});

for (const channel of ['stable', 'beta']) {
  for (const protocol of ['https:', 'file:']) {
    test(`[${channel}] version switcher detects route, saves preferences and switches on ${protocol}`, () => {
      const makeElement = () => {
        const attrs = new Map();
        const classes = new Set();
        return {
          children: [],
          classList: { toggle: (name, enabled) => enabled ? classes.add(name) : classes.delete(name), contains: (name) => classes.has(name) },
          setAttribute: (name, value) => attrs.set(name, value),
          getAttribute: (name) => attrs.get(name),
          addEventListener(type, fn) { this[type] = fn; },
          append(child) { this.children.push(child); },
          prepend(child) { this.children.unshift(child); }
        };
      };
      const launcher = makeElement();
      const data = new Map([['tape_prefs', JSON.stringify({ vol: 0.42, beta: channel !== 'beta' })]]);
      let destination = null;
      const ctx = vm.createContext({
        console,
        document: { getElementById: () => launcher, createElement: makeElement },
        localStorage: { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) },
        location: { pathname: `/project/${channel}/index.html`, protocol, search: '?x=1', hash: '#s=abc', replace: (url) => { destination = url; } }
      });
      vm.runInContext(readRepoFile('assets/version.js'), ctx);
      assert.deepEqual(JSON.parse(data.get('tape_prefs')), { vol: 0.42, beta: channel === 'beta' });
      const [stable, beta] = launcher.children[0].children;
      assert.equal(stable.classList.contains('active'), channel === 'stable');
      assert.equal(beta.classList.contains('active'), channel === 'beta');
      assert.equal(stable.getAttribute('aria-pressed'), String(channel === 'stable'));
      assert.equal(beta.getAttribute('aria-pressed'), String(channel === 'beta'));
      (channel === 'stable' ? stable : beta).click();
      assert.equal(destination, null);
      (channel === 'stable' ? beta : stable).click();
      assert.equal(destination, `/project/${channel === 'stable' ? 'beta' : 'stable'}/${protocol === 'file:' ? 'index.html' : ''}?x=1#s=abc`);
    });
  }
}

test('version switcher reports storage errors without overwriting invalid preferences', () => {
  const errors = [];
  let written = false;
  const makeElement = () => ({
    children: [],
    classList: { toggle() {} },
    setAttribute() {},
    addEventListener() {},
    append(child) { this.children.push(child); },
    prepend(child) { this.children.unshift(child); }
  });
  const launcher = makeElement();
  const ctx = vm.createContext({
    console: { error: (...args) => errors.push(args) },
    document: { getElementById: () => launcher, createElement: makeElement },
    localStorage: { getItem: () => '{invalid', setItem: () => { written = true; } },
    location: { pathname: '/beta/', protocol: 'https:', search: '', hash: '' }
  });
  vm.runInContext(readRepoFile('assets/version.js'), ctx);
  assert.equal(written, false);
  assert.equal(errors.length, 1);
  assert.equal(launcher.children[0].children[0].textContent, 'Could not save version');
  assert.equal(launcher.children[0].children.length, 3);
});

for (const channel of ['stable', 'beta']) {
  test(`[${channel}] saving player preferences preserves legacy version selection`, () => {
    const { api, window } = loadPlayerModule(`${channel}/index.html`);
    window.localStorage.setItem('tape_prefs', JSON.stringify({ beta: true }));
    const library = window.TapeBeta.library.createLibraryController({
      el: api.el,
      KEYS: { prefs: 'tape_prefs' },
      ALLOWED_EXTS: new Set(),
      MODES: { MODE_NORMAL: 0, MODE_RANDOM_PLUS: 1, MODE_RADIO: 2 },
      state: { curVolume: 0.6 },
      ui: { setTip() {}, showToast() {} },
      clock: { getState: () => ({ analogClockOn: false, calendarOn: false }) }
    });
    library.savePrefs();
    assert.equal(JSON.parse(window.localStorage.getItem('tape_prefs')).beta, true);
  });
}

test('[stable/index.html] mobile white noise keepalive starts on pause, mutes on external interruption, and restores on resume/play', async () => {
  const { window, advanceTime } = loadPlayerModule('stable/index.html');
  const createdAudio = [];
  const gains = [];
  let audioCtxInstance = null;
  const mediaSession = { playbackState: 'none' };

  window.navigator = {
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
    mediaSession
  };
  window.matchMedia = () => ({ matches: true });
  window.URL = { createObjectURL: undefined };

  const origCreateElement = window.document.createElement.bind(window.document);
  window.document.createElement = (tag) => {
    const node = origCreateElement(tag);
    if (tag === 'audio') {
      const listeners = new Map();
      node.muted = false;
      node.volume = 1;
      node.loop = false;
      node.paused = true;
      node.addEventListener = (type, fn) => {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      };
      node.emit = (type) => {
        for (const fn of (listeners.get(type) || [])) fn({ type, target: node });
      };
      node.play = () => {
        node.paused = false;
        node.emit('play');
        return Promise.resolve();
      };
      node.pause = () => {
        node.paused = true;
        node.emit('pause');
      };
      createdAudio.push(node);
    }
    return node;
  };

  window.AudioContext = class {
    constructor() {
      this.state = 'running';
      this.currentTime = 0;
      this.sampleRate = 44100;
      this.destination = {};
      audioCtxInstance = this;
    }
    resume() { this.state = 'running'; return Promise.resolve(); }
    suspend() { this.state = 'suspended'; return Promise.resolve(); }
    createBuffer(channels, length, sampleRate) {
      const data = Array.from({ length: channels }, () => new Float32Array(length));
      return { numberOfChannels: channels, length, sampleRate, getChannelData: (ch) => data[ch] };
    }
    createBufferSource() { return { buffer: null, loop: false, connect() {}, start() {}, stop() {} }; }
    createBiquadFilter() { return { type: 'lowpass', frequency: { value: 0 }, Q: { value: 0 }, connect() {} }; }
    createGain() {
      const gain = {
        value: 0,
        cancelScheduledValues() {},
        setValueAtTime(v) { this.value = v; },
        linearRampToValueAtTime(v) { this.value = v; },
        setTargetAtTime(v) { this.value = v; }
      };
      gains.push(gain);
      return { gain, connect() {} };
    }
  };

  const mainAudio = { src: 'blob:track', paused: true, ended: false, volume: 1 };
  const state = { bgNoiseOn: false, bgNoiseVol: 0.5, applyingFolder: false, fadingToPause: false, sleepEndOfTrack: false };
  const sound = window.TapeBeta.sound.createSoundController({
    el: { audio: mainAudio },
    ICONS: {},
    state,
    ui: { showToast() {} },
    clock: { getState: () => ({ breathNoiseDucking: false, clockTimerNoiseDucking: false }), clearNoiseDuckFlags() {} },
    library: { savePrefs() {} }
  });

  sound.setBgNoise(true);
  await new Promise(setImmediate);
  assert.equal(createdAudio.length, 1);
  const keepalive = createdAudio[0];
  assert.equal(keepalive.loop, true);
  assert.equal(keepalive.muted, false);
  assert.equal(keepalive.paused, false);
  assert.equal(mediaSession.playbackState, 'playing');
  assert.ok(gains[0].value > 0);

  // External interruption on keepalive mutes white noise & suspends context
  keepalive.paused = true;
  keepalive.emit('pause');
  assert.equal(gains[0].value, 0);
  assert.equal(state.bgNoiseOn, true);
  assert.equal(sound.isAmbientPausedViaKeepalive(), true);
  assert.equal(mediaSession.playbackState, 'paused');
  advanceTime(150);
  assert.equal(audioCtxInstance.state, 'suspended');

  // External resume on keepalive restores noise & resumes context
  keepalive.paused = false;
  keepalive.emit('play');
  assert.equal(audioCtxInstance.state, 'running');
  assert.ok(gains[0].value > 0);
  assert.equal(mediaSession.playbackState, 'playing');

  // Main player resumes -> stops keepalive without muting noise
  mainAudio.paused = false;
  sound.onMainAudioPlay();
  assert.equal(keepalive.paused, true);
  assert.ok(gains[0].value > 0);
  assert.equal(sound.isAmbientKeepalivePlaying(), false);
  assert.equal(sound.isAmbientPausedViaKeepalive(), false);

  // External pause + disableAllAmbient turns off noise cleanly and stays silent on main play
  sound.markLocalMainPause();
  mainAudio.paused = true;
  sound.onMainAudioPause();
  await new Promise(setImmediate);
  sound.pauseAmbientKeepaliveExternal();
  assert.equal(sound.isAmbientPausedViaKeepalive(), true);
  sound.disableAllAmbient({ persist: false, silent: true, fadeMs: 50 });
  assert.equal(state.bgNoiseOn, false);
  assert.equal(sound.isAmbientPausedViaKeepalive(), false);
  mainAudio.paused = false;
  sound.onMainAudioPlay();
  assert.ok(gains[0].value <= 0.0001);
});

test('[stable/index.html] mediaSession nexttrack and previoustrack resume main track when keepalive is active', async () => {
  const { api, window } = loadPlayerModule('stable/index.html');
  window.Element = class Element {};
  const handlers = new Map();
  window.navigator = {
    mediaSession: { setActionHandler: (k, fn) => handlers.set(k, fn) }
  };

  let keepalivePlaying = false;
  let keepalivePaused = false;
  let stopKeepaliveCalls = 0;
  let disableAmbientArgs = [];
  let markLocalPauseCalls = 0;
  let prepareKeepaliveCalls = 0;
  let pauseExternalCalls = 0;
  let mainPlayCalls = 0;
  let mainPauseCalls = 0;
  const stepTrackCalls = [];
  api.el.audio.src = 'blob:track';
  api.el.audio.paused = true;
  api.el.audio.play = () => { mainPlayCalls++; api.el.audio.paused = false; return Promise.resolve(); };
  api.el.audio.pause = () => { mainPauseCalls++; api.el.audio.paused = true; };

  const noop = () => {};
  window.TapeBeta.events.bindEvents({
    el: api.el,
    ICONS: {},
    KEYS: { prefs: 'tape_prefs' },
    MODES: { MODE_NORMAL: 0, MODE_RANDOM_PLUS: 1, MODE_RADIO: 2 },
    state: { sleepPreset: '0', sleepWaitReturn: false, curVolume: 1, tracks: [], curIdx: -1, mode: 0 },
    ui: { showToast: noop, setTip: noop, bindTooltips: noop, closeQrPopup: noop },
    gestures: { bindVolumeControl: noop, bindPlaySpeedMenu: noop, bindSheetSleepBar: noop, bindStepSeek: noop },
    library: { persistCurrentProgress: noop },
    clock: { bindEvents: noop, getState: () => ({ analogClockOn: false, calendarOn: false, breathOn: false }), syncCompactClockSlot: noop },
    obsidian: { bindEvents: noop, closeObsidianModal: noop, openObsidianNote: noop },
    player: { stepTrack: (dir, play) => stepTrackCalls.push([dir, play]) },
    playlist: { updatePlaylistItem: noop },
    modes: { setMode: noop, setShuffle: noop, setLoop: noop },
    timers: { updateSleepBarUI: noop },
    sound: {
      isAmbientKeepalivePlaying: () => keepalivePlaying,
      isAmbientPausedViaKeepalive: () => keepalivePaused,
      disableAllAmbient: (opts) => { disableAmbientArgs.push(opts ? { ...opts } : opts); },
      stopAmbientKeepalive: () => { stopKeepaliveCalls++; keepalivePlaying = false; keepalivePaused = false; },
      markLocalMainPause: () => { markLocalPauseCalls++; },
      prepareAmbientKeepalive: () => { prepareKeepaliveCalls++; keepalivePlaying = true; },
      pauseAmbientKeepaliveExternal: () => { pauseExternalCalls++; keepalivePlaying = false; keepalivePaused = true; }
    },
    setSheets: noop
  });

  // 1st headset/lockscreen Pause while main track is playing -> marks local pause, pauses main, starts keepalive
  api.el.audio.paused = false;
  handlers.get('pause')();
  assert.equal(markLocalPauseCalls, 1);
  assert.equal(mainPauseCalls, 1);
  assert.equal(api.el.audio.paused, true);
  assert.equal(prepareKeepaliveCalls, 1);
  assert.equal(pauseExternalCalls, 0);

  // Desynced headset 'play' while keepalive is already playing -> pauses keepalive instead of resuming main track
  handlers.get('play')();
  assert.equal(pauseExternalCalls, 1);
  assert.equal(mainPlayCalls, 0);
  assert.equal(keepalivePlaying, false);
  assert.equal(keepalivePaused, true);

  // 2nd headset/lockscreen Pause while keepalive is playing -> pauses ambient too
  keepalivePaused = false;
  keepalivePlaying = true;
  handlers.get('pause')();
  assert.equal(pauseExternalCalls, 2);
  assert.equal(keepalivePlaying, false);
  assert.equal(keepalivePaused, true);

  // Keepalive playing + main track paused -> nexttrack stops keepalive and resumes main track WITHOUT disabling ambient
  keepalivePaused = false;
  keepalivePlaying = true;
  handlers.get('nexttrack')();
  await new Promise(setImmediate);
  assert.equal(stopKeepaliveCalls, 1);
  assert.equal(mainPlayCalls, 1);
  assert.equal(disableAmbientArgs.length, 0);
  assert.equal(stepTrackCalls.length, 0);

  // Keepalive externally paused + main track paused -> previoustrack disables ambient, stops keepalive, and resumes main track
  api.el.audio.paused = true;
  keepalivePaused = true;
  handlers.get('previoustrack')();
  await new Promise(setImmediate);
  assert.equal(stopKeepaliveCalls, 2);
  assert.equal(mainPlayCalls, 2);
  assert.deepEqual(disableAmbientArgs, [{ persist: false, silent: true, fadeMs: 50 }]);
  assert.equal(stepTrackCalls.length, 0);

  // Main track playing -> nexttrack/previoustrack switch tracks normally
  keepalivePlaying = true;
  api.el.audio.paused = false;
  handlers.get('nexttrack')();
  handlers.get('previoustrack')();
  assert.deepEqual(stepTrackCalls, [[1, true], [-1, true]]);
  assert.equal(mainPlayCalls, 2);

  // Main track paused, no keepalive active -> nexttrack/previoustrack switch tracks normally
  api.el.audio.paused = true;
  keepalivePlaying = false;
  keepalivePaused = false;
  handlers.get('nexttrack')();
  handlers.get('previoustrack')();
  assert.deepEqual(stepTrackCalls, [[1, true], [-1, true], [1, true], [-1, true]]);
  assert.equal(mainPlayCalls, 2);
});

test('[stable/index.html] selectTrack smoothly ducks white noise during track switch and restores on play or failure', async () => {
  const { api, window, advanceTime } = loadPlayerModule('stable/index.html');
  const gains = [];
  window.navigator = {
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
    mediaSession: { playbackState: 'none' }
  };
  window.matchMedia = () => ({ matches: true });
  window.URL = { createObjectURL: (f) => `blob:${f?.name || 'wav'}`, revokeObjectURL: () => {} };
  const origCreateElement = window.document.createElement.bind(window.document);
  window.document.createElement = (tag) => {
    const node = origCreateElement(tag);
    if (tag === 'audio') {
      const listeners = new Map();
      node.muted = false; node.volume = 1; node.loop = false; node.paused = true;
      node.addEventListener = (t, fn) => { if (!listeners.has(t)) listeners.set(t, []); listeners.get(t).push(fn); };
      node.play = () => { node.paused = false; for (const fn of (listeners.get('play') || [])) fn({ type: 'play' }); return Promise.resolve(); };
      node.pause = () => { node.paused = true; for (const fn of (listeners.get('pause') || [])) fn({ type: 'pause' }); };
    }
    return node;
  };
  window.AudioContext = class {
    constructor() { this.state = 'running'; this.currentTime = 0; this.sampleRate = 44100; this.destination = {}; }
    resume() { this.state = 'running'; return Promise.resolve(); }
    suspend() { this.state = 'suspended'; return Promise.resolve(); }
    createBuffer(c, l, sr) { const d = Array.from({ length: c }, () => new Float32Array(l)); return { numberOfChannels: c, length: l, sampleRate: sr, getChannelData: (i) => d[i] }; }
    createBufferSource() { return { buffer: null, loop: false, connect() {}, start() {}, stop() {} }; }
    createBiquadFilter() { return { type: 'lowpass', frequency: { value: 0 }, Q: { value: 0 }, connect() {} }; }
    createGain() {
      const gain = { value: 0, cancelScheduledValues() {}, setValueAtTime(v) { this.value = v; }, linearRampToValueAtTime(v) { this.value = v; }, setTargetAtTime(v) { this.value = v; } };
      gains.push(gain);
      return { gain, connect() {} };
    }
  };

  const noop = () => {};
  let rejectNextPlay = false;
  const audio = api.el.audio;
  audio.paused = false;
  audio.src = 'blob:t1.mp3';
  const state = {
    bgNoiseOn: false, bgNoiseVol: 0.5, applyingFolder: false, fadingToPause: false, sleepEndOfTrack: false,
    curVolume: 1, curSpeed: 1, curIdx: 0, progressCache: {}, radioOn: false, shuffleOn: false, minimalView: false, appClean: false,
    tracks: [
      { id: 't1', name: 't1.mp3', file: { name: 't1.mp3' }, duration: 100 },
      { id: 't2', name: 't2.mp3', file: { name: 't2.mp3' }, duration: 100 }
    ]
  };
  const sound = window.TapeBeta.sound.createSoundController({
    el: api.el, ICONS: {}, state, ui: { showToast: noop },
    clock: { getState: () => ({ breathNoiseDucking: false, clockTimerNoiseDucking: false }), clearNoiseDuckFlags: noop },
    library: { savePrefs: noop }
  });
  audio.pause = () => { audio.paused = true; sound.onMainAudioPause(); };
  audio.play = () => {
    if (rejectNextPlay) return Promise.reject(new Error('play failed'));
    audio.paused = false;
    sound.onMainAudioPlay();
    return Promise.resolve();
  };
  const player = window.TapeBeta.player.createPlayerController({
    el: api.el, ICONS: {}, MODES: { MODE_NORMAL: 0, MODE_RANDOM_PLUS: 1, MODE_RADIO: 2 }, state,
    ui: { setTip: noop, showToast: noop }, sound,
    clock: { getState: () => ({ breathDucking: false, clockTimerDucking: false }), syncCompactClockSlot: noop },
    library: { saveLastTrack: noop, getRadioRefTs: () => null, getInitTrackOffset: () => 0, resolveEffectivePos: (t) => t },
    modes: { syncAudioLoopToRadio: noop },
    playlist: { updateCountUI: noop, updatePlaylistItem: noop, renderTapeArc: noop },
    timers: { isStopwatchRunning: () => false }
  });

  sound.setBgNoise(true);
  await new Promise(setImmediate);
  assert.ok(gains[0].value > 0);

  // Switch Track 1 -> Track 2: noise fades out, keepalive does not start
  player.selectTrack(1, true, false);
  await new Promise(setImmediate);
  assert.equal(gains[0].value, 0);
  assert.equal(sound.isAmbientKeepalivePlaying(), false);

  // Track 2 calls play() (onplay): noise stays muted until onplaying + 1200ms
  audio.duration = 100;
  audio.onloadedmetadata();
  await new Promise(setImmediate);
  assert.equal(gains[0].value, 0);
  assert.equal(sound.isAmbientKeepalivePlaying(), false);

  sound.onMainAudioPlaying();
  advanceTime(1199);
  assert.equal(gains[0].value, 0);
  advanceTime(1);
  assert.ok(gains[0].value > 0);
  assert.equal(sound.isAmbientKeepalivePlaying(), false);

  // Rapid skip during settle window resets the 1200ms delay
  player.selectTrack(0, true, false);
  audio.onloadedmetadata();
  sound.onMainAudioPlaying();
  advanceTime(800);
  assert.equal(gains[0].value, 0);
  player.selectTrack(1, true, false);
  audio.onloadedmetadata();
  sound.onMainAudioPlaying();
  advanceTime(800);
  assert.equal(gains[0].value, 0);
  advanceTime(400);
  assert.ok(gains[0].value > 0);

  // Play rejection restores noise and starts keepalive
  rejectNextPlay = true;
  player.selectTrack(0, true, false);
  assert.equal(gains[0].value, 0);
  audio.onloadedmetadata();
  await new Promise(setImmediate);
  assert.ok(gains[0].value > 0);
  assert.equal(sound.isAmbientKeepalivePlaying(), true);

  // Timeout restores noise if onplaying never arrives (5000ms)
  audio.paused = false;
  sound.onMainAudioPlay();
  player.selectTrack(1, true, false);
  assert.equal(gains[0].value, 0);
  advanceTime(4999);
  assert.equal(gains[0].value, 0);
  advanceTime(1);
  await new Promise(setImmediate);
  assert.ok(gains[0].value > 0);
  assert.equal(sound.isAmbientKeepalivePlaying(), true);
});
