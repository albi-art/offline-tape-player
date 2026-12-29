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

  for (const jsRel of ['sw.js', 'assets/vendor/qrcode.min.js', 'beta/js/core/ui.js', 'beta/js/player/modes.js', 'beta/js/core/app.js', 'beta/js/core/events.js']) {
    assert.doesNotThrow(() => new Function(readRepoFile(jsRel)), `Syntax error in ${jsRel}`);
  }

  const manifest = JSON.parse(readRepoFile('manifest.webmanifest'));
  assert.equal(manifest.display, 'fullscreen');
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
      const infoVerBtn = makeElement();
      infoVerBtn.hidden = true;
      const data = new Map([['tape_prefs', JSON.stringify({ vol: 0.42, beta: channel !== 'beta' })]]);
      let destination = null;
      const ctx = vm.createContext({
        console,
        document: { getElementById: (id) => (id === 'infoVersionBtn' ? infoVerBtn : launcher), createElement: makeElement },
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
      const expectedDest = `/project/${channel === 'stable' ? 'beta' : 'stable'}/${protocol === 'file:' ? 'index.html' : ''}?x=1#s=abc`;
      (channel === 'stable' ? beta : stable).click();
      assert.equal(destination, expectedDest);
      destination = null;
      const other = channel === 'stable' ? 'beta' : 'stable';
      assert.equal(infoVerBtn.hidden, false);
      assert.equal(infoVerBtn.textContent, `${channel} → ${other}`);
      infoVerBtn.click();
      assert.equal(destination, expectedDest);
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
  let toggleAmbientCalls = 0;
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
      toggleAmbientFromHeadset: () => { toggleAmbientCalls++; keepalivePlaying = false; keepalivePaused = true; return true; }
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
  assert.equal(toggleAmbientCalls, 0);

  // Desynced headset 'play' while keepalive is already playing -> routes through toggleAmbientFromHeadset instead of resuming main track
  handlers.get('play')();
  assert.equal(toggleAmbientCalls, 1);
  assert.equal(mainPlayCalls, 0);
  assert.equal(keepalivePlaying, false);
  assert.equal(keepalivePaused, true);

  // 2nd headset/lockscreen Pause while keepalive is playing -> routes through toggleAmbientFromHeadset
  keepalivePaused = false;
  keepalivePlaying = true;
  handlers.get('pause')();
  assert.equal(toggleAmbientCalls, 2);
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

for (const variant of ['stable/index.html', 'beta/index.html']) {
  test(`[${variant}] tape_last updates on every track switch without clobbering Normal progress in Radio mode`, () => {
    const startMs = 1_700_000_000_000;
    const { api, window } = loadPlayerModule(variant, { nowMs: startMs });
    window.URL = { createObjectURL: (f) => `blob:${f?.name || 'track'}`, revokeObjectURL: () => {} };
    const noop = () => {};
    const state = {
      curIdx: 0,
      curVolume: 1,
      curSpeed: 1,
      radioOn: false,
      shuffleOn: false,
      applyingFolder: false,
      minimalView: false,
      appClean: false,
      fadingToPause: false,
      serverClockOffsetMs: 0,
      radioOffsetMs: 0,
      activeTrackId: 't1',
      activeTrackOffset: 42.5,
      initSnapshot: { ts: startMs - 20_000, active_track: 't1', tracks: { t1: 10, t2: 5 } },
      progressCache: { t1: { t: 42.5, a: true }, t2: { t: 12.25, a: true } },
      tracks: [
        { id: 't1', name: 't1.mp3', file: { name: 't1.mp3' }, duration: 100 },
        { id: 't2', name: 't2.mp3', file: { name: 't2.mp3' }, duration: 100 },
        { id: 't3', name: 't3.mp3', file: { name: 't3.mp3' }, duration: 100 }
      ]
    };
    const ctx = {
      el: api.el,
      ICONS: {},
      KEYS: { last: 'tape_last', prefs: 'tape_prefs', init: 'tape_init', clockOffset: 'tape_clock_offset' },
      ALLOWED_EXTS: new Set(['mp3']),
      MODES: { MODE_NORMAL: 0, MODE_RANDOM_PLUS: 1, MODE_RADIO: 2 },
      state,
      ui: { setTip: noop, showToast: noop },
      sound: {},
      clock: { getState: () => ({ breathDucking: false, clockTimerDucking: false, analogClockOn: false, calendarOn: false }), syncCompactClockSlot: noop },
      modes: { syncAudioLoopToRadio: noop },
      playlist: { updateCountUI: noop, updatePlaylistItem: noop, renderTapeArc: noop },
      timers: { isStopwatchRunning: () => false }
    };
    ctx.library = window.TapeBeta.library.createLibraryController(ctx);
    ctx.player = window.TapeBeta.player.createPlayerController(ctx);

    // 1. Normal mode: selectTrack updates tape_last immediately and again on onloadedmetadata
    api.el.audio.src = 'blob:t1.mp3';
    api.el.audio.currentTime = 42.5;
    ctx.player.selectTrack(1, false, false);
    assert.deepEqual(JSON.parse(window.localStorage.getItem('tape_last')), ['t2', 12.25]);
    assert.equal(state.activeTrackId, 't2');
    assert.equal(state.progressCache.t1.t, 42.5);

    api.el.audio.duration = 100;
    api.el.audio.onloadedmetadata();
    assert.deepEqual(JSON.parse(window.localStorage.getItem('tape_last')), ['t2', 12.25]);
    assert.equal(state.progressCache.t2.t, 12.25);

    // 2. Radio mode: switching t1 -> t2 updates tape_last without clobbering progressCache with drifted position
    state.radioOn = true;
    state.curIdx = 0;
    state.progressCache.t1.t = 42.5;
    state.progressCache.t2.t = 12.25;
    api.el.audio.currentTime = 88.9;
    ctx.player.selectTrack(1, false, false);
    assert.deepEqual(JSON.parse(window.localStorage.getItem('tape_last')), ['t2', 12.25]);
    assert.equal(state.activeTrackId, 't2');
    assert.equal(state.progressCache.t1.t, 42.5);
    assert.equal(state.progressCache.t2.t, 12.25);

    api.el.audio.onloadedmetadata();
    assert.deepEqual(JSON.parse(window.localStorage.getItem('tape_last')), ['t2', 12.25]);
    assert.equal(state.progressCache.t2.t, 12.25);

    // 3. Radio mode: switching to t3 (no progressCache entry) writes ['t3', 0] without creating drifted cache entry
    ctx.player.selectTrack(2, false, false);
    assert.deepEqual(JSON.parse(window.localStorage.getItem('tape_last')), ['t3', 0]);
    assert.equal(state.activeTrackId, 't3');
    assert.equal(state.progressCache.t3, undefined);
    api.el.audio.onloadedmetadata();
    assert.deepEqual(JSON.parse(window.localStorage.getItem('tape_last')), ['t3', 0]);
    assert.equal(state.progressCache.t3, undefined);

    // 4. persistCurrentProgress in Radio mode updates tape_last without clobbering progressCache
    state.curIdx = 0;
    api.el.audio.currentTime = 88.9;
    ctx.library.persistCurrentProgress();
    assert.deepEqual(JSON.parse(window.localStorage.getItem('tape_last')), ['t1', 42.5]);
    assert.equal(state.progressCache.t1.t, 42.5);
  });

  test(`[${variant}] Radio session load prefers tape_last present in folder and flashes tape_init.a on tape arc`, async () => {
    const startMs = 1_700_000_000_000;
    const { api, window, advanceTime } = loadPlayerModule(variant, { nowMs: startMs });
    window.URL = { createObjectURL: (f) => `blob:${f?.name || 'track'}`, revokeObjectURL: () => {} };
    window.Audio = class { set src(v) {} };
    const noop = () => {};
    const id1 = api.hashTrackName('a.mp3');
    const id2 = api.hashTrackName('b.mp3');
    const id3 = api.hashTrackName('c.mp3');
    const b64 = api.encodeInitSnapshotB64({ ts: startMs - 10_000, active_track: id1, tracks: { [id1]: 10, [id2]: 20 } });
    const files = [
      { name: 'a.mp3', webkitRelativePath: 'mix/a.mp3' },
      { name: 'b.mp3', webkitRelativePath: 'mix/b.mp3' },
      { name: 'c.mp3', webkitRelativePath: 'mix/c.mp3' },
      { name: '_state.b64', webkitRelativePath: 'mix/_state.b64', text: async () => b64 }
    ];
    api.el.playerCard.getBoundingClientRect = () => ({ width: 320, height: 180, top: 0, bottom: 180, left: 0, right: 320 });
    api.el.plEl.innerHTML = '';
    api.el.plEl.appendChild = (frag) => { api.el.plEl.children = [...(frag.children || [])]; };
    window.document.createDocumentFragment = () => {
      const children = [];
      return { children, appendChild: (n) => children.push(n) };
    };
    const origCreate = window.document.createElement.bind(window.document);
    window.document.createElement = (tag) => {
      const n = origCreate(tag);
      n.children = [origCreate('button'), origCreate('div'), origCreate('div'), origCreate('div')];
      n.children[2].children = [origCreate('span'), origCreate('span')];
      return n;
    };

    const makeCtx = (state, toasts = []) => {
      const ctx = {
        el: api.el,
        ICONS: { eye: '', eyeOff: '', upDown: '' },
        KEYS: { last: 'tape_last', prefs: 'tape_prefs', init: 'tape_init', clockOffset: 'tape_clock_offset' },
        ALLOWED_EXTS: new Set(['mp3']),
        MODES: { MODE_NORMAL: 0, MODE_RANDOM_PLUS: 1, MODE_RADIO: 2 },
        state,
        ui: { setTip: noop, showToast: (message) => toasts.push(message) },
        sound: { setBgNoise: noop, setAmbient: noop },
        clock: { getState: () => ({ breathDucking: false, clockTimerDucking: false, analogClockOn: false, calendarOn: false }), syncCompactClockSlot: noop },
        modes: { syncAudioLoopToRadio: noop, setMode: (m) => { state.mode = m; state.radioOn = m === 2; } },
        timers: { isStopwatchRunning: () => false },
        setSheets: noop
      };
      ctx.playlist = window.TapeBeta.playlist.createPlaylistController(ctx);
      ctx.library = window.TapeBeta.library.createLibraryController(ctx);
      ctx.player = window.TapeBeta.player.createPlayerController(ctx);
      return ctx;
    };

    // 1. tape_last (id2) IS in tape_init.t -> starts on id2, keeps cache/last, flashes id1 (index 0) on tape arc
    window.localStorage.setItem('tape_last', JSON.stringify([id2, 42.5]));
    const state1 = {
      curIdx: -1, curVolume: 1, curSpeed: 1, mode: 2, radioOn: true, shuffleOn: false,
      applyingFolder: false, minimalView: false, appClean: false, fadingToPause: false,
      serverClockOffsetMs: 0, radioOffsetMs: 0, bgNoiseOn: false,
      ambient: { purr: { on: false, vol: 0.35 }, fire: { on: false, vol: 0.35 } },
      activeTrackId: null, activeTrackOffset: 0, initSnapshot: null, progressCache: {},
      tracks: [], trackIndexById: {}
    };
    const ctx1 = makeCtx(state1);
    await ctx1.library.applyFiles(files, { folderName: 'mix' });
    assert.equal(state1.tracks[state1.curIdx]?.id, id2);
    assert.deepEqual(JSON.parse(window.localStorage.getItem('tape_last')), [id2, 42.5]);
    assert.equal(state1.progressCache[id2].t, 42.5);
    assert.equal(api.el.tapeArcSvg.classList.contains('session-hint'), true);
    assert.match(api.el.tapeArcSvg.innerHTML, /tape-arc-seg session-active" data-seg-idx="0"/);

    // Highlight clears automatically after 4.5s
    advanceTime(4600);
    assert.equal(api.el.tapeArcSvg.classList.contains('session-hint'), false);
    assert.doesNotMatch(api.el.tapeArcSvg.innerHTML, /session-active/);

    // 2. tape_last NOT in tape_init.t -> falls back to tape_init.a (id1) with no arc hint
    window.localStorage.setItem('tape_last', JSON.stringify(['unknown_id', 15]));
    const state2 = {
      curIdx: -1, curVolume: 1, curSpeed: 1, mode: 2, radioOn: true, shuffleOn: false,
      applyingFolder: false, minimalView: false, appClean: false, fadingToPause: false,
      serverClockOffsetMs: 0, radioOffsetMs: 0, bgNoiseOn: false,
      ambient: { purr: { on: false, vol: 0.35 }, fire: { on: false, vol: 0.35 } },
      activeTrackId: null, activeTrackOffset: 0, initSnapshot: null, progressCache: {},
      tracks: [], trackIndexById: {}
    };
    const ctx2 = makeCtx(state2);
    await ctx2.library.applyFiles(files, { folderName: 'mix' });
    assert.equal(state2.tracks[state2.curIdx]?.id, id1);
    assert.equal(api.el.tapeArcSvg.classList.contains('session-hint'), false);
    assert.doesNotMatch(api.el.tapeArcSvg.innerHTML, /session-active/);

    // 3. Pasted session defaults Sync track=true (switches to snap.active_track without arc hint);
    // unchecking Sync track keeps the current track, preserves its cached pos, and flashes snap.active_track
    const pastedSnap = api.parseRawStateBase64(b64);
    assert.ok(pastedSnap);
    state2.curIdx = 1;
    state2.activeTrackId = id2;
    state2.activeTrackOffset = 33.5;
    state2.progressCache[id2] = { t: 33.5, a: true };
    api.el.pasteTrackWrap.style = {};
    ctx2.library.openPastePrompt(b64);
    assert.equal(api.el.pasteTrackChk.checked, true);
    assert.equal(api.el.pasteTrackWrap.style.display, '');
    ctx2.library.applyPendingPastePrompt();
    assert.equal(state2.tracks[state2.curIdx]?.id, id1);
    assert.equal(api.el.tapeArcSvg.classList.contains('session-hint'), false);

    state2.curIdx = 1;
    state2.activeTrackId = id2;
    state2.activeTrackOffset = 33.5;
    state2.progressCache[id2] = { t: 33.5, a: true };
    ctx2.library.openPastePrompt(b64);
    api.el.pasteTrackChk.checked = false;
    ctx2.library.applyPendingPastePrompt();
    assert.equal(state2.tracks[state2.curIdx]?.id, id2);
    assert.equal(state2.progressCache[id2].t, 33.5);
    assert.equal(api.el.tapeArcSvg.classList.contains('session-hint'), true);
    assert.match(api.el.tapeArcSvg.innerHTML, /tape-arc-seg session-active" data-seg-idx="0"/);

    ctx2.player.selectTrack(0, false, false);
    assert.equal(api.el.tapeArcSvg.classList.contains('session-hint'), false);
    assert.doesNotMatch(api.el.tapeArcSvg.innerHTML, /session-active/);

    // 4. Second reload in Radio mode WITHOUT _state.b64 or #s= hash preserves matching tape_init,
    // starts from tape_last (id2), and still flashes tape_init.a (id1) on the tape arc
    const origTs = startMs - 10_000;
    window.localStorage.setItem('tape_last', JSON.stringify([id2, 42.5]));
    const state3 = {
      curIdx: -1, curVolume: 1, curSpeed: 1, mode: 2, radioOn: true, shuffleOn: false,
      applyingFolder: false, minimalView: false, appClean: false, fadingToPause: false,
      serverClockOffsetMs: 0, radioOffsetMs: 0, bgNoiseOn: false,
      ambient: { purr: { on: false, vol: 0.35 }, fire: { on: false, vol: 0.35 } },
      activeTrackId: null, activeTrackOffset: 0,
      initSnapshot: { ts: origTs, active_track: id1, tracks: { [id1]: 10, [id2]: 20 } },
      progressCache: {}, tracks: [], trackIndexById: {}
    };
    window.localStorage.setItem('tape_init', JSON.stringify({ ts: origTs, a: id1, t: { [id1]: 10, [id2]: 20 } }));
    const ctx3 = makeCtx(state3);
    await ctx3.library.applyFiles(files.slice(0, 2), { folderName: 'mix' });
    const storedInit3 = JSON.parse(window.localStorage.getItem('tape_init'));
    assert.equal(storedInit3.a, id1);
    assert.equal(storedInit3.ts, origTs);
    assert.equal(state3.tracks[state3.curIdx]?.id, id2);
    assert.equal(api.el.tapeArcSvg.classList.contains('session-hint'), true);
    assert.match(api.el.tapeArcSvg.innerHTML, /tape-arc-seg session-active" data-seg-idx="0"/);

    // 5. Folder track (id3) NOT listed in tape_init.t still preserves tape_last and flashes tape_init.a
    window.localStorage.setItem('tape_last', JSON.stringify([id3, 0]));
    const state4 = {
      curIdx: -1, curVolume: 1, curSpeed: 1, mode: 2, radioOn: true, shuffleOn: false,
      applyingFolder: false, minimalView: false, appClean: false, fadingToPause: false,
      serverClockOffsetMs: 0, radioOffsetMs: 0, bgNoiseOn: false,
      ambient: { purr: { on: false, vol: 0.35 }, fire: { on: false, vol: 0.35 } },
      activeTrackId: null, activeTrackOffset: 0, initSnapshot: null, progressCache: {},
      tracks: [], trackIndexById: {}
    };
    const ctx4 = makeCtx(state4);
    await ctx4.library.applyFiles(files, { folderName: 'mix' });
    assert.equal(state4.tracks[state4.curIdx]?.id, id3);
    assert.deepEqual(JSON.parse(window.localStorage.getItem('tape_last')), [id3, 0]);
    assert.equal(api.el.tapeArcSvg.classList.contains('session-hint'), true);
    assert.match(api.el.tapeArcSvg.innerHTML, /tape-arc-seg session-active" data-seg-idx="0"/);

    // An unrelated state file or URL session must not replace the current session.
    const foreign = api.encodeInitSnapshotB64({
      ts: startMs - 99_000, active_track: 'other', tracks: { other: 14 }, f: 'different'
    });
    for (const source of ['file', 'url', 'local']) {
      const toasts = [];
      window.localStorage.setItem('tape_last', JSON.stringify([id2, 42.5]));
      const state = {
        ...state4, curIdx: -1, mode: 0, radioOn: false, applyingFolder: false,
        activeTrackId: null, activeTrackOffset: 0, initSnapshot: null,
        progressCache: { [id1]: { t: 12, a: false }, [id3]: { t: 19, a: false } },
        tracks: [], trackIndexById: {}
      };
      const ctx = makeCtx(state, toasts);
      if (source === 'url') window.location.hash = `#s=${foreign}`;
      if (source === 'local') {
        state.initSnapshot = api.parseRawStateBase64(foreign);
        window.localStorage.setItem('tape_init', JSON.stringify({ ts: startMs - 99_000, a: 'other', t: { other: 14 }, f: 'different' }));
      }
      const input = source === 'file'
        ? [...files.slice(0, 3), { name: '_state.b64', text: async () => foreign }]
        : files.slice(0, 3);
      await ctx.library.applyFiles(input, { folderName: 'mix' });
      assert.equal(toasts.at(-1), 'Session skipped: folder changed');
      assert.equal(state.progressCache[id1].t, 12);
      assert.equal(state.progressCache[id3].t, 19);
      assert.ok(state.tracks.every((tr) => state.progressCache[tr.id]?.a !== false));
      assert.notEqual(state.initSnapshot?.active_track, 'other');
      assert.notEqual(state.initSnapshot?.ts, startMs - 99_000);
      assert.equal(state.initSnapshot?.f, api.hashTrackName('a.mp3\nb.mp3\nc.mp3'));
      assert.equal(state.mode, 0);
      window.location.hash = '';
    }
  });

  test(`[${variant}] session snapshots omit zero offsets and reset omitted tracks to 0 on apply`, async () => {
    const startMs = 1_700_000_000_000;
    const { api, window } = loadPlayerModule(variant, { nowMs: startMs });
    const noop = () => {};
    const state = {
      curIdx: 0,
      radioOn: false,
      mode: 0,
      serverClockOffsetMs: 0,
      activeTrackId: 't1',
      activeTrackOffset: 0,
      initSnapshot: null,
      progressCache: { t1: { t: 45, a: true }, t2: { t: 0, a: true }, t3: { t: 18.5, a: true } },
      tracks: [
        { id: 't1', name: 't1.mp3', file: new window.Blob(['a']), duration: 100 },
        { id: 't2', name: 't2.mp3', file: new window.Blob(['b']), duration: 100 },
        { id: 't3', name: 't3.mp3', file: new window.Blob(['c']), duration: 100 }
      ],
      trackIndexById: { t1: 0, t2: 1, t3: 2 }
    };
    api.el.audio.src = 'blob:t1';
    api.el.audio.currentTime = 0;
    api.el.audio.paused = true;
    api.el.folderLbl.textContent = 'mix';
    const ctx = {
      el: api.el,
      KEYS: { last: 'tape_last', prefs: 'tape_prefs', init: 'tape_init', clockOffset: 'tape_clock_offset' },
      ALLOWED_EXTS: new Set(['mp3']),
      MODES: { MODE_NORMAL: 0, MODE_RANDOM_PLUS: 1, MODE_RADIO: 2 },
      state,
      ui: { setTip: noop, showToast: noop },
      playlist: {
        isTrackActive: (tr) => state.progressCache[tr.id]?.a !== false,
        updatePlaylistItem: noop,
        updateCountUI: noop
      },
      player: { selectTrack: noop },
      modes: { setMode: (m) => { state.mode = m; state.radioOn = m === 2; } }
    };
    const lib = window.TapeBeta.library.createLibraryController(ctx);

    // 1. buildRawStateBase64 omits zero entries and deletes curTrackId when audio.currentTime === 0
    const rawB64 = lib.buildRawStateBase64(startMs);
    const rawObj = JSON.parse(api.decodeBase64Url(rawB64));
    assert.equal(rawObj.a, 't1');
    assert.deepEqual(rawObj.t, { t3: 18.5 });

    // 2. prepareFolderZip({ activeOnly: true }) omits zero entries inside _state.b64 while preserving a
    const prepared = await lib.prepareFolderZip({ activeOnly: true });
    assert.ok(prepared);
    const bytes = new Uint8Array(await prepared.blob.arrayBuffer());
    const view = new DataView(bytes.buffer);
    const decoder = new TextDecoder();
    let stateEntry = '';
    for (let offset = 0; view.getUint32(offset, true) === 0x04034b50;) {
      const size = view.getUint32(offset + 18, true);
      const nameLength = view.getUint16(offset + 26, true);
      const extraLength = view.getUint16(offset + 28, true);
      const nameStart = offset + 30;
      const dataStart = nameStart + nameLength + extraLength;
      const name = decoder.decode(bytes.subarray(nameStart, nameStart + nameLength));
      if (name === 'mix/_state.b64') stateEntry = decoder.decode(bytes.subarray(dataStart, dataStart + size)).trim();
      offset = dataStart + size;
    }
    const zipObj = JSON.parse(api.decodeBase64Url(stateEntry));
    assert.equal(zipObj.a, 't1');
    assert.deepEqual(zipObj.t, { t3: 18.5 });

    // 3. Applying a session with omitted tracks resets previously non-zero progressCache entries to 0
    state.progressCache = { t1: { t: 45, a: true }, t2: { t: 22, a: true }, t3: { t: 18.5, a: true } };
    const snapB64 = api.encodeInitSnapshotB64({ ts: startMs, active_track: 't1', tracks: { t3: 9.25 } });
    lib.openPastePrompt(snapB64);
    lib.applyPendingPastePrompt();
    assert.equal(state.progressCache.t1.t, 0);
    assert.equal(state.progressCache.t2.t, 0);
    assert.equal(state.progressCache.t3.t, 9.25);
    assert.equal(lib.getInitTrackOffset({ id: 't1' }), 0);
    assert.equal(lib.getInitTrackOffset({ id: 't2' }), 0);
    assert.equal(lib.getInitTrackOffset({ id: 't3' }), 9.25);
  });

  test(`[${variant}] folder hash f gates the index-based inactive mask`, () => {
    const startMs = 1_700_000_000_000;
    const { api, window } = loadPlayerModule(variant, { nowMs: startMs });
    const noop = () => {};
    const messages = [];
    const state = {
      curIdx: 0,
      radioOn: false,
      mode: 0,
      serverClockOffsetMs: 0,
      activeTrackId: 't1',
      activeTrackOffset: 0,
      initSnapshot: null,
      progressCache: { t1: { t: 10, a: true }, t2: { t: 20, a: false }, t3: { t: 30, a: true } },
      tracks: [
        { id: 't1', name: 't1.mp3', file: new window.Blob(['a']), duration: 100 },
        { id: 't2', name: 't2.mp3', file: new window.Blob(['b']), duration: 100 },
        { id: 't3', name: 't3.mp3', file: new window.Blob(['c']), duration: 100 }
      ],
      trackIndexById: { t1: 0, t2: 1, t3: 2 }
    };
    api.el.audio.src = '';
    api.el.audio.paused = true;
    const ctx = {
      el: api.el,
      KEYS: { last: 'tape_last', prefs: 'tape_prefs', init: 'tape_init', clockOffset: 'tape_clock_offset' },
      ALLOWED_EXTS: new Set(['mp3']),
      MODES: { MODE_NORMAL: 0, MODE_RANDOM_PLUS: 1, MODE_RADIO: 2 },
      state,
      ui: { setTip: noop, showToast: (message) => messages.push(message) },
      playlist: {
        isTrackActive: (tr) => state.progressCache[tr.id]?.a !== false,
        updatePlaylistItem: noop,
        updateCountUI: noop
      },
      player: { selectTrack: noop },
      modes: { setMode: (m) => { state.mode = m; state.radioOn = m === 2; } }
    };
    const lib = window.TapeBeta.library.createLibraryController(ctx);
    const folderHash = api.hashTrackName('t1.mp3\nt2.mp3\nt3.mp3');
    const activeFlags = () => state.tracks.map((tr) => state.progressCache[tr.id]?.a !== false);
    const resetActive = () => { for (const tr of state.tracks) state.progressCache[tr.id].a = true; };
    const paste = (snap) => {
      lib.openPastePrompt(api.encodeInitSnapshotB64({ ts: startMs, ...snap }));
      lib.applyPendingPastePrompt();
    };

    // 1. Saved session carries f = hash of sorted track names next to m
    const raw = JSON.parse(api.decodeBase64Url(lib.buildRawStateBase64(startMs)));
    assert.equal(raw.f, folderHash);
    assert.equal(raw.m, '2');

    // 2. Matching f -> mask applied as-is
    resetActive();
    paste({ active_track: 't1', tracks: { t3: 5 }, m: '2', f: folderHash });
    assert.deepEqual(activeFlags(), [true, false, true]);

    // 3. Missing f (legacy session) -> mask ignored, only t keys + a stay active, mask/f re-stamped
    resetActive();
    paste({ active_track: 't1', tracks: { t3: 5 }, m: '4' });
    assert.deepEqual(activeFlags(), [true, false, true]);
    assert.equal(state.initSnapshot.f, folderHash);
    assert.equal(state.initSnapshot.m, '2');

    // 4. Mismatched f with overlap -> only tracks found in the session stay active
    resetActive();
    paste({ active_track: 't2', tracks: { t2: 7 }, m: '1', f: 'zzzzzz' });
    assert.deepEqual(activeFlags(), [false, true, false]);
    assert.equal(messages.at(-1), 'Activity rebuilt: folder changed');

    // 5. Mismatched f with no overlap -> every track becomes active
    for (const tr of state.tracks) state.progressCache[tr.id].a = false;
    const previousSnapshot = state.initSnapshot;
    const previousPositions = state.tracks.map((tr) => state.progressCache[tr.id].t);
    paste({ active_track: 'x9', tracks: { y8: 3 }, m: '7', f: 'zzzzzz' });
    assert.deepEqual(activeFlags(), [true, true, true]);
    assert.equal(state.initSnapshot, previousSnapshot);
    assert.deepEqual(state.tracks.map((tr) => state.progressCache[tr.id].t), previousPositions);
    assert.equal(messages.at(-1), 'Session skipped: folder changed');

    // The same cases also work when the snapshot has no inactive mask.
    paste({ active_track: 't2', tracks: {}, f: 'zzzzzz' });
    assert.deepEqual(activeFlags(), [false, true, false]);
    assert.equal(messages.at(-1), 'Activity rebuilt: folder changed');
    paste({ active_track: 'x9', tracks: {}, f: 'zzzzzz' });
    assert.deepEqual(activeFlags(), [true, true, true]);
    assert.equal(messages.at(-1), 'Session skipped: folder changed');

    // Keeping the current track cannot reactivate it when it is absent from the changed session.
    state.curIdx = 0;
    state.activeTrackId = 't1';
    ctx.player.selectTrack = (index) => {
      state.curIdx = index;
      state.progressCache[state.tracks[index].id].a = true;
    };
    lib.openPastePrompt(api.encodeInitSnapshotB64({
      ts: startMs, active_track: 't2', tracks: { t2: 7 }, f: 'zzzzzz'
    }));
    api.el.pasteTrackChk.checked = false;
    lib.applyPendingPastePrompt();
    assert.equal(state.curIdx, 1);
    assert.deepEqual(activeFlags(), [false, true, false]);
  });

  test(`[${variant}] automatic radio slider waits for notifications`, () => {
    const { api, window, advanceTime } = loadPlayerModule(variant);
    const toast = window.TapeBeta.ui.createToast(api.el.toast);
    const state = {
      radioOn: true, seeking: false, curIdx: 0, radioOffsetMs: 0,
      tracks: [{ id: 't1' }]
    };
    api.el.audio.src = 'blob:t1';
    api.el.audio.paused = false;
    const modes = window.TapeBeta.modes.createModesController({
      el: api.el, ICONS: {}, state, ui: { ...toast, setTip() {} },
      library: { getRadioRefTs: () => 1, getInitTrackOffset: () => 0, resolveEffectivePos: () => 0 },
      player: { getTrackDuration: () => 100 }
    });
    let active = true;
    const slider = {
      label: 'Radio · 0ms', onNudge() {}, deferWhileToast: true,
      shouldShow: () => active
    };
    toast.showToast('Session partially applied', 4000);
    modes.scheduleRadioDriftReport();
    advanceTime(800);
    assert.equal(api.el.toast.textContent, 'Session partially applied');
    assert.equal(api.el.toast.classList.contains('interactive'), false);
    advanceTime(3199);
    assert.equal(api.el.toast.classList.contains('interactive'), false);
    advanceTime(1);
    assert.equal(api.el.toast.classList.contains('interactive'), true);

    toast.showToast('Another notification', 2000);
    toast.showSliderToast(slider);
    advanceTime(1000);
    toast.showToast('New notification', 2000);
    advanceTime(1000);
    assert.equal(api.el.toast.textContent, 'New notification');
    assert.equal(api.el.toast.classList.contains('interactive'), false);
    active = false;
    advanceTime(1000);
    assert.equal(api.el.toast.classList.contains('interactive'), false);
  });
}
