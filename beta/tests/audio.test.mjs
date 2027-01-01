import test from 'node:test';
import assert from 'node:assert/strict';
import { readRepoFile, loadPlayerModule } from '../../tests/harness.mjs';

test('[beta/index.html] ambient layers play, adjust and fade independently', async () => {
  const { window, advanceTime } = loadPlayerModule('beta/index.html');
  const state = { ambient: { purr: { on: false, vol: 0.35 }, fire: { on: false, vol: 0.35 } } };
  const gains = [];
  const buffers = [];
  const sources = [];
  window.AudioContext = class {
    constructor() { this.state = 'running'; this.currentTime = 0; this.sampleRate = 44100; this.destination = {}; }
    createBuffer(channels, length, sampleRate) {
      const channelData = Array.from({ length: channels }, () => new Float32Array(length));
      const buf = { numberOfChannels: channels, length, sampleRate, getChannelData: (ch) => channelData[ch] };
      buffers.push(buf);
      return buf;
    }
    createBufferSource() {
      const src = {
        buffer: null,
        loop: false,
        started: false,
        stopped: false,
        connect: () => {},
        start() { this.started = true; },
        stop() { this.stopped = true; }
      };
      sources.push(src);
      return src;
    }
    createGain() {
      const gain = {
        value: 0,
        cancelScheduledValues: () => {},
        setValueAtTime(value) { this.value = value; },
        linearRampToValueAtTime(value) { this.value = value; }
      };
      gains.push(gain);
      return { gain, connect: () => {} };
    }
  };
  let saves = 0;
  const sound = window.TapeBeta.sound.createSoundController({
    el: {}, ICONS: {}, state,
    ui: { showToast: () => {} },
    library: { savePrefs: () => { saves++; } }
  });
  sound.setAmbient('purr', true);
  sound.setAmbient('fire', true);
  await new Promise(setImmediate);
  advanceTime(600);
  assert.equal(buffers.length, 2);

  // Verify purr mono buffer
  assert.equal(buffers[0].numberOfChannels, 1);
  assert.equal(buffers[0].length, 44100 * 16);
  const purrData = buffers[0].getChannelData(0);
  let purrPeak = 0;
  let purrSumSq = 0;
  for (let i = 0; i < purrData.length; i++) {
    const v = purrData[i];
    assert.ok(Number.isFinite(v), `non-finite purr sample at ${i}`);
    const abs = Math.abs(v);
    if (abs > purrPeak) purrPeak = abs;
    purrSumSq += v * v;
  }
  const purrRms = Math.sqrt(purrSumSq / purrData.length);
  assert.ok(Math.abs(purrPeak - 0.75) < 0.01, `expected purr peak ~0.75, got ${purrPeak}`);
  assert.ok(purrRms > 0.1 && purrRms < 0.35, `expected purr rms in (0.1, 0.35), got ${purrRms}`);
  assert.ok(Math.abs(purrData[0] - purrData[purrData.length - 1]) < 0.05, `expected smooth purr loop splice, got ${Math.abs(purrData[0] - purrData[purrData.length - 1])}`);

  // Verify fire stereo buffer
  assert.equal(buffers[1].numberOfChannels, 2);
  assert.equal(buffers[1].length, 44100 * 16);
  const fireL = buffers[1].getChannelData(0);
  const fireR = buffers[1].getChannelData(1);
  let firePeak = 0;
  let fireSumSq = 0;
  let maxDiff = 0;
  for (let i = 0; i < fireL.length; i++) {
    const l = fireL[i];
    const r = fireR[i];
    assert.ok(Number.isFinite(l) && Number.isFinite(r), `non-finite fire sample at ${i}`);
    const absMax = Math.max(Math.abs(l), Math.abs(r));
    if (absMax > firePeak) firePeak = absMax;
    const diff = Math.abs(l - r);
    if (diff > maxDiff) maxDiff = diff;
    fireSumSq += l * l + r * r;
  }
  const fireRms = Math.sqrt(fireSumSq / (2 * fireL.length));
  assert.ok(maxDiff > 0.05, `expected stereo difference in fire buffer, got ${maxDiff}`);
  assert.ok(firePeak > 0.35 && firePeak < 0.81, `expected fire peak in (0.35, 0.81), got ${firePeak}`);
  assert.ok(fireRms > 0.03 && fireRms < 0.14, `expected fire rms in (0.03, 0.14), got ${fireRms}`);
  assert.ok(Math.abs(fireL[0] - fireL[fireL.length - 1]) < 0.05, `expected smooth fire L loop splice, got ${Math.abs(fireL[0] - fireL[fireL.length - 1])}`);
  assert.ok(Math.abs(fireR[0] - fireR[fireR.length - 1]) < 0.05, `expected smooth fire R loop splice, got ${Math.abs(fireR[0] - fireR[fireR.length - 1])}`);
  const win = Math.round(44100 * 0.25);
  let minWinRms = Infinity;
  let maxWinRms = 0;
  for (let i = 0; i + win <= fireL.length; i += win) {
    let winSq = 0;
    for (let j = 0; j < win; j++) {
      winSq += fireL[i + j] * fireL[i + j] + fireR[i + j] * fireR[i + j];
    }
    const winRms = Math.sqrt(winSq / (2 * win));
    if (winRms < minWinRms) minWinRms = winRms;
    if (winRms > maxWinRms) maxWinRms = winRms;
  }
  assert.ok(maxWinRms / minWinRms < 1.6, `expected steady fire 250ms RMS ratio < 1.6, got ${maxWinRms / minWinRms}`);

  assert.equal(sources.length, 2);
  assert.equal(sources[0].loop, true);
  assert.equal(sources[0].started, true);
  assert.equal(sources[1].loop, true);
  assert.equal(sources[1].started, true);
  assert.equal(gains[0].value, 0.35);
  assert.equal(gains[1].value, 0.35);
  sound.setAmbientVolume('purr', 0.7);
  advanceTime(100);
  assert.equal(gains[0].value, 0.7);
  assert.equal(gains[1].value, 0.35);
  sound.setAmbientVolume('fire', 0.5);
  advanceTime(100);
  assert.equal(gains[0].value, 0.7);
  assert.equal(gains[1].value, 0.5);
  sound.setAmbient('purr', false);
  assert.equal(gains[0].value, 0);
  advanceTime(1450);
  assert.equal(sources[0].stopped, true);
  assert.equal(sources[1].stopped, false);
  assert.equal(state.ambient.fire.on, true);
  sound.setAmbient('fire', false);
  assert.equal(gains[1].value, 0);
  advanceTime(1450);
  assert.equal(sources[1].stopped, true);
  sound.setAmbient('purr', true);
  sound.setAmbient('fire', true);
  assert.equal(buffers.length, 2, 'ambient buffers should be cached and reused');
  assert.equal(sources.length, 4);
  assert.equal(sources[2].started, true);
  assert.equal(sources[3].started, true);
  assert.equal(saves, 8);
});

test('[beta/index.html] file ambient purr and fire synthesize via AudioBufferSourceNode without createMediaElementSource', async () => {
  const { window, advanceTime } = loadPlayerModule('beta/index.html');
  window.location.protocol = 'file:';
  const sources = [];
  window.AudioContext = class {
    constructor() { this.state = 'running'; this.currentTime = 0; this.sampleRate = 44100; this.destination = {}; }
    createMediaElementSource() { throw new Error('must not use createMediaElementSource for ambient layers'); }
    createBuffer(channels, length, sampleRate) {
      const channelData = Array.from({ length: channels }, () => new Float32Array(length));
      return { numberOfChannels: channels, length, sampleRate, getChannelData: (ch) => channelData[ch] };
    }
    createBufferSource() {
      const src = { buffer: null, loop: false, started: false, stopped: false, connect: () => {}, start() { this.started = true; }, stop() { this.stopped = true; } };
      sources.push(src);
      return src;
    }
    createGain() {
      return {
        gain: { value: 0, cancelScheduledValues: () => {}, setValueAtTime(v) { this.value = v; }, linearRampToValueAtTime(v) { this.value = v; } },
        connect: () => {}
      };
    }
  };
  const state = { ambient: { purr: { on: false, vol: 0.35 }, fire: { on: false, vol: 0.6 } } };
  const sound = window.TapeBeta.sound.createSoundController({
    el: {}, ICONS: {}, state,
    ui: { showToast() {} },
    library: { savePrefs() {} }
  });
  sound.setAmbient('purr', true);
  sound.setAmbient('fire', true);
  await new Promise(setImmediate);
  advanceTime(600);
  assert.equal(sources.length, 2);
  assert.equal(sources[0].loop, true);
  assert.equal(sources[0].started, true);
  assert.equal(sources[1].loop, true);
  assert.equal(sources[1].started, true);
});

test('[beta/index.html] ambient settings restore and persist in tape_prefs', () => {
  const { api, window } = loadPlayerModule('beta/index.html');
  window.localStorage.setItem('tape_prefs', JSON.stringify({
    ambient: { purr: { on: true, vol: 0.7 }, fire: { on: false, vol: 0.2 } }
  }));
  const state = { ambient: { purr: { on: false, vol: 0.35 }, fire: { on: false, vol: 0.35 } } };
  const library = window.TapeBeta.library.createLibraryController({
    el: api.el,
    KEYS: { prefs: 'tape_prefs' },
    ALLOWED_EXTS: new Set(),
    MODES: { MODE_NORMAL: 0, MODE_RANDOM_PLUS: 1, MODE_RADIO: 2 },
    state,
    ui: { setTip() {}, showToast() {} },
    clock: { getState: () => ({}) }
  });
  library.loadPrefs();
  assert.equal(state.ambient.purr.on, true);
  assert.equal(state.ambient.purr.vol, 0.7);
  assert.equal(state.ambient.fire.on, false);
  assert.equal(state.ambient.fire.vol, 0.2);
  library.savePrefs();
  assert.equal(JSON.parse(window.localStorage.getItem('tape_prefs')).ambient.purr.vol, 0.7);
  assert.equal(window.localStorage.getItem('tape_ambient'), null);
});

function createKeepaliveTestHarness(relPath, { mobile = true, includeAmbient = true } = {}) {
  const loaded = loadPlayerModule(relPath);
  const { window, advanceTime } = loaded;
  const createdAudio = [];
  const gains = new Map();
  let audioCtxInstance = null;
  let suspendCount = 0;
  let resumeCount = 0;
  let saves = 0;

  const mediaSession = {
    playbackState: 'none',
    handlers: new Map(),
    setActionHandler(k, fn) { this.handlers.set(k, fn); }
  };
  window.navigator = {
    userAgent: mobile
      ? 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36'
      : 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0 Safari/537.36',
    mediaSession
  };
  window.matchMedia = () => ({ matches: mobile });

  // Force data URI fallback so test can inspect actual RIFF/WAVE bytes directly
  window.URL = { createObjectURL: undefined };

  const origCreateElement = window.document.createElement.bind(window.document);
  window.document.createElement = (tag) => {
    const node = origCreateElement(tag);
    if (tag === 'audio') {
      const listeners = new Map();
      node.listeners = listeners;
      node.playCalls = 0;
      node.pauseCalls = 0;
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
        node.playCalls++;
        node.paused = false;
        node.emit('play');
        return Promise.resolve();
      };
      node.pause = () => {
        node.pauseCalls++;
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
    resume() {
      resumeCount++;
      this.state = 'running';
      return Promise.resolve();
    }
    suspend() {
      suspendCount++;
      this.state = 'suspended';
      return Promise.resolve();
    }
    createBuffer(channels, length, sampleRate) {
      const data = Array.from({ length: channels }, () => new Float32Array(length));
      return { numberOfChannels: channels, length, sampleRate, getChannelData: (ch) => data[ch] };
    }
    createBufferSource() {
      return { buffer: null, loop: false, connect() {}, start() {}, stop() {} };
    }
    createBiquadFilter() {
      return { type: 'lowpass', frequency: { value: 0 }, Q: { value: 0 }, connect() {} };
    }
    createGain() {
      const gain = {
        value: 0,
        cancelScheduledValues() {},
        setValueAtTime(v) { this.value = v; },
        linearRampToValueAtTime(v) { this.value = v; },
        setTargetAtTime(v) { this.value = v; }
      };
      const id = gains.size;
      gains.set(id, gain);
      return { gain, connect() {} };
    }
  };

  const mainAudio = { src: 'blob:track', paused: true, ended: false, volume: 1 };
  const state = {
    bgNoiseOn: false,
    bgNoiseVol: 0.5,
    applyingFolder: false,
    fadingToPause: false,
    sleepEndOfTrack: false,
    ...(includeAmbient ? { ambient: { purr: { on: false, vol: 0.4 }, fire: { on: false, vol: 0.3 } } } : {})
  };
  const sound = window.TapeBeta.sound.createSoundController({
    el: { audio: mainAudio },
    ICONS: {},
    state,
    ui: { showToast() {} },
    clock: { getState: () => ({ breathNoiseDucking: false, clockTimerNoiseDucking: false }), clearNoiseDuckFlags() {} },
    library: { savePrefs: () => { saves++; } }
  });

  return {
    sound,
    state,
    mainAudio,
    createdAudio,
    gains,
    mediaSession,
    advanceTime,
    getAudioCtx: () => audioCtxInstance,
    getSuspendCount: () => suspendCount,
    getResumeCount: () => resumeCount,
    getSaves: () => saves
  };
}

test('[beta/index.html] desktop does not start silent keepalive audio for ambient layers', async () => {
  const h = createKeepaliveTestHarness('beta/index.html', { mobile: false });
  h.sound.setBgNoise(true);
  h.sound.setAmbient('purr', true);
  await new Promise(setImmediate);
  assert.equal(h.createdAudio.length, 0);
  assert.equal(h.sound.isAmbientKeepalivePlaying(), false);
});

test('[beta/index.html] mobile keepalive uses valid 10s silent WAV and handles external pause/resume', async () => {
  const h = createKeepaliveTestHarness('beta/index.html', { mobile: true });
  h.sound.setBgNoise(true);
  h.sound.setAmbient('purr', true);
  await new Promise(setImmediate);

  assert.equal(h.createdAudio.length, 1);
  const keepalive = h.createdAudio[0];
  assert.equal(keepalive.loop, true);
  assert.equal(keepalive.muted, false);
  assert.equal(keepalive.volume, 1);
  assert.equal(keepalive.getAttribute('playsinline'), '');
  assert.equal(keepalive.paused, false);
  assert.equal(h.sound.isAmbientKeepalivePlaying(), true);
  assert.equal(h.mediaSession.playbackState, 'playing');

  // Validate WAV header and 10s silence payload
  assert.ok(keepalive.src.startsWith('data:audio/wav;base64,'));
  const wav = Buffer.from(keepalive.src.slice('data:audio/wav;base64,'.length), 'base64');
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
  assert.equal(wav.toString('ascii', 8, 12), 'WAVE');
  const sampleRate = wav.readUInt32LE(24);
  const dataSize = wav.readUInt32LE(40);
  assert.equal(sampleRate, 8000);
  assert.equal(dataSize, 8000 * 10 * 2);
  assert.equal(wav.length, 44 + dataSize);
  assert.ok(wav.subarray(44).every((b) => b === 0), 'keepalive WAV payload must be PCM silence');

  const noiseGain = h.gains.get(0);
  const purrGain = h.gains.get(1);
  assert.ok(noiseGain.value > 0);
  assert.equal(purrGain.value, 0.4);
  const savesBefore = h.getSaves();

  // Simulate OS / other app interrupting keepalive stream
  keepalive.paused = true;
  keepalive.emit('pause');
  assert.equal(noiseGain.value, 0);
  assert.equal(purrGain.value, 0);
  assert.equal(h.state.bgNoiseOn, true);
  assert.equal(h.state.ambient.purr.on, true);
  assert.equal(h.sound.isAmbientPausedViaKeepalive(), true);
  assert.equal(h.mediaSession.playbackState, 'paused');
  assert.equal(h.getSaves(), savesBefore, 'external pause must not overwrite prefs');

  h.advanceTime(150);
  assert.equal(h.getSuspendCount(), 1);
  assert.equal(h.getAudioCtx().state, 'suspended');

  // Simulate OS / Bluetooth resuming keepalive stream
  keepalive.paused = false;
  keepalive.emit('play');
  assert.equal(h.getAudioCtx().state, 'running');
  assert.ok(noiseGain.value > 0);
  assert.equal(purrGain.value, 0.4);
  assert.equal(h.sound.isAmbientPausedViaKeepalive(), false);
  assert.equal(h.mediaSession.playbackState, 'playing');

  // Simulate external pause followed by user pressing Play in main player UI
  keepalive.paused = true;
  keepalive.emit('pause');
  h.advanceTime(150);
  assert.equal(h.getAudioCtx().state, 'suspended');
  assert.equal(purrGain.value, 0);

  h.mainAudio.paused = false;
  h.sound.onMainAudioPlay();
  assert.equal(h.getAudioCtx().state, 'running');
  assert.ok(noiseGain.value > 0);
  assert.equal(purrGain.value, 0.4);
  assert.equal(h.sound.isAmbientPausedViaKeepalive(), false);
  assert.equal(h.sound.isAmbientKeepalivePlaying(), false);
});

test('[beta/index.html] mobile local main pause starts keepalive; external main pause mutes ambient', async () => {
  const h = createKeepaliveTestHarness('beta/index.html', { mobile: true });
  h.mainAudio.paused = false;
  h.sound.setBgNoise(true);
  await new Promise(setImmediate);
  assert.equal(h.createdAudio.length, 1, 'should prime keepalive element during user gesture');
  assert.equal(h.createdAudio[0].paused, true, 'primed keepalive must remain paused while main track is playing');
  assert.equal(h.sound.isAmbientKeepalivePlaying(), false, 'must not start keepalive while main track is playing');

  // Local UI pause -> starts keepalive and keeps noise audible
  h.sound.markLocalMainPause();
  h.mainAudio.paused = true;
  h.sound.onMainAudioPause();
  await new Promise(setImmediate);
  assert.equal(h.createdAudio.length, 1);
  assert.equal(h.createdAudio[0].paused, false);
  assert.ok(h.gains.get(0).value > 0);

  // Resume main track -> stops keepalive (without triggering external mute)
  h.mainAudio.paused = false;
  h.sound.onMainAudioPlay();
  assert.equal(h.createdAudio[0].paused, true);
  assert.ok(h.gains.get(0).value > 0);
  assert.equal(h.sound.isAmbientPausedViaKeepalive(), false);

  // External pause on main track (no markLocalMainPause) -> mutes ambient, does not hijack focus
  h.mainAudio.paused = true;
  h.sound.onMainAudioPause();
  assert.equal(h.createdAudio[0].paused, true);
  assert.equal(h.gains.get(0).value, 0);
  assert.equal(h.sound.isAmbientPausedViaKeepalive(), false);

  // Main track plays again -> restores ambient
  h.mainAudio.paused = false;
  h.sound.onMainAudioPlay();
  assert.ok(h.gains.get(0).value > 0);
});

test('[beta/index.html] turning off all ambient stops keepalive cleanly and lockscreen pause/resume works', async () => {
  const h = createKeepaliveTestHarness('beta/index.html', { mobile: true });
  h.sound.setBgNoise(true);
  await new Promise(setImmediate);
  const keepalive = h.createdAudio[0];
  assert.equal(h.sound.isAmbientKeepalivePlaying(), true);

  // External pause via helper (MediaSession 'pause' path) and resume via helper (MediaSession 'play' path)
  h.sound.pauseAmbientKeepaliveExternal();
  assert.equal(keepalive.paused, true);
  assert.equal(h.gains.get(0).value, 0);
  assert.equal(h.sound.isAmbientPausedViaKeepalive(), true);
  assert.equal(h.mediaSession.playbackState, 'paused');

  h.sound.resumeAmbientKeepalive();
  await new Promise(setImmediate);
  assert.equal(keepalive.paused, false);
  assert.ok(h.gains.get(0).value > 0);
  assert.equal(h.sound.isAmbientKeepalivePlaying(), true);

  // Turning off last ambient layer stops keepalive without setting external mute state
  h.sound.setBgNoise(false);
  assert.equal(keepalive.paused, true);
  assert.equal(h.sound.isAmbientKeepalivePlaying(), false);
  assert.equal(h.sound.isAmbientPausedViaKeepalive(), false);

  // disableAllAmbient after external keepalive pause clears ambient flags without saving prefs and keeps silence on main play
  h.sound.setBgNoise(true);
  h.sound.setAmbient('purr', true);
  await new Promise(setImmediate);
  const savesBeforeDisable = h.getSaves();
  h.sound.pauseAmbientKeepaliveExternal();
  assert.equal(h.sound.isAmbientPausedViaKeepalive(), true);
  h.sound.disableAllAmbient({ persist: false, silent: true, fadeMs: 50 });
  assert.equal(h.state.bgNoiseOn, false);
  assert.equal(h.state.ambient.purr.on, false);
  assert.equal(h.getSaves(), savesBeforeDisable);
  assert.equal(h.sound.isAmbientPausedViaKeepalive(), false);
  h.mainAudio.paused = false;
  h.sound.onMainAudioPlay();
  assert.ok(h.gains.get(0).value <= 0.0001);
  assert.equal(h.gains.get(1).value, 0);
});

test('[beta/index.html] mediaSession nexttrack and previoustrack resume main track when keepalive is active', async () => {
  const { api, window } = loadPlayerModule('beta/index.html');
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

test('[beta/index.html] selectTrack smoothly ducks ambient during track switch and restores on next track play or failure', async () => {
  const h = createKeepaliveTestHarness('beta/index.html', { mobile: true });
  const { api, window } = loadPlayerModule('beta/index.html');
  window.URL = { createObjectURL: (f) => `blob:${f.name}`, revokeObjectURL: () => {} };
  const noop = () => {};
  const audio = api.el.audio;
  let rejectNextPlay = false;
  audio.paused = false;
  audio.src = 'blob:t1.mp3';
  audio.pause = () => {
    audio.paused = true;
    h.mainAudio.paused = true;
    h.sound.onMainAudioPause();
  };
  audio.play = () => {
    if (rejectNextPlay) return Promise.reject(new Error('play failed'));
    audio.paused = false;
    h.mainAudio.paused = false;
    h.sound.onMainAudioPlay();
    return Promise.resolve();
  };

  // Start white noise + purr while Track 1 is playing
  h.mainAudio.paused = false;
  h.sound.setBgNoise(true);
  h.sound.setAmbient('purr', true);
  await new Promise(setImmediate);
  const noiseGain = h.gains.get(0);
  const purrGain = h.gains.get(1);
  assert.ok(noiseGain.value > 0);
  assert.equal(purrGain.value, 0.4);
  assert.equal(h.sound.isAmbientKeepalivePlaying(), false);

  const player = window.TapeBeta.player.createPlayerController({
    el: api.el,
    ICONS: {},
    MODES: { MODE_NORMAL: 0, MODE_RANDOM_PLUS: 1, MODE_RADIO: 2 },
    state: {
      curVolume: 1,
      curSpeed: 1,
      curIdx: 0,
      tracks: [
        { id: 't1', name: 't1.mp3', file: { name: 't1.mp3' }, duration: 100 },
        { id: 't2', name: 't2.mp3', file: { name: 't2.mp3' }, duration: 100 }
      ],
      progressCache: {},
      applyingFolder: false,
      radioOn: false,
      shuffleOn: false,
      minimalView: false,
      appClean: false,
      fadingToPause: false
    },
    ui: { setTip: noop, showToast: noop },
    sound: h.sound,
    clock: { getState: () => ({ breathDucking: false, clockTimerDucking: false }), syncCompactClockSlot: noop },
    library: { saveLastTrack: noop, getRadioRefTs: () => null, getInitTrackOffset: () => 0, resolveEffectivePos: (t) => t },
    modes: { syncAudioLoopToRadio: noop },
    playlist: { updateCountUI: noop, updatePlaylistItem: noop, renderTapeArc: noop },
    timers: { isStopwatchRunning: () => false }
  });

  // Switch Track 1 -> Track 2: ambient fades to 0, AudioContext stays running, keepalive does NOT start
  player.selectTrack(1, true, false);
  await new Promise(setImmediate);
  assert.equal(audio.paused, true);
  assert.equal(noiseGain.value, 0);
  assert.equal(purrGain.value, 0);
  assert.equal(h.getAudioCtx().state, 'running');
  assert.equal(h.sound.isAmbientKeepalivePlaying(), false);

  // Track 2 calls play() (onplay fires): ambient MUST stay muted until onplaying + 1200ms
  audio.duration = 100;
  audio.onloadedmetadata();
  await new Promise(setImmediate);
  assert.equal(audio.paused, false);
  assert.equal(noiseGain.value, 0);
  assert.equal(purrGain.value, 0);
  assert.equal(h.sound.isAmbientKeepalivePlaying(), false);

  // onplaying arrives -> still muted for 1200ms settle window
  h.sound.onMainAudioPlaying();
  h.advanceTime(1199);
  assert.equal(noiseGain.value, 0);
  assert.equal(purrGain.value, 0);

  // After 1200ms settle -> ambient fades back in, keepalive stays off
  h.advanceTime(1);
  assert.ok(noiseGain.value > 0);
  assert.equal(purrGain.value, 0.4);
  assert.equal(h.sound.isAmbientKeepalivePlaying(), false);

  // Rapid skip during the 1200ms settle window cancels the first restore timer
  player.selectTrack(0, true, false);
  audio.onloadedmetadata();
  h.sound.onMainAudioPlaying();
  h.advanceTime(800);
  assert.equal(noiseGain.value, 0);
  player.selectTrack(1, true, false);
  audio.onloadedmetadata();
  h.sound.onMainAudioPlaying();
  h.advanceTime(800);
  assert.equal(noiseGain.value, 0, 'first restore timer must have been cancelled on rapid skip');
  h.advanceTime(400);
  assert.ok(noiseGain.value > 0);
  assert.equal(purrGain.value, 0.4);

  // Safety fallback: if next track play() rejects, ambient restores and keepalive takes over on mobile
  rejectNextPlay = true;
  player.selectTrack(0, true, false);
  assert.equal(noiseGain.value, 0);
  assert.equal(purrGain.value, 0);
  audio.onloadedmetadata();
  await new Promise(setImmediate);
  assert.ok(noiseGain.value > 0);
  assert.equal(purrGain.value, 0.4);
  assert.equal(h.sound.isAmbientKeepalivePlaying(), true);

  // Timeout fallback: if onplaying never fires, 5000ms timer restores ambient and starts keepalive
  h.mainAudio.paused = false;
  h.sound.onMainAudioPlay();
  audio.paused = false;
  player.selectTrack(1, true, false);
  assert.equal(noiseGain.value, 0);
  h.advanceTime(4999);
  assert.equal(noiseGain.value, 0);
  h.advanceTime(1);
  await new Promise(setImmediate);
  assert.ok(noiseGain.value > 0);
  assert.equal(purrGain.value, 0.4);
  assert.equal(h.sound.isAmbientKeepalivePlaying(), true);
});

test('[beta/index.html] mobile chime keeps silent keepalive active and headset Play/Pause toggles last ambient set', async () => {
  const h = createKeepaliveTestHarness('beta/index.html', { mobile: true });
  h.state.chimeOn = false;
  h.mainAudio.paused = true;

  // Chime OFF + no ambient -> keepalive stays off
  h.sound.onChimeChange(false);
  assert.equal(h.createdAudio.length, 0);
  assert.equal(h.sound.isAmbientKeepalivePlaying(), false);

  // Chime ON while paused with no ambient -> starts keepalive immediately
  h.state.chimeOn = true;
  h.sound.onChimeChange(true);
  await new Promise(setImmediate);
  assert.equal(h.createdAudio.length, 1);
  const keepalive = h.createdAudio[0];
  assert.equal(h.sound.isAmbientKeepalivePlaying(), true);
  assert.equal(h.mediaSession.playbackState, 'playing');

  // Headset Play/Pause with no prior ambient -> enables default white noise, keepalive stays playing
  const savesBefore = h.getSaves();
  assert.equal(h.sound.toggleAmbientFromHeadset(), true);
  await new Promise(setImmediate);
  assert.equal(h.state.bgNoiseOn, true);
  assert.equal(h.state.ambient.purr.on, false);
  assert.equal(h.state.ambient.fire.on, false);
  assert.equal(h.sound.isAmbientKeepalivePlaying(), true);
  assert.equal(h.getSaves(), savesBefore, 'headset toggle must not overwrite tape_prefs');

  // Second headset toggle turns white noise off, keepalive stays playing for Chime
  assert.equal(h.sound.toggleAmbientFromHeadset(), true);
  assert.equal(h.state.bgNoiseOn, false);
  assert.equal(h.sound.isAmbientKeepalivePlaying(), true);

  // User enables noise + purr, then toggles off/on via headset -> restores both layers
  h.sound.setBgNoise(true);
  h.sound.setAmbient('purr', true);
  await new Promise(setImmediate);
  const savesWithSet = h.getSaves();
  assert.equal(h.sound.toggleAmbientFromHeadset(), true);
  assert.equal(h.state.bgNoiseOn, false);
  assert.equal(h.state.ambient.purr.on, false);
  assert.equal(h.sound.isAmbientKeepalivePlaying(), true);
  assert.equal(h.sound.toggleAmbientFromHeadset(), true);
  await new Promise(setImmediate);
  assert.equal(h.state.bgNoiseOn, true);
  assert.equal(h.state.ambient.purr.on, true);
  assert.equal(h.getSaves(), savesWithSet);

  // External OS pause during chime-only keepalive still yields focus and resumes cleanly
  h.sound.toggleAmbientFromHeadset();
  assert.equal(h.state.bgNoiseOn, false);
  assert.equal(h.state.ambient.purr.on, false);
  keepalive.paused = true;
  keepalive.emit('pause');
  assert.equal(h.sound.isAmbientPausedViaKeepalive(), true);
  assert.equal(h.mediaSession.playbackState, 'paused');
  keepalive.paused = false;
  keepalive.emit('play');
  assert.equal(h.sound.isAmbientPausedViaKeepalive(), false);
  assert.equal(h.mediaSession.playbackState, 'playing');

  // Sleep timer suppresses keepalive even while chimeOn is true until main audio plays again
  h.sound.suppressKeepaliveForSleep();
  assert.equal(h.sound.isAmbientKeepalivePlaying(), false);
  h.sound.markLocalMainPause();
  h.sound.onMainAudioPause();
  assert.equal(h.sound.isAmbientKeepalivePlaying(), false);
  h.mainAudio.paused = false;
  h.sound.onMainAudioPlay();
  h.sound.markLocalMainPause();
  h.mainAudio.paused = true;
  h.sound.onMainAudioPause();
  await new Promise(setImmediate);
  assert.equal(h.sound.isAmbientKeepalivePlaying(), true);

  // Turning chime OFF while ambient is off stops keepalive
  h.state.chimeOn = false;
  h.sound.onChimeChange(false);
  assert.equal(h.sound.isAmbientKeepalivePlaying(), false);

  // Turning chime ON while main track is playing only primes keepalive
  h.mainAudio.paused = false;
  h.state.chimeOn = true;
  h.sound.onChimeChange(true);
  await new Promise(setImmediate);
  assert.equal(h.sound.isAmbientKeepalivePlaying(), false);
});

test('[beta/index.html] EQ attaches lazily before Spatial with a single media source, headroom preamp, deadzone, bypass, and resume', async () => {
  const { window } = loadPlayerModule('beta/index.html');
  const filters = [];
  const gains = [];
  const connections = [];
  let mediaSourceCalls = 0;
  let resumeCalls = 0;
  const createdCtxs = [];

  const makeParam = (initial = 0) => ({
    value: initial,
    lastTarget: null,
    setValueAtTime(v) { this.value = v; },
    linearRampToValueAtTime(v) { this.value = v; },
    cancelScheduledValues() {},
    setTargetAtTime(v) { this.value = v; this.lastTarget = v; }
  });

  window.AudioContext = class {
    constructor() {
      this.state = 'running';
      this.currentTime = 1;
      this.sampleRate = 48000;
      this.destination = { kind: 'destination' };
      createdCtxs.push(this);
    }
    resume() {
      resumeCalls++;
      this.state = 'running';
      return Promise.resolve();
    }
    createMediaElementSource(audioEl) {
      mediaSourceCalls++;
      const node = { kind: 'mediaSource', audioEl, connect(dest) { connections.push([node, dest]); } };
      return node;
    }
    createBiquadFilter() {
      const node = {
        kind: 'biquad',
        type: 'lowpass',
        frequency: makeParam(350),
        Q: makeParam(1),
        gain: makeParam(0),
        connect(dest) { connections.push([node, dest]); }
      };
      filters.push(node);
      return node;
    }
    createGain() {
      const node = { kind: 'gain', gain: makeParam(1), connect(dest, out = 0, inp = 0) { connections.push([node, dest, out, inp]); } };
      gains.push(node);
      return node;
    }
    createStereoPanner() {
      const node = { kind: 'panner', pan: makeParam(0), connect(dest) { connections.push([node, dest]); } };
      return node;
    }
    createChannelSplitter(n) {
      const node = { kind: 'splitter', n, connect(dest, out = 0) { connections.push([node, dest, out]); } };
      return node;
    }
    createChannelMerger(n) {
      const node = { kind: 'merger', n, connect(dest) { connections.push([node, dest]); } };
      return node;
    }
    createOscillator() {
      return { type: 'sine', frequency: makeParam(0), setPeriodicWave() {}, connect() {}, start() {}, stop() {} };
    }
    createPeriodicWave() { return {}; }
  };

  const makeClassList = () => {
    const set = new Set();
    return {
      add: (...cs) => cs.forEach((c) => set.add(c)),
      remove: (...cs) => cs.forEach((c) => set.delete(c)),
      toggle: (c, f) => (f === undefined ? (set.has(c) ? set.delete(c) : set.add(c)) : (f ? set.add(c) : set.delete(c))),
      contains: (c) => set.has(c)
    };
  };

  const cssVars = new Map();
  const attrs = new Map();
  const toasts = [];
  const state = {
    curVolume: 1,
    spatialMode: 0,
    audioBalance: 0,
    eqX: 0,
    eqY: 0,
    ambient: { purr: { on: false, vol: 0.35 }, fire: { on: false, vol: 0.35 } }
  };
  const el = {
    audio: { paused: true },
    ambientWidgets: { classList: makeClassList() },
    eqPad: {
      classList: makeClassList(),
      style: { setProperty: (k, v) => cssVars.set(k, v) },
      setAttribute: (k, v) => attrs.set(k, String(v))
    },
    volStrip: { classList: makeClassList() }
  };
  let saves = 0;
  const sound = window.TapeBeta.sound.createSoundController({
    el, ICONS: {}, state,
    ui: { showToast: (msg) => toasts.push(msg), setTip: () => {} },
    library: { savePrefs: () => { saves++; } }
  });

  // Flat EQ stays completely lazy (no createMediaElementSource)
  sound.setEq(0, 0, false);
  assert.equal(mediaSourceCalls, 0);
  assert.equal(sound.isEqActive(), false);
  assert.equal(el.eqPad.classList.contains('eq-flat'), true);
  assert.equal(el.ambientWidgets.classList.contains('eq-active'), false);
  assert.equal(attrs.get('aria-valuetext'), 'EQ: Flat');

  // Deadzone < 0.12 snaps to (0, 0) Flat and still stays lazy
  sound.setEq(0.08, -0.06, true);
  assert.equal(state.eqX, 0);
  assert.equal(state.eqY, 0);
  assert.equal(mediaSourceCalls, 0);
  assert.equal(saves, 1);

  // Diagonal extreme (+8/+8) allowed; square-to-disc mapping keeps visual dot inside circular rim
  sound.setEq(1, 1, true);
  assert.equal(mediaSourceCalls, 1);
  assert.equal(state.eqX, 1);
  assert.equal(state.eqY, 1);
  assert.equal(sound.isEqActive(), true);
  assert.equal(el.eqPad.classList.contains('eq-flat'), false);
  assert.equal(el.ambientWidgets.classList.contains('eq-active'), true);
  assert.equal(cssVars.get('--eq-x'), '79.7%');
  assert.equal(cssVars.get('--eq-y'), '20.3%');
  assert.equal(sound.formatEqLabel(), 'EQ: Bass +8 · Treble +8');

  const lowFilter = filters[0];
  const highFilter = filters[1];
  const preampGain = gains[0];
  assert.equal(lowFilter.type, 'lowshelf');
  assert.equal(lowFilter.frequency.value, 150);
  assert.equal(lowFilter.gain.value, 8);
  assert.equal(highFilter.type, 'highshelf');
  assert.equal(highFilter.frequency.value, 3200);
  assert.equal(highFilter.gain.value, 8);
  const expectedPreamp = Math.pow(10, (-8 * 0.7) / 20);
  assert.ok(Math.abs(preampGain.gain.value - expectedPreamp) < 1e-4, `expected preamp ~${expectedPreamp}, got ${preampGain.gain.value}`);

  // Verify graph topology: mediaSource -> lowFilter -> highFilter -> preampGain -> Spatial branches
  assert.equal(connections[0][0].kind, 'mediaSource');
  assert.equal(connections[0][1], lowFilter);
  assert.equal(connections[1][0], lowFilter);
  assert.equal(connections[1][1], highFilter);
  assert.equal(connections[2][0], highFilter);
  assert.equal(connections[2][1], preampGain);
  assert.ok(connections.some(([from, to]) => from === preampGain && to.kind === 'panner'), 'preamp must feed Spatial dry panner');

  // Cycling Spatial reuses the exact same single MediaElementAudioSourceNode
  sound.cycleSpatialMode();
  sound.setAudioBalance(-0.5, true);
  assert.equal(mediaSourceCalls, 1);

  // Vocal Cut branch (Off -> Speakers -> Headphones -> Vocal Cut -> Off):
  // stereo-forced input -> Side [S, -S] via splitter/merger + Mid (L+R)/2 keeping only LR4 lows <200 Hz and highs >6 kHz
  const outs = (node) => connections.filter(([from]) => from === node).map(([, to, out, inp]) => ({ to, out, inp }));
  const stereoIn = outs(preampGain).map((c) => c.to).find((n) => n.kind === 'gain' && n.channelCount === 2 && n.channelCountMode === 'explicit');
  assert.ok(stereoIn, 'preamp must feed a stereo-forcing gain (mono files -> L=R)');
  const splitter = outs(stereoIn).map((c) => c.to).find((n) => n.kind === 'splitter');
  assert.ok(splitter, 'side path must split L/R');
  const halves = outs(splitter);
  assert.deepEqual(halves.map((c) => [c.out, c.to.gain.value]).sort(), [[0, 0.5], [1, -0.5]]);
  const side = outs(halves[0].to)[0].to;
  assert.equal(outs(halves[1].to)[0].to, side, 'L/2 and -R/2 must sum into one Side node');
  const merger = outs(side).find((c) => c.to.kind === 'merger');
  assert.equal(merger?.inp, 0, 'S goes to merger L');
  const sideInv = outs(side).find((c) => c.to.kind === 'gain')?.to;
  assert.equal(sideInv?.gain.value, -1);
  assert.deepEqual(outs(sideInv).map((c) => [c.to.kind, c.inp]), [['merger', 1]], '-S goes to merger R');
  const mid = outs(stereoIn).map((c) => c.to).find((n) => n.kind === 'gain' && n.channelCount === 1);
  assert.equal(mid?.channelInterpretation, 'speakers', 'mid = speakers downmix (L+R)/2');
  const chain = (first) => { const f = [first]; let n = first; while (n.kind === 'biquad' && (n = outs(n)[0]?.to)) f.push(n); return f; };
  const bands = outs(mid).map((c) => chain(c.to));
  const lowBand = bands.find((b) => b[0].type === 'lowpass');
  const highBand = bands.find((b) => b[0].type === 'highpass');
  assert.deepEqual(lowBand.slice(0, 2).map((f) => [f.type, f.frequency.value, f.Q.value]), [['lowpass', 200, Math.SQRT1_2], ['lowpass', 200, Math.SQRT1_2]], 'LR4 lowpass 200 Hz');
  assert.deepEqual(highBand.slice(0, 2).map((f) => [f.type, f.frequency.value, f.Q.value]), [['highpass', 6000, Math.SQRT1_2], ['highpass', 6000, Math.SQRT1_2]], 'LR4 highpass 6 kHz');
  const midKeep = lowBand[2];
  assert.equal(highBand[2], midKeep);
  assert.equal(midKeep.channelCount, 2, 'kept mid is upmixed to L=R');
  const vcSum = outs(midKeep)[0].to;
  assert.ok(outs(merger.to).some((c) => c.to === vcSum), 'side and kept mid must be summed');
  assert.ok(outs(vcSum).some((c) => c.to.kind === 'panner'), 'vocal cut must pass through balance panner');
  assert.ok(!outs(preampGain).some((c) => c.to === vcSum), 'no unfiltered original in vocal cut sum');
  assert.equal(state.spatialMode, 1);
  sound.cycleSpatialMode();
  sound.cycleSpatialMode();
  assert.equal(state.spatialMode, 3);
  assert.equal(toasts[toasts.length - 1], 'Vocal Cut');
  assert.equal(el.volStrip.classList.contains('spatial-vocal'), true);
  assert.equal(el.volStrip.classList.contains('spatial-on'), false);
  sound.cycleSpatialMode();
  assert.equal(state.spatialMode, 0);
  assert.equal(el.volStrip.classList.contains('spatial-vocal'), false);
  sound.toggleVocalCut();
  assert.equal(state.spatialMode, 3);
  sound.toggleVocalCut();
  assert.equal(state.spatialMode, 0);
  assert.equal(mediaSourceCalls, 1);

  // Diagonal extreme cuts-only (-8/-8) uses unity preamp gain (1)
  sound.setEq(-1, -1, true);
  assert.equal(lowFilter.gain.value, -8);
  assert.equal(highFilter.gain.value, -8);
  assert.equal(preampGain.gain.value, 1);
  assert.equal(sound.formatEqLabel(), 'EQ: Bass -8 · Treble -8');

  // Bypass toggles Flat <-> last non-zero EQ
  sound.toggleEqBypass();
  assert.equal(state.eqX, 0);
  assert.equal(state.eqY, 0);
  assert.equal(lowFilter.gain.value, 0);
  assert.equal(highFilter.gain.value, 0);
  assert.equal(preampGain.gain.value, 1);
  assert.equal(toasts[toasts.length - 1], 'EQ: Flat');

  sound.toggleEqBypass();
  assert.equal(state.eqX, -1);
  assert.equal(state.eqY, -1);
  assert.equal(lowFilter.gain.value, -8);
  assert.equal(highFilter.gain.value, -8);
  assert.equal(toasts[toasts.length - 1], 'EQ: Bass -8 · Treble -8');

  // resumeSpatialIfActive resumes a suspended AudioContext even when EQ & Spatial are off (latched mediaSource)
  sound.setEq(0, 0, false);
  sound.setSpatialMode(0, false, false);
  sound.setAudioBalance(0, false);
  createdCtxs[0].state = 'suspended';
  sound.resumeSpatialIfActive();
  assert.equal(resumeCalls, 1);
  assert.equal(createdCtxs[0].state, 'running');
});

test('[beta/index.html] EQ coordinates persist in tape_prefs and omit eq when flat', () => {
  const { window } = loadPlayerModule('beta/index.html');
  const state = {
    curVolume: 1,
    isMuted: false,
    preMuteVol: 1,
    mode: 0,
    shuffleOn: false,
    loopOn: false,
    chimeOn: false,
    bgNoiseOn: false,
    bgNoiseVol: 0.35,
    ambient: { purr: { on: false, vol: 0.35 }, fire: { on: false, vol: 0.35 } },
    spatialMode: 0,
    audioBalance: 0,
    eqX: 0,
    eqY: 0,
    minimalView: false,
    appClean: false,
    minimalPinned: false,
    initClockPref: false,
    initCalPref: false,
    radioOffsetMs: 0,
    bgLastColorHue: null,
    bgMode: 'color'
  };
  const library = window.TapeBeta.library.createLibraryController({
    el: {},
    KEYS: { prefs: 'tape_prefs', last: 'tape_last', init: 'tape_init', clockOffset: 'tape_clock_offset', sleepTs: 'tape_sleep_ts', bgColor: 'tape_bg_color', obsidian: 'tape_obsidian' },
    ALLOWED_EXTS: new Set(['mp3']),
    MODES: { MODE_NORMAL: 0, MODE_RANDOM_PLUS: 1, MODE_RADIO: 2 },
    state,
    ui: { setTip: () => {}, showToast: () => {} },
    clock: { getState: () => ({ analogClockOn: false, calendarOn: false }) }
  });

  // Flat EQ is omitted from tape_prefs.audio
  library.savePrefs();
  assert.equal(JSON.parse(window.localStorage.getItem('tape_prefs') || '{}').audio?.eq, undefined);

  // Active EQ saves rounded coordinates under audio.eq
  state.eqX = -0.35;
  state.eqY = 0.72;
  library.savePrefs();
  assert.deepEqual(JSON.parse(window.localStorage.getItem('tape_prefs')).audio.eq, [-0.35, 0.72]);

  // loadPrefs restores and clamps out-of-range values (both v3 and legacy flat eq)
  window.localStorage.setItem('tape_prefs', JSON.stringify({ audio: { eq: [1.8, -0.456] } }));
  library.loadPrefs();
  assert.equal(state.eqX, 1);
  assert.equal(state.eqY, -0.46);

  window.localStorage.setItem('tape_prefs', JSON.stringify({ eq: [1.8, -0.456] }));
  library.loadPrefs();
  assert.equal(state.eqX, 1);
  assert.equal(state.eqY, -0.46);

  // Invalid eq payload resets to flat
  window.localStorage.setItem('tape_prefs', JSON.stringify({ audio: { eq: ['bad', 0.2] } }));
  library.loadPrefs();
  assert.equal(state.eqX, 0);
  assert.equal(state.eqY, 0);
});

test('[beta/index.html] Clock and purr-cat swipe opens circular 2D EQ pad, positions directly at touch point, suppresses click, and respects Meditation', () => {
  const { api, window, advanceTime } = loadPlayerModule('beta/index.html');
  window.Element = class Element {};
  const makeNode = (id = '') => {
    const listeners = new Map();
    const classes = new Set();
    const captured = new Set();
    const node = {
      id,
      classList: {
        add: (...cs) => cs.forEach((c) => classes.add(c)),
        remove: (...cs) => cs.forEach((c) => classes.delete(c)),
        toggle: (c, f) => (f === undefined ? (classes.has(c) ? classes.delete(c) : classes.add(c)) : (f ? classes.add(c) : classes.delete(c))),
        contains: (c) => classes.has(c)
      },
      style: { setProperty: () => {} },
      setAttribute: () => {},
      getAttribute: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      setPointerCapture: (pid) => captured.add(pid),
      hasPointerCapture: (pid) => captured.has(pid),
      releasePointerCapture: (pid) => captured.delete(pid),
      addEventListener: (type, fn) => {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      dispatch(type, evt) {
        const list = listeners.get(type) || [];
        for (const fn of list) fn({ type, target: node, preventDefault() {}, stopPropagation() {}, ...evt });
      },
      getBoundingClientRect: () => ({ left: 100, top: 20, width: 188, height: 188, bottom: 208, right: 288 }),
      contains: () => false
    };
    return node;
  };

  const ambientWidgets = makeNode('ambientWidgets');
  const analogClock = makeNode('analogClock');
  const purrCat = makeNode('purrCat');
  const eqPad = makeNode('eqPad');
  const el = Object.assign({}, api.el, { ambientWidgets, analogClock, purrCat, eqPad });
  const state = {
    curVolume: 1,
    bgNoiseOn: false,
    bgNoiseVol: 0.35,
    fadingToPause: false,
    minimalView: false,
    eqX: 0,
    eqY: 0,
    ambient: { purr: { on: false, vol: 0.35 }, fire: { on: false, vol: 0.35 } }
  };
  const eqCalls = [];
  let bgTaps = 0;
  let pulseResets = 0;
  const noop = () => {};

  const ctx = {
    el,
    state,
    ui: { showToast: noop, syncBgColor: noop },
    player: { getTargetAudioVolume: () => 1, setMinimalView: noop },
    sound: {
      getSharedAudioCtx: () => null,
      rampAudioVolume: noop,
      syncBgNoiseVolume: noop,
      showSheetPulse: noop,
      handleBgTap: () => { bgTaps++; },
      resetPulseTaps: () => { pulseResets++; },
      setEq: (x, y, persist) => {
        const nx = Math.max(-1, Math.min(1, x));
        const ny = Math.max(-1, Math.min(1, y));
        state.eqX = Math.round(nx * 100) / 100;
        state.eqY = Math.round(ny * 100) / 100;
        eqCalls.push({ x: state.eqX, y: state.eqY, persist });
      },
      updateEqUI: noop,
      formatEqLabel: () => 'EQ'
    },
    timers: { formatStopwatch: () => '0:01' },
    library: { savePrefs: noop }
  };
  const clock = window.TapeBeta.clock.createClockController(ctx);
  clock.setAnalogClock(true, false);
  clock.bindEvents();

  assert.equal(ambientWidgets.classList.contains('has-widget'), true);

  // 1. Quick click on clock triggers bg tap without opening EQ pad
  analogClock.dispatch('pointerdown', { pointerId: 1, pointerType: 'touch', button: 0, clientX: 190, clientY: 110 });
  advanceTime(80);
  analogClock.dispatch('pointerup', { pointerId: 1, pointerType: 'touch', button: 0, clientX: 190, clientY: 110 });
  analogClock.dispatch('click', {});
  assert.equal(eqPad.classList.contains('open'), false);
  assert.equal(bgTaps, 1);

  // 2. Swiping >= 10px on clock cancels meditation hold, opens pad, positions directly at touch point, persists on release, suppresses click
  // rect center: (194, 114), scale = 188 * 0.3 = 56.4 => (+28.2, -28.2) maps to (0.5, 0.5)
  analogClock.dispatch('pointerdown', { pointerId: 2, pointerType: 'touch', button: 0, clientX: 194, clientY: 114 });
  advanceTime(80);
  analogClock.dispatch('pointermove', { pointerId: 2, pointerType: 'touch', button: 0, clientX: 222.2, clientY: 85.8 });
  assert.equal(eqPad.classList.contains('open'), true);
  assert.equal(ambientWidgets.classList.contains('eq-open'), true);
  assert.equal(pulseResets, 1);
  assert.equal(state.eqX, 0.5);
  assert.equal(state.eqY, 0.5);
  assert.equal(eqCalls[eqCalls.length - 1].persist, false);

  advanceTime(400);
  assert.equal(clock.getState().breathOn, false, 'swipe must cancel meditation hold');

  analogClock.dispatch('pointerup', { pointerId: 2, pointerType: 'touch', button: 0, clientX: 222.2, clientY: 85.8 });
  analogClock.dispatch('click', {});
  assert.equal(eqPad.classList.contains('open'), false);
  assert.equal(ambientWidgets.classList.contains('eq-open'), false);
  assert.equal(eqCalls[eqCalls.length - 1].persist, true);
  assert.equal(bgTaps, 1, 'swipe release must suppress clock click');

  // 3. Touching elsewhere jumps directly to that absolute position under the pointer
  eqCalls.length = 0;
  analogClock.dispatch('pointerdown', { pointerId: 3, pointerType: 'touch', button: 0, clientX: 153.8, clientY: 142.2 });
  analogClock.dispatch('pointermove', { pointerId: 3, pointerType: 'touch', button: 0, clientX: 165.8, clientY: 142.2 });
  assert.equal(state.eqX, -0.5);
  assert.equal(state.eqY, -0.5);
  analogClock.dispatch('pointerup', { pointerId: 3, pointerType: 'touch', button: 0, clientX: 165.8, clientY: 142.2 });

  // 4. Holding 400ms without movement still starts Meditation, and swiping during Meditation does NOT open EQ pad
  analogClock.dispatch('pointerdown', { pointerId: 4, pointerType: 'touch', button: 0, clientX: 190, clientY: 110 });
  advanceTime(410);
  assert.equal(clock.getState().breathOn, true);
  analogClock.dispatch('pointermove', { pointerId: 4, pointerType: 'touch', button: 0, clientX: 250, clientY: 110 });
  assert.equal(eqPad.classList.contains('open'), false);
  analogClock.dispatch('pointerup', { pointerId: 4, pointerType: 'touch', button: 0, clientX: 250, clientY: 110 });
  clock.setClockBreath(false, false);

  // 5. Swiping on purr cat opens EQ pad, adjusts EQ, persists, and suppresses cat -> clock switch
  state.ambient.purr.on = true;
  clock.onPurrChange(true);
  assert.equal(clock.getState().purrCatVisible, true);
  assert.equal(ambientWidgets.classList.contains('has-widget'), true);
  eqCalls.length = 0;
  purrCat.dispatch('pointerdown', { pointerId: 5, pointerType: 'touch', button: 0, clientX: 194, clientY: 114 });
  purrCat.dispatch('pointermove', { pointerId: 5, pointerType: 'touch', button: 0, clientX: 179.9, clientY: 114 });
  assert.equal(eqPad.classList.contains('open'), true);
  assert.equal(state.eqX, -0.25);
  assert.equal(state.eqY, 0);
  purrCat.dispatch('pointerup', { pointerId: 5, pointerType: 'touch', button: 0, clientX: 179.9, clientY: 114 });
  purrCat.dispatch('click', {});
  assert.equal(eqPad.classList.contains('open'), false);
  assert.equal(eqCalls[eqCalls.length - 1].persist, true);
  assert.equal(clock.getState().purrCatVisible, true, 'cat swipe must not switch back to clock');
});

test('[beta/index.html] right-click, 2-finger tap, and Shift+N toggle all ambient without breaking fast BPM taps', async () => {
  const { api, window, advanceTime } = loadPlayerModule('beta/index.html');
  window.Element = class Element {};
  window.HTMLElement = class HTMLElement extends window.Element {};
  window.AudioContext = class {
    constructor() { this.state = 'running'; this.currentTime = 0; this.sampleRate = 44100; this.destination = {}; }
    createBuffer(channels, length, sampleRate) {
      const channelData = Array.from({ length: channels }, () => new Float32Array(length));
      return { numberOfChannels: channels, length, sampleRate, getChannelData: (ch) => channelData[ch] };
    }
    createBufferSource() {
      return { buffer: null, loop: false, connect() {}, start() {}, stop() {} };
    }
    createBiquadFilter() {
      return { type: 'lowpass', frequency: { value: 1100 }, connect() {} };
    }
    createGain() {
      return {
        gain: { value: 0, cancelScheduledValues() {}, setValueAtTime(v) { this.value = v; }, linearRampToValueAtTime(v) { this.value = v; }, setTargetAtTime(v) { this.value = v; } },
        connect() {}
      };
    }
  };

  const docListeners = new Map();
  const winListeners = new Map();
  const origDocAdd = window.document.addEventListener.bind(window.document);
  const origWinAdd = window.addEventListener.bind(window);
  window.document.addEventListener = (type, fn, opts) => {
    if (!docListeners.has(type)) docListeners.set(type, []);
    docListeners.get(type).push(fn);
    return origDocAdd(type, fn, opts);
  };
  window.addEventListener = (type, fn, opts) => {
    if (!winListeners.has(type)) winListeners.set(type, []);
    winListeners.get(type).push(fn);
    return origWinAdd(type, fn, opts);
  };
  const emitDoc = (type, evt) => { for (const fn of docListeners.get(type) || []) fn({ preventDefault() {}, ...evt }); };
  const emitWin = (type, evt) => { for (const fn of winListeners.get(type) || []) fn({ preventDefault() {}, ...evt }); };

  const toasts = [];
  let saves = 0;
  let pulseResets = 0;
  let bgTapCount = 0;
  const state = {
    bgNoiseOn: false,
    bgNoiseVol: 0.35,
    ambient: { purr: { on: false, vol: 0.35 }, fire: { on: false, vol: 0.35 } },
    bgColorHue: null,
    bgMode: 'color',
    bgLastColorHue: null,
    bgCustomImageUrl: null,
    bgFolderImageUrl: null
  };
  api.el.launcher.classList.add('hidden');
  api.el.plSheet.classList.remove('open');

  const sound = window.TapeBeta.sound.createSoundController({
    el: api.el,
    ICONS: {},
    state,
    ui: { showToast: (msg) => toasts.push(msg) },
    clock: { getState: () => ({ breathNoiseDucking: false, clockTimerNoiseDucking: false }), onPurrChange() {} },
    library: { savePrefs: () => { saves++; } }
  });
  const wrappedSound = Object.assign({}, sound, {
    handleBgTap: () => { bgTapCount++; },
    resetPulseTaps: () => { pulseResets++; }
  });
  window.TapeBeta.bgGestures.bindBgGestures({
    el: api.el,
    state,
    ui: { showToast: (msg) => toasts.push(msg) },
    sound: wrappedSound,
    library: { savePrefs: () => { saves++; } },
    setSheets() {}
  });

  // 1. Desktop right-click on body with no prior mix turns on white noise
  emitDoc('pointerdown', { pointerId: 1, pointerType: 'mouse', button: 2, clientX: 200, clientY: 120, target: window.document.body });
  emitWin('pointerup', { pointerId: 1, pointerType: 'mouse', button: 2, clientX: 200, clientY: 120, target: window.document.body });
  await new Promise(setImmediate);
  assert.equal(state.bgNoiseOn, true);
  assert.equal(toasts[toasts.length - 1], 'Ambient: Noise');
  assert.equal(pulseResets, 1);
  assert.ok(saves >= 1);

  // Right-click drag (>= 10px) and right-click on #analogClock are ignored
  emitDoc('pointerdown', { pointerId: 2, pointerType: 'mouse', button: 2, clientX: 200, clientY: 120, target: window.document.body });
  emitWin('pointerup', { pointerId: 2, pointerType: 'mouse', button: 2, clientX: 215, clientY: 120, target: window.document.body });
  assert.equal(state.bgNoiseOn, true);
  emitDoc('pointerdown', { pointerId: 3, pointerType: 'mouse', button: 2, clientX: 200, clientY: 120, target: api.el.analogClock });
  emitWin('pointerup', { pointerId: 3, pointerType: 'mouse', button: 2, clientX: 200, clientY: 120, target: api.el.analogClock });
  assert.equal(state.bgNoiseOn, true);

  // 2. Enable purr + fire alongside noise; mobile 2-finger tap cancels single-finger tap/hold and turns ALL off
  sound.setAmbient('purr', true, { persist: true, silent: true });
  sound.setAmbient('fire', true, { persist: true, silent: true });
  await new Promise(setImmediate);
  const tapsBeforeTwoFinger = bgTapCount;
  emitDoc('pointerdown', { pointerId: 10, pointerType: 'touch', button: 0, clientX: 120, clientY: 120, target: window.document.body });
  advanceTime(60);
  emitDoc('pointerdown', { pointerId: 11, pointerType: 'touch', button: 0, clientX: 260, clientY: 130, target: window.document.body });
  emitWin('pointerup', { pointerId: 10, pointerType: 'touch', button: 0, clientX: 120, clientY: 120, target: window.document.body });
  emitWin('pointerup', { pointerId: 11, pointerType: 'touch', button: 0, clientX: 260, clientY: 130, target: window.document.body });
  assert.equal(state.bgNoiseOn, false);
  assert.equal(state.ambient.purr.on, false);
  assert.equal(state.ambient.fire.on, false);
  assert.equal(bgTapCount, tapsBeforeTwoFinger, '2-finger tap must not trigger single-finger bg tap');
  assert.equal(toasts[toasts.length - 1], 'Ambient: OFF');

  // 3. 2-finger move >= 18px cancels toggle
  emitDoc('pointerdown', { pointerId: 12, pointerType: 'touch', button: 0, clientX: 120, clientY: 120, target: window.document.body });
  advanceTime(40);
  emitDoc('pointerdown', { pointerId: 13, pointerType: 'touch', button: 0, clientX: 260, clientY: 130, target: window.document.body });
  emitWin('pointermove', { pointerId: 13, pointerType: 'touch', button: 0, clientX: 290, clientY: 130 });
  emitWin('pointerup', { pointerId: 12, pointerType: 'touch', button: 0, clientX: 120, clientY: 120, target: window.document.body });
  emitWin('pointerup', { pointerId: 13, pointerType: 'touch', button: 0, clientX: 290, clientY: 130, target: window.document.body });
  assert.equal(state.bgNoiseOn, false);
  assert.equal(state.ambient.purr.on, false);
  assert.equal(state.ambient.fire.on, false);

  // 4. Clean 2-finger tap restores exact prior mix (Purr + Noise + Fire)
  emitDoc('pointerdown', { pointerId: 14, pointerType: 'touch', button: 0, clientX: 120, clientY: 120, target: window.document.body });
  advanceTime(40);
  emitDoc('pointerdown', { pointerId: 15, pointerType: 'touch', button: 0, clientX: 260, clientY: 130, target: window.document.body });
  emitWin('pointerup', { pointerId: 14, pointerType: 'touch', button: 0, clientX: 120, clientY: 120, target: window.document.body });
  emitWin('pointerup', { pointerId: 15, pointerType: 'touch', button: 0, clientX: 260, clientY: 130, target: window.document.body });
  await new Promise(setImmediate);
  assert.equal(state.bgNoiseOn, true);
  assert.equal(state.ambient.purr.on, true);
  assert.equal(state.ambient.fire.on, true);
  assert.equal(toasts[toasts.length - 1], 'Ambient: Purr + Noise + Fire');

  // 5. Rapid 1-finger taps (220ms apart = ~272 BPM) all go to handleBgTap without toggling ambient
  const tapsBeforeFast = bgTapCount;
  emitDoc('pointerdown', { pointerId: 20, pointerType: 'touch', button: 0, clientX: 200, clientY: 120, target: window.document.body });
  emitWin('pointerup', { pointerId: 20, pointerType: 'touch', button: 0, clientX: 200, clientY: 120, target: window.document.body });
  advanceTime(220);
  emitDoc('pointerdown', { pointerId: 21, pointerType: 'touch', button: 0, clientX: 200, clientY: 120, target: window.document.body });
  emitWin('pointerup', { pointerId: 21, pointerType: 'touch', button: 0, clientX: 200, clientY: 120, target: window.document.body });
  assert.equal(bgTapCount, tapsBeforeFast + 2);
  assert.equal(state.bgNoiseOn, true);
  assert.equal(state.ambient.purr.on, true);
  assert.equal(state.ambient.fire.on, true);

  // 6. Hotkeys: Shift+N calls toggleAllAmbient, N calls setBgNoise
  let noiseCalls = 0;
  let allAmbientCalls = 0;
  window.TapeBeta.hotkeys.bindHotkeys({
    el: api.el,
    getState: () => ({ bgNoiseOn: state.bgNoiseOn, shuffleOn: false, loopOn: false, curVolume: 1, clock: {} }),
    actions: {
      setBgNoise: () => { noiseCalls++; },
      toggleAllAmbient: () => { allAmbientCalls++; }
    }
  });
  emitWin('keydown', { code: 'KeyN', key: 'n', shiftKey: false, metaKey: false, ctrlKey: false, altKey: false });
  emitWin('keydown', { code: 'KeyN', key: 'N', shiftKey: true, metaKey: false, ctrlKey: false, altKey: false });
  assert.equal(noiseCalls, 1);
  assert.equal(allAmbientCalls, 1);
});

test('[beta/index.html] TTS paste & clipboard reader: no share_target, preserves session paste, inline SVG play/pause, ducks audio, and handles controls/Esc', async () => {
  const { api, window, advanceTime } = loadPlayerModule('beta/index.html');
  window.Element = class Element {};

  // 1. Manifest no longer declares Android share_target or launch_handler
  const manifest = JSON.parse(readRepoFile('manifest.webmanifest'));
  assert.equal(manifest.share_target, undefined);
  assert.equal(manifest.launch_handler, undefined);

  // 2. Markdown cleaning, sentence chunking (<= 220), and language detection
  const { cleanTextForSpeech, splitIntoChunks, detectLang, looksLikeSessionHash } = window.TapeBeta.tts;
  const mdSample = [
    '# Заголовок **теста**',
    'Смотри [документацию](https://example.com) и https://bare.example.org/path.',
    '```js',
    'const longBlock = "' + 'x'.repeat(100) + '";',
    '```',
    '- Первый пункт с React и TypeScript.',
    'Второй пункт без разметки!'
  ].join('\n');
  const cleaned = cleanTextForSpeech(mdSample);
  assert.doesNotMatch(cleaned, /[#*`]|https?:\/\//);
  assert.match(cleaned, /Заголовок теста/);
  assert.match(cleaned, /документацию/);
  assert.equal(detectLang(cleaned), 'ru-RU');
  assert.equal(detectLang('Hello world, testing audio ducking.'), 'en-US');

  const longRu = 'Это довольно длинное предложение на русском языке, которое нужно аккуратно разбить по знакам препинания или пробелам, чтобы движок синтеза речи в браузере Android Chrome не обрывал озвучку на середине абзаца и спокойно переходил к следующему фрагменту.';
  const longChunks = splitIntoChunks(longRu, 120);
  assert.ok(longChunks.length >= 2);
  for (const ch of longChunks) assert.ok(ch.length <= 120, `Chunk too long: ${ch.length}`);

  const validB64 = window.TapeBeta.session.encodeInitSnapshotB64({ ts: 1700000000000, active_track: 't1', tracks: { t1: 42 } });
  assert.equal(looksLikeSessionHash(`https://example.com/#s=${validB64}`), true);
  assert.equal(looksLikeSessionHash('https://example.com/#s=broken'), true);
  assert.equal(looksLikeSessionHash('A'.repeat(28)), true);
  assert.equal(looksLikeSessionHash('Привет, это обычный текст ответа.'), false);

  // 3. Minimal DOM + speechSynthesis + launchQueue harness
  const makeEl = (tag) => {
    const classes = new Set();
    const attrs = new Map();
    const listeners = new Map();
    const node = {
      tagName: String(tag).toUpperCase(),
      className: '',
      textContent: '',
      disabled: false,
      type: '',
      children: [],
      style: { setProperty: () => {}, transform: '' },
      classList: {
        add: (...cs) => cs.forEach((c) => classes.add(c)),
        remove: (...cs) => cs.forEach((c) => classes.delete(c)),
        toggle: (c, f) => (f === undefined ? (classes.has(c) ? classes.delete(c) : classes.add(c)) : (f ? classes.add(c) : classes.delete(c))),
        contains: (c) => classes.has(c)
      },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => attrs.get(k) ?? null,
      addEventListener: (t, fn) => {
        if (!listeners.has(t)) listeners.set(t, []);
        listeners.get(t).push(fn);
      },
      emit: (t, ev = {}) => {
        const e = { stopPropagation: () => {}, preventDefault: () => {}, ...ev };
        for (const fn of listeners.get(t) || []) fn(e);
      },
      append: (...cs) => node.children.push(...cs),
      replaceChildren: (...cs) => { node.children = cs; }
    };
    return node;
  };
  window.document.createElement = makeEl;
  const winListeners = new Map();
  const origAddWin = window.addEventListener.bind(window);
  window.addEventListener = (t, fn, opts) => {
    if (!winListeners.has(t)) winListeners.set(t, []);
    winListeners.get(t).push(fn);
    return origAddWin(t, fn, opts);
  };
  const emitWin = (t, ev = {}) => {
    const e = { stopPropagation: () => {}, preventDefault: () => {}, ...ev };
    for (const fn of winListeners.get(t) || []) fn(e);
  };

  const spoken = [];
  let cancelCalls = 0;
  window.SpeechSynthesisUtterance = function SpeechSynthesisUtterance(text) {
    this.text = text;
    this.lang = '';
    this.rate = 1;
    this.volume = 1;
    this.onend = null;
    this.onerror = null;
  };
  window.speechSynthesis = {
    speak: (u) => spoken.push(u),
    cancel: () => { cancelCalls++; }
  };

  const toastEl = makeEl('div');
  const toastApi = window.TapeBeta.ui.createToast(toastEl);
  const pastedSessions = [];
  const ramps = [];
  const keepaliveCalls = [];
  const state = { curVolume: 0.8, bgNoiseOn: false, bgNoiseVol: 0.5, fadingToPause: false, tracks: [] };
  const audio = { src: 'blob:song', paused: false, volume: 0.8 };
  const ctx = {
    el: {
      ...api.el,
      audio,
      launcher: makeEl('div'),
      plSheet: makeEl('div'),
      aboutSheet: makeEl('div'),
      hotkeysSheet: makeEl('div'),
      obsPopup: makeEl('div'),
      qrPopup: makeEl('div'),
      pastePrompt: makeEl('div'),
      pasteApplyBtn: makeEl('button'),
      pasteCancelBtn: makeEl('button')
    },
    state,
    ui: {
      ...toastApi,
      renderQrPopup: () => {},
      closeQrPopup: () => {},
      getCurrentQrLink: () => ''
    },
    sound: {
      rampAudioVolume: (a, b, ms) => ramps.push([a, b, ms]),
      syncBgNoiseVolume: () => {},
      syncTtsKeepalive: (on, ua) => keepaliveCalls.push([on, Boolean(ua)])
    },
    player: {
      getTargetAudioVolume: () => (ctx.tts.getState().ducking ? 0.18 : state.curVolume)
    },
    library: {
      openPastePrompt: (txt) => { pastedSessions.push(txt); return true; },
      closePastePrompt: () => {},
      applyPendingPastePrompt: () => {},
      persistCurrentProgress: () => {}
    }
  };
  ctx.el.launcher.classList.add('hidden');
  ctx.tts = window.TapeBeta.tts.createTtsController(ctx);
  const shareIo = window.TapeBeta.shareIo.bindShareAndLifecycleEvents(ctx);

  // 5. Paste priority: valid #s=, bare base64url, malformed #s=broken, and long token NEVER enter TTS
  for (const s of [
    `https://example.com/#s=${validB64}`,
    validB64,
    'https://example.com/#s=broken',
    'Z'.repeat(28)
  ]) {
    assert.equal(shareIo.handlePastedText(s), true);
    assert.equal(ctx.tts.getState().active, false, `Session-like text must not start TTS: ${s}`);
  }
  assert.equal(pastedSessions.length, 4);

  // 6. Plain/Markdown prose starts TTS inside the music, delays slow 1350ms ducking by 180ms, and crossfades back out on pause/stop
  audio.paused = false;
  audio.volume = 0.8;
  assert.equal(shareIo.handlePastedText('Первое предложение. Второе предложение. Третье предложение.'), true);
  assert.equal(ctx.tts.getState().active, true);
  assert.equal(ctx.tts.getState().ducking, false, 'Music stays up briefly so TTS emerges out of it');
  assert.equal(ctx.tts.getState().index, 0);
  assert.equal(ctx.tts.getState().total, 3);
  assert.equal(spoken.length, 1, 'TTS starts immediately inside music');
  assert.equal(spoken[0].text, 'Первое предложение.');
  assert.equal(spoken[0].lang, 'ru-RU');
  assert.equal(toastEl.classList.contains('toast-tts'), true);
  assert.equal(toastEl.classList.contains('tts-clean'), false);
  assert.equal(toastEl.children[0].children.some((c) => c.className === 'toast-tts-text'), true);
  assert.deepEqual(keepaliveCalls[keepaliveCalls.length - 1], [true, true]);

  advanceTime(190);
  assert.equal(ctx.tts.getState().ducking, true);
  assert.equal(ctx.player.getTargetAudioVolume(), 0.18);
  assert.deepEqual(ramps[ramps.length - 1], [0.8, 0.18, 1350]);

  // Clean Mode hides the phrase text inside the TTS toast in-place (same row DOM node for smooth CSS transition)
  const ttsRowRef = toastEl.children[0];
  const ttsPreviewRef = ttsRowRef.children.find((c) => c.className === 'toast-tts-text');
  assert.ok(ttsPreviewRef);
  assert.equal(ttsPreviewRef.getAttribute('aria-hidden'), 'false');

  // Inline SVG play/pause toggle inside .toast-tts-toggle (no emoji)
  const ttsControls = ttsRowRef.children.find((c) => c.className === 'toast-tts-controls');
  const ttsToggle = ttsControls.children.find((c) => c.classList.contains('toast-tts-toggle'));
  assert.ok(ttsToggle);
  assert.doesNotMatch(ttsToggle.textContent, /[⏸▶]/);
  const playIco = ttsToggle.children.find((c) => c.className.includes('tts-ico-play'));
  const pauseIco = ttsToggle.children.find((c) => c.className.includes('tts-ico-pause'));
  assert.ok(playIco && pauseIco);
  assert.match(playIco.innerHTML, /<svg/);
  assert.match(pauseIco.innerHTML, /<svg/);
  assert.equal(playIco.hidden, true);
  assert.equal(pauseIco.hidden, false);

  state.appClean = true;
  ctx.tts.refreshToast();
  assert.equal(toastEl.classList.contains('tts-clean'), true);
  assert.equal(toastEl.children[0], ttsRowRef, 'TTS toast row must be reused in-place for smooth animation');
  assert.equal(ttsPreviewRef.getAttribute('aria-hidden'), 'true');
  state.appClean = false;
  ctx.tts.refreshToast();
  assert.equal(toastEl.classList.contains('tts-clean'), false);
  assert.equal(toastEl.children[0], ttsRowRef);
  assert.equal(ttsPreviewRef.getAttribute('aria-hidden'), 'false');

  // Auto-advance via onend waits 240ms inter-sentence breath
  spoken[0].onend();
  assert.equal(ctx.tts.getState().index, 1);
  assert.equal(spoken.length, 1);
  advanceTime(250);
  assert.equal(spoken.length, 2);
  assert.equal(spoken[1].text, 'Второе предложение.');

  // Cycle rate 1 -> 1.2 -> 1.4 -> 0.85 (snappy, no lead-in delay)
  ctx.tts.cycleRate();
  assert.equal(ctx.tts.getState().rate, 1.2);
  assert.equal(spoken[spoken.length - 1].rate, 1.2);
  ctx.tts.cycleRate();
  assert.equal(ctx.tts.getState().rate, 1.4);
  ctx.tts.cycleRate();
  assert.equal(ctx.tts.getState().rate, 0.85);

  // Soft pause swells music IMMEDIATELY (1350ms), keeps TTS speaking for 280ms lead, then cuts at word boundary
  const cancelsBeforePause = cancelCalls;
  const activeUtt = spoken[spoken.length - 1];
  ctx.tts.pause();
  assert.equal(playIco.hidden, false, 'Show inline SVG play icon while paused');
  assert.equal(pauseIco.hidden, true, 'Hide inline SVG pause icon while paused');
  assert.equal(ctx.tts.getState().paused, true);
  assert.equal(ctx.tts.getState().ducking, false);
  assert.equal(ctx.player.getTargetAudioVolume(), 0.8);
  assert.deepEqual(ramps[ramps.length - 1], [0.8, 0.8, 1350]);
  assert.equal(cancelCalls, cancelsBeforePause, 'Keep TTS speaking while music starts swelling back up');
  advanceTime(290);
  assert.equal(cancelCalls, cancelsBeforePause, 'After lead, wait for word boundary or fallback');
  activeUtt.onboundary({ name: 'word' });
  assert.ok(cancelCalls > cancelsBeforePause);
  assert.equal(keepaliveCalls[keepaliveCalls.length - 1][0], false);

  ctx.tts.resume();
  assert.equal(ctx.tts.getState().paused, false);
  assert.equal(ctx.tts.getState().index, 1);
  advanceTime(190);

  // Prev / Next step (immediate when speaking)
  ctx.tts.step(-1);
  assert.equal(ctx.tts.getState().index, 0);
  ctx.tts.step(2);
  assert.equal(ctx.tts.getState().index, 2);

  // Esc hotkey soft-stops active TTS: immediately removes .show (fading pill out) and cleans up after fallback/transition
  window.TapeBeta.hotkeys.bindHotkeys({
    el: ctx.el,
    getState: () => ({ uiHidden: false }),
    actions: {
      isTtsActive: () => Boolean(ctx.tts.getState().active),
      stopTts: () => ctx.tts.stop()
    }
  });
  emitWin('keydown', { key: 'Escape', code: 'Escape', metaKey: false, ctrlKey: false, altKey: false, shiftKey: false });
  assert.equal(ctx.tts.getState().active, false);
  assert.equal(toastEl.classList.contains('show'), false);
  assert.equal(toastEl.classList.contains('toast-tts'), true, 'Keep pill class while fading out');
  advanceTime(310);
  assert.equal(toastEl.classList.contains('toast-tts'), false);

  // 7. Explicit clipboard read helper trims text, handles empty & denied states
  let clipMode = 'text';
  window.navigator.clipboard = {
    readText: async () => {
      if (clipMode === 'deny') throw new Error('denied');
      if (clipMode === 'empty') return '   \n  ';
      return '  Текст из буфера.  ';
    }
  };
  assert.equal(await shareIo.readClipboardToTts(), true);
  assert.equal(ctx.tts.getState().active, true);
  assert.equal(spoken[spoken.length - 1].text, 'Текст из буфера.');
  ctx.tts.stop({ immediate: true });
  advanceTime(310);

  clipMode = 'empty';
  assert.equal(await shareIo.readClipboardToTts(), false);
  assert.equal(toastEl.textContent, 'Clipboard empty');

  clipMode = 'deny';
  assert.equal(await shareIo.readClipboardToTts(), false);
  assert.equal(toastEl.textContent, 'Clipboard access denied · Hold TTS to enter text');

  // Mobile preserves normal paste routing, but explicit clipboard TTS is available.
  const origMatchMedia = window.matchMedia;
  window.matchMedia = (q) => ({ matches: q === '(pointer: coarse)' });
  try {
    pastedSessions.length = 0;
    assert.equal(shareIo.handlePastedText('Обычный текст на мобилке.'), false);
    assert.equal(ctx.tts.getState().active, false);
    assert.equal(shareIo.handlePastedText(`https://example.com/#s=${validB64}`), true);
    assert.equal(pastedSessions.length, 1);
    clipMode = 'text';
    assert.equal(await shareIo.readClipboardToTts(), true);
    assert.equal(ctx.tts.getState().active, true);
    ctx.tts.stop({ immediate: true });
    advanceTime(310);
  } finally {
    window.matchMedia = origMatchMedia;
  }

  // 8. Half-hour chime suspends TTS and auto-resumes on the exact same sentence, restoring music to ducked target
  const soundCtrl = window.TapeBeta.sound.createSoundController({
    el: ctx.el,
    ICONS: { up: '', down: '' },
    state: { ...state, curVolume: 0.8, chimeOn: true, bgNoiseOn: false, bgNoiseVol: 0, sleepWaitReturn: false, ambient: { purr: { on: false }, fire: { on: false } } },
    ui: { showToast: () => {} },
    library: { savePrefs: () => {} },
    clock: { getState: () => ({ breathNoiseDucking: false, clockTimerNoiseDucking: false }), clearNoiseDuckFlags: () => {} },
    player: ctx.player,
    tts: ctx.tts
  });
  audio.paused = false;
  audio.volume = 0.8;
  assert.equal(ctx.tts.speakText('Первая. Вторая. Третья.'), true);
  advanceTime(370);
  ctx.tts.step(1);
  assert.equal(ctx.tts.getState().index, 1);
  const spokenBeforeChime = spoken.length;
  const cancelsBeforeChime = cancelCalls;
  soundCtrl.runChimeAudioSequence(false); // half-hour chime: fadeOutMs=1400, chimeTailMs=2500
  assert.equal(ctx.tts.getState().paused, true);
  assert.equal(ctx.tts.getState().resumeAfterChime, true);
  assert.equal(ctx.tts.getState().index, 1);
  assert.ok(cancelCalls > cancelsBeforeChime);
  advanceTime(1400 + 2500 + 50 + 370);
  assert.equal(ctx.tts.getState().paused, false);
  assert.equal(ctx.tts.getState().resumeAfterChime, false);
  assert.equal(ctx.tts.getState().index, 1);
  assert.equal(spoken.length, spokenBeforeChime + 1);
  assert.equal(spoken[spoken.length - 1].text, 'Вторая.');
  assert.equal(ctx.player.getTargetAudioVolume(), 0.18, 'Music should stay ducked while TTS resumes');

  // If user manually stops TTS during chime, it must NOT auto-resume
  soundCtrl.runChimeAudioSequence(false);
  assert.equal(ctx.tts.getState().resumeAfterChime, true);
  ctx.tts.stop({ immediate: true });
  const spokenAfterManualStop = spoken.length;
  advanceTime(1400 + 2500 + 50 + 370);
  assert.equal(ctx.tts.getState().active, false);
  assert.equal(spoken.length, spokenAfterManualStop);

  // 9. Clock timer alarm pauses TTS without losing text/index and restores paused toast when alarm ends
  const alarmCrownEl = Object.assign(makeEl('g'), {
    setPointerCapture: () => {},
    hasPointerCapture: () => false,
    releasePointerCapture: () => {}
  });
  const alarmClockEl = makeEl('button');
  const clockCtrl = window.TapeBeta.clock.createClockController({
    el: { ...ctx.el, analogClock: alarmClockEl, clockCrown: alarmCrownEl, clockTimerDot: makeEl('circle'), clockHandHOffset: makeEl('g'), clockHandMOffset: makeEl('g'), clockFace: makeEl('g') },
    state: { curVolume: 0.8, bgNoiseOn: false, bgNoiseVol: 0, fadingToPause: false, uiHidden: false, ambient: { purr: { on: false } } },
    ui: { ...toastApi, syncBgColor: () => {} },
    sound: { getSharedAudioCtx: () => null, rampAudioVolume: () => {}, syncBgNoiseVolume: () => {}, showSheetPulse: () => {}, handleBgTap: () => {} },
    player: ctx.player,
    library: { savePrefs: () => {} },
    timers: { formatStopwatch: (sec) => `${sec}s` },
    tts: ctx.tts
  });
  clockCtrl.setAnalogClock(true, false);
  clockCtrl.bindEvents();
  assert.equal(ctx.tts.speakText('Один. Два. Три.'), true);
  advanceTime(370);
  ctx.tts.step(2);
  assert.equal(ctx.tts.getState().index, 2);
  alarmCrownEl.emit('pointerdown', { pointerType: 'mouse', button: 0, pointerId: 11, clientY: 100 });
  emitWin('pointermove', { pointerId: 11, clientY: 116 });
  emitWin('pointerup', { pointerId: 11, clientY: 116 });
  advanceTime(Math.max(0, clockCtrl.getState().clockTimerEndMs - window.Date.now()) + 100); // chime-only timer expires
  assert.equal(clockCtrl.getState().clockTimerRinging, true);
  assert.equal(ctx.tts.getState().active, true);
  assert.equal(ctx.tts.getState().paused, true);
  assert.equal(ctx.tts.getState().suspendedByAlarm, true);
  assert.equal(ctx.tts.getState().index, 2);
  const spokenOnAlarmEnd = spoken.length;
  clockCtrl.stopClockTimerAlarm(true);
  assert.equal(ctx.tts.getState().active, true);
  assert.equal(ctx.tts.getState().paused, true);
  assert.equal(ctx.tts.getState().suspendedByAlarm, false);
  assert.equal(ctx.tts.getState().index, 2);
  assert.equal(spoken.length, spokenOnAlarmEnd, 'TTS must wait for user tap to resume after alarm');
  assert.equal(toastEl.classList.contains('toast-tts'), true);
  ctx.tts.stop({ immediate: true });
});
