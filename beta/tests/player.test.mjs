import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readRepoFile, extractInlineScripts, checkHtmlAssets, loadPlayerModule, registerCorePlayerTests } from '../../tests/harness.mjs';

test('[beta/index.html] assets and syntax integrity', () => {
  checkHtmlAssets('beta/index.html');
  const swSource = readRepoFile('sw.js');
  assert.doesNotMatch(swSource, /assets\/ambient\/(purr|fireplace)\.mp3/);
  const betaHtml = readRepoFile('beta/index.html');
  assert.doesNotMatch(betaHtml, /ambient(Purr|Fire)/);
});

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

test('[beta/index.html] sleep timer stops all active ambient layers', () => {
  const { api, window } = loadPlayerModule('beta/index.html');
  const stopped = [];
  const state = {
    curVolume: 1, bgNoiseOn: true,
    ambient: { purr: { on: true }, fire: { on: true } }
  };
  const timers = window.TapeBeta.timers.createTimersController({
    el: api.el,
    KEYS: { sleepTs: 'tape_sleep_ts' },
    state,
    ui: { setTip() {}, showToast() {} },
    modes: { syncAudioLoopToRadio() {}, exitRadioIfActive() {} },
    sound: {
      setBgNoise: () => stopped.push('noise'),
      setAmbient: (kind) => stopped.push(kind),
      cancelAudioDuck() {}
    }
  });
  timers.finishSleepTimer({ immediate: true });
  assert.deepEqual(stopped, ['noise', 'purr', 'fire']);
});

test('root router follows saved version and preserves query and hash', () => {
  const html = readRepoFile('index.html');
  const [redirectScript] = extractInlineScripts(html);

  const runRouter = ({ protocol = 'https:', search = '', hash = '', prefs = null } = {}) => {
    let redirectedTo = null;
    const ctx = vm.createContext({
      console: { error: () => {} },
      localStorage: { getItem: () => prefs },
      location: { protocol, search, hash, replace: (url) => { redirectedTo = url; } }
    });
    vm.runInContext(redirectScript, ctx);
    return redirectedTo;
  };
  assert.equal(runRouter({ search: '?x=1', hash: '#s=abc', prefs: '{"beta":true}' }), './beta/?x=1#s=abc');
  assert.equal(runRouter({ protocol: 'file:', hash: '#s=xyz', prefs: '{"beta":true}' }), './beta/index.html#s=xyz');
  assert.equal(runRouter({ prefs: '{"beta":false}' }), './stable/');
  assert.equal(runRouter({ protocol: 'file:' }), './stable/index.html');
  assert.equal(runRouter({ prefs: '{corrupt json' }), './stable/');
});

registerCorePlayerTests(test, 'beta/index.html');

test('[beta/index.html] cassette reel winding preserves total tape area and moves playhead', () => {
  const { api } = loadPlayerModule('beta/index.html');
  const { rMin, rMax, span } = api.CASSETTE;

  api.renderCassetteTape(0);
  assert.equal(Number(api.el.reelPackL.getAttribute('r')), rMax);
  assert.equal(Number(api.el.reelPackR.getAttribute('r')), rMin);
  assert.equal(Number(api.el.tapePlayed.getAttribute('width')), 0);

  api.renderCassetteTape(0.5);
  const rL50 = Number(api.el.reelPackL.getAttribute('r'));
  const rR50 = Number(api.el.reelPackR.getAttribute('r'));
  assert.ok(Math.abs(rL50 - rR50) < 0.05, 'Reels should have equal radius at 50%');
  const totalArea = rMax * rMax + rMin * rMin;
  assert.ok(Math.abs((rL50 * rL50 + rR50 * rR50) - totalArea) < 0.5, 'Total wound tape area must stay constant');

  api.renderCassetteTape(1);
  assert.equal(Number(api.el.reelPackL.getAttribute('r')), rMin);
  assert.equal(Number(api.el.reelPackR.getAttribute('r')), rMax);
  assert.equal(Number(api.el.tapePlayed.getAttribute('width')), span);
});

test('[beta/index.html] sleep timer bar drains, fades out, pauses playback, persists ts, and supports End of track', () => {
  const { api, window, advanceTime } = loadPlayerModule('beta/index.html', { rafThrows: true });

  api.el.audio.src = 'blob:fake';
  api.el.audio.paused = false;
  api.el.audio.volume = 0.8;
  api.setState({ curVolume: 0.8, radioOn: true });

  api.setSleepTimer(15);
  assert.equal(api.getState().sleepPreset, '15');
  assert.ok(api.el.sheetBtn.classList.contains('sleep-active'));
  assert.equal(api.el.sheetSleepFill.style.width, '33.33%');

  const savedTs = Number(window.localStorage.getItem('tape_sleep_ts'));
  assert.ok(Number.isFinite(savedTs) && savedTs > window.Date.now());

  // Halfway through 15m -> progress bar drains to ~16.67% (half of 1/3)
  advanceTime(7.5 * 60 * 1000);
  assert.equal(api.el.audio.paused, false);
  const midWidth = parseFloat(api.el.sheetSleepFill.style.width);
  assert.ok(midWidth > 15 && midWidth < 18, `Expected ~16.67% fill, got ${midWidth}%`);

  // At 15m + 3s: mid 6s fade-out
  advanceTime(7.5 * 60 * 1000 + 3000);
  assert.ok(api.el.audio.volume < 0.6 && api.el.audio.volume > 0.1);
  assert.equal(window.localStorage.getItem('tape_sleep_ts'), null);

  // After 6s fade completes: paused & volume restored for next session
  advanceTime(3500);
  assert.equal(api.el.audio.paused, true);
  assert.equal(api.el.audio.volume, 0.8);
  assert.equal(api.getState().sleepPreset, '0');
  assert.equal(api.el.sheetSleepFill.style.width, '0%');

  // End of track mode disables audio.loop even in Radio mode
  api.setState({ radioOn: true });
  api.setSleepTimer('end');
  assert.equal(api.getState().sleepEndOfTrack, true);
  assert.equal(api.el.audio.loop, false);
  assert.ok(api.el.sheetBtn.classList.contains('sleep-active'));
  assert.equal(window.localStorage.getItem('tape_sleep_ts'), '-1');

  // Clearing restores Radio loop, clears localStorage & resets bar
  api.clearSleepTimer();
  assert.equal(api.getState().sleepEndOfTrack, false);
  assert.equal(api.el.audio.loop, true);
  assert.equal(api.el.sheetSleepFill.style.width, '0%');
  assert.equal(window.localStorage.getItem('tape_sleep_ts'), null);
});

test('[beta/index.html] minimal view toggles cassette visibility and persists in tape_prefs', () => {
  const { api, window } = loadPlayerModule('beta/index.html');

  assert.equal(api.getMinimalView(), false);
  assert.equal(api.el.cassetteWindow.classList.contains('minimal'), false);

  api.setMinimalView(true, true);
  assert.equal(api.getMinimalView(), true);
  assert.equal(api.el.cassetteWindow.classList.contains('minimal'), true);
  assert.equal(JSON.parse(window.localStorage.getItem('tape_prefs')).minimal, true);

  api.setMinimalView(false, true);
  assert.equal(api.getMinimalView(), false);
  assert.equal(api.el.cassetteWindow.classList.contains('minimal'), false);
  assert.equal(JSON.parse(window.localStorage.getItem('tape_prefs')).minimal, false);
});

test('[beta/index.html] track loop toggles audio.loop, shows indicator, persists in tape_prefs, and yields to End-of-track sleep', () => {
  const { api, window } = loadPlayerModule('beta/index.html');

  assert.equal(api.getLoopOn(), false);
  assert.equal(api.el.audio.loop, false);

  api.setLoop(true, true);
  assert.equal(api.getLoopOn(), true);
  assert.equal(api.el.audio.loop, true);
  assert.ok(api.el.durTime.textContent.startsWith('↻ '));
  assert.equal(JSON.parse(window.localStorage.getItem('tape_prefs')).loop, true);

  // End-of-track sleep timer temporarily disables audio.loop so track can finish
  api.setSleepTimer('end');
  assert.equal(api.el.audio.loop, false);
  api.clearSleepTimer();
  assert.equal(api.el.audio.loop, true);

  api.setLoop(false, true);
  assert.equal(api.el.audio.loop, false);
  assert.equal(JSON.parse(window.localStorage.getItem('tape_prefs')).loop, false);
});

test('[beta/index.html] background 10-tap pulse meter calculates trimmed BPM and resets on long pause', () => {
  const { window } = loadPlayerModule('beta/index.html');
  const { computeTapBpm } = window.TapeBeta.utils;

  // 10 steady taps at 750ms intervals -> 80 BPM
  const steady80 = Array.from({ length: 10 }, (_, i) => 1000 + i * 750);
  assert.equal(computeTapBpm(steady80), 80);

  // 10 taps at ~1000ms (60 BPM) with one outlier jitter -> trimmed mean stays 60 BPM
  const withOutlier = [0, 1000, 2000, 3000, 4000, 4600, 5600, 6600, 7600, 8600];
  assert.equal(computeTapBpm(withOutlier), 60);

  // Too few taps -> 0
  assert.equal(computeTapBpm([100]), 0);
});

test('[beta/index.html] Radio base offset always uses tape_init (0 if missing) and never double-drifts from live progress', () => {
  const { api } = loadPlayerModule('beta/index.html');

  api.setInitSnapshot({ ts: 1_700_000_000_000, active_track: 't1', tracks: { t1: 42 } });
  // Simulate live playback saving drifted currentTime into progressCache for both known and unknown tracks
  api.saveLastTrack('t1', 120);
  api.saveLastTrack('t2', 95);

  assert.equal(api.getInitTrackOffset({ id: 't1' }), 42);
  assert.equal(api.getInitTrackOffset({ id: 't2' }), 0);
});

test('[beta/index.html] left reel analog clock and calendar arc toggle independently, render, and persist in tape_prefs', () => {
  const { api, window } = loadPlayerModule('beta/index.html');

  api.setAnalogClock(true, true);
  assert.equal(api.el.clockFace.classList.contains('visible'), true);
  assert.equal(api.el.analogClock.classList.contains('visible'), true);
  assert.equal(api.el.clockCalArc.classList.contains('visible'), false);
  assert.equal(JSON.parse(window.localStorage.getItem('tape_prefs')).clock, true);

  api.updateAnalogClock(new Date(2026, 11, 13, 3, 30, 0));
  assert.equal(api.el.clockHandM.getAttribute('transform'), 'rotate(180.0 60 60)');
  assert.equal(api.el.clockHandH.getAttribute('transform'), 'rotate(105.0 60 60)');

  // Turning calendar on with clock enabled, then hiding clock preserves calendar preference
  api.setCalendarScale(true, true);
  assert.equal(api.el.clockCalArc.classList.contains('visible'), true);
  assert.equal(JSON.parse(window.localStorage.getItem('tape_prefs')).cal, true);
  assert.ok(api.el.clockCalArc.innerHTML.includes('clock-cal-seg today'));

  api.setAnalogClock(false, true);
  assert.equal(api.el.clockFace.classList.contains('visible'), false);
  assert.equal(api.el.clockCalArc.classList.contains('visible'), false);
  assert.equal(api.el.analogClock.classList.contains('visible'), false);
  assert.equal(JSON.parse(window.localStorage.getItem('tape_prefs')).cal, true);

  // Re-opening clock restores the calendar arc automatically
  api.setAnalogClock(true, true);
  assert.equal(api.el.clockFace.classList.contains('visible'), true);
  assert.equal(api.el.clockCalArc.classList.contains('visible'), true);
  assert.equal(api.el.analogClock.classList.contains('visible'), true);
  assert.equal(JSON.parse(window.localStorage.getItem('tape_prefs')).cal, true);
});

test('[beta/index.html] right reel Obsidian note arms on unset first click, opens app on second click, persists config, and builds URI', () => {
  const { api, window } = loadPlayerModule('beta/index.html');

  assert.equal(api.buildObsidianOpenUrl(''), 'obsidian://open');
  assert.equal(api.buildObsidianOpenUrl('Inbox'), 'obsidian://open?file=Inbox');
  assert.equal(api.buildObsidianOpenUrl('Daily/2026', '## Notes'), 'obsidian://open?file=Daily%2F2026%23Notes');

  // Unset: first click arms with toast, second click opens Obsidian directly
  assert.equal(api.openObsidianNote(), '');
  assert.equal(api.el.obsPopup.classList.contains('open'), false);
  assert.equal(api.openObsidianNote(), 'obsidian://open');

  // Hold opens inline config sheet
  api.openObsidianModal();
  assert.equal(api.el.obsPopup.classList.contains('open'), true);

  // Save persists to tape_obsidian and opens URI on single click
  api.saveObsidianConfig('Podcasts', '# Quotes');
  assert.deepEqual(JSON.parse(window.localStorage.getItem('tape_obsidian')), { note: 'Podcasts', heading: 'Quotes' });
  assert.equal(api.openObsidianNote(), 'obsidian://open?file=Podcasts%23Quotes');

  // Clearing removes key
  api.saveObsidianConfig('', '');
  assert.equal(window.localStorage.getItem('tape_obsidian'), null);

  // Markdown allows obsidian:// links
  const mdHtml = api.renderMarkdown('[Note](obsidian://open?file=Inbox) and obsidian://open?file=Log');
  assert.ok(mdHtml.includes('href="obsidian://open?file=Inbox"'));
  assert.ok(mdHtml.includes('href="obsidian://open?file=Log"'));
});

test('[beta/index.html] session QR copy button closes dialog and second Cmd/Ctrl+C copies and closes', async () => {
  const { api, window } = loadPlayerModule('beta/index.html');
  window.Element = class Element {};
  window.HTMLElement = class HTMLElement extends window.Element {};
  const listeners = new Map();
  window.addEventListener = (type, fn) => {
    if (!listeners.has(type)) listeners.set(type, []);
    listeners.get(type).push(fn);
  };
  let copiedText = '';
  window.navigator.clipboard = {
    writeText: async (text) => { copiedText = text; }
  };

  let qrLink = '';
  const qrPopup = api.el.qrPopup;
  const qrCopyListeners = [];
  api.el.qrCopyBtn.addEventListener = (type, fn) => {
    if (type === 'click') qrCopyListeners.push(fn);
  };

  const noop = () => {};
  const ctx = {
    el: api.el,
    ICONS: { prev: '', rew: '', next: '', ffwd: '' },
    MODES: { MODE_NORMAL: 0, MODE_RANDOM_PLUS: 1, MODE_RADIO: 2 },
    state: { curVolume: 1, shuffleOn: false, loopOn: false, bgNoiseOn: false, bgNoiseVol: 0.5, tracks: [], curIdx: -1, mode: 0 },
    ui: {
      showToast: noop,
      setTip: noop,
      bindTooltips: noop,
      renderQrPopup: (link) => { qrLink = link; qrPopup.classList.add('open'); },
      closeQrPopup: () => { qrPopup.classList.remove('open'); },
      getCurrentQrLink: () => qrLink
    },
    gestures: { bindVolumeControl: noop, bindPlaySpeedMenu: noop, bindSheetSleepBar: noop, bindStepSeek: noop },
    library: { buildRawStateBase64: () => 'abc123', getSyncedNowMs: () => 1000, persistCurrentProgress: noop },
    clock: { bindEvents: noop, getState: () => ({ analogClockOn: false, calendarOn: false, breathOn: false }), syncCompactClockSlot: noop },
    obsidian: { bindEvents: noop, closeObsidianModal: noop, openObsidianNote: noop },
    player: { renderCurTime: noop, renderDuration: noop, syncLayout: noop },
    playlist: { updateHideInactiveUI: noop, updatePlaylistItem: noop },
    modes: { setMode: noop, setShuffle: noop, setLoop: noop },
    timers: { updateSleepBarUI: noop },
    sound: { setBgNoise: noop, setBgNoiseVolume: noop },
    setSheets: noop
  };

  window.TapeBeta.events.bindEvents(ctx);
  const dispatchKey = (ev) => {
    for (const fn of listeners.get('keydown') || []) fn({ preventDefault: noop, ...ev });
  };

  // 1st Cmd+C opens QR popup without copying yet
  dispatchKey({ code: 'KeyC', metaKey: true, ctrlKey: false, altKey: false, shiftKey: false, repeat: false });
  assert.equal(qrPopup.classList.contains('open'), true);
  assert.equal(copiedText, '');

  // Key repeat does not accidentally copy & close
  dispatchKey({ code: 'KeyC', metaKey: true, ctrlKey: false, altKey: false, shiftKey: false, repeat: true });
  assert.equal(qrPopup.classList.contains('open'), true);
  assert.equal(copiedText, '');

  // 2nd Cmd+C copies link and closes QR popup
  dispatchKey({ code: 'KeyC', metaKey: true, ctrlKey: false, altKey: false, shiftKey: false, repeat: false });
  await new Promise((r) => setImmediate(r));
  assert.equal(copiedText, 'https://example.com/#s=abc123');
  assert.equal(qrPopup.classList.contains('open'), false);

  // Clicking Copy button copies link and closes QR popup
  copiedText = '';
  dispatchKey({ code: 'KeyC', metaKey: false, ctrlKey: true, altKey: false, shiftKey: false, repeat: false });
  assert.equal(qrPopup.classList.contains('open'), true);
  assert.equal(qrCopyListeners.length, 1);
  await qrCopyListeners[0]();
  assert.equal(copiedText, 'https://example.com/#s=abc123');
  assert.equal(qrPopup.classList.contains('open'), false);
});

test('[beta/index.html] Radio sync preserves ms precision, ignores <2s HTTP Date noise, and reports drift without altering playbackRate', async () => {
  const startMs = 1_700_000_000_000;
  const { api, window, setNowMs, advanceTime } = loadPlayerModule('beta/index.html', { nowMs: startMs });

  // 1. Millisecond precision in snapshot normalization & saveLastTrack
  const norm = api.normalizeSnapshotObj({ ts: startMs, a: 't1', t: { t1: 12.3456 } });
  assert.equal(norm.tracks.t1, 12.346);
  api.saveLastTrack('t1', 7.8914);
  assert.deepEqual(JSON.parse(window.localStorage.getItem('tape_last')), ['t1', 7.891]);

  // 2. Clock offset deadzone: stale noisy offset (< 2s) is discarded, genuine skew (>= 2s) is kept
  const noop = () => {};
  const libState = { serverClockOffsetMs: 0, radioOffsetMs: 0, radioOn: true, initSnapshot: { ts: startMs, active_track: 't1', tracks: { t1: 10 } }, progressCache: {}, tracks: [{ id: 't1', duration: 100 }], curIdx: 0 };
  const lib = window.TapeBeta.library.createLibraryController({
    el: api.el,
    KEYS: { last: 'tape_last', prefs: 'tape_prefs', init: 'tape_init', clockOffset: 'tape_clock_offset' },
    ALLOWED_EXTS: new Set(['mp3']),
    MODES: { MODE_NORMAL: 0, MODE_RANDOM_PLUS: 1, MODE_RADIO: 2 },
    state: libState,
    ui: { setTip: noop, showToast: noop },
    clock: { getState: () => ({ analogClockOn: false, calendarOn: false }) }
  });
  window.localStorage.setItem('tape_clock_offset', '-840');
  lib.loadServerClockOffset();
  assert.equal(libState.serverClockOffsetMs, 0);
  assert.equal(window.localStorage.getItem('tape_clock_offset'), null);

  window.fetch = async () => ({ headers: { get: (k) => (k === 'Date' ? new Date(startMs - 500).toUTCString() : null) } });
  await lib.syncServerClockOffset();
  assert.equal(libState.serverClockOffsetMs, 0);

  window.fetch = async () => ({ headers: { get: (k) => (k === 'Date' ? new Date(startMs + 5000).toUTCString() : null) } });
  await lib.syncServerClockOffset();
  assert.ok(libState.serverClockOffsetMs >= 4500 && libState.serverClockOffsetMs <= 6000);

  // 3. Circular drift math (including loop wrap-around seam)
  const { computeCircularErrorSec, createModesController } = window.TapeBeta.modes;
  assert.ok(Math.abs(computeCircularErrorSec(0.05, 99.95, 100) - 0.1) < 1e-9);
  assert.ok(Math.abs(computeCircularErrorSec(99.95, 0.05, 100) - (-0.1)) < 1e-9);

  // 4. Read-only drift report shows signed ms toast and never mutates playbackRate or currentTime
  libState.serverClockOffsetMs = 0;
  const toasts = [];
  api.el.audio.src = 'blob:fake';
  api.el.audio.paused = false;
  api.el.audio.duration = 100;
  api.el.audio.playbackRate = 1;
  const modes = createModesController({
    el: api.el,
    ICONS: { dice: '', radio: '' },
    state: { ...libState, mode: 2, curSpeed: 1, seeking: false, fadingToPause: false },
    ui: { setTip: noop, showToast: (msg) => toasts.push(msg) },
    library: lib,
    player: {
      getTrackDuration: () => 100,
      applySeekSec: () => { throw new Error('must not auto-seek during drift report'); },
      renderDuration: noop,
      setSpeed: noop
    },
    playlist: { updateHideInactiveUI: noop }
  });

  // Target at startMs + 5800ms (after 800ms report delay) is 15.80s; audio at 15.72s -> -80ms behind
  setNowMs(startMs + 5000);
  api.el.audio.currentTime = 15.72;
  modes.scheduleRadioDriftReport();
  advanceTime(800);
  assert.equal(toasts.at(-1), 'Radio · -80ms');
  assert.equal(api.el.audio.playbackRate, 1);
  assert.equal(api.el.audio.currentTime, 15.72);

  // Ahead by +45ms -> '+45ms'
  api.el.audio.currentTime = 15.845;
  modes.reportRadioDrift();
  assert.equal(toasts.at(-1), 'Radio · +45ms');

  // 5. The radio slider adjusts and persists per-device offset, applies it to live sync, and resets to 0ms.
  let lastSeek = null;
  let lastSlider = null;
  setNowMs(startMs + 10_000); // raw target = 20.000s
  const stepModes = createModesController({
    el: api.el,
    ICONS: { dice: '', radio: '' },
    state: libState,
    ui: { setTip: noop, showToast: noop, showSliderToast: (opts) => { lastSlider = opts; } },
    library: lib,
    player: {
      getTrackDuration: () => 100,
      applySeekSec: (sec) => { lastSeek = sec; api.el.audio.currentTime = sec; },
      renderDuration: noop,
      setSpeed: noop
    },
    playlist: { updateHideInactiveUI: noop }
  });
  stepModes.reportRadioDrift();
  assert.ok(lastSlider);
  lastSlider.onNudge(-50); // 0 -> -50ms
  assert.equal(libState.radioOffsetMs, -50);
  assert.equal(JSON.parse(window.localStorage.getItem('tape_prefs')).radioOffset, -50);
  assert.ok(Math.abs(lastSeek - 19.95) < 0.005);
  assert.equal(lastSlider.getLabel(), 'Radio · -50ms');

  lastSlider.onNudge(-50); // -50 -> -100ms
  assert.equal(libState.radioOffsetMs, -100);
  assert.ok(Math.abs(lastSeek - 19.90) < 0.005);
  assert.equal(lastSlider.getLabel(), 'Radio · -100ms');

  lastSlider.onNudge(50); // -100 -> -50ms
  assert.equal(libState.radioOffsetMs, -50);
  assert.equal(lastSlider.getLabel(), 'Radio · -50ms');

  lastSlider.onReset(); // 0ms
  assert.equal(libState.radioOffsetMs, 0);
  assert.equal(JSON.parse(window.localStorage.getItem('tape_prefs')).radioOffset, undefined);
  assert.ok(Math.abs(lastSeek - 20.00) < 0.005);
  assert.equal(lastSlider.getLabel(), 'Radio · 0ms');

  // 6. persistCurrentProgress does not clobber Normal-mode saved position while in Radio mode
  libState.radioOn = false;
  api.el.audio.currentTime = 42.5;
  lib.persistCurrentProgress();
  assert.equal(libState.progressCache.t1.t, 42.5);
  libState.radioOn = true;
  api.el.audio.currentTime = 88.9;
  lib.persistCurrentProgress();
  assert.equal(libState.progressCache.t1.t, 42.5);
});

test('[beta/index.html] registerOfflineServiceWorker detects updates and triggers SKIP_WAITING + reload on user click', async () => {
  const { window } = loadPlayerModule('beta/index.html');
  let reloaded = 0;
  window.location.reload = () => { reloaded++; };

  const swListeners = new Map();
  const regListeners = new Map();
  const posted = [];
  const waitingSw = {
    state: 'installed',
    postMessage: (msg) => posted.push(msg),
    addEventListener: () => {}
  };
  const fakeReg = {
    waiting: null,
    installing: null,
    update: () => Promise.resolve(),
    addEventListener: (type, fn) => {
      if (!regListeners.has(type)) regListeners.set(type, []);
      regListeners.get(type).push(fn);
    }
  };
  window.navigator.serviceWorker = {
    controller: {},
    register: async () => fakeReg,
    addEventListener: (type, fn) => {
      if (!swListeners.has(type)) swListeners.set(type, []);
      swListeners.get(type).push(fn);
    }
  };

  let applyFn = null;
  window.TapeBeta.utils.registerOfflineServiceWorker({
    onUpdateReady: (fn) => { applyFn = fn; }
  });
  await new Promise((r) => setImmediate(r));
  assert.equal(applyFn, null);

  // Simulate new SW installing -> installed
  let stateChangeCb = null;
  fakeReg.installing = {
    state: 'installing',
    postMessage: (msg) => posted.push(msg),
    addEventListener: (type, fn) => { if (type === 'statechange') stateChangeCb = fn; }
  };
  for (const fn of regListeners.get('updatefound') || []) fn();
  fakeReg.installing.state = 'installed';
  fakeReg.waiting = waitingSw;
  stateChangeCb();
  assert.equal(typeof applyFn, 'function');

  // Unprompted controllerchange does not force-reload mid-playback
  for (const fn of swListeners.get('controllerchange') || []) fn();
  assert.equal(reloaded, 0);

  // User clicks Update -> posts SKIP_WAITING, then controllerchange reloads page once
  applyFn();
  assert.equal(posted.length, 1);
  assert.equal(posted[0].type, 'SKIP_WAITING');
  for (const fn of swListeners.get('controllerchange') || []) fn();
  assert.equal(reloaded, 1);
});

test('[beta/index.html] registerOfflineServiceWorker ignores beta-only SW bumps on stable channel', async () => {
  const { window } = loadPlayerModule('beta/index.html');
  window.MessageChannel = globalThis.MessageChannel;
  const makeMockSw = (versions) => ({
    state: 'installed',
    postMessage: (msg, ports) => {
      if (msg?.type === 'GET_VERSIONS' && ports?.[0]) ports[0].postMessage(versions);
    },
    addEventListener: () => {}
  });

  // Case 1: only beta bumped (1/38 -> 1/39), channel='stable' -> no update prompt
  let stableNotified = 0;
  window.navigator.serviceWorker = {
    controller: makeMockSw({ stable: 1, beta: 38 }),
    register: async () => ({
      waiting: makeMockSw({ stable: 1, beta: 39 }),
      installing: null,
      update: () => Promise.resolve(),
      addEventListener: () => {}
    }),
    addEventListener: () => {}
  };
  window.TapeBeta.utils.registerOfflineServiceWorker({
    channel: 'stable',
    onUpdateReady: () => { stableNotified++; }
  });
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(stableNotified, 0);

  // Case 2: stable bumped (1/38 -> 2/39), channel='stable' -> prompts update
  window.navigator.serviceWorker = {
    controller: makeMockSw({ stable: 1, beta: 38 }),
    register: async () => ({
      waiting: makeMockSw({ stable: 2, beta: 39 }),
      installing: null,
      update: () => Promise.resolve(),
      addEventListener: () => {}
    }),
    addEventListener: () => {}
  };
  window.TapeBeta.utils.registerOfflineServiceWorker({
    channel: 'stable',
    onUpdateReady: () => { stableNotified++; }
  });
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(stableNotified, 1);
});

test('[beta/index.html] buildStoreZip builds a valid PKZIP STORE archive with UTF-8 names and CRC32', async () => {
  const { window } = loadPlayerModule('beta/index.html');
  const enc = new TextEncoder();
  const payload = enc.encode('hello tape state');
  const blob = window.TapeBeta.utils.buildStoreZip([
    { name: 'mix/_state.b64', data: payload }
  ]);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const dv = new DataView(bytes.buffer);
  // Local file header signature PK\x03\x04
  assert.equal(dv.getUint32(0, true), 0x04034b50);
  // UTF-8 flag + STORE method (0)
  assert.equal(dv.getUint16(6, true), 0x0800);
  assert.equal(dv.getUint16(8, true), 0);
  assert.equal(dv.getUint32(18, true), payload.length);
  // End of Central Directory signature PK\x05\x06 at tail - 22
  assert.equal(dv.getUint32(bytes.length - 22, true), 0x06054b50);
  assert.equal(dv.getUint16(bytes.length - 12, true), 1);
});

test('[beta/index.html] active-only ZIP rebuilds state for included tracks and clears the inactive mask', async () => {
  const { window } = loadPlayerModule('beta/index.html');
  const activeTrack = { id: 'active', name: '01.opus', file: new Blob(['active audio']), duration: 0 };
  const inactiveTrack = { id: 'inactive', name: '02.opus', file: new Blob(['inactive audio']), duration: 0 };
  const state = {
    tracks: [activeTrack, inactiveTrack],
    progressCache: { active: { t: 12, a: true }, inactive: { t: 34, a: false } },
    activeTrackId: 'active',
    activeTrackOffset: 12,
    curIdx: 0,
    radioOn: false,
    serverClockOffsetMs: 0,
    initSnapshot: null
  };
  const library = window.TapeBeta.library.createLibraryController({
    el: {
      folderLbl: { textContent: 'mix' },
      audio: { src: 'blob:active', currentTime: 14.5 }
    },
    KEYS: { last: 'tape_last', prefs: 'tape_prefs', init: 'tape_init', clockOffset: 'tape_clock_offset' },
    ALLOWED_EXTS: new Set(),
    MODES: {},
    state,
    playlist: { isTrackActive: (track) => state.progressCache[track.id]?.a !== false },
    ui: { setTip: () => {}, showToast: () => {} }
  });
  const prepared = await library.prepareFolderZip({ activeOnly: true });
  assert.ok(prepared);

  const bytes = new Uint8Array(await prepared.blob.arrayBuffer());
  const view = new DataView(bytes.buffer);
  const entries = new Map();
  const decoder = new TextDecoder();
  for (let offset = 0; view.getUint32(offset, true) === 0x04034b50;) {
    const size = view.getUint32(offset + 18, true);
    const nameLength = view.getUint16(offset + 26, true);
    const extraLength = view.getUint16(offset + 28, true);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLength + extraLength;
    const name = decoder.decode(bytes.subarray(nameStart, nameStart + nameLength));
    entries.set(name, decoder.decode(bytes.subarray(dataStart, dataStart + size)));
    offset = dataStart + size;
  }

  assert.ok(entries.has('mix/01.opus'));
  assert.ok(!entries.has('mix/02.opus'));
  const snapshot = window.TapeBeta.session.parseRawStateBase64(entries.get('mix/_state.b64'));
  assert.deepEqual({ ...snapshot.tracks }, { active: 14.5 });
  assert.equal(snapshot.active_track, 'active');
  assert.equal(snapshot.m, undefined);
  assert.ok(snapshot.ts > 0);
});

test('[beta/index.html] opening a folder with _state.b64 replaces stale local state and mask', async () => {
  const { api, window } = loadPlayerModule('beta/index.html');
  window.Audio = class {
    constructor() { this.src = ''; this.preload = ''; }
  };
  const trackId = window.TapeBeta.utils.hashTrackName('01.opus');
  const archiveTs = 1_800_000_000_000;
  const archiveState = window.TapeBeta.utils.encodeBase64Url(JSON.stringify({
    t: { [trackId]: 55 },
    ts: archiveTs,
    a: trackId
  }));
  const oldInit = {
    t: { [trackId]: 3, previousTrack: 90 },
    ts: 1_700_000_000_000,
    a: 'previousTrack',
    m: '1'
  };
  window.localStorage.setItem('tape_init', JSON.stringify(oldInit));

  const audioFile = new Blob(['audio']);
  Object.defineProperties(audioFile, {
    name: { value: '01.opus' },
    webkitRelativePath: { value: 'mix/01.opus' }
  });
  const stateFile = new Blob([archiveState]);
  Object.defineProperties(stateFile, {
    name: { value: '_state.b64' },
    webkitRelativePath: { value: 'mix/_state.b64' }
  });
  const state = {
    tracks: [],
    trackIndexById: {},
    curIdx: -1,
    progressCache: { [trackId]: { t: 3, a: false } },
    activeTrackId: null,
    activeTrackOffset: 0,
    initSnapshot: { ...window.TapeBeta.session.normalizeSnapshotObj(oldInit) },
    mode: 0,
    radioOn: false,
    bgNoiseOn: false,
    ambient: { purr: { on: false, vol: 0.35 }, fire: { on: false, vol: 0.35 } },
    applyingFolder: false
  };
  const noop = () => {};
  const library = window.TapeBeta.library.createLibraryController({
    el: api.el,
    KEYS: { last: 'tape_last', prefs: 'tape_prefs', init: 'tape_init', clockOffset: 'tape_clock_offset' },
    ALLOWED_EXTS: new Set(['opus']),
    MODES: { MODE_NORMAL: 0, MODE_RANDOM_PLUS: 1, MODE_RADIO: 2 },
    state,
    ui: { setTip: noop, showToast: noop },
    playlist: {
      isTrackActive: (track) => state.progressCache[track.id]?.a !== false,
      renderPlaylist: noop
    },
    player: {
      setAudioFile: noop,
      syncLayout: noop,
      getNextTrackIndex: () => 0,
      selectTrack: (index) => { state.curIdx = index; }
    },
    setSheets: noop
  });

  await library.applyFiles([audioFile, stateFile]);

  const stored = JSON.parse(window.localStorage.getItem('tape_init'));
  assert.deepEqual({ ...stored.t }, { [trackId]: 55 });
  assert.equal(stored.ts, archiveTs);
  assert.equal(stored.a, trackId);
  assert.equal(stored.m, undefined);
  assert.equal(state.progressCache[trackId].a, true);
});

test('[beta/index.html] purr cat replaces clock slot, clicks to clock, double-clicks back, and yields to meditation', () => {
  const { api, window, advanceTime } = loadPlayerModule('beta/index.html');
  window.Element = class {};
  const makeListeners = (target) => {
    const map = new Map();
    target.addEventListener = (type, fn) => {
      if (!map.has(type)) map.set(type, []);
      map.get(type).push(fn);
    };
    return (type, event = {}) => {
      for (const fn of map.get(type) || []) fn({ target, ...event });
    };
  };
  const emitPurrCat = makeListeners(api.el.purrCat);
  const emitClock = makeListeners(api.el.analogClock);

  window.AudioContext = class {
    constructor() { this.state = 'running'; this.currentTime = 0; this.sampleRate = 44100; this.destination = {}; }
    createBuffer(channels, length, sampleRate) {
      const chs = Array.from({ length: channels }, () => new Float32Array(length));
      return { numberOfChannels: channels, length, sampleRate, getChannelData: (ch) => chs[ch] };
    }
    createBufferSource() {
      return { buffer: null, loop: false, connect() {}, start() {}, stop() {} };
    }
    createGain() {
      return {
        gain: { value: 0, cancelScheduledValues() {}, setValueAtTime(v) { this.value = v; }, linearRampToValueAtTime(v) { this.value = v; } },
        connect() {}
      };
    }
  };

  const state = {
    curVolume: 0.5,
    bgNoiseOn: false,
    bgNoiseVol: 0.35,
    fadingToPause: false,
    minimalView: false,
    ambient: { purr: { on: false, vol: 0.35 }, fire: { on: false, vol: 0.35 } }
  };
  const noop = () => {};
  const ctx = {
    el: api.el,
    ICONS: {},
    state,
    ui: { showToast: noop },
    library: { savePrefs: noop },
    timers: { formatStopwatch: (sec) => `${sec}s` },
    player: { getTargetAudioVolume: () => state.curVolume, setMinimalView: (v) => { state.minimalView = v; } }
  };
  ctx.sound = window.TapeBeta.sound.createSoundController(ctx);
  ctx.clock = window.TapeBeta.clock.createClockController(ctx);
  ctx.clock.bindEvents();

  // Case 1: Clock ON -> Purr ON shows cat and hides clock while preserving analogClockOn
  ctx.clock.setAnalogClock(true, false);
  assert.equal(api.el.analogClock.classList.contains('visible'), true);
  assert.equal(api.el.purrCat.classList.contains('visible'), false);

  ctx.sound.setAmbient('purr', true);
  assert.equal(ctx.clock.getState().analogClockOn, true);
  assert.equal(ctx.clock.getState().purrCatVisible, true);
  assert.equal(api.el.purrCat.classList.contains('visible'), true);
  assert.equal(api.el.analogClock.classList.contains('visible'), false);

  // Clicking cat shows clock
  emitPurrCat('click');
  assert.equal(api.el.purrCat.classList.contains('visible'), false);
  assert.equal(api.el.analogClock.classList.contains('visible'), true);

  // Single-clicking clock keeps clock visible and shows crown
  emitClock('click');
  assert.equal(api.el.purrCat.classList.contains('visible'), false);
  assert.equal(api.el.analogClock.classList.contains('visible'), true);
  assert.equal(api.el.clockCrown.classList.contains('shown'), true);

  // Double-clicking clock within 380ms switches back to cat and hides crown
  advanceTime(200);
  emitClock('click');
  assert.equal(api.el.purrCat.classList.contains('visible'), true);
  assert.equal(api.el.analogClock.classList.contains('visible'), false);
  assert.equal(api.el.clockCrown.classList.contains('shown'), false);

  // Meditation takes priority over cat
  ctx.clock.setClockBreath(true);
  assert.equal(api.el.purrCat.classList.contains('visible'), false);
  assert.equal(api.el.analogClock.classList.contains('visible'), true);

  // Stopping meditation & purr keeps clock visible and cat hidden
  ctx.clock.setClockBreath(false);
  ctx.sound.setAmbient('purr', false);
  assert.equal(api.el.purrCat.classList.contains('visible'), false);
  assert.equal(api.el.analogClock.classList.contains('visible'), true);

  // Case 2: Clock OFF -> Purr ON shows cat; clicking cat turns on and shows clock
  ctx.clock.setAnalogClock(false, false);
  assert.equal(api.el.analogClock.classList.contains('visible'), false);
  ctx.sound.setAmbient('purr', true);
  assert.equal(api.el.purrCat.classList.contains('visible'), true);
  assert.equal(api.el.analogClock.classList.contains('visible'), false);

  emitPurrCat('click');
  assert.equal(ctx.clock.getState().analogClockOn, true);
  assert.equal(api.el.purrCat.classList.contains('visible'), false);
  assert.equal(api.el.analogClock.classList.contains('visible'), true);
});
