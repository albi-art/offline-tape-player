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
  const { api, window, advanceTime } = loadPlayerModule('beta/index.html');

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
  assert.equal(api.el.clockCalDay.classList.contains('show'), true);
  assert.equal(api.el.analogClock.classList.contains('cal-day-visible'), true);
  assert.equal(api.el.clockCalDay.textContent, String(new window.Date().getDate()));
  advanceTime(2600);
  assert.equal(api.el.clockCalDay.classList.contains('show'), false);
  assert.equal(api.el.analogClock.classList.contains('cal-day-visible'), false);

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
    uiHidden: false,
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
    player: {
      getTargetAudioVolume: () => state.curVolume,
      setMinimalView: (v) => { state.minimalView = v; },
      setUiHidden: (v) => { state.uiHidden = Boolean(v); }
    }
  };
  ctx.sound = window.TapeBeta.sound.createSoundController(ctx);
  ctx.clock = window.TapeBeta.clock.createClockController(ctx);
  ctx.clock.bindEvents();
  api.el.launcher?.classList.add('hidden');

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

  // Meditation takes priority over cat and hides player UI instead of forcing minimalView
  ctx.clock.setClockBreath(true);
  assert.equal(state.uiHidden, true);
  assert.equal(state.minimalView, false);
  assert.equal(api.el.purrCat.classList.contains('visible'), false);
  assert.equal(api.el.analogClock.classList.contains('visible'), true);

  // Stopping meditation & purr leaves player calmly hidden, keeps clock visible and cat hidden
  ctx.clock.setClockBreath(false);
  assert.equal(state.uiHidden, true);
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

  // Case 3: Hiding clock explicitly also hides the purr cat while purr stays on
  ctx.clock.onPurrChange(true);
  assert.equal(ctx.clock.getState().purrCatVisible, true);
  assert.equal(api.el.purrCat.classList.contains('visible'), true);
  ctx.clock.setAnalogClock(false, false);
  assert.equal(ctx.clock.getState().purrCatVisible, false);
  assert.equal(ctx.clock.getState().purrCatResume, false);
  assert.equal(api.el.purrCat.classList.contains('visible'), false);
  assert.equal(api.el.analogClock.classList.contains('visible'), false);
  assert.equal(ctx.state.ambient.purr.on, true);

  // Case 4: hideClockSlot from cat sets purrCatResume; showPurrCat restores cat and clears flag
  ctx.clock.onPurrChange(true);
  assert.equal(ctx.clock.getState().purrCatVisible, true);
  ctx.clock.hideClockSlot(false);
  assert.equal(ctx.clock.getState().purrCatVisible, false);
  assert.equal(ctx.clock.getState().purrCatResume, true);
  ctx.clock.showPurrCat();
  assert.equal(ctx.clock.getState().purrCatVisible, true);
  assert.equal(ctx.clock.getState().purrCatResume, false);

  // hideClockSlot from clock leaves purrCatResume false
  ctx.clock.setAnalogClock(true, false);
  ctx.clock.hideClockSlot(false);
  assert.equal(ctx.clock.getState().purrCatResume, false);
});

test('[beta/index.html] background horizontal swipe changes session color, left edge resets, and meditation reverts to black', () => {
  const { api, window } = loadPlayerModule('beta/index.html');
  window.Element = class {};
  window.document.body.hasPointerCapture = () => false;
  window.document.body.releasePointerCapture = () => {};
  window.document.body.setPointerCapture = () => {};
  window.document.querySelector = () => null;
  window.document.querySelectorAll = () => [];
  window.matchMedia = () => ({ matches: false, addEventListener() {} });

  const makeEmitter = (target) => {
    const map = new Map();
    target.addEventListener = (type, fn) => {
      if (!map.has(type)) map.set(type, []);
      map.get(type).push(fn);
    };
    return (type, event = {}) => {
      for (const fn of map.get(type) || []) fn({ target, preventDefault() {}, stopPropagation() {}, ...event });
    };
  };
  const emitDoc = makeEmitter(window.document);
  const emitWin = makeEmitter(window);

  const toasts = [];
  const ambientCalls = [];
  const noop = () => {};
  const state = {
    tracks: [],
    curIdx: -1,
    curVolume: 0.5,
    mode: 0,
    shuffleOn: false,
    loopOn: false,
    radioOn: false,
    bgNoiseOn: false,
    bgNoiseVol: 0.35,
    ambient: { purr: { on: false, vol: 0.35 }, fire: { on: false, vol: 0.35 } },
    fadingToPause: false,
    minimalView: false,
    sleepPreset: '0',
    pickingFolder: false,
    bgColorHue: null,
    bgLastColorHue: null,
    bgMode: 'color',
    bgCustomImageUrl: null,
    bgFolderImageUrl: null
  };

  api.el.launcher.classList.add('hidden');
  api.el.bgColorPop.offsetWidth = 204;

  const ctx = {
    el: api.el,
    ICONS: {},
    KEYS: { prefs: 'tape_prefs', bgColor: 'tape_bg_color' },
    ALLOWED_EXTS: new Set(),
    MODES: { MODE_NORMAL: 0, MODE_RANDOM_PLUS: 1, MODE_RADIO: 2 },
    state,
    ui: {
      showToast: (msg) => toasts.push(msg),
      setTip: noop,
      hideTooltip: noop,
      bindTooltips: noop,
      renderQrPopup: noop,
      closeQrPopup: noop,
      getCurrentQrLink: () => '',
      syncBgColor() {
        const hasCustom = window.TapeBeta.utils.parseGrayLevel(state.bgColorHue) !== null || (typeof state.bgColorHue === 'number' && Number.isFinite(state.bgColorHue));
        const isBlack = state.bgMode === 'black';
        const activeImgUrl = state.bgMode === 'custom' ? state.bgCustomImageUrl : (state.bgMode === 'folder' ? state.bgFolderImageUrl : null);
        const meditating = Boolean(ctx.clock.getState().breathOn);
        const showImg = Boolean(activeImgUrl && !meditating);
        const hasActiveBg = hasCustom || isBlack || Boolean(activeImgUrl);
        window.document.body.classList.toggle('has-custom-bg', hasCustom || isBlack);
        window.document.body.classList.toggle('has-folder-bg', showImg);
        window.document.body.classList.toggle('meditation-bg', hasActiveBg && meditating);
        const rootStyle = window.document.documentElement.style;
        const themeVars = [
          '--bg', '--bg-rgb', '--bg-deep', '--surface', '--surface-rgb', '--surface-2',
          '--surface-2-hover', '--surface-3', '--border-sub', '--border', '--border-hi',
          '--text-hi', '--text', '--text-rgb', '--text-2', '--text-dim', '--muted-hi',
          '--muted', '--muted-dim', '--accent', '--accent-rgb', '--accent-hi',
          '--accent-hi-rgb', '--accent-mid', '--accent-soft', '--accent-hover'
        ];
        const palette = window.TapeBeta.utils.buildThemePalette(state.bgColorHue);
        if (palette) {
          for (const prop of themeVars) rootStyle.setProperty(prop, palette[prop]);
        } else {
          for (const prop of themeVars) rootStyle.removeProperty(prop);
        }
        if (isBlack) {
          rootStyle.setProperty('--bg', '#000000');
          rootStyle.setProperty('--bg-rgb', '0, 0, 0');
        }
        window.document.body.style.backgroundColor = isBlack
          ? '#000000'
          : (hasActiveBg && meditating ? '#000000' : (hasCustom && palette ? palette['--bg'] : ''));
      },
      syncBgImageUI() {
        const hasCustomImg = Boolean(state.bgCustomImageUrl);
        api.el.bgColorPop.classList.toggle('has-custom-bg-image', hasCustomImg);
        if (api.el.bgColorCustomImg) {
          api.el.bgColorCustomImg.style.backgroundImage = hasCustomImg ? `url("${state.bgCustomImageUrl}")` : '';
        }
        const hasFolderImg = Boolean(state.bgFolderImageUrl);
        api.el.bgColorPop.classList.toggle('has-bg-image', hasFolderImg);
        if (api.el.bgColorImg) {
          api.el.bgColorImg.style.backgroundImage = hasFolderImg ? `url("${state.bgFolderImageUrl}")` : '';
        }
      },
      syncBgLastColorUI() {
        const hasLast = typeof state.bgLastColorHue === 'number' && Number.isFinite(state.bgLastColorHue);
        api.el.bgColorPop.classList.toggle('has-last-color', hasLast);
        if (api.el.bgColorLast) {
          api.el.bgColorLast.style.backgroundColor = hasLast ? `hsl(${state.bgLastColorHue}, 43%, 16%)` : '';
        }
      },
      setBgColor(hue, persist = true) {
        const grayLevel = window.TapeBeta.utils.parseGrayLevel(hue);
        if (grayLevel !== null) {
          state.bgColorHue = grayLevel === 0 ? 'gray' : `gray:${grayLevel}`;
        } else if (hue === null || hue === undefined || hue === '' || !Number.isFinite(Number(hue))) {
          state.bgColorHue = null;
        } else {
          state.bgColorHue = ((Math.round(Number(hue)) % 360) + 360) % 360;
        }
        ctx.ui.syncBgColor();
        if (persist) {
          if (state.bgColorHue === null) window.sessionStorage.removeItem('tape_bg_color');
          else window.sessionStorage.setItem('tape_bg_color', String(state.bgColorHue));
          if (typeof state.bgColorHue === 'number' && Number.isFinite(state.bgColorHue)) {
            state.bgLastColorHue = state.bgColorHue;
            ctx.library.savePrefs();
            ctx.ui.syncBgLastColorUI();
          }
        }
      },
      setBgMode(mode, persist = true) {
        state.bgMode = (mode === 'black' || mode === 'custom' || mode === 'folder') ? mode : 'color';
        ctx.ui.syncBgColor();
        if (persist) ctx.library.savePrefs();
      },
      loadBgColor() {
        ctx.ui.syncBgLastColorUI();
        const raw = window.sessionStorage.getItem('tape_bg_color');
        if (window.TapeBeta.utils.parseGrayLevel(raw) !== null) {
          ctx.ui.setBgColor(raw, false);
          return;
        }
        if (raw !== null && raw !== '' && Number.isFinite(Number(raw))) {
          ctx.ui.setBgColor(Number(raw), false);
          return;
        }
        ctx.ui.syncBgColor();
      }
    },
    setSheets: noop,
    toggleAboutHeading: noop,
    sound: {
      setBgNoise: (v) => ambientCalls.push(['noise', v]),
      setBgNoiseVolume: noop,
      syncBgNoiseVolume: noop,
      setAmbient: (k, v) => ambientCalls.push([k, v]),
      setAmbientVolume: noop,
      rampAudioVolume: noop,
      getSharedAudioCtx: () => null,
      resetPulseTaps: noop,
      handleBgTap: noop,
      scheduleHalfHourChime: noop,
      clearSheetChime: noop,
      showSheetPulse: noop
    },
    timers: { bindEvents: noop, updateSleepBarUI: noop, formatStopwatch: (sec) => `${sec}s` },
    playlist: { bindEvents: noop, updatePlaylistExpandUI: noop },
    modes: { bindEvents: noop, setShuffle: noop, setLoop: noop },
    player: {
      bindEvents: noop,
      getTargetAudioVolume: () => state.curVolume,
      setMinimalView: (v) => { state.minimalView = v; },
      syncLayout: noop,
      stopReelLoop: noop,
      startReelLoop: noop
    },
    gestures: {
      bindVolumeControl: noop,
      bindPlaySpeedMenu: noop,
      bindStepSeek: noop,
      bindSheetSleepBar: noop
    },
    library: { savePrefs: noop, persistCurrentProgress: noop, handleFileDrop: noop },
    obsidian: { bindEvents: noop, openObsidianNote: noop }
  };
  ctx.clock = window.TapeBeta.clock.createClockController(ctx);
  ctx.library = window.TapeBeta.library.createLibraryController(ctx);
  window.TapeBeta.events.bindEvents(ctx);

  // Horizontal swipe sets session background color without toggling ambient audio
  emitDoc('pointerdown', { pointerId: 1, pointerType: 'touch', button: 0, clientX: 400, clientY: 300, target: window.document.body });
  emitWin('pointermove', { pointerId: 1, clientX: 500, clientY: 302 });
  assert.equal(api.el.bgColorPop.classList.contains('open'), true);
  assert.equal(window.document.body.classList.contains('color-dragging'), true);
  emitWin('pointerup', { pointerId: 1, clientX: 500, clientY: 302 });
  assert.equal(api.el.bgColorPop.classList.contains('open'), false);
  assert.equal(window.document.body.classList.contains('color-dragging'), false);
  assert.match(window.document.body.style.backgroundColor, /^rgb\(\d+, \d+, \d+\)$/);
  const savedColor = window.document.body.style.backgroundColor;
  const savedHue = window.sessionStorage.getItem('tape_bg_color');
  assert.ok(savedHue !== null && Number.isFinite(Number(savedHue)));
  assert.equal(JSON.parse(window.localStorage.getItem('tape_prefs')).bgLastColor, Number(savedHue));
  assert.equal(window.localStorage.getItem('tape_bg_last_color'), null);
  assert.equal(state.bgLastColorHue, Number(savedHue));
  assert.equal(api.el.bgColorPop.classList.contains('has-last-color'), true);
  assert.equal(api.el.bgColorLast.style.backgroundColor, `hsl(${savedHue}, 43%, 16%)`);
  const rootStyle = window.document.documentElement.style;
  for (const prop of ['--bg', '--surface', '--surface-2', '--text', '--muted', '--accent', '--accent-hi']) {
    assert.ok(rootStyle.getPropertyValue(prop), `Expected ${prop} to be set`);
  }
  const savedAccent = rootStyle.getPropertyValue('--accent');
  assert.deepEqual(ambientCalls, []);

  // Reloading from sessionStorage restores custom background color
  ctx.ui.setBgColor(null, false);
  assert.equal(window.document.body.style.backgroundColor, '');
  ctx.ui.loadBgColor();
  assert.equal(window.document.body.style.backgroundColor, savedColor);

  // Meditation reverts custom color to black while preserving sessionStorage
  ctx.clock.setAnalogClock(true, false);
  ctx.clock.setClockBreath(true);
  assert.equal(window.document.body.style.backgroundColor, '#000000');
  assert.equal(window.document.body.classList.contains('meditation-bg'), true);
  assert.equal(window.sessionStorage.getItem('tape_bg_color'), savedHue);
  assert.equal(rootStyle.getPropertyValue('--accent'), savedAccent);

  // Ending meditation restores custom session color
  ctx.clock.setClockBreath(false);
  assert.equal(window.document.body.style.backgroundColor, savedColor);
  assert.equal(window.document.body.classList.contains('meditation-bg'), false);

  // Switching to Black while a colored theme is active turns off only the background color
  emitDoc('pointerdown', { pointerId: 30, pointerType: 'touch', button: 0, clientX: 400, clientY: 300, target: window.document.body });
  emitWin('pointermove', { pointerId: 30, clientX: 420, clientY: 300 });
  const blackStripLeft = parseFloat(api.el.bgColorPop.style.left);
  emitWin('pointermove', { pointerId: 30, clientX: blackStripLeft + 204 * 0.965, clientY: 300 });
  assert.equal(api.el.bgColorPop.classList.contains('blacking'), true);
  emitWin('pointerup', { pointerId: 30, clientX: blackStripLeft + 204 * 0.965, clientY: 300 });
  assert.equal(api.el.bgColorPop.classList.contains('blacking'), false);
  assert.equal(state.bgMode, 'black');
  assert.equal(JSON.parse(window.localStorage.getItem('tape_prefs')).bgMode, 'black');
  assert.equal(window.document.body.style.backgroundColor, '#000000');
  assert.equal(rootStyle.getPropertyValue('--bg'), '#000000');
  assert.equal(state.bgColorHue, Number(savedHue));
  assert.equal(rootStyle.getPropertyValue('--accent'), savedAccent);

  // Dragging to the left edge resets both theme color and bgMode
  emitDoc('pointerdown', { pointerId: 2, pointerType: 'touch', button: 0, clientX: 500, clientY: 300, target: window.document.body });
  emitWin('pointermove', { pointerId: 2, clientX: 200, clientY: 300 });
  assert.equal(api.el.bgColorPop.classList.contains('resetting'), true);
  emitWin('pointerup', { pointerId: 2, clientX: 200, clientY: 300 });
  assert.equal(window.document.body.style.backgroundColor, '');
  assert.equal(state.bgColorHue, null);
  assert.equal(state.bgMode, 'color');
  assert.equal(JSON.parse(window.localStorage.getItem('tape_prefs')).bgMode, undefined);
  for (const prop of ['--bg', '--surface', '--surface-2', '--text', '--muted', '--accent', '--accent-hi']) {
    assert.equal(rootStyle.getPropertyValue(prop), '', `Expected ${prop} to be cleared on reset`);
  }
  assert.equal(window.sessionStorage.getItem('tape_bg_color'), null);
  assert.equal(JSON.parse(window.localStorage.getItem('tape_prefs')).bgLastColor, Number(savedHue));
  assert.equal(window.localStorage.getItem('tape_bg_last_color'), null);
  assert.ok(toasts.includes('Background: Default'));

  // Legacy bgBlack: true migrates to bgMode: 'black' on loadPrefs
  const legacyPrefs = JSON.parse(window.localStorage.getItem('tape_prefs'));
  delete legacyPrefs.bgMode;
  legacyPrefs.bgBlack = true;
  window.localStorage.setItem('tape_prefs', JSON.stringify(legacyPrefs));
  state.bgMode = 'color';
  ctx.library.loadPrefs();
  assert.equal(state.bgMode, 'black');
  ctx.ui.setBgMode('color', true);

  // Switching to Black on default theme keeps :root accent untouched and persists across sessions
  emitDoc('pointerdown', { pointerId: 31, pointerType: 'touch', button: 0, clientX: 400, clientY: 300, target: window.document.body });
  emitWin('pointermove', { pointerId: 31, clientX: 420, clientY: 300 });
  const defaultBlackLeft = parseFloat(api.el.bgColorPop.style.left);
  emitWin('pointermove', { pointerId: 31, clientX: defaultBlackLeft + 204 * 0.965, clientY: 300 });
  assert.equal(api.el.bgColorPop.classList.contains('blacking'), true);
  emitWin('pointerup', { pointerId: 31, clientX: defaultBlackLeft + 204 * 0.965, clientY: 300 });
  assert.equal(state.bgMode, 'black');
  assert.equal(state.bgColorHue, null);
  assert.equal(window.document.body.style.backgroundColor, '#000000');
  assert.equal(rootStyle.getPropertyValue('--bg'), '#000000');
  assert.equal(rootStyle.getPropertyValue('--accent'), '');
  state.bgMode = 'color';
  ctx.library.loadPrefs();
  ctx.ui.loadBgColor();
  assert.equal(state.bgMode, 'black');
  assert.equal(window.document.body.style.backgroundColor, '#000000');

  // Dragging from Black into left edge of gray scale keeps bgMode 'black' and picks bright neutral gray
  emitDoc('pointerdown', { pointerId: 3, pointerType: 'touch', button: 0, clientX: 400, clientY: 300, target: window.document.body });
  emitWin('pointermove', { pointerId: 3, clientX: 420, clientY: 300 });
  const stripLeft = parseFloat(api.el.bgColorPop.style.left);
  emitWin('pointermove', { pointerId: 3, clientX: stripLeft + 204 * 0.794, clientY: 300 });
  assert.equal(api.el.bgColorPop.classList.contains('graying'), true);
  emitWin('pointerup', { pointerId: 3, clientX: stripLeft + 204 * 0.794, clientY: 300 });
  assert.equal(state.bgMode, 'black');
  assert.equal(JSON.parse(window.localStorage.getItem('tape_prefs')).bgMode, 'black');
  const brightGrayLevel = window.TapeBeta.utils.parseGrayLevel(state.bgColorHue);
  assert.ok(brightGrayLevel !== null && brightGrayLevel <= 5, `Expected bright gray level, got ${state.bgColorHue}`);
  assert.equal(window.document.body.style.backgroundColor, '#000000');
  for (const prop of ['--surface', '--text', '--muted', '--accent', '--accent-hi']) {
    const gm = rootStyle.getPropertyValue(prop).match(/^rgb\((\d+), (\d+), (\d+)\)$/);
    assert.ok(gm && gm[1] === gm[2] && gm[2] === gm[3], `Expected neutral gray for ${prop}`);
  }
  // Reset turns bgMode back to 'color' so gray background renders normally
  ctx.ui.setBgMode('color', true);
  assert.equal(JSON.parse(window.localStorage.getItem('tape_prefs')).bgMode, undefined);
  assert.equal(window.document.body.style.backgroundColor, 'rgb(8, 8, 8)');
  assert.equal(window.sessionStorage.getItem('tape_bg_color'), state.bgColorHue);
  assert.equal(JSON.parse(window.localStorage.getItem('tape_prefs')).bgLastColor, Number(savedHue));
  assert.equal(window.localStorage.getItem('tape_bg_last_color'), null);
  ctx.ui.setBgColor(null, false);
  ctx.ui.loadBgColor();
  assert.equal(window.document.body.style.backgroundColor, 'rgb(8, 8, 8)');

  // Dragging to right end of gray scale selects a dimmed monochrome level and persists in sessionStorage
  emitDoc('pointerdown', { pointerId: 32, pointerType: 'touch', button: 0, clientX: 400, clientY: 300, target: window.document.body });
  emitWin('pointermove', { pointerId: 32, clientX: 420, clientY: 300 });
  const dimGrayLeft = parseFloat(api.el.bgColorPop.style.left);
  emitWin('pointermove', { pointerId: 32, clientX: dimGrayLeft + 204 * 0.92, clientY: 300 });
  assert.equal(api.el.bgColorPop.classList.contains('graying'), true);
  emitWin('pointerup', { pointerId: 32, clientX: dimGrayLeft + 204 * 0.92, clientY: 300 });
  assert.match(String(state.bgColorHue), /^gray:\d+$/);
  assert.equal(window.sessionStorage.getItem('tape_bg_color'), state.bgColorHue);
  const dimBgMatch = window.document.body.style.backgroundColor.match(/^rgb\((\d+), \1, \1\)$/);
  assert.ok(dimBgMatch && Number(dimBgMatch[1]) < 8, `Expected dimmed gray bg, got ${window.document.body.style.backgroundColor}`);
  const dimTextMatch = rootStyle.getPropertyValue('--text').match(/^rgb\((\d+), \1, \1\)$/);
  assert.ok(dimTextMatch && Number(dimTextMatch[1]) < 229, `Expected dimmed gray text, got ${rootStyle.getPropertyValue('--text')}`);
  const savedDimGray = state.bgColorHue;
  ctx.ui.setBgColor(null, false);
  ctx.ui.loadBgColor();
  assert.equal(state.bgColorHue, savedDimGray);

  // New session starts dark while keeping the persisted last color swatch available
  window.sessionStorage.removeItem('tape_bg_color');
  state.bgLastColorHue = null;
  ctx.library.loadPrefs();
  ctx.ui.setBgColor(null, false);
  ctx.ui.loadBgColor();
  assert.equal(window.document.body.style.backgroundColor, '');
  assert.equal(api.el.bgColorPop.classList.contains('has-last-color'), true);
  assert.equal(state.bgLastColorHue, Number(savedHue));

  // Dragging onto last color swatch restores the remembered hue
  emitDoc('pointerdown', { pointerId: 4, pointerType: 'touch', button: 0, clientX: 400, clientY: 300, target: window.document.body });
  emitWin('pointermove', { pointerId: 4, clientX: 420, clientY: 300 });
  const newStripLeft = parseFloat(api.el.bgColorPop.style.left);
  emitWin('pointermove', { pointerId: 4, clientX: newStripLeft + 204 * 0.0875, clientY: 300 });
  assert.equal(api.el.bgColorPop.classList.contains('lasting'), true);
  emitWin('pointerup', { pointerId: 4, clientX: newStripLeft + 204 * 0.0875, clientY: 300 });
  assert.equal(api.el.bgColorPop.classList.contains('lasting'), false);
  assert.equal(state.bgColorHue, Number(savedHue));
  assert.equal(window.document.body.style.backgroundColor, savedColor);
  assert.equal(window.sessionStorage.getItem('tape_bg_color'), savedHue);

  // Folder background image populates the far-right swatch without auto-enabling, and keeps accents independent
  state.bgFolderImageUrl = 'blob:folder-bg';
  state.bgMode = 'color';
  ctx.ui.syncBgImageUI();
  ctx.ui.syncBgColor();
  assert.equal(api.el.bgColorPop.classList.contains('has-bg-image'), true);
  assert.equal(window.document.body.classList.contains('has-folder-bg'), false);

  // Swiping to far-right image swatch enables bgMode 'folder' and preserves the active accent
  emitDoc('pointerdown', { pointerId: 40, pointerType: 'touch', button: 0, clientX: 400, clientY: 300, target: window.document.body });
  emitWin('pointermove', { pointerId: 40, clientX: 420, clientY: 300 });
  const imgStripLeft = parseFloat(api.el.bgColorPop.style.left);
  emitWin('pointermove', { pointerId: 40, clientX: imgStripLeft + 204 * 0.965, clientY: 300 });
  assert.equal(api.el.bgColorPop.classList.contains('imaging'), true);
  emitWin('pointerup', { pointerId: 40, clientX: imgStripLeft + 204 * 0.965, clientY: 300 });
  assert.equal(api.el.bgColorPop.classList.contains('imaging'), false);
  assert.equal(state.bgMode, 'folder');
  assert.equal(JSON.parse(window.localStorage.getItem('tape_prefs')).bgMode, 'folder');
  assert.equal(window.document.body.classList.contains('has-folder-bg'), true);
  assert.equal(rootStyle.getPropertyValue('--accent'), savedAccent);

  // While folder image is active, swiping on spectrum changes only accent and keeps folder image on
  emitDoc('pointerdown', { pointerId: 41, pointerType: 'touch', button: 0, clientX: 400, clientY: 300, target: window.document.body });
  emitWin('pointermove', { pointerId: 41, clientX: 420, clientY: 300 });
  const imgSpecLeft = parseFloat(api.el.bgColorPop.style.left);
  emitWin('pointermove', { pointerId: 41, clientX: imgSpecLeft + 204 * 0.5, clientY: 300 });
  emitWin('pointerup', { pointerId: 41, clientX: imgSpecLeft + 204 * 0.5, clientY: 300 });
  assert.equal(state.bgMode, 'folder');
  assert.equal(window.document.body.classList.contains('has-folder-bg'), true);

  // Meditation temporarily hides folder image and shows pure black, then restores it
  ctx.clock.setClockBreath(true);
  assert.equal(window.document.body.classList.contains('has-folder-bg'), false);
  assert.equal(window.document.body.style.backgroundColor, '#000000');
  ctx.clock.setClockBreath(false);
  assert.equal(window.document.body.classList.contains('has-folder-bg'), true);

  // Swiping to Black switches bgMode from 'folder' to 'black' while keeping accent
  const accentBeforeBlack = rootStyle.getPropertyValue('--accent');
  emitDoc('pointerdown', { pointerId: 42, pointerType: 'touch', button: 0, clientX: 400, clientY: 300, target: window.document.body });
  emitWin('pointermove', { pointerId: 42, clientX: 420, clientY: 300 });
  const imgBlackLeft = parseFloat(api.el.bgColorPop.style.left);
  emitWin('pointermove', { pointerId: 42, clientX: imgBlackLeft + 204 * 0.9125, clientY: 300 });
  assert.equal(api.el.bgColorPop.classList.contains('blacking'), true);
  emitWin('pointerup', { pointerId: 42, clientX: imgBlackLeft + 204 * 0.9125, clientY: 300 });
  assert.equal(state.bgMode, 'black');
  assert.equal(JSON.parse(window.localStorage.getItem('tape_prefs')).bgMode, 'black');
  assert.equal(window.document.body.classList.contains('has-folder-bg'), false);
  assert.equal(rootStyle.getPropertyValue('--accent'), accentBeforeBlack);

  // Custom IDB image appears next to Last Color and stays available after Reset
  state.bgCustomImageUrl = 'blob:custom-bg';
  ctx.ui.syncBgImageUI();
  assert.equal(api.el.bgColorPop.classList.contains('has-custom-bg-image'), true);
  emitDoc('pointerdown', { pointerId: 43, pointerType: 'touch', button: 0, clientX: 500, clientY: 300, target: window.document.body });
  emitWin('pointermove', { pointerId: 43, clientX: 100, clientY: 300 });
  assert.equal(api.el.bgColorPop.classList.contains('resetting'), true);
  emitWin('pointerup', { pointerId: 43, clientX: 100, clientY: 300 });
  assert.equal(state.bgMode, 'color');
  assert.equal(JSON.parse(window.localStorage.getItem('tape_prefs')).bgMode, undefined);
  assert.equal(state.bgColorHue, null);
  assert.equal(window.document.body.classList.contains('has-folder-bg'), false);
  assert.equal(api.el.bgColorPop.classList.contains('has-custom-bg-image'), true);

  // Swiping onto custom IDB swatch next to Last Color activates bgMode 'custom'
  emitDoc('pointerdown', { pointerId: 44, pointerType: 'touch', button: 0, clientX: 400, clientY: 300, target: window.document.body });
  emitWin('pointermove', { pointerId: 44, clientX: 420, clientY: 300 });
  const customStripLeft = parseFloat(api.el.bgColorPop.style.left);
  emitWin('pointermove', { pointerId: 44, clientX: customStripLeft + 204 * 0.1225, clientY: 300 });
  assert.equal(api.el.bgColorPop.classList.contains('custom-imaging'), true);
  emitWin('pointerup', { pointerId: 44, clientX: customStripLeft + 204 * 0.1225, clientY: 300 });
  assert.equal(api.el.bgColorPop.classList.contains('custom-imaging'), false);
  assert.equal(state.bgMode, 'custom');
  assert.equal(JSON.parse(window.localStorage.getItem('tape_prefs')).bgMode, 'custom');
  assert.equal(window.document.body.classList.contains('has-folder-bg'), true);

  state.bgFolderImageUrl = null;
  state.bgCustomImageUrl = null;
  ctx.ui.syncBgImageUI();

  // Hue 0 is falsy and must still round-trip through tape_prefs
  state.bgLastColorHue = 0;
  ctx.library.savePrefs();
  state.bgLastColorHue = null;
  ctx.library.loadPrefs();
  assert.equal(state.bgLastColorHue, 0);

  // buildThemePalette preserves surface separation and perceptual luminance across hues and neutral gray
  assert.equal(window.TapeBeta.utils.buildThemePalette(null), null);
  const parseRgbLum = (val) => {
    const m = val.match(/^rgb\((\d+), (\d+), (\d+)\)$/);
    assert.ok(m, `Expected rgb() string, got ${val}`);
    const lin = (c) => {
      const n = Number(c) / 255;
      return n <= 0.03928 ? n / 12.92 : Math.pow((n + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * lin(m[1]) + 0.7152 * lin(m[2]) + 0.0722 * lin(m[3]);
  };
  for (const hue of [0, 23, 60, 120, 140, 180, 240, 300, 'gray']) {
    const p = window.TapeBeta.utils.buildThemePalette(hue);
    assert.ok(p);
    const bgLum = parseRgbLum(p['--bg']);
    assert.ok(Math.abs(bgLum - 0.00249) <= 0.0002, `bg luminance mismatch for ${hue}: ${bgLum}`);
    const surfLum = parseRgbLum(p['--surface']);
    const surf2Lum = parseRgbLum(p['--surface-2']);
    const surf3Lum = parseRgbLum(p['--surface-3']);
    assert.ok(surfLum > bgLum, `surface must be brighter than bg for ${hue}`);
    assert.ok(surf2Lum > surfLum, `surface-2 must be brighter than surface for ${hue}`);
    assert.ok(surf3Lum > surf2Lum, `surface-3 must be brighter than surface-2 for ${hue}`);
    assert.ok(Math.abs(parseRgbLum(p['--text']) - 0.7837) <= 0.012, `text luminance mismatch for ${hue}`);
    assert.ok(Math.abs(parseRgbLum(p['--muted']) - 0.2206) <= 0.010, `muted luminance mismatch for ${hue}`);
    assert.ok(Math.abs(parseRgbLum(p['--accent']) - 0.0952) <= 0.008, `accent luminance mismatch for ${hue}`);
    assert.ok(Math.abs(parseRgbLum(p['--accent-hi']) - 0.5070) <= 0.008, `accent-hi luminance mismatch for ${hue}`);
    if (hue === 'gray') {
      for (const prop of ['--surface', '--text', '--muted', '--accent', '--accent-hi']) {
        const gm = p[prop].match(/^rgb\((\d+), (\d+), (\d+)\)$/);
        assert.ok(gm && gm[1] === gm[2] && gm[2] === gm[3], `Expected neutral gray for ${prop}`);
      }
    }
  }

  assert.equal(window.TapeBeta.utils.buildThemePalette(140)['--bg'], 'rgb(4, 10, 6)');
  const g0 = window.TapeBeta.utils.buildThemePalette('gray');
  const g50 = window.TapeBeta.utils.buildThemePalette('gray:50');
  const g100 = window.TapeBeta.utils.buildThemePalette('gray:100');
  assert.ok(parseRgbLum(g100['--text']) < parseRgbLum(g50['--text']));
  assert.ok(parseRgbLum(g50['--text']) < parseRgbLum(g0['--text']));
  assert.ok(parseRgbLum(g100['--surface-3']) > parseRgbLum(g100['--surface-2']));
  assert.ok(parseRgbLum(g100['--surface-2']) > parseRgbLum(g100['--surface']));
  assert.ok(parseRgbLum(g100['--surface']) > parseRgbLum(g100['--bg']));

  // Horizontal swipe on start screen changes full theme and suppresses accidental folder open
  let openFolderCalls = 0;
  ctx.library.openFolder = () => { openFolderCalls++; };
  api.el.launcher.classList.remove('hidden');
  ctx.ui.setBgMode('color', false);
  ctx.ui.setBgColor(null, false);
  emitDoc('pointerdown', { pointerId: 5, pointerType: 'touch', button: 0, clientX: 300, clientY: 300, target: api.el.openBtn });
  emitWin('pointermove', { pointerId: 5, clientX: 460, clientY: 302 });
  assert.equal(api.el.bgColorPop.classList.contains('open'), true);
  assert.equal(window.document.body.classList.contains('color-dragging'), true);
  emitWin('pointerup', { pointerId: 5, clientX: 460, clientY: 302 });
  assert.equal(api.el.bgColorPop.classList.contains('open'), false);
  assert.ok(rootStyle.getPropertyValue('--surface'), 'launcher swipe should update --surface');
  api.el.openBtn.onclick();
  assert.equal(openFolderCalls, 0);
  assert.deepEqual(ambientCalls, []);
});

test('[beta/index.html] pasted or dropped image persists in IndexedDB and enables bgMode custom', async () => {
  const { api, window } = loadPlayerModule('beta/index.html');
  const idbData = new Map();
  let urlSeq = 0;
  window.Blob = Blob;
  window.indexedDB = {
    open() {
      const req = {
        result: {
          objectStoreNames: { contains: () => true },
          createObjectStore() {},
          transaction() {
            const tx = {
              objectStore() {
                return {
                  get(key) {
                    const r = { result: idbData.get(key) };
                    queueMicrotask(() => r.onsuccess?.());
                    return r;
                  },
                  put(val, key) {
                    idbData.set(key, val);
                    queueMicrotask(() => tx.oncomplete?.());
                  },
                  delete(key) {
                    idbData.delete(key);
                    queueMicrotask(() => tx.oncomplete?.());
                  }
                };
              }
            };
            return tx;
          }
        }
      };
      queueMicrotask(() => { req.onupgradeneeded?.(); req.onsuccess?.(); });
      return req;
    }
  };
  window.URL = { createObjectURL: () => `blob:bg-${++urlSeq}`, revokeObjectURL() {} };
  window.Image = class {
    constructor() { this.naturalWidth = 800; this.naturalHeight = 600; }
    set src(_v) { queueMicrotask(() => this.onload?.()); }
  };
  const makeCtrl = (state) => {
    const modesSet = [];
    const library = window.TapeBeta.library.createLibraryController({
      el: api.el,
      KEYS: { prefs: 'tape_prefs' },
      ALLOWED_EXTS: new Set(),
      MODES: { MODE_NORMAL: 0, MODE_RANDOM_PLUS: 1, MODE_RADIO: 2 },
      state,
      ui: {
        setTip() {},
        showToast() {},
        syncBgImageUI() {},
        syncBgColor() {},
        setBgMode(mode, persist) {
          modesSet.push([mode, persist]);
          state.bgMode = mode;
          if (persist) library.savePrefs();
        }
      },
      clock: { getState: () => ({ analogClockOn: false, calendarOn: false }) }
    });
    return { library, modesSet };
  };

  const state1 = { bgMode: 'color', bgCustomImageUrl: null, bgFolderImageUrl: null, bgColorHue: null, bgLastColorHue: null, ambient: { purr: { on: false, vol: 0.35 }, fire: { on: false, vol: 0.35 } } };
  const first = makeCtrl(state1);
  const pastedBlob = new Blob(['png-bytes'], { type: 'image/png' });
  pastedBlob.name = 'bg.png';
  assert.equal(first.library.setPastedBackground(pastedBlob), true);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(state1.bgCustomImageUrl, 'blob:bg-1');
  assert.equal(state1.bgMode, 'custom');
  assert.deepEqual(first.modesSet, [['custom', true]]);
  assert.equal(JSON.parse(window.localStorage.getItem('tape_prefs')).bgMode, 'custom');
  assert.ok(idbData.get('custom_bg') instanceof Blob);

  // Fresh controller restores custom image from IndexedDB and keeps priority over folder _bg.*
  const state2 = { bgMode: 'color', bgCustomImageUrl: null, bgFolderImageUrl: 'blob:folder', bgColorHue: null, bgLastColorHue: null, ambient: { purr: { on: false, vol: 0.35 }, fire: { on: false, vol: 0.35 } } };
  const second = makeCtrl(state2);
  second.library.loadPrefs();
  assert.equal(state2.bgMode, 'custom');
  await second.library.loadCustomBackground();
  assert.equal(state2.bgCustomImageUrl, 'blob:bg-2');
  assert.equal(state2.bgMode, 'custom');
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

  // Flat EQ is omitted from tape_prefs
  library.savePrefs();
  assert.equal('eq' in JSON.parse(window.localStorage.getItem('tape_prefs')), false);

  // Active EQ saves rounded coordinates
  state.eqX = -0.35;
  state.eqY = 0.72;
  library.savePrefs();
  assert.deepEqual(JSON.parse(window.localStorage.getItem('tape_prefs')).eq, [-0.35, 0.72]);

  // loadPrefs restores and clamps out-of-range values
  window.localStorage.setItem('tape_prefs', JSON.stringify({ eq: [1.8, -0.456] }));
  library.loadPrefs();
  assert.equal(state.eqX, 1);
  assert.equal(state.eqY, -0.46);

  // Invalid eq payload resets to flat
  window.localStorage.setItem('tape_prefs', JSON.stringify({ eq: ['bad', 0.2] }));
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

test('[beta/index.html] swipe up anywhere on player card opens playlist including minimal view', () => {
  const { api, window } = loadPlayerModule('beta/index.html');
  window.Element = class Element {};
  const listeners = new Map();
  const captured = new Set();
  const origAdd = api.el.playerCard.addEventListener;
  api.el.playerCard.addEventListener = (type, fn) => {
    if (!listeners.has(type)) listeners.set(type, []);
    listeners.get(type).push(fn);
    return origAdd?.(type, fn);
  };
  api.el.playerCard.setPointerCapture = (pid) => captured.add(pid);
  api.el.playerCard.hasPointerCapture = (pid) => captured.has(pid);
  api.el.playerCard.releasePointerCapture = (pid) => captured.delete(pid);
  api.el.playerCard.getBoundingClientRect = () => ({ left: 100, top: 400, width: 400, height: 100, right: 500, bottom: 500 });
  const dispatchCard = (type, evt) => {
    for (const fn of listeners.get(type) || []) fn({ type, target: api.el.playerCard, preventDefault() {}, ...evt });
  };

  const state = {
    minimalView: false,
    plExpanded: false,
    curVolume: 1,
    shuffleOn: false,
    loopOn: false,
    bgNoiseOn: false,
    tracks: [],
    curIdx: -1,
    mode: 0
  };
  const clockState = { analogClockOn: false, purrCatVisible: false, calendarOn: false, breathOn: false };
  const clockCalls = [];
  let playlistOpens = 0;
  const noop = () => {};

  window.TapeBeta.events.bindEvents({
    el: api.el,
    ICONS: { prev: '', rew: '', next: '', ffwd: '' },
    MODES: { MODE_NORMAL: 0, MODE_RANDOM_PLUS: 1, MODE_RADIO: 2 },
    state,
    ui: { showToast: noop, bindTooltips: noop, setTip: noop, closeQrPopup: noop, renderQrPopup: noop, getCurrentQrLink: () => '' },
    gestures: { bindVolumeControl: noop, bindPlaySpeedMenu: noop, bindSheetSleepBar: noop, bindStepSeek: noop },
    sound: { setBgNoise: noop, toggleAllAmbient: noop, cycleSpatialMode: noop, toggleEqBypass: noop },
    player: { renderCurTime: noop, renderDuration: noop, syncLayout: noop, setMinimalView: noop, toggleMinimalPin: noop, toggleDeckInfo: noop },
    playlist: { updatePlaylistExpandUI: noop, updateHideInactiveUI: noop, updatePlaylistItem: noop },
    clock: {
      bindEvents: noop,
      getState: () => clockState,
      syncCompactClockSlot: noop,
      setAnalogClock: (next, persist) => {
        clockCalls.push({ next, persist });
        clockState.analogClockOn = Boolean(next);
        clockState.purrCatVisible = false;
      }
    },
    obsidian: { bindEvents: noop },
    library: { savePrefs: noop, persistCurrentProgress: noop },
    setSheets: (plOpen) => { if (plOpen) playlistOpens++; }
  });

  const swipeUp = (pointerId, clientX) => {
    dispatchCard('pointerdown', { pointerId, pointerType: 'touch', button: 0, clientX, clientY: 460 });
    dispatchCard('pointermove', { pointerId, pointerType: 'touch', button: 0, clientX, clientY: 410 });
    dispatchCard('pointerup', { pointerId, pointerType: 'touch', button: 0, clientX, clientY: 410 });
  };

  // 1. Non-minimal view: swipe up on left half opens playlist
  swipeUp(1, 200);
  assert.equal(playlistOpens, 1);
  assert.equal(clockCalls.length, 0);

  // 2. Minimal view: swipe up on left and right halves both open playlist without toggling clock
  state.minimalView = true;
  swipeUp(2, 200);
  assert.equal(playlistOpens, 2);
  assert.equal(clockCalls.length, 0);

  swipeUp(3, 350);
  assert.equal(playlistOpens, 3);
  assert.equal(clockCalls.length, 0);
});

test('[beta/index.html] crown timer steps presets by default and enters 1m fine mode on hold', () => {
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
      contains: () => false
    };
    return node;
  };

  const winListeners = new Map();
  const origAddWin = window.addEventListener.bind(window);
  window.addEventListener = (type, fn, opts) => {
    if (!winListeners.has(type)) winListeners.set(type, []);
    winListeners.get(type).push(fn);
    return origAddWin(type, fn, opts);
  };
  const dispatchWin = (type, evt) => {
    for (const fn of winListeners.get(type) || []) fn({ type, preventDefault() {}, stopPropagation() {}, ...evt });
  };

  const clockCrown = makeNode('clockCrown');
  const clockHandMOffset = makeNode('clockHandMOffset');
  const clockHandHOffset = makeNode('clockHandHOffset');
  const clockTimerDot = makeNode('clockTimerDot');
  const pulses = [];
  const toasts = [];
  const noop = () => {};
  const ctx = {
    el: Object.assign({}, api.el, { clockCrown, clockHandMOffset, clockHandHOffset, clockTimerDot }),
    state: { curVolume: 1, bgNoiseOn: false, bgNoiseVol: 0.35, fadingToPause: false, minimalView: false },
    ui: { showToast: (msg) => toasts.push(msg), syncBgColor: noop },
    player: { getTargetAudioVolume: () => 1, setMinimalView: noop },
    sound: {
      getSharedAudioCtx: () => null,
      rampAudioVolume: noop,
      syncBgNoiseVolume: noop,
      showSheetPulse: (label, opts) => pulses.push({ label, opts }),
      handleBgTap: noop
    },
    timers: { formatStopwatch: () => '0:01' },
    library: { savePrefs: noop }
  };

  const clock = window.TapeBeta.clock.createClockController(ctx);
  clock.setAnalogClock(true, false);
  clock.bindEvents();

  // 1. Quick drag steps through presets (idx 5 => 15m) and commits
  clockCrown.dispatch('pointerdown', { pointerId: 1, pointerType: 'touch', button: 0, clientY: 100 });
  dispatchWin('pointermove', { pointerId: 1, clientY: 180 }); // dy = 80 => step 5 => 15m
  assert.equal(pulses[pulses.length - 1].label, '15m');
  assert.equal(clockCrown.classList.contains('fine'), false);
  dispatchWin('pointerup', { pointerId: 1, clientY: 180 });
  assert.equal(clock.getState().clockTimerMins, 15);

  // 2. Drag to 15m, pause 550ms => enters fine mode (±1), stays without ping-pong, drag +28px => 17m
  pulses.length = 0;
  clockCrown.dispatch('pointerdown', { pointerId: 2, pointerType: 'touch', button: 0, clientY: 100 });
  dispatchWin('pointermove', { pointerId: 2, clientY: 100 });
  advanceTime(550);
  assert.equal(clockCrown.classList.contains('fine'), true);
  assert.equal(pulses[pulses.length - 1].label, '15m');
  assert.equal(pulses[pulses.length - 1].opts.unit, '±1');
  advanceTime(600);
  assert.equal(clockCrown.classList.contains('fine'), true, 'staying still must not ping-pong out of fine mode');
  dispatchWin('pointermove', { pointerId: 2, clientY: 128 }); // +28px => +2m => 17m
  assert.equal(pulses[pulses.length - 1].label, '17m');
  assert.equal(pulses[pulses.length - 1].opts.unit, '±1');
  // Pausing 550ms again toggles back to preset mode without jumping off 17m or ping-ponging
  advanceTime(550);
  assert.equal(clockCrown.classList.contains('fine'), false);
  assert.equal(pulses[pulses.length - 1].label, '17m');
  assert.equal(pulses[pulses.length - 1].opts.unit, '');
  advanceTime(600);
  assert.equal(clockCrown.classList.contains('fine'), false, 'staying still must not ping-pong back into fine mode');
  // Dragging +16px from 17m steps to 20m, -16px steps to 15m
  dispatchWin('pointermove', { pointerId: 2, clientY: 144 });
  assert.equal(pulses[pulses.length - 1].label, '20m');
  dispatchWin('pointermove', { pointerId: 2, clientY: 112 });
  assert.equal(pulses[pulses.length - 1].label, '15m');
  // Return to 17m anchor and release
  dispatchWin('pointermove', { pointerId: 2, clientY: 128 });
  assert.equal(pulses[pulses.length - 1].label, '17m');
  dispatchWin('pointerup', { pointerId: 2, clientY: 128 });
  assert.equal(clockCrown.classList.contains('fine'), false);
  assert.equal(clock.getState().clockTimerMins, 17);

  // 3. Holding 550ms from 17m starts fine mode directly from 17m (no jump to 15m preset) and drags to 19m
  clockCrown.dispatch('pointerdown', { pointerId: 3, pointerType: 'touch', button: 0, clientY: 200 });
  advanceTime(550);
  assert.equal(clockCrown.classList.contains('fine'), true);
  assert.equal(pulses[pulses.length - 1].label, '17m');
  dispatchWin('pointermove', { pointerId: 3, clientY: 228 });
  assert.equal(pulses[pulses.length - 1].label, '19m');
  dispatchWin('pointerup', { pointerId: 3, clientY: 228 });
  assert.equal(clock.getState().clockTimerMins, 19);

  // 4. Quick tap (< 550ms) on running timer arms cancel without triggering fine mode
  toasts.length = 0;
  clockCrown.dispatch('pointerdown', { pointerId: 4, pointerType: 'touch', button: 0, clientY: 200 });
  advanceTime(120);
  dispatchWin('pointerup', { pointerId: 4, clientY: 200 });
  assert.equal(clockCrown.classList.contains('fine'), false);
  assert.equal(toasts[toasts.length - 1], 'Tap crown again to cancel timer');
  assert.equal(clock.getState().clockTimerMins, 19);

  // 5. Shift+wheel adjusts by ±1m
  clockCrown.dispatch('wheel', { deltaY: 100, shiftKey: true });
  assert.equal(clock.getState().clockTimerMins, 20);
  assert.equal(pulses[pulses.length - 1].opts.unit, '±1');
  clockCrown.dispatch('wheel', { deltaY: -100, shiftKey: true });
  assert.equal(clock.getState().clockTimerMins, 19);
});

test('[beta/index.html] tape arc shows track title tooltip in Clean Mode while other tooltips stay hidden', () => {
  const { window, advanceTime } = loadPlayerModule('beta/index.html');
  window.Element = class Element {};
  const makeTarget = (attrs) => {
    const map = new Map(Object.entries(attrs));
    const el = Object.assign(new window.Element(), {
      isConnected: true,
      getAttribute: (k) => (map.has(k) ? map.get(k) : null),
      setAttribute: (k, v) => map.set(k, String(v)),
      removeAttribute: (k) => map.delete(k),
      closest: (sel) => (sel === '[data-tip]' && map.has('data-tip') ? el : null),
      getBoundingClientRect: () => ({ left: 100, top: 200, width: 80, height: 10, right: 180, bottom: 210 })
    });
    return el;
  };
  const normalBtn = makeTarget({ 'data-tip': 'Play / Pause' });
  const arcSeg = makeTarget({ 'data-tip': 'Ambient Mix (1h) · 2 tr · 2:00:00 · Hold: Compact Playlist', 'data-clean-tip': 'Ambient Mix' });

  const classes = new Set();
  const tooltipEl = {
    textContent: '',
    offsetWidth: 100,
    offsetHeight: 24,
    style: {},
    classList: {
      add: (c) => classes.add(c),
      remove: (c) => classes.delete(c),
      contains: (c) => classes.has(c)
    }
  };
  const docListeners = new Map();
  const doc = window.document;
  doc.addEventListener = (type, fn) => {
    if (!docListeners.has(type)) docListeners.set(type, []);
    docListeners.get(type).push(fn);
  };
  const dispatchDoc = (type, evt) => {
    for (const fn of docListeners.get(type) || []) fn(evt);
  };

  let suppressed = true;
  const tooltips = window.TapeBeta.ui.createTooltips(tooltipEl, () => suppressed);
  tooltips.bindTooltips();

  // 1. In Clean Mode, normal tooltip stays hidden
  dispatchDoc('pointerover', { pointerType: 'mouse', target: normalBtn });
  advanceTime(800);
  assert.equal(tooltipEl.classList.contains('show'), false);

  // 2. In Clean Mode, tape arc shows only data-clean-tip (track title)
  dispatchDoc('pointerover', { pointerType: 'mouse', target: arcSeg });
  advanceTime(800);
  assert.equal(tooltipEl.classList.contains('show'), true);
  assert.equal(tooltipEl.textContent, 'Ambient Mix');

  // 3. Outside Clean Mode, tape arc shows full data-tip
  suppressed = false;
  dispatchDoc('pointerout', { relatedTarget: null });
  dispatchDoc('pointerover', { pointerType: 'mouse', target: arcSeg });
  advanceTime(800);
  assert.equal(tooltipEl.classList.contains('show'), true);
  assert.equal(tooltipEl.textContent, 'Ambient Mix (1h) · 2 tr · 2:00:00 · Hold: Compact Playlist');

  // 4. renderTapeArc emits data-clean-tip with stripped extension on .tape-arc-hit
  const svg = { innerHTML: '', setAttribute: () => {} };
  const playerCard = { getBoundingClientRect: () => ({ width: 360, height: 140 }) };
  const playlist = window.TapeBeta.playlist.createPlaylistController({
    el: { tapeArcSvg: svg, playerCard, plSheet: {}, plEl: {}, plExpandBtn: {}, countBtn: {}, hideInactiveBtn: {} },
    state: {
      tracks: [{ id: 't1', name: 'Evening Tape.opus', active: true }, { id: 't2', name: 'Night Loop.mp3', active: true }],
      progressCache: {},
      curIdx: 0,
      plExpanded: false,
      hideInactive: false
    },
    ICONS: { eye: '', eyeOff: '' },
    ui: { setTip: () => {} },
    player: { getTrackDuration: () => 180 }
  });
  playlist.renderTapeArc();
  assert.match(svg.innerHTML, /class="tape-arc-hit"[^>]*data-clean-tip="Evening Tape"/);
  assert.match(svg.innerHTML, /class="tape-arc-hit"[^>]*data-clean-tip="Night Loop"/);
});

test('[beta/index.html] double-clicking bottom bar hides and shows player UI and vertical swipes control clock', () => {
  const { window, advanceTime } = loadPlayerModule('beta/index.html');
  const makeNode = () => {
    const listeners = new Map();
    const classes = new Set();
    const captured = new Set();
    const attrs = new Map();
    return {
      innerHTML: '',
      style: {},
      classList: {
        add: (...cs) => cs.forEach((c) => classes.add(c)),
        remove: (...cs) => cs.forEach((c) => classes.delete(c)),
        toggle: (c, f) => (f === undefined ? (classes.has(c) ? classes.delete(c) : classes.add(c)) : (f ? classes.add(c) : classes.delete(c))),
        contains: (c) => classes.has(c)
      },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
      setPointerCapture: (pid) => captured.add(pid),
      hasPointerCapture: (pid) => captured.has(pid),
      releasePointerCapture: (pid) => captured.delete(pid),
      getBoundingClientRect: () => ({ left: 0, width: 200 }),
      addEventListener: (type, fn) => {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      dispatch(type, evt = {}) {
        for (const fn of listeners.get(type) || []) fn({ type, preventDefault() {}, stopPropagation() {}, ...evt });
      }
    };
  };

  const sheetBtn = makeNode();
  const sheetSleepFill = makeNode();
  const chevron = makeNode();
  const app = makeNode();
  const plSheet = makeNode();
  const aboutSheet = makeNode();
  const hotkeysSheet = makeNode();
  const obsPopup = makeNode();
  const state = { minimalView: false, uiHidden: false, chimeOn: false, sleepEndOfTrack: false, sleepEndMs: 0, sleepPreset: '0' };
  const minimalCalls = [];
  const hiddenCalls = [];
  const clockCalls = [];
  const calCalls = [];
  const catShowCalls = [];
  const sleepCalls = [];
  const clockState = { analogClockOn: false, purrCatVisible: false, purrCatResume: false, calendarOn: false };
  let chimeTriggered = 0;
  let tipsUpdated = 0;
  const noop = () => {};

  const ctx = {
    el: { sheetBtn, sheetSleepFill, chevron, app, plSheet, aboutSheet, hotkeysSheet, obsPopup },
    ICONS: { up: 'UP', down: 'DOWN' },
    state,
    ui: { showToast: noop, setTip: noop, hideTooltip: noop },
    timers: {
      isStopwatchRunning: () => false,
      renderStopwatchRunning: noop,
      updateSleepBarUI: () => { tipsUpdated++; },
      setSleepTimer: (k) => { sleepCalls.push(k); },
      toggleStopwatch: noop
    },
    clock: {
      getState: () => clockState,
      setAnalogClock: (next, persist) => {
        clockCalls.push({ next, persist });
        clockState.analogClockOn = Boolean(next);
        clockState.purrCatVisible = false;
        clockState.purrCatResume = false;
      },
      hideClockSlot: (persist) => {
        const wasCat = clockState.purrCatVisible;
        clockCalls.push({ next: false, persist });
        clockState.analogClockOn = false;
        clockState.purrCatVisible = false;
        clockState.purrCatResume = wasCat;
      },
      showPurrCat: () => {
        catShowCalls.push(true);
        clockState.purrCatVisible = true;
        clockState.purrCatResume = false;
      },
      setCalendarScale: (next, persist) => {
        calCalls.push({ next, persist });
        clockState.calendarOn = Boolean(next);
      }
    },
    sound: {
      onChimeChange: noop,
      triggerHalfHourChime: () => { chimeTriggered++; },
      clearSheetChime: noop,
      cancelAudioDuck: noop
    },
    library: { savePrefs: noop },
    setSheets: noop,
    player: {
      setMinimalView: (next) => { minimalCalls.push(next); state.minimalView = next; },
      setUiHidden: (next) => {
        hiddenCalls.push(next);
        state.uiHidden = Boolean(next);
        app.classList.toggle('ui-hidden', state.uiHidden);
        sheetBtn.setAttribute('aria-label', state.uiHidden ? 'Show Player' : 'Toggle Minimal View');
        ctx.timers.updateSleepBarUI();
      }
    }
  };

  const gestures = window.TapeBeta.gestures.createGesturesController(ctx);
  gestures.bindSheetSleepBar();

  const tap = (pid, x = 100) => {
    sheetBtn.dispatch('pointerdown', { pointerId: pid, pointerType: 'touch', button: 0, clientX: x });
    advanceTime(60);
    sheetBtn.dispatch('pointerup', { pointerId: pid, pointerType: 'touch', button: 0, clientX: x });
  };

  // 1. Single tap waits 280ms then toggles minimalView
  tap(1);
  assert.equal(minimalCalls.length, 0);
  advanceTime(280);
  assert.deepEqual(minimalCalls, [true]);
  assert.equal(state.uiHidden, false);

  // 2. Double tap hides UI without toggling minimalView
  tap(2);
  advanceTime(120);
  tap(3);
  advanceTime(300);
  assert.deepEqual(minimalCalls, [true], 'double tap must not toggle minimalView');
  assert.deepEqual(hiddenCalls, [true]);
  assert.equal(app.classList.contains('ui-hidden'), true);
  assert.equal(sheetBtn.getAttribute('aria-label'), 'Show Player');

  // 3. Hold center while hidden still toggles Chime
  sheetBtn.dispatch('pointerdown', { pointerId: 5, pointerType: 'touch', button: 0, clientX: 100 });
  advanceTime(320);
  sheetBtn.dispatch('pointerup', { pointerId: 5, pointerType: 'touch', button: 0, clientX: 100 });
  assert.equal(state.chimeOn, true);
  assert.equal(chimeTriggered, 1);
  assert.equal(state.uiHidden, true);

  // 4. Single tap while hidden restores UI immediately; reflexive 2nd tap within 280ms is ignored
  tap(6);
  assert.deepEqual(hiddenCalls, [true, false]);
  assert.equal(app.classList.contains('ui-hidden'), false);
  assert.equal(sheetBtn.getAttribute('aria-label'), 'Toggle Minimal View');
  advanceTime(120);
  tap(7);
  advanceTime(300);
  assert.deepEqual(minimalCalls, [true], 'reflexive 2nd tap after reveal must not toggle minimalView');
  assert.deepEqual(hiddenCalls, [true, false], 'reflexive 2nd tap must not re-hide UI');
  assert.ok(tipsUpdated >= 2);

  // 6. Vertical swipe on bottom bar shows clock (up) and hides clock (down) in any mode
  const swipeY = (pid, dy) => {
    sheetBtn.dispatch('pointerdown', { pointerId: pid, pointerType: 'touch', button: 0, clientX: 100, clientY: 500 });
    sheetBtn.dispatch('pointermove', { pointerId: pid, pointerType: 'touch', button: 0, clientX: 100, clientY: 500 + dy });
    sheetBtn.dispatch('pointerup', { pointerId: pid, pointerType: 'touch', button: 0, clientX: 100, clientY: 500 + dy });
  };
  // Normal mode (minimalView = true here): swipe up shows clock
  swipeY(8, -32);
  assert.deepEqual(clockCalls, [{ next: true, persist: true }]);
  assert.equal(sleepCalls.length, 0);
  assert.deepEqual(minimalCalls, [true]);

  // Swipe up while clock is already visible toggles calendar ON then OFF
  swipeY(14, -32);
  assert.deepEqual(calCalls, [{ next: true, persist: true }]);
  swipeY(15, -32);
  assert.deepEqual(calCalls, [
    { next: true, persist: true },
    { next: false, persist: true }
  ]);
  assert.equal(clockCalls.length, 1);

  // Swipe up while purr cat is visible switches back to clock without toggling calendar
  clockState.purrCatVisible = true;
  swipeY(9, -32);
  assert.deepEqual(clockCalls[1], { next: true, persist: true });
  assert.equal(clockState.purrCatVisible, false);
  assert.equal(calCalls.length, 2);

  // Cassette mode: swipe down hides clock
  state.minimalView = false;
  swipeY(10, 32);
  assert.deepEqual(clockCalls[2], { next: false, persist: true });

  // Hidden UI mode: swipe up shows clock, swipe down hides clock
  state.uiHidden = true;
  swipeY(11, -32);
  assert.deepEqual(clockCalls[3], { next: true, persist: true });
  swipeY(12, 32);
  assert.deepEqual(clockCalls[4], { next: false, persist: true });

  // Swipe down while only purr cat is visible hides it and remembers to resume cat
  clockState.analogClockOn = false;
  clockState.purrCatVisible = true;
  clockState.calendarOn = false;
  calCalls.length = 0;
  swipeY(16, 32);
  assert.deepEqual(clockCalls[5], { next: false, persist: true });
  assert.equal(clockState.purrCatVisible, false);
  assert.equal(clockState.purrCatResume, true);
  // Swipe up #1 restores cat, #2 shows clock, #3 toggles calendar
  swipeY(17, -32);
  assert.equal(catShowCalls.length, 1);
  assert.equal(clockState.purrCatVisible, true);
  assert.equal(clockState.analogClockOn, false);
  swipeY(18, -32);
  assert.deepEqual(clockCalls[6], { next: true, persist: true });
  assert.equal(clockState.analogClockOn, true);
  assert.equal(clockState.purrCatVisible, false);
  assert.equal(calCalls.length, 0);
  swipeY(19, -32);
  assert.deepEqual(calCalls, [{ next: true, persist: true }]);
  assert.equal(sleepCalls.length, 0);

  // 7. Horizontal drag still sets sleep timer without toggling clock
  sheetBtn.dispatch('pointerdown', { pointerId: 13, pointerType: 'touch', button: 0, clientX: 20, clientY: 500 });
  sheetBtn.dispatch('pointermove', { pointerId: 13, pointerType: 'touch', button: 0, clientX: 100, clientY: 500 });
  sheetBtn.dispatch('pointerup', { pointerId: 13, pointerType: 'touch', button: 0, clientX: 100, clientY: 500 });
  assert.equal(sleepCalls.length, 1);
  assert.equal(clockCalls.length, 7);
});

test('[beta/index.html] H, V, and Esc hotkeys toggle hidden UI and minimal view', () => {
  const { window } = loadPlayerModule('beta/index.html');
  window.HTMLElement = class HTMLElement {};
  const winListeners = new Map();
  window.addEventListener = (type, fn) => {
    if (!winListeners.has(type)) winListeners.set(type, []);
    winListeners.get(type).push(fn);
  };
  const dispatchKey = (code, key = '') => {
    for (const fn of winListeners.get('keydown') || []) {
      fn({ code, key, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, preventDefault() {} });
    }
  };
  const closed = { classList: { contains: () => false } };
  const hidden = { classList: { contains: () => true } };
  const state = { uiHidden: false, minimalView: false };
  const minimalCalls = [];
  window.TapeBeta.hotkeys.bindHotkeys({
    el: { launcher: hidden, plSheet: closed, aboutSheet: closed, hotkeysSheet: closed, obsPopup: closed, qrPopup: closed, pastePrompt: closed },
    getState: () => state,
    actions: {
      setUiHidden: (v) => { state.uiHidden = Boolean(v); },
      setMinimalView: (v, p) => { state.minimalView = Boolean(v); minimalCalls.push({ v: state.minimalView, p }); }
    }
  });

  // H hides and shows UI
  dispatchKey('KeyH', 'h');
  assert.equal(state.uiHidden, true);
  dispatchKey('KeyH', 'h');
  assert.equal(state.uiHidden, false);

  // V toggles minimal view
  dispatchKey('KeyV', 'v');
  assert.equal(state.minimalView, true);
  assert.deepEqual(minimalCalls[0], { v: true, p: true });

  // V while hidden unhides UI and toggles minimal view
  state.uiHidden = true;
  dispatchKey('KeyV', 'v');
  assert.equal(state.uiHidden, false);
  assert.equal(state.minimalView, false);

  // Esc reveals hidden UI when no sheets/popups are open
  state.uiHidden = true;
  dispatchKey('Escape', 'Escape');
  assert.equal(state.uiHidden, false);
});

test('[beta/index.html] openFolder tries readwrite first, falls back to read, and writeStateB64File handles denied writes', async () => {
  const { api, window } = loadPlayerModule('beta/index.html');
  window.Audio = class {
    constructor() { this.src = ''; this.preload = ''; }
  };
  const pickerCalls = [];
  const permCalls = [];
  let written = null;
  let downloaded = false;
  let nextPerm = 'granted';
  let queryPerm = 'granted';
  let rwReject = null;
  let readReject = null;

  const makeHandle = () => ({
    kind: 'directory',
    name: 'TestFolder',
    values: async function* () {
      yield {
        kind: 'file',
        name: 'track.mp3',
        getFile: async () => ({ name: 'track.mp3', size: 1, type: 'audio/mpeg', webkitRelativePath: 'TestFolder/track.mp3' })
      };
    },
    queryPermission: async (opts) => { permCalls.push({ fn: 'query', mode: opts?.mode }); return queryPerm; },
    requestPermission: async (opts) => {
      permCalls.push({ fn: 'request', mode: opts?.mode });
      if (nextPerm === 'throw') throw new Error('denied');
      return nextPerm;
    },
    getFileHandle: async (name) => ({
      createWritable: async () => ({
        write: async (data) => { written = { name, data }; },
        close: async () => {}
      })
    })
  });

  window.showDirectoryPicker = async (opts) => {
    pickerCalls.push({ mode: opts?.mode });
    if (opts?.mode === 'readwrite' && rwReject) throw rwReject;
    if (opts?.mode === 'read' && readReject) throw readReject;
    return makeHandle();
  };
  const origCreate = window.document.createElement.bind(window.document);
  window.document.createElement = (tag) => {
    const node = origCreate(tag);
    if (tag === 'a') {
      node.click = () => { downloaded = true; };
    }
    return node;
  };
  window.URL.createObjectURL = () => 'blob:mock';
  window.URL.revokeObjectURL = () => {};

  const noop = () => {};
  const state = {
    tracks: [],
    trackIndexById: {},
    progressCache: {},
    curIdx: -1,
    mode: 0,
    pickingFolder: false,
    applyingFolder: false,
    folderName: '',
    bgFolderImageUrl: null,
    initSnapshot: null,
    aboutMdText: null,
    radioOn: false,
    bgNoiseOn: false,
    ambient: { purr: { on: false, vol: 0.35 }, fire: { on: false, vol: 0.35 } }
  };
  const lib = window.TapeBeta.library.createLibraryController({
    el: api.el,
    KEYS: { last: 'tape_last', prefs: 'tape_prefs', init: 'tape_init', clockOffset: 'tape_clock_offset' },
    ALLOWED_EXTS: new Set(['mp3']),
    MODES: { MODE_NORMAL: 0, MODE_RANDOM_PLUS: 1, MODE_RADIO: 2 },
    state,
    ui: { showToast: noop, setTip: noop, syncBgColor: noop, syncBgImageUI: noop },
    player: { renderCassetteTape: noop, renderCurTime: noop, renderDuration: noop, setAudioFile: noop, selectTrack: noop, updatePlayUI: noop, syncLayout: noop, getNextTrackIndex: () => 0 },
    playlist: { isTrackActive: (track) => state.progressCache[track.id]?.a !== false, updateCountUI: noop, renderPlaylist: noop, renderTapeArc: noop, updateHideInactiveUI: noop },
    modes: { updateModeAndShuffleUI: noop, syncAudioLoopToRadio: noop },
    timers: { updateSleepBarUI: noop },
    clock: { onTabVisible: noop, syncCompactClockSlot: noop },
    setSheets: noop
  });

  // 1. openFolder tries readwrite first and writes directly without re-prompting when granted
  await lib.openFolder();
  assert.deepEqual(pickerCalls, [{ mode: 'readwrite' }]);
  assert.equal(permCalls.length, 0);

  const savedDirect = await lib.writeStateB64File('abc123');
  assert.equal(savedDirect, true);
  assert.deepEqual(permCalls, [{ fn: 'query', mode: 'readwrite' }]);
  assert.deepEqual(written, { name: '_state.b64', data: 'abc123' });
  assert.equal(downloaded, false);

  // 2. If readwrite picker fails with NotAllowedError, falls back to read mode
  pickerCalls.length = 0;
  permCalls.length = 0;
  written = null;
  queryPerm = 'prompt';
  const notAllowed = new Error('write denied');
  notAllowed.name = 'NotAllowedError';
  rwReject = notAllowed;
  await lib.openFolder();
  assert.deepEqual(pickerCalls, [{ mode: 'readwrite' }, { mode: 'read' }]);

  // 3. On read-only handle, denied/throwing requestPermission falls back cleanly to download
  nextPerm = 'denied';
  const savedDenied = await lib.writeStateB64File('def456');
  assert.equal(savedDenied, false);
  assert.equal(written, null);
  assert.equal(downloaded, true);

  downloaded = false;
  nextPerm = 'throw';
  const savedThrow = await lib.writeStateB64File('ghi789');
  assert.equal(savedThrow, false);
  assert.equal(written, null);
  assert.equal(downloaded, true);

  // 4. AbortError on readwrite stops immediately, shows hint, and arms a 10s read-only retry
  pickerCalls.length = 0;
  let folderInputClicked = false;
  api.el.folderIn.click = () => { folderInputClicked = true; };
  api.el.launcher.classList.remove('hidden');
  api.el.sub.textContent = '';
  const abortErr = new Error('aborted');
  abortErr.name = 'AbortError';
  rwReject = abortErr;
  await lib.openFolder();
  assert.deepEqual(pickerCalls, [{ mode: 'readwrite' }]);
  assert.equal(folderInputClicked, false);
  assert.equal(api.el.sub.textContent, 'Tap again for read-only');

  // Retrying within 10s opens in read-only mode directly and clears the hint
  pickerCalls.length = 0;
  await lib.openFolder();
  assert.deepEqual(pickerCalls, [{ mode: 'read' }]);
  assert.equal(api.el.sub.textContent, '');

  // 5. Aborting the read-only retry resets back to readwrite on the next tap
  pickerCalls.length = 0;
  api.el.launcher.classList.remove('hidden');
  await lib.openFolder();
  assert.deepEqual(pickerCalls, [{ mode: 'readwrite' }]);
  assert.equal(api.el.sub.textContent, 'Tap again for read-only');

  pickerCalls.length = 0;
  readReject = abortErr;
  await lib.openFolder();
  assert.deepEqual(pickerCalls, [{ mode: 'read' }]);
  assert.equal(api.el.sub.textContent, '');

  pickerCalls.length = 0;
  rwReject = null;
  readReject = null;
  await lib.openFolder();
  assert.deepEqual(pickerCalls, [{ mode: 'readwrite' }]);
});

test('[beta/index.html] returning from sleep settles expired timer, reschedules chime before clearing sleepWaitReturn, and sets wait flag for end/load', () => {
  const t1215 = new Date(2026, 11, 23, 12, 15, 0, 0).getTime();
  const { api, window, setNowMs, advanceTime, oscillatorLog } = loadPlayerModule('beta/index.html', { nowMs: t1215 });

  // 1. Setup real sound, timers, and shareIo lifecycle events wired together
  const listeners = new Map();
  window.addEventListener = (type, fn) => {
    if (!listeners.has(type)) listeners.set(type, []);
    listeners.get(type).push(fn);
  };
  const emitWindow = (type) => {
    for (const fn of (listeners.get(type) || [])) fn({ type });
  };
  const noop = () => {};
  api.el.launcher.classList.add('hidden');
  api.el.audio.src = 'blob:fake';
  api.el.audio.paused = false;
  api.el.audio.volume = 1;
  const state = {
    curVolume: 1, chimeOn: true, bgNoiseOn: false, bgNoiseVol: 0.35,
    ambient: { purr: { on: false, vol: 0.35 }, fire: { on: false, vol: 0.35 } },
    sleepEndMs: 0, sleepTotalMs: 0, sleepPreset: '0', sleepEndOfTrack: false, sleepWaitReturn: false,
    tracks: [], curIdx: -1, pickingFolder: false, fadingToPause: false
  };
  const ctx = {
    el: api.el,
    ICONS: { up: '', down: '' },
    KEYS: { sleepTs: 'tape_sleep_ts' },
    state,
    ui: { showToast: noop, setTip: noop, renderQrPopup: noop, closeQrPopup: noop, getCurrentQrLink: () => '' },
    modes: { syncAudioLoopToRadio: noop, exitRadioIfActive: noop },
    clock: { onReturnFocus: noop, onTabVisible: noop, stopAnalogClockLoop: noop, getState: () => ({ breathNoiseDucking: false, clockTimerNoiseDucking: false }), clearNoiseDuckFlags: noop },
    library: { buildRawStateBase64: () => '', getSyncedNowMs: () => window.Date.now(), persistCurrentProgress: noop, savePrefs: noop },
    player: { getTrackDuration: () => 100, startReelLoop: noop, stopReelLoop: noop }
  };
  ctx.sound = window.TapeBeta.sound.createSoundController(ctx);
  ctx.timers = window.TapeBeta.timers.createTimersController(ctx);
  window.TapeBeta.shareIo.bindShareAndLifecycleEvents(ctx);

  // Schedule 12:30 chime and set 15m sleep timer at 12:15
  ctx.sound.scheduleHalfHourChime();
  ctx.timers.setSleepTimer(15);
  assert.equal(state.sleepWaitReturn, true);

  // Jump clock to 12:30:20 (within 75s drift window of 12:30) and fire focus return.
  // Return handler must settle expired sleep timer AND reschedule chime to 13:00 before clearing sleepWaitReturn.
  emitWindow('blur');
  setNowMs(new Date(2026, 11, 23, 12, 30, 20, 0).getTime());
  emitWindow('focus');
  assert.equal(state.sleepPreset, '0');
  assert.equal(state.sleepEndMs, 0);
  assert.equal(state.sleepWaitReturn, false);

  oscillatorLog.length = 0;
  advanceTime(1000);
  assert.equal(oscillatorLog.length, 0, 'Stale 12:30 chime within 75s window must not fire after focus reschedule');

  // Next scheduled chime at 13:00:00.050 fires normally
  advanceTime(29 * 60 * 1000 + 40_000);
  assert.equal(oscillatorLog.length, 10, 'Rescheduled 13:00 chime must fire on time');

  // 2. Focus return when sleepEndMs has passed while asleep settles timer and clears sleepWaitReturn
  const t1400 = new Date(2026, 11, 23, 14, 0, 0, 0).getTime();
  setNowMs(t1400);
  state.sleepEndMs = t1400 - 1000;
  state.sleepTotalMs = 15 * 60 * 1000;
  state.sleepPreset = '15';
  state.sleepWaitReturn = true;
  emitWindow('focus');
  assert.equal(state.sleepPreset, '0');
  assert.equal(state.sleepEndMs, 0);
  assert.equal(state.sleepWaitReturn, false);

  // 3. setSleepTimer('end') and loadSleepTimer() set sleepWaitReturn = true
  ctx.timers.setSleepTimer('end');
  assert.equal(state.sleepWaitReturn, true);
  assert.equal(state.sleepEndOfTrack, true);

  state.sleepWaitReturn = false;
  state.sleepEndOfTrack = false;
  state.sleepPreset = '0';
  window.localStorage.setItem('tape_sleep_ts', '-1');
  ctx.timers.loadSleepTimer();
  assert.equal(state.sleepWaitReturn, true);
  assert.equal(state.sleepEndOfTrack, true);

  ctx.timers.clearSleepTimer();
  assert.equal(state.sleepWaitReturn, false);
  window.localStorage.setItem('tape_sleep_ts', String(window.Date.now() + 10 * 60 * 1000));
  ctx.timers.loadSleepTimer();
  assert.equal(state.sleepWaitReturn, true);
  assert.equal(state.sleepPreset, '15');
  ctx.timers.clearSleepTimer();
});

test('[beta/index.html] jamAudio transposes petals/chords, computes tap-tempo BPM, and synthesizes all timbres and drum patterns', () => {
  const { window, advanceTime } = loadPlayerModule('beta/index.html');
  const ja = window.TapeBeta.jamAudio;
  assert.ok(ja, 'TapeBeta.jamAudio should be defined');

  // 10 symmetric petals (2 full pentatonic octaves) and 6 chords keep Arabic degrees while transposing pitches across Am, C#m, F#m
  assert.deepEqual(Array.from(ja.JAM_KEYS.map((k) => k.id)), ['F#m', 'Am', 'C#m']);
  assert.equal(ja.getTransposedPetals('invalid')[0].midi, 57);
  assert.equal(ja.getTransposedPetals('Am').length, 10);
  for (const keyId of ['Am', 'C#m', 'F#m']) {
    const petals = ja.getTransposedPetals(keyId);
    assert.deepEqual(Array.from(petals.map((p) => p.degree)), ['6', '1', '2', '3', '5', '6', '1', '2', '3', '5']);
    assert.deepEqual(Array.from(petals.map((p) => p.octaveShift)), [-1, 0, 0, 0, 0, 0, 1, 1, 1, 1]);
    assert.deepEqual(Array.from(petals.map((p) => p.label)), ['6.', '1', '2', '3', '5', '6', '1˙', '2˙', '3˙', '5˙']);
  }
  assert.equal(ja.getTransposedPetals('Am')[0].midi, 57);
  assert.equal(ja.getTransposedPetals('C#m')[0].midi, 61);
  assert.equal(ja.getTransposedPetals('F#m')[0].midi, 54);
  assert.deepEqual(Array.from(ja.getTransposedPetals('Am').map((p) => p.keyLabel)), ['1', '0', '2', '9', '3', '8', '4', '7', '5', '6']);
  assert.equal(ja.getPetalIdxByKeyCode('Digit1'), 0);
  assert.equal(ja.getPetalIdxByKeyCode('Digit2'), 2);
  assert.equal(ja.getPetalIdxByKeyCode('Digit3'), 4);
  assert.equal(ja.getPetalIdxByKeyCode('Digit4'), 6);
  assert.equal(ja.getPetalIdxByKeyCode('Digit5'), 8);
  assert.equal(ja.getPetalIdxByKeyCode('Digit6'), 9);
  assert.equal(ja.getPetalIdxByKeyCode('Digit7'), 7);
  assert.equal(ja.getPetalIdxByKeyCode('Digit8'), 5);
  assert.equal(ja.getPetalIdxByKeyCode('Digit9'), 3);
  assert.equal(ja.getPetalIdxByKeyCode('Digit0'), 1);
  assert.equal(ja.getPetalIdxByKeyCode('KeyV'), -1);
  assert.deepEqual(
    Array.from(ja.getTransposedPetals('Am').filter((p) => p.isRoot).map((p) => p.idx)),
    [6]
  );
  assert.deepEqual(
    Array.from(ja.getTransposedPetals('C#m').filter((p) => p.isRoot).map((p) => p.idx)),
    [6]
  );
  assert.deepEqual(
    Array.from(ja.getTransposedPetals('F#m').filter((p) => p.isRoot).map((p) => p.idx)),
    [6]
  );
  assert.equal(ja.getTransposedPetals('Am')[6].midi, 72);
  assert.equal(ja.getTransposedPetals('C#m')[6].midi, 76);
  assert.equal(ja.getTransposedPetals('F#m')[6].midi, 69);

  assert.deepEqual(Array.from(ja.getTransposedChords('Am').map((c) => c.name)), ['1', '5', '6m', '4', '3\u2077', '2\u2077', '4m', '2m']);
  assert.deepEqual(Array.from(ja.getTransposedChords('C#m').map((c) => c.name)), ['1', '5', '6m', '4', '3\u2077', '2\u2077', '4m', '2m']);
  assert.deepEqual(Array.from(ja.getTransposedChords('F#m').map((c) => c.name)), ['1', '5', '6m', '4', '3\u2077', '2\u2077', '4m', '2m']);
  assert.equal(ja.JAM_CHORDS.find((c) => c.id === 'ivm').names.Am, 'Fm');
  assert.equal(ja.JAM_CHORDS.find((c) => c.id === 'ivm').names['C#m'], 'Am');
  assert.equal(ja.JAM_CHORDS.find((c) => c.id === 'ivm').names['F#m'], 'Dm');
  assert.equal(ja.JAM_CHORDS.find((c) => c.id === 'ii').names.Am, 'Dm');
  assert.equal(ja.JAM_CHORDS.find((c) => c.id === 'ii').names['C#m'], 'F#m');
  assert.equal(ja.JAM_CHORDS.find((c) => c.id === 'ii').names['F#m'], 'Bm');
  assert.equal(ja.getTransposedChords('C#m')[0].bassMidi, ja.getTransposedChords('Am')[0].bassMidi + 4);
  assert.equal(ja.getTransposedChords('F#m')[0].bassMidi, ja.getTransposedChords('Am')[0].bassMidi - 3);

  // Instrument order: percussive (Glucophone, Xylophone) then sustained (Flute, Trumpet, Saxophone)
  assert.deepEqual(
    Array.from(ja.MELODY_TIMBRES.map((t) => t.id)),
    ['glucophone', 'xylophone', 'flute', 'trumpet', 'saxophone']
  );
  assert.deepEqual(
    Array.from(ja.ACCOMP_TIMBRES.map((a) => a.id)),
    ['hammond', 'choir']
  );
  assert.equal(ja.isSustainTimbre('glucophone'), false);
  assert.equal(ja.isSustainTimbre('xylophone'), false);
  assert.equal(ja.isSustainTimbre('flute'), true);
  assert.equal(ja.isSustainTimbre('trumpet'), true);
  assert.equal(ja.isSustainTimbre('saxophone'), true);

  // English labels and theme-derived chord colors (no Cyrillic, no rainbow HSL)
  const allLabels = [
    ...ja.MELODY_TIMBRES.map((t) => t.label),
    ...ja.DRUM_PRESETS.map((d) => d.label),
    ...ja.RHYTHM_PATTERNS.map((r) => r.label),
    ...ja.ACCOMP_TIMBRES.map((a) => a.label),
    ...ja.BASS_PATTERN_MODES.map((b) => b.label),
    ...ja.ACCOMP_PATTERNS.map((a) => a.label)
  ];
  for (const label of allLabels) {
    assert.doesNotMatch(label, /[А-Яа-яЁё]/, `Label must be English: ${label}`);
  }
  assert.deepEqual(Array.from(ja.BASS_PATTERN_MODES.map((b) => b.id)), ['drone', 'groove', 'octave']);
  assert.deepEqual(Array.from(ja.ACCOMP_PATTERNS.map((a) => a.id)), ['pad', 'pulse', 'arp']);
  for (const c of ja.JAM_CHORDS) {
    assert.match(c.bg, /var\(--(?:accent|accent-hi|text)-rgb\)/, `Chord ${c.id} bg should derive from app theme vars`);
    assert.match(c.border, /var\(--(?:accent|accent-hi|text)-rgb\)/, `Chord ${c.id} border should derive from app theme vars`);
  }
  const uniqueDegrees = [];
  for (const c of Array.from(ja.getTransposedChords('Am')).sort((a, b) => a.degreeNum - b.degreeNum)) {
    if (!uniqueDegrees.some((u) => u.degreeNum === c.degreeNum)) uniqueDegrees.push(c);
  }
  assert.deepEqual(uniqueDegrees.map((c) => c.degreeNum), [1, 2, 3, 4, 5, 6]);
  const extractAlpha = (str) => Number(str.match(/,\s*([0-9.]+)\)$/)?.[1]);
  for (let i = 1; i < uniqueDegrees.length; i++) {
    assert.ok(
      extractAlpha(uniqueDegrees[i].bg) > extractAlpha(uniqueDegrees[i - 1].bg),
      `Chord degree ${uniqueDegrees[i].degreeNum} bg alpha should exceed degree ${uniqueDegrees[i - 1].degreeNum}`
    );
    assert.ok(
      extractAlpha(uniqueDegrees[i].border) > extractAlpha(uniqueDegrees[i - 1].border),
      `Chord degree ${uniqueDegrees[i].degreeNum} border alpha should exceed degree ${uniqueDegrees[i - 1].degreeNum}`
    );
  }

  assert.deepEqual(
    Array.from(ja.CHORD_PRESETS.map((p) => p.id)),
    ['circle', 'square', 'diamond', 'oval']
  );
  assert.deepEqual(Array.from(ja.CHORD_PRESETS[0].chords), ['i', 'VI', 'III', 'VII']);
  assert.deepEqual(Array.from(ja.CHORD_PRESETS[1].chords), ['III', 'VII', 'i', 'VI']);
  assert.deepEqual(Array.from(ja.CHORD_PRESETS[2].chords), ['VI', 'V7', 'i', 'IV7']);
  assert.deepEqual(Array.from(ja.CHORD_PRESETS[3].chords), ['i', 'VII', 'III', 'i']);

  assert.deepEqual(
    Array.from(ja.JAM_COMPOSITIONS.map((c) => c.id)),
    ['standby', 'vinyl', 'sun', 'sunset', 'lofi', 'battery']
  );
  const validTimbreIds = new Set(ja.MELODY_TIMBRES.map((t) => t.id));
  for (const comp of ja.JAM_COMPOSITIONS) {
    assert.doesNotMatch(comp.label, /[А-Яа-яЁё]/, `Composition label must be English: ${comp.label}`);
    assert.equal(comp.chords.length, 4);
    assert.ok(comp.melodyTimbres.length >= 1 && comp.melodyTimbres.every((id) => validTimbreIds.has(id)));
    assert.equal(ja.findMatchingComposition(comp.chords, 4)?.id, comp.id);
    for (const cid of comp.chords) {
      assert.ok(ja.getChordById(comp.keyId, cid), `Missing chord ${cid} in ${comp.id}`);
    }
  }

  // Steps per bar
  assert.equal(ja.getStepsPerBar('straight'), 16);
  assert.equal(ja.getStepsPerBar('syncopated'), 16);
  assert.equal(ja.getStepsPerBar('triplet'), 12);
  assert.equal(ja.getStepsPerBar('reggae'), 16);

  // Tap-tempo calculation: averages, resets after >2s gap, clamps 55..160
  assert.equal(ja.computeTapTempoBpm([1000]), null);
  assert.equal(ja.computeTapTempoBpm([0, 500, 1000, 1500]), 120);
  assert.equal(ja.computeTapTempoBpm([0, 500, 4000, 4750]), 80); // ignores pre-gap taps
  assert.equal(ja.computeTapTempoBpm([0, 100, 200]), 160);
  assert.equal(ja.computeTapTempoBpm([0, 1800, 3600]), 55);

  // Minimal mock AudioContext verifying all 5 melody timbres, 3 drum presets × 3 patterns, and 3 accomp timbres
  let oscCount = 0;
  let bufSrcCount = 0;
  const oscFreqs = [];
  const makeParam = (onSet) => ({
    value: 0,
    setValueAtTime: (v) => { onSet?.(v); },
    linearRampToValueAtTime: (v) => { onSet?.(v); },
    exponentialRampToValueAtTime: (v) => { onSet?.(v); },
    cancelScheduledValues: () => {}
  });
  const makeNode = () => ({ connect: () => {}, disconnect: () => {} });
  const mockAc = {
    currentTime: 1,
    sampleRate: 44100,
    destination: makeNode(),
    createGain: () => ({ ...makeNode(), gain: makeParam() }),
    createOscillator: () => {
      oscCount++;
      const freqParam = makeParam((v) => oscFreqs.push(v));
      return { ...makeNode(), type: 'sine', frequency: freqParam, detune: makeParam(), start: () => {}, stop: () => {} };
    },
    createBiquadFilter: () => ({ ...makeNode(), type: 'lowpass', frequency: makeParam(), Q: makeParam() }),
    createBuffer: (ch, len) => ({
      numberOfChannels: ch,
      length: len,
      getChannelData: () => new Float32Array(len)
    }),
    createBufferSource: () => {
      bufSrcCount++;
      return { ...makeNode(), buffer: null, start: () => {}, stop: () => {} };
    }
  };

  const engine = ja.createJamAudioEngine(() => mockAc);
  for (const t of ja.MELODY_TIMBRES) {
    assert.doesNotThrow(() => engine.playMelodyNote(60, t.id));
  }
  assert.ok(oscCount >= 10);
  assert.ok(bufSrcCount >= 4);

  // Sustained wind/brass voices start cleanly and release idempotently
  for (const st of ['flute', 'trumpet', 'saxophone']) {
    const voice = engine.startSustainedNote(64, st);
    assert.ok(voice && typeof voice.release === 'function');
    assert.doesNotThrow(() => voice.release());
    assert.doesNotThrow(() => voice.release());
  }

  // Saxophone is pitched 1 octave down (~220 Hz for MIDI 69 / A4) in both one-shot and sustain modes
  oscFreqs.length = 0;
  engine.playMelodyNote(69, 'saxophone');
  assert.ok(oscFreqs.some((f) => Math.abs(f - 220) < 1), `Expected one-shot sax fundamental ~220 Hz, got ${oscFreqs}`);
  oscFreqs.length = 0;
  const saxVoice = engine.startSustainedNote(69, 'saxophone');
  assert.ok(oscFreqs.some((f) => Math.abs(f - 220) < 1), `Expected sustained sax fundamental ~220 Hz, got ${oscFreqs}`);
  saxVoice.release();

  assert.doesNotThrow(() => engine.playTapPulse());

  for (const d of ja.DRUM_PRESETS) {
    for (const p of ja.RHYTHM_PATTERNS) {
      const steps = ja.getStepsPerBar(p.id);
      for (let i = 0; i < steps; i++) {
        assert.doesNotThrow(() => engine.triggerDrumStep(d.id, p.id, i, 1));
      }
    }
  }

  const chord = ja.getChordById('Am', 'i');
  for (const a of ja.ACCOMP_TIMBRES) {
    assert.doesNotThrow(() => engine.playChordPreview(chord, a.id));
  }
  // Bass register is dropped 1 octave (~55 Hz A1 for Am baseBass 45)
  oscFreqs.length = 0;
  engine.playChordPreview(chord, 'bass');
  assert.ok(oscFreqs.some((f) => Math.abs(f - 55) < 0.5), `Expected bass fundamental ~55 Hz, got ${oscFreqs}`);
  engine.stopAll();

  // Half-bar (2 beats) vs full-bar (4 beats) sequencer cell progression
  const seenCellsHalf = [];
  engine.setConfig({ bpm: 120, drumPreset: 'shaker', rhythmPattern: 'straight', beatsPerCell: 2, loopBars: 4, grid: ['III', 'VII', 'i', 'VI'], onStep: (info) => { if (info.isCellStart) seenCellsHalf.push(info.cellIdx); } });
  mockAc.currentTime = 1;
  engine.syncRunning();
  for (let i = 0; i < 24; i++) {
    mockAc.currentTime += 0.05;
    advanceTime(50);
  }
  engine.stopAll();
  assert.deepEqual(seenCellsHalf.slice(0, 2), [0, 1], `Expected half-bar cells [0, 1] over ~2.4 beats, got ${seenCellsHalf}`);

  const seenCellsFull = [];
  engine.setConfig({ bpm: 120, drumPreset: 'shaker', rhythmPattern: 'straight', beatsPerCell: 4, loopBars: 4, grid: ['III', 'VII', 'i', 'VI'], onStep: (info) => { if (info.isCellStart) seenCellsFull.push(info.cellIdx); } });
  mockAc.currentTime = 1;
  engine.syncRunning();
  for (let i = 0; i < 24; i++) {
    mockAc.currentTime += 0.05;
    advanceTime(50);
  }
  engine.stopAll();
  assert.deepEqual(seenCellsFull, [0], `Expected full-bar to stay on cell [0] over ~2.4 beats, got ${seenCellsFull}`);

  // Bass patterns: drone, groove, octave (octave jumps +12 semitones over bass register)
  for (const bp of ['drone', 'groove', 'octave']) {
    for (const pat of ['straight', 'syncopated', 'triplet']) {
      oscFreqs.length = 0;
      engine.setConfig({ bpm: 120, drumPreset: 'off', accompEnabled: false, bassEnabled: true, bassPattern: bp, rhythmPattern: pat, beatsPerCell: 4, loopBars: 4, grid: ['i', 'VI', 'III', 'VII'], onStep: null });
      mockAc.currentTime = 1;
      engine.syncRunning();
      for (let i = 0; i < 30; i++) { mockAc.currentTime += 0.05; advanceTime(50); }
      engine.stopAll();
      if (bp === 'drone') {
        const distinctFreqs = new Set(oscFreqs.map((f) => Math.round(f)));
        assert.equal(distinctFreqs.size, 1, `Drone bass (${pat}) should sustain single root pitch per cell, got ${Array.from(distinctFreqs)}`);
      }
      if (bp === 'octave') {
        assert.ok(oscFreqs.some((f) => Math.abs(f - 55) < 0.5), `Octave bass (${pat}) should include root ~55 Hz`);
        assert.ok(oscFreqs.some((f) => Math.abs(f - 110) < 0.5), `Octave bass (${pat}) should include octave ~110 Hz`);
      }
    }
  }

  // Accompaniment patterns: pad, pulse, arp across hammond/choir and straight/triplet
  for (const ap of ['pad', 'pulse', 'arp']) {
    for (const timbre of ['hammond', 'choir']) {
      for (const pat of ['straight', 'triplet']) {
        oscCount = 0;
        engine.setConfig({ bpm: 120, drumPreset: 'off', bassEnabled: false, accompEnabled: true, accompTimbre: timbre, accompPattern: ap, rhythmPattern: pat, beatsPerCell: 4, loopBars: 4, grid: ['III', 'i', 'VI', 'VII'], onStep: null });
        mockAc.currentTime = 1;
        engine.syncRunning();
        for (let i = 0; i < 36; i++) { mockAc.currentTime += 0.05; advanceTime(50); }
        engine.stopAll();
        if (ap === 'arp') {
          assert.ok(oscCount >= 6, `Arp (${timbre}, ${pat}) should trigger multiple notes per cell, got ${oscCount} oscs`);
        } else {
          assert.ok(oscCount >= 4, `${ap} (${timbre}, ${pat}) should synthesize voices, got ${oscCount} oscs`);
        }
      }
    }
  }

  // Reggae groove: One Drop bass + crisp offbeat skank pulse across hammond/choir
  for (const bp of ['groove', 'octave']) {
    oscCount = 0;
    engine.setConfig({ bpm: 80, drumPreset: 'beat', accompEnabled: false, bassEnabled: true, bassPattern: bp, rhythmPattern: 'reggae', beatsPerCell: 4, loopBars: 4, grid: ['i', 'VI', 'III', 'VII'], onStep: null });
    mockAc.currentTime = 1;
    engine.syncRunning();
    for (let i = 0; i < 40; i++) { mockAc.currentTime += 0.05; advanceTime(50); }
    engine.stopAll();
    assert.ok(oscCount >= 2, `Reggae bass (${bp}) should synthesize notes`);
  }
  for (const timbre of ['hammond', 'choir']) {
    oscCount = 0;
    engine.setConfig({ bpm: 80, drumPreset: 'off', bassEnabled: false, accompEnabled: true, accompTimbre: timbre, accompPattern: 'pulse', rhythmPattern: 'reggae', beatsPerCell: 4, loopBars: 4, grid: ['III', 'i', 'VI', 'VII'], onStep: null });
    mockAc.currentTime = 1;
    engine.syncRunning();
    for (let i = 0; i < 40; i++) { mockAc.currentTime += 0.05; advanceTime(50); }
    engine.stopAll();
    assert.ok(oscCount >= 4, `Reggae skank (${timbre}) should synthesize offbeat chops`);
  }

  // Single shared ConvolverNode with compact 1.8s impulse and 3 reusable send buses
  const convolvers = [];
  let gainCreations = 0;
  const spaceAc = {
    ...mockAc,
    createGain: () => {
      gainCreations++;
      return { ...makeNode(), gain: makeParam() };
    },
    createConvolver: () => {
      const conv = { ...makeNode(), buffer: null };
      convolvers.push(conv);
      return conv;
    }
  };
  const spaceEngine = ja.createJamAudioEngine(() => spaceAc);
  spaceEngine.playMelodyNote(60, 'glucophone');
  assert.equal(convolvers.length, 1);
  assert.equal(convolvers[0].buffer.length, Math.floor(44100 * 2.4));
  const gainsAfterFirstNote = gainCreations;
  spaceEngine.playMelodyNote(64, 'glucophone');
  assert.equal(convolvers.length, 1, 'Convolver must be reused across notes');
  assert.equal(gainCreations - gainsAfterFirstNote, 4, 'Only envelope + 2 harmonics + attack click should allocate GainNodes (zero per-note reverb send nodes)');
  spaceEngine.stopAll();

  // Auto-Solo helpers: scale ordering, density curve, bounded step selection
  const scaleAm = ja.getScaleNotes('Am');
  assert.equal(scaleAm.length, 10);
  for (let i = 1; i < scaleAm.length; i++) assert.ok(scaleAm[i].midi >= scaleAm[i - 1].midi);
  assert.ok(ja.getAutoSoloDensity(0) >= 0.25 && ja.getAutoSoloDensity(0) <= 0.35);
  assert.ok(ja.getAutoSoloDensity(1) >= 0.70 && ja.getAutoSoloDensity(1) <= 0.85);
  for (const prev of [-5, 0, 4, 9, 25]) {
    for (const y of [0, 0.25, 0.5, 0.75, 1]) {
      const next = ja.pickNextAutoSoloNote(prev, y, scaleAm.length, () => 0.42);
      assert.ok(next >= 0 && next < scaleAm.length, `Out-of-bounds note index ${next}`);
    }
  }

  // Lookahead Auto-Solo scheduler fires onSoloNote with velocity in [0.55..0.95] and clamps on key change
  const soloEvents = [];
  let fakeNow = 0;
  const origRand = vm.runInContext('Math.random', window);
  vm.runInContext('Math.random = () => 0.1', window);
  try {
    const soloEngine = ja.createJamAudioEngine(() => ({ ...mockAc, currentTime: fakeNow }));
    soloEngine.setConfig({
      bpm: 120,
      keyId: 'Am',
      melodyTimbre: 'glucophone',
      autoSoloEnabled: true,
      autoSoloX: 0.9,
      autoSoloY: 0.8,
      drumPreset: 'off',
      bassEnabled: false,
      accompEnabled: false,
      onSoloNote: (info) => soloEvents.push(info)
    });
    soloEngine.syncRunning();
    assert.equal(soloEngine.isRunning(), true);
    advanceTime(300);
    assert.ok(soloEvents.length >= 1, 'Expected auto-solo lookahead to schedule notes');
    for (const ev of soloEvents) {
      assert.ok(ev.velocity >= 0.55 && ev.velocity <= 0.95, `Expected vel in [0.55, 0.95], got ${ev.velocity}`);
      assert.ok(ev.noteIdx >= 0 && ev.noteIdx < 10);
    }
    soloEngine.setConfig({ keyId: 'F#m' });
    soloEngine.stopAll();
    assert.equal(soloEngine.isRunning(), false);
  } finally {
    vm.runInContext('(fn) => { Math.random = fn; }', window)(origRand);
  }

  // Ended accompaniment oscillators unregister via onended so activeAccompNodes does not leak
  let stoppedAfterEnd = 0;
  const trackedOscs = [];
  const gcAc = {
    ...mockAc,
    createOscillator: () => {
      const osc = {
        ...makeNode(),
        type: 'sine',
        frequency: makeParam(),
        detune: makeParam(),
        onended: null,
        start: () => {},
        stop: (t) => { if (t === 0) stoppedAfterEnd++; }
      };
      trackedOscs.push(osc);
      return osc;
    }
  };
  const gcEngine = ja.createJamAudioEngine(() => gcAc);
  gcEngine.playChordPreview(chord, 'hammond');
  assert.ok(trackedOscs.length > 0 && trackedOscs.every((o) => typeof o.onended === 'function'), 'Expected onended cleanup on tracked accomp oscillators');
  for (const osc of trackedOscs) osc.onended();
  gcEngine.stopAll();
  assert.equal(stoppedAfterEnd, 0, 'Already-ended oscillators should not remain tracked or be stopped again');
});

test('[beta/index.html] wind Auto-Solo plays sustained legato phrases with occasional 2-voice polyphony and clean voice tracking', () => {
  const { window, advanceTime } = loadPlayerModule('beta/index.html');
  const ja = window.TapeBeta.jamAudio;

  // Harmony picker: valid distinct index across full & small scales
  assert.equal(ja.pickHarmonyNoteIdx(0, 1), -1);
  for (const len of [2, 3, 10]) {
    for (let i = 0; i < len; i++) {
      for (const r of [0, 0.3, 0.64, 0.66, 0.99]) {
        const h = ja.pickHarmonyNoteIdx(i, len, () => r);
        assert.ok(h >= 0 && h < len, `Expected harmony index in [0, ${len - 1}], got ${h}`);
        assert.notEqual(h, i, `Expected harmony index distinct from primary ${i}`);
      }
    }
  }

  // Phrase timing params: slower/longer on left, faster on right, always continuous with crossfade overlap
  const slow = ja.getWindPhraseParams(0, 0.7);
  const fast = ja.getWindPhraseParams(1, 0.7);
  assert.ok(slow.noteDur > fast.noteDur, 'Left side should produce longer sustained wind notes');
  assert.ok(slow.noteDur > slow.stepAdvanceSec, 'Slow wind notes must overlap into the next note');
  assert.ok(fast.noteDur > fast.stepAdvanceSec, 'Fast wind notes must overlap into the next note');
  assert.equal(slow.entryProb, 1);
  assert.equal(fast.entryProb, 1);
  assert.ok(fast.polyProb > slow.polyProb);
  assert.ok(ja.getWindPhraseParams(0, 5.0).noteDur <= 5.2);
  assert.ok(ja.getWindPhraseParams(1, 0.25).noteDur >= 0.24);

  const makeMockAc = () => {
    const oscs = [];
    const convolvers = [];
    const gains = [];
    let gainCreations = 0;
    let noiseCalls = 0;
    let now = 0;
    const mkParam = () => {
      const events = [];
      return {
        value: 0,
        events,
        setValueAtTime: (v, t) => events.push({ fn: 'set', v, t }),
        linearRampToValueAtTime: (v, t) => events.push({ fn: 'linear', v, t }),
        exponentialRampToValueAtTime: (v, t) => events.push({ fn: 'exp', v, t }),
        cancelScheduledValues: () => {}
      };
    };
    const mkNode = () => ({ connect: () => {}, disconnect: () => {} });
    const ac = {
      sampleRate: 44100,
      destination: {},
      get currentTime() { return now; },
      set currentTime(v) { now = v; },
      createGain: () => {
        gainCreations++;
        const g = { ...mkNode(), gain: mkParam() };
        gains.push(g);
        return g;
      },
      createOscillator: () => {
        const osc = {
          ...mkNode(),
          type: 'sine',
          frequency: mkParam(),
          detune: mkParam(),
          onended: null,
          starts: [],
          stops: [],
          start: (t) => osc.starts.push(t),
          stop: (t) => osc.stops.push(t)
        };
        oscs.push(osc);
        return osc;
      },
      createBiquadFilter: () => ({ ...mkNode(), type: 'lowpass', frequency: mkParam(), Q: mkParam() }),
      createBuffer: (_ch, len) => ({ length: len, getChannelData: () => new Float32Array(len) }),
      createBufferSource: () => {
        noiseCalls++;
        return { ...mkNode(), buffer: null, loop: false, start: () => {}, stop: () => {} };
      },
      createConvolver: () => {
        const conv = { ...mkNode(), buffer: null };
        convolvers.push(conv);
        return conv;
      },
      createDynamicsCompressor: () => ({ ...mkNode(), threshold: mkParam(), knee: mkParam(), ratio: mkParam() })
    };
    return { ac, oscs, convolvers, gains, getGainCreations: () => gainCreations, getNoiseCalls: () => noiseCalls };
  };

  // Legato envelope, single ConvolverNode, no per-note reverb send GainNodes, and stopAll/timbre-switch cleanup
  for (const timbre of ['flute', 'trumpet', 'saxophone']) {
    const mock = makeMockAc();
    const eng = ja.createJamAudioEngine(() => mock.ac);
    eng.setConfig({ melodyTimbre: timbre });
    eng.playMelodyNote(69, timbre, 0, 0.8, 1.5, { legato: true });
    assert.equal(mock.convolvers.length, 1);
    const gainsAfterFirst = mock.getGainCreations();
    const oscsAfterFirst = mock.oscs.length;
    const firstOsc = mock.oscs[0];
    assert.ok(firstOsc.stops[0] - firstOsc.starts[0] >= 1.4, `${timbre} legato should sustain >= 1.4s`);
    assert.ok(firstOsc.stops[0] - firstOsc.starts[0] <= 2.6, `${timbre} legato should stay bounded <= 2.6s`);
    assert.ok(mock.oscs.every((o) => typeof o.onended === 'function'), `${timbre} solo oscillators must track onended`);

    // Verify smooth swell-in attack (>= 0.14s) on the voice envelope gain node
    const envWithSwell = mock.gains.find((g) => g.gain.events.some((e) => e.fn === 'linear' && e.t >= 0.14));
    assert.ok(envWithSwell, `${timbre} legato must have smooth swell-in attack >= 0.14s`);

    // Second legato note reuses single ConvolverNode and adds zero reverb send GainNodes
    const perNoteGainsBefore = gainsAfterFirst;
    eng.playMelodyNote(72, timbre, 0.5, 0.7, 1.5, { legato: true });
    assert.equal(mock.convolvers.length, 1);
    const secondNoteGains = mock.getGainCreations() - perNoteGainsBefore;
    const expectedGains = timbre === 'flute' ? 3 : timbre === 'trumpet' ? 3 : 6;
    assert.equal(secondNoteGains, expectedGains, `${timbre} legato should allocate only voice gains (zero reverb send nodes)`);

    // Mark first note's oscillators as ended; timbre switch should only stop still-active second note's oscillators
    for (let i = 0; i < oscsAfterFirst; i++) mock.oscs[i].onended();
    eng.setConfig({ melodyTimbre: timbre === 'flute' ? 'xylophone' : 'flute' });
    const endedFirstStoppedZero = mock.oscs.slice(0, oscsAfterFirst).filter((o) => o.stops.includes(0)).length;
    const activeSecondStoppedZero = mock.oscs.slice(oscsAfterFirst).filter((o) => o.stops.includes(0)).length;
    assert.equal(endedFirstStoppedZero, 0);
    assert.ok(activeSecondStoppedZero > 0, `${timbre} switching timbre should stop active legato solo voices`);

    eng.playMelodyNote(74, timbre, 1.0, 0.8, 1.5, { legato: true });
    eng.stopAll();
    const lastOsc = mock.oscs[mock.oscs.length - 1];
    assert.ok(lastOsc.stops.length >= 2 && lastOsc.stops[lastOsc.stops.length - 1] <= 0.4, `${timbre} stopAll should fade out and stop active legato solo voices cleanly`);
  }

  // Lookahead Auto-Solo with flute schedules overlapping legato phrases + staggered 2-voice polyphony
  const seqMock = makeMockAc();
  const soloEvents = [];
  const origVmRand = vm.runInContext('Math.random', window);
  vm.runInContext('Math.random = () => 0.1', window); // Always triggers entry and polyphony inside VM realm
  try {
    const seqEng = ja.createJamAudioEngine(() => seqMock.ac);
    seqEng.setConfig({
      bpm: 120,
      keyId: 'Am',
      melodyTimbre: 'flute',
      autoSoloEnabled: true,
      autoSoloX: 0.8,
      autoSoloY: 0.6,
      drumPreset: 'off',
      bassEnabled: false,
      accompEnabled: false,
      onSoloNote: (info) => soloEvents.push(info)
    });
    seqEng.syncRunning();
    assert.equal(seqEng.isRunning(), true);
    seqMock.ac.currentTime = 0.0;
    advanceTime(350);
    // Primary flute voice = 3 oscs (osc1, osc2, lfo); with polyphony = 6 oscs (2 staggered voices)
    assert.equal(soloEvents.length, 1, 'Flute Auto-Solo should hold legato phrase instead of firing rapid staccato hits');
    assert.equal(seqMock.oscs.length, 6, 'Expected 2-voice polyphony (6 oscillators for 2 flute voices)');
    const t0 = seqMock.oscs[0].starts[0];
    const tHarm = seqMock.oscs[3].starts[0];
    assert.ok(tHarm > t0, 'Harmony voice should enter slightly staggered after primary voice');
    assert.notEqual(
      seqMock.oscs[0].frequency.events[0].v,
      seqMock.oscs[3].frequency.events[0].v,
      'Harmony voice pitch must differ from primary voice'
    );
    const scaleFreqs = ja.getScaleNotes('Am').map((n) => ja.midiToFreq(n.midi));
    const harmFreq = seqMock.oscs[3].frequency.events[0].v;
    assert.ok(scaleFreqs.some((f) => Math.abs(f - harmFreq) < 0.05), 'Harmony voice must stay inside current key scale');
    seqEng.stopAll();
    assert.equal(seqEng.isRunning(), false);

    // Multi-timbre Auto-Solo: glucophone + flute play together, and removing flute stops only flute voices
    const multiMock = makeMockAc();
    const multiEng = ja.createJamAudioEngine(() => multiMock.ac);
    multiEng.setConfig({
      bpm: 120,
      keyId: 'Am',
      melodyTimbres: ['glucophone', 'flute'],
      autoSoloEnabled: true,
      autoSoloX: 0.85,
      autoSoloY: 0.6,
      drumPreset: 'off',
      bassEnabled: false,
      accompEnabled: false
    });
    multiEng.syncRunning();
    multiMock.ac.currentTime = 0.0;
    advanceTime(300);
    const glucoOscs = multiMock.oscs.filter((o) => typeof o.onended !== 'function');
    const fluteOscs = multiMock.oscs.filter((o) => typeof o.onended === 'function');
    assert.ok(glucoOscs.length >= 3 && fluteOscs.length >= 3, 'Expected glucophone and flute parts to play simultaneously');
    multiEng.setConfig({ melodyTimbres: ['glucophone'] });
    assert.ok(fluteOscs.every((o) => o.stops.includes(0)), 'Removing flute should stop active flute oscillators');
    assert.equal(multiEng.isRunning(), true, 'Remaining glucophone keeps engine running');
    multiEng.stopAll();

    // Multi-wind counterpoint: flute + saxophone stagger saxophone entry after beat 0
    const windMock = makeMockAc();
    const windEng = ja.createJamAudioEngine(() => windMock.ac);
    windEng.setConfig({
      bpm: 120,
      keyId: 'Am',
      melodyTimbres: ['flute', 'saxophone'],
      autoSoloEnabled: true,
      autoSoloX: 0.8,
      autoSoloY: 0.55,
      drumPreset: 'off',
      bassEnabled: false,
      accompEnabled: false
    });
    windEng.syncRunning();
    for (const t of [0.0, 0.15, 0.30]) {
      windMock.ac.currentTime = t;
      advanceTime(50);
    }
    const starts = Array.from(new Set(windMock.oscs.map((o) => Number(o.starts[0].toFixed(3))))).sort((a, b) => a - b);
    assert.ok(starts.length >= 2 && starts[starts.length - 1] - starts[0] >= 0.2, 'Expected staggered flute + saxophone entries');
    windEng.stopAll();

    // Battery cover mode: Andalusian harmonic-minor chord-following Auto-Solo (with G# leading tone on V7)
    assert.equal(ja.isBatteryProgression(['i', 'VII', 'VI', 'V7'], 4), true);
    assert.equal(ja.isBatteryProgression(['i', 'VI', 'III', 'VII'], 4), false);
    assert.equal(ja.isBatteryProgression(['i', 'VII', 'VI', 'V7'], 2), false);
    for (const cid of ['i', 'VII', 'VI', 'V7']) {
      const scAm = ja.getBatteryCoverScale('Am', cid);
      const scCm = ja.getBatteryCoverScale('C#m', cid);
      const scFm = ja.getBatteryCoverScale('F#m', cid);
      assert.equal(scAm.length, 10);
      for (let i = 1; i < scAm.length; i++) assert.ok(scAm[i].midi >= scAm[i - 1].midi);
      assert.equal(scCm[0].midi, scAm[0].midi + 4);
      assert.equal(scFm[0].midi, scAm[0].midi - 3);
    }
    const v7Am = ja.getBatteryCoverScale('Am', 'V7').map((n) => n.midi);
    assert.ok(v7Am.includes(68), 'Expected harmonic-minor G# leading tone (MIDI 68) on Am V7 chord');

    // Descending Andalusian motif guide-tone line (A4 -> G4 -> F4 -> E4) and transposition
    const anchorsAm = ['i', 'VII', 'VI', 'V7'].map((cid) => ja.pickBatteryCoverNote('Am', cid, 0, 0.5, () => 0.1).midi);
    assert.deepEqual(anchorsAm, [69, 67, 65, 64]);
    assert.equal(ja.pickBatteryCoverNote('Am', 'V7', 1, 0.5, () => 0.1).midi, 68);
    assert.equal(ja.pickBatteryCoverNote('C#m', 'i', 0, 0.5, () => 0.1).midi, 73);
    assert.equal(ja.pickBatteryCoverNote('F#m', 'i', 0, 0.5, () => 0.1).midi, 66);
    // Sunset borrowed minor-iv (4m) hits Ab4 (68 in Am, transposed to F4 65 in F#m)
    assert.equal(ja.pickCompositionSoloNote('sunset', 'Am', 'ivm', 0, 0.5, () => 0.1).midi, 68);
    assert.equal(ja.pickCompositionSoloNote('sunset', 'F#m', 'ivm', 0, 0.5, () => 0.1).midi, 65);

    // Wind Auto-Solo in Battery mode locks onto each chord change without silence gaps
    const batWindEvents = [];
    const batWindMock = makeMockAc();
    const batWindEng = ja.createJamAudioEngine(() => batWindMock.ac);
    vm.runInContext('Math.random = () => 0.1', window);
    batWindEng.setConfig({
      bpm: 120,
      keyId: 'Am',
      melodyTimbres: ['flute'],
      autoSoloEnabled: true,
      autoSoloX: 0.2,
      autoSoloY: 0.5,
      drumPreset: 'off',
      bassEnabled: false,
      accompEnabled: true,
      beatsPerCell: 2,
      loopBars: 4,
      grid: ['i', 'VII', 'VI', 'V7'],
      onSoloNote: (info) => batWindEvents.push(info)
    });
    batWindEng.syncRunning();
    for (let i = 0; i < 45; i++) {
      batWindMock.ac.currentTime = i * 0.1;
      advanceTime(50);
    }
    batWindEng.stopAll();
    assert.ok(batWindEvents.length >= 4, 'Expected wind Auto-Solo to hit every chord downbeat in Battery mode');
    const windNotes = [];
    for (let i = 0; i < batWindMock.oscs.length; i += 3) {
      windNotes.push({ start: batWindMock.oscs[i].starts[0], stop: batWindMock.oscs[i].stops[0] });
    }
    assert.ok(windNotes.length >= 3, 'Expected >= 3 consecutive flute notes');
    for (let i = 1; i < windNotes.length; i++) {
      assert.ok(windNotes[i - 1].stop > windNotes[i].start, 'Expected zero silence gaps across Battery chord changes');
    }

    // Zero-CPU humanization: breathing dynamics, micro-timing bounds, velocity brightness, and micro-detune
    const dStart = ja.getHumanizeDynamics(0, 0, 8, 4, () => 0.5);
    const dMid = ja.getHumanizeDynamics(2, 0, 8, 4, () => 0.5);
    assert.ok(dStart.breath >= 0.90 && dStart.breath <= 1.06);
    assert.ok(dMid.breath > dStart.breath, '4-bar breathing wave should peak mid-phrase relative to bar 0');
    assert.ok(dStart.velMul >= 0.75 && dStart.velMul <= 1.18);
    assert.equal(ja.getHumanizeTimeOffset(0, 16, 'solo', () => 1), 0, 'Downbeats must stay anchored at 0ms');
    assert.ok(ja.getHumanizeTimeOffset(3, 16, 'solo', () => 1) <= 0.012);
    assert.ok(ja.getHumanizeTimeOffset(3, 16, 'solo-wind', () => 1) <= 0.005);

    const briMock = makeMockAc();
    const briEng = ja.createJamAudioEngine(() => briMock.ac);
    briEng.playMelodyNote(69, 'glucophone', 0, 0.25);
    const quietHarm = briMock.gains[briMock.gains.length - 2].gain.events[0].v;
    const detuneEvs = briMock.oscs[0].detune.events;
    assert.ok(detuneEvs.length === 1 && Math.abs(detuneEvs[0].v) <= 3.5, 'Micro-detune must stay within ±3.5 cents');
    assert.ok(Math.abs(briMock.oscs[0].frequency.events[0].v - ja.midiToFreq(69)) < 0.001, 'Oscillator frequency must stay exact');
    briEng.playMelodyNote(69, 'glucophone', 0.2, 0.95);
    const loudHarm = briMock.gains[briMock.gains.length - 2].gain.events[0].v;
    assert.ok(loudHarm > quietHarm, 'Louder notes should carry brighter harmonic overtones');
    briEng.stopAll();

    // Static stereo panner stage: 4 shared StereoPannerNodes reused across all notes/instruments
    const panners = [];
    const panAc = {
      ...makeMockAc().ac,
      createStereoPanner: () => {
        const p = {
          pan: { value: 0, setValueAtTime(v) { this.value = v; } },
          connections: [],
          connect(dest) { this.connections.push(dest); },
          disconnect() {}
        };
        panners.push(p);
        return p;
      }
    };
    const panGainTargets = [];
    const origPanCreateGain = panAc.createGain.bind(panAc);
    panAc.createGain = () => {
      const g = origPanCreateGain();
      g.connections = [];
      g.connect = (dest) => { g.connections.push(dest); panGainTargets.push({ g, dest }); };
      return g;
    };
    const panEng = ja.createJamAudioEngine(() => panAc);
    panEng.playMelodyNote(69, 'flute', 0, 0.8, 1.0, { legato: true });
    assert.equal(panners.length, 4, 'Expected exactly 4 pre-allocated static StereoPannerNodes');
    assert.deepEqual(panners.map((p) => p.pan.value), [-0.22, -0.14, 0.16, 0.22]);
    assert.ok(panGainTargets.some((x) => x.dest === panners[0]), 'Flute should route to left panner (-0.22)');
    panEng.playMelodyNote(69, 'trumpet', 0.1, 0.8, 1.0, { legato: true });
    panEng.playMelodyNote(69, 'xylophone', 0.2, 0.8);
    panEng.playMelodyNote(69, 'glucophone', 0.3, 0.8);
    assert.equal(panners.length, 4, 'Stereo panners must be reused with zero per-note allocations');
    assert.ok(panGainTargets.some((x) => x.dest === panners[3]), 'Trumpet/xylophone should route to right panner (+0.22)');

    // Lazy master Spatial Audio (Off -> Speakers -> Headphones) & master volume control
    const spPanners = [];
    const spGains = [];
    const spOscs = [];
    const spAc = {
      ...makeMockAc().ac,
      createStereoPanner: () => {
        const p = {
          pan: { value: 0, setValueAtTime(v) { this.value = v; } },
          connect() {},
          disconnect() {}
        };
        spPanners.push(p);
        return p;
      },
      createGain: () => {
        const g = {
          gain: {
            value: 0,
            events: [],
            setValueAtTime(v, t) { this.value = v; this.events.push({ fn: 'set', v, t }); },
            linearRampToValueAtTime(v, t) { this.value = v; this.events.push({ fn: 'linear', v, t }); },
            exponentialRampToValueAtTime(v, t) { this.value = v; this.events.push({ fn: 'exp', v, t }); },
            cancelScheduledValues() {}
          },
          connect() {},
          disconnect() {}
        };
        spGains.push(g);
        return g;
      },
      createOscillator: () => {
        const o = {
          type: 'sine',
          frequency: { value: 0, setValueAtTime(v) { this.value = v; } },
          detune: { value: 0, setValueAtTime(v) { this.value = v; } },
          connect() {},
          start() {},
          stop() {},
          setPeriodicWave() {}
        };
        spOscs.push(o);
        return o;
      }
    };
    const spEng = ja.createJamAudioEngine(() => spAc);
    spEng.playMelodyNote(69, 'glucophone', 0, 0.8);
    assert.equal(spPanners.length, 4, 'When Spatial is Off, no spatial LFO/panner nodes should be created');
    spEng.setMasterVolume(0.4);
    assert.ok(Math.abs(spGains[0].gain.value - 0.4) < 0.001, 'setMasterVolume should update master gain');
    spEng.setSpatialMode(1);
    assert.equal(spPanners.length, 6, 'Speakers + Headphones panners should attach lazily once');
    spEng.setSpatialMode(2);
    assert.equal(spPanners.length, 6, 'Switching Spatial modes must reuse attached bus');
    spEng.setSpatialMode(0);
    assert.equal(spPanners.length, 6);
    spEng.playMelodyNote(69, 'flute', 0, 0.8, 1.5, { legato: true });
    const dyingOsc = spOscs[spOscs.length - 1];
    const dyingStops = [];
    dyingOsc.stop = (t) => dyingStops.push(t);
    spEng.stopAll();
    const masterEvs = spGains[0].gain.events;
    assert.ok(masterEvs.some((e) => e.fn === 'exp' && e.v === 0.0001 && e.t >= 0.30 && e.t <= 0.35), 'stopAll should schedule slower 320ms exponential fade-out');
    assert.ok(dyingStops.some((t) => t > 0.31 && t <= 0.4), 'Active oscillators should stop right after fade-out');
    spEng.playMelodyNote(72, 'glucophone', 0.01, 0.8);
    assert.ok(dyingStops.includes(0), 'Resuming playback cancels dying fade-out voices immediately');
    assert.ok(masterEvs.some((e) => e.fn === 'linear' && Math.abs(e.v - 0.4) < 0.001), 'Resuming should ramp masterGain back to masterVolume');
    spEng.stopAll();
    panEng.stopAll();

    const batEvents = [];
    const batMock = makeMockAc();
    const batEng = ja.createJamAudioEngine(() => batMock.ac);
    vm.runInContext('Math.random = () => 0.1', window);
    batEng.setConfig({
      bpm: 120,
      keyId: 'Am',
      melodyTimbres: ['glucophone'],
      autoSoloEnabled: true,
      autoSoloX: 0.9,
      autoSoloY: 0.5,
      drumPreset: 'off',
      bassEnabled: false,
      accompEnabled: true,
      beatsPerCell: 2,
      loopBars: 4,
      grid: ['i', 'VII', 'VI', 'V7'],
      onSoloNote: (info) => batEvents.push(info)
    });
    batEng.syncRunning();
    for (let i = 0; i < 45; i++) {
      batMock.ac.currentTime = i * 0.1;
      advanceTime(50);
    }
    batEng.stopAll();
    const v7Set = new Set(v7Am);
    assert.ok(batEvents.length >= 4, 'Expected Auto-Solo events across the 4-bar Battery loop');
    assert.ok(
      batEvents.some((ev) => v7Set.has(ev.midi) && (ev.midi === 56 || ev.midi === 68 || ev.midi === 80)),
      'Expected Battery Auto-Solo to hit E7 harmonic-minor leading tone (G#) during the V7 bar'
    );

    // Turning accompaniment off reverts Auto-Solo back to standard Am pentatonic (no G#)
    const stdEvents = [];
    const stdMock = makeMockAc();
    const stdEng = ja.createJamAudioEngine(() => stdMock.ac);
    stdEng.setConfig({
      bpm: 120,
      keyId: 'Am',
      melodyTimbres: ['glucophone'],
      autoSoloEnabled: true,
      autoSoloX: 0.9,
      autoSoloY: 0.5,
      drumPreset: 'off',
      bassEnabled: false,
      accompEnabled: false,
      beatsPerCell: 2,
      loopBars: 4,
      grid: ['i', 'VII', 'VI', 'V7'],
      onSoloNote: (info) => stdEvents.push(info)
    });
    stdEng.syncRunning();
    for (let i = 0; i < 45; i++) {
      stdMock.ac.currentTime = i * 0.1;
      advanceTime(50);
    }
    stdEng.stopAll();
    const stdSet = new Set(ja.getScaleNotes('Am').map((n) => n.midi));
    assert.ok(stdEvents.length >= 4 && stdEvents.every((ev) => stdSet.has(ev.midi)), 'Expected standard pentatonic when accompaniment is off');

    // Gap-free continuous wind phrasing at both slow (60 BPM, x=0) and fast (160 BPM, x=1) speeds even when random=0.99
    vm.runInContext('Math.random = () => 0.99', window);
    for (const { bpm, x, stepCount, stepSec } of [
      { bpm: 60, x: 0, stepCount: 60, stepSec: 0.15 },
      { bpm: 160, x: 1, stepCount: 14, stepSec: 0.1 }
    ]) {
      const gapMock = makeMockAc();
      const gapEng = ja.createJamAudioEngine(() => gapMock.ac);
      gapEng.setConfig({
        bpm,
        keyId: 'Am',
        melodyTimbres: ['flute'],
        autoSoloEnabled: true,
        autoSoloX: x,
        autoSoloY: 0.5,
        drumPreset: 'off',
        bassEnabled: false,
        accompEnabled: false
      });
      gapEng.syncRunning();
      for (let i = 0; i < stepCount; i++) {
        gapMock.ac.currentTime = i * stepSec;
        advanceTime(50);
      }
      // Flute allocates 3 oscs per voice (osc1, osc2, lfo); pick primary osc of each consecutive note
      const notes = [];
      for (let i = 0; i < gapMock.oscs.length; i += 3) {
        notes.push({ start: gapMock.oscs[i].starts[0], stop: gapMock.oscs[i].stops[0] });
      }
      assert.ok(notes.length >= 3, `Expected >= 3 consecutive flute notes at bpm=${bpm}, x=${x}, got ${notes.length}`);
      for (let i = 1; i < notes.length; i++) {
        assert.ok(
          notes[i - 1].stop > notes[i].start,
          `Expected zero gap between notes at bpm=${bpm}, x=${x}: prev stop ${notes[i - 1].stop} <= next start ${notes[i].start}`
        );
      }
      gapEng.stopAll();
    }
  } finally {
    vm.runInContext('(fn) => { Math.random = fn; }', window)(origVmRand);
  }
});

test('[beta/index.html] Jam Mode lifecycle: X/Y Auto-Solo pad, event-driven canvas, no blur/rAF, rhythm/chords, hotkeys modal, and exit', () => {
  const { api, window, advanceTime } = loadPlayerModule('beta/index.html');
  window.Element = class Element {};
  window.HTMLElement = class HTMLElement extends window.Element {};

  // Static audit: zero requestAnimationFrame / shadowBlur / blur() in Jam files
  const jamSrc = readRepoFile('beta/js/jam.js');
  const jamAudioSrc = readRepoFile('beta/js/jam-audio.js');
  const jamCssSrc = readRepoFile('beta/css/jam.css');
  assert.doesNotMatch(jamSrc, /requestAnimationFrame|shadowBlur/);
  assert.doesNotMatch(jamAudioSrc, /requestAnimationFrame/);
  assert.doesNotMatch(jamCssSrc, /backdrop-filter:\s*blur|filter:\s*drop-shadow/);

  const overlayListeners = new Map();
  const canvasListeners = new Map();
  const winListeners = new Map();
  const keyListeners = [];
  const origAddWin = window.addEventListener.bind(window);
  window.addEventListener = (t, fn, opts) => {
    if (t === 'keydown') keyListeners.push(fn);
    if (!winListeners.has(t)) winListeners.set(t, []);
    winListeners.get(t).push(fn);
    return origAddWin(t, fn, opts);
  };
  const makeCls = () => {
    const set = new Set();
    return {
      add: (...cs) => cs.forEach((c) => set.add(c)),
      remove: (...cs) => cs.forEach((c) => set.delete(c)),
      toggle: (c, f) => (f === undefined ? (set.has(c) ? set.delete(c) : set.add(c)) : (f ? set.add(c) : set.delete(c))),
      contains: (c) => set.has(c)
    };
  };
  let canvasDraws = 0;
  const fakeCtx2d = {
    clearRect: () => { canvasDraws++; },
    fillRect: () => {},
    strokeRect: () => {},
    beginPath: () => {},
    moveTo: () => {},
    lineTo: () => {},
    arc: () => {},
    stroke: () => {},
    fill: () => {},
    fillText: () => {}
  };
  const xyCanvasStub = Object.assign(new window.Element(), {
    width: 320,
    height: 320,
    getContext: () => fakeCtx2d,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 320, height: 320 }),
    setPointerCapture: () => {},
    hasPointerCapture: () => false,
    releasePointerCapture: () => {},
    addEventListener: (t, fn) => {
      if (!canvasListeners.has(t)) canvasListeners.set(t, []);
      canvasListeners.get(t).push(fn);
    }
  });
  const modalStub = Object.assign(new window.Element(), { classList: makeCls(), setAttribute: () => {} });
  const hkBtnStub = Object.assign(new window.Element(), { classList: makeCls(), setAttribute: () => {} });
  api.el.jamOverlay.addEventListener = (t, fn) => {
    if (!overlayListeners.has(t)) overlayListeners.set(t, []);
    overlayListeners.get(t).push(fn);
  };
  api.el.jamOverlay.querySelector = (sel) => {
    if (sel === '#jamXyCanvas') return xyCanvasStub;
    if (sel === '#jamHotkeysModal') return modalStub;
    if (sel === '#jamHotkeysBtn') return hkBtnStub;
    return null;
  };
  api.el.jamOverlay.querySelectorAll = () => [];

  let breathOn = false;
  let mainPaused = false;
  let mainPlayCalls = 0;
  api.el.audio.src = 'blob:song';
  api.el.audio.paused = false;
  api.el.audio.pause = () => { mainPaused = true; api.el.audio.paused = true; };
  api.el.audio.play = () => { mainPaused = false; api.el.audio.paused = false; mainPlayCalls++; return Promise.resolve(); };

  const ambientCalls = [];
  const ctx = {
    el: api.el,
    state: api.getState(),
    ui: { showToast: () => {}, hideTooltip: () => {} },
    sound: {
      getSharedAudioCtx: () => null,
      toggleAllAmbient: (opts) => { ambientCalls.push(['all', opts?.fadeMs]); },
      setBgNoise: (on) => { ambientCalls.push(['noise', on]); ctx.state.bgNoiseOn = Boolean(on); },
      setAmbient: (kind, on) => { ambientCalls.push([kind, on]); if (ctx.state.ambient?.[kind]) ctx.state.ambient[kind].on = Boolean(on); }
    },
    clock: {
      getState: () => ({ analogClockOn: true, calendarOn: false, breathOn }),
      setClockBreath: (v) => { breathOn = Boolean(v); }
    }
  };
  ctx.jam = window.TapeBeta.jam.createJamController(ctx);
  ctx.jam.init();

  window.TapeBeta.hotkeys.bindHotkeys({
    el: api.el,
    getState: () => ({ curVolume: 1, shuffleOn: false, loopOn: false, bgNoiseOn: false, uiHidden: false, minimalView: false, clock: ctx.clock.getState() }),
    actions: {
      closeObsidianModal: () => {},
      closeQrPopup: () => {},
      closePastePrompt: () => {},
      setSheets: () => {},
      closeJamMode: () => ctx.jam.close(),
      isJamHotkeysOpen: () => ctx.jam.isHotkeysOpen(),
      toggleJamHotkeys: () => ctx.jam.toggleHotkeys(),
      closeJamHotkeys: () => ctx.jam.closeHotkeys(),
      toggleJamMode: () => ctx.jam.toggle(),
      toggleJamGroove: () => ctx.jam.toggleGroove(),
      nudgeJamXy: (dx, dy) => ctx.jam.nudgeXy(dx, dy),
      cycleJamKey: () => ctx.jam.cycleKey(),
      cycleJamMelodyTimbre: () => ctx.jam.cycleMelodyTimbre(),
      toggleJamMelodyTimbres: () => ctx.jam.toggleMelodyTimbres(),
      cycleJamDrumPreset: () => ctx.jam.cycleDrumPreset(),
      disableJamDrums: () => ctx.jam.disableDrums(),
      toggleJamDrums: () => ctx.jam.toggleDrums(),
      cycleJamRhythmPattern: () => ctx.jam.cycleRhythmPattern(),
      cycleJamAccompTimbre: () => ctx.jam.cycleAccompTimbre(),
      disableJamAccomp: () => ctx.jam.disableAccomp(),
      toggleJamAccomp: () => ctx.jam.toggleAccomp(),
      toggleJamBass: () => ctx.jam.toggleBass(true),
      cycleJamSpatial: () => ctx.jam.cycleSpatialMode(),
      adjustJamVolume: (d) => ctx.jam.adjustMasterVolume(d),
      toggleJamNotes: () => ctx.jam.toggleNotesHidden(),
      tapJamCenter: () => ctx.jam.tapCenter(),
      pressJamSpace: () => ctx.jam.pressSpaceTempo(),
      releaseJamSpace: () => ctx.jam.releaseSpaceTempo()
    }
  });

  // 1. Open Jam via Shift+J: X/Y canvas replaces circular glucophone petals
  api.el.launcher.classList.remove('hidden');
  keyListeners[0]({ key: 'J', code: 'KeyJ', shiftKey: true, ctrlKey: false, metaKey: false, altKey: false, preventDefault: () => {} });
  assert.equal(ctx.jam.isOpen(), true);
  assert.equal(mainPaused, true);
  assert.match(api.el.jamOverlay.innerHTML, /id="jamXyCanvas"/);
  assert.match(api.el.jamOverlay.innerHTML, /id="jamExitBtn"/);
  assert.match(api.el.jamOverlay.innerHTML, /id="jamAmbientBtn"/);
  assert.match(api.el.jamOverlay.innerHTML, /id="jamAmbientPanel"/);
  assert.match(api.el.jamOverlay.innerHTML, /id="jamVolSlider"/);
  assert.match(api.el.jamOverlay.innerHTML, /id="jamSpatialBtn"/);
  ctx.jam.toggleAmbientLayer('fire');
  ctx.jam.toggleAmbientLayer('noise');
  ctx.jam.toggleAmbientAll();
  assert.deepEqual(ambientCalls, [['fire', true], ['noise', true], ['all', 600]]);
  ctx.state.bgNoiseOn = false;
  if (ctx.state.ambient?.fire) ctx.state.ambient.fire.on = false;
  assert.match(api.el.jamOverlay.innerHTML, /id="jamHotkeysBtn"/);
  assert.match(api.el.jamOverlay.innerHTML, /id="jamHotkeysModal"/);
  assert.doesNotMatch(api.el.jamOverlay.innerHTML, /class="jam-petal/);
  assert.match(api.el.jamOverlay.innerHTML, /class="jam-pill jam-key-pill"[^>]*aria-label="A \(F#m\)"[^>]*><\/button>/);
  assert.match(api.el.jamOverlay.innerHTML, /class="jam-pill jam-key-pill"[^>]*aria-label="C \(Am\)"[^>]*><\/button>/);
  assert.match(api.el.jamOverlay.innerHTML, /class="jam-pill jam-key-pill"[^>]*aria-label="E \(C#m\)"[^>]*><\/button>/);
  assert.match(api.el.jamOverlay.innerHTML, /id="jamScenesBtn"/);
  for (const cid of ['battery', 'standby', 'vinyl', 'sun', 'sunset', 'lofi']) {
    assert.match(api.el.jamOverlay.innerHTML, new RegExp(`data-jam-comp="${cid}"`));
  }
  assert.equal(ctx.jam.getState().autoSoloActive, false);

  // Applying a composition scene sets chords, tempo, key, backing, curated solo timbres, and X/Y pad
  ctx.jam.applyComposition('sunset');
  let cs = ctx.jam.getState();
  assert.equal(cs.keyId, 'F#m');
  assert.equal(cs.bpm, 78);
  assert.equal(cs.accompTimbre, 'choir');
  assert.deepEqual(Array.from(cs.grid), ['III', 'VI', 'ivm', 'III']);
  assert.deepEqual(Array.from(cs.melodyTimbres), ['flute', 'saxophone']);
  assert.equal(cs.autoSoloActive, true);
  ctx.jam.applyComposition('vinyl');
  cs = ctx.jam.getState();
  assert.equal(cs.keyId, 'Am');
  assert.equal(cs.bpm, 92);
  assert.equal(cs.accompPattern, 'arp');
  assert.equal(cs.bassPattern, 'octave');
  assert.deepEqual(Array.from(cs.grid), ['III', 'i', 'ii', 'VII']);
  assert.deepEqual(Array.from(cs.melodyTimbres), ['xylophone', 'trumpet']);
  ctx.jam.setDrumPreset('off');
  ctx.jam.setBassEnabled(false);
  ctx.jam.setAccompEnabled(false);
  ctx.jam.setMelodyTimbre('glucophone');
  ctx.jam.stopAutoSolo();

  // Master volume syncs bidirectionally with player volume & 3-mode Spatial Audio cycling (Shift+S & Alt+ArrowUp/Down)
  ctx.jam.setMasterVolume(0.5);
  assert.equal(ctx.jam.getState().masterVolume, 0.5);
  assert.equal(ctx.state.curVolume, 0.5, 'Jam volume should sync to player state.curVolume');
  keyListeners[0]({ key: 'ArrowUp', code: 'ArrowUp', shiftKey: false, ctrlKey: false, metaKey: false, altKey: true, preventDefault: () => {} });
  assert.ok(Math.abs(ctx.jam.getState().masterVolume - 0.55) < 0.001);
  assert.ok(Math.abs(ctx.state.curVolume - 0.55) < 0.001);
  ctx.jam.syncVolumeFromPlayer(0.72);
  assert.equal(ctx.jam.getState().masterVolume, 0.72);
  assert.equal(ctx.jam.getState().spatialMode, 0);
  keyListeners[0]({ key: 'S', code: 'KeyS', shiftKey: true, ctrlKey: false, metaKey: false, altKey: false, preventDefault: () => {} });
  assert.equal(ctx.jam.getState().spatialMode, 1);
  keyListeners[0]({ key: 'S', code: 'KeyS', shiftKey: true, ctrlKey: false, metaKey: false, altKey: false, preventDefault: () => {} });
  assert.equal(ctx.jam.getState().spatialMode, 2);
  keyListeners[0]({ key: 'S', code: 'KeyS', shiftKey: true, ctrlKey: false, metaKey: false, altKey: false, preventDefault: () => {} });
  assert.equal(ctx.jam.getState().spatialMode, 0);

  // Instrument multi-select and toggle-off solo without stopping backing
  ctx.jam.setDrumPreset('shaker');
  ctx.jam.setXy(0.5, 0.5, { activate: true, preview: false });
  assert.deepEqual(Array.from(ctx.jam.getState().melodyTimbres), ['glucophone']);
  assert.equal(ctx.jam.getState().autoSoloActive, true);
  ctx.jam.toggleMelodyTimbre('flute');
  assert.deepEqual(Array.from(ctx.jam.getState().melodyTimbres), ['glucophone', 'flute']);
  assert.equal(ctx.jam.getState().autoSoloActive, true);
  ctx.jam.toggleMelodyTimbre('glucophone');
  assert.deepEqual(Array.from(ctx.jam.getState().melodyTimbres), ['flute']);
  assert.equal(ctx.jam.getState().autoSoloActive, true);
  ctx.jam.toggleMelodyTimbre('flute');
  assert.deepEqual(Array.from(ctx.jam.getState().melodyTimbres), []);
  assert.equal(ctx.jam.getState().autoSoloActive, false, 'Deselecting last instrument mutes solo');
  assert.equal(ctx.jam.getState().drumPreset, 'shaker', 'Drums stay active when solo is muted');
  ctx.jam.toggleMelodyTimbre('trumpet');
  assert.deepEqual(Array.from(ctx.jam.getState().melodyTimbres), ['trumpet']);
  assert.equal(ctx.jam.getState().autoSoloActive, true, 'Selecting an instrument restores solo');

  // Shift+I mutes all active instruments and restores the exact previously active set
  ctx.jam.setMelodyTimbres(['glucophone', 'flute']);
  assert.deepEqual(Array.from(ctx.jam.getState().melodyTimbres), ['glucophone', 'flute']);
  keyListeners[0]({ key: 'I', code: 'KeyI', shiftKey: true, ctrlKey: false, metaKey: false, altKey: false, preventDefault: () => {} });
  assert.deepEqual(Array.from(ctx.jam.getState().melodyTimbres), []);
  assert.equal(ctx.jam.getState().autoSoloActive, false, 'Shift+I should mute all solo instruments');
  assert.equal(ctx.jam.getState().drumPreset, 'shaker', 'Shift+I should keep drums active');
  keyListeners[0]({ key: 'I', code: 'KeyI', shiftKey: true, ctrlKey: false, metaKey: false, altKey: false, preventDefault: () => {} });
  assert.deepEqual(Array.from(ctx.jam.getState().melodyTimbres), ['glucophone', 'flute']);
  assert.equal(ctx.jam.getState().autoSoloActive, true, 'Second Shift+I should restore previously active instruments');

  ctx.jam.setMelodyTimbre('glucophone');
  ctx.jam.setDrumPreset('off');
  ctx.jam.stopAutoSolo();

  // 2. X/Y touchbar sets density (X) & pitch center (Y), keeps auto-solo active after release, and redraws on demand
  const drawsBefore = canvasDraws;
  canvasListeners.get('pointerdown')[0]({ pointerType: 'touch', button: 0, pointerId: 1, clientX: 256, clientY: 64, preventDefault: () => {} });
  assert.equal(ctx.jam.getState().autoSoloActive, true);
  assert.equal(ctx.jam.getState().drumPreset, 'shaker', 'First pad click enables shaker drums');
  assert.ok(Math.abs(ctx.jam.getState().xyX - 0.8) < 0.01);
  assert.ok(Math.abs(ctx.jam.getState().xyY - 0.8) < 0.01);
  assert.ok(canvasDraws > drawsBefore);
  for (const fn of winListeners.get('pointermove') || []) fn({ pointerId: 1, clientX: 64, clientY: 256 });
  assert.ok(Math.abs(ctx.jam.getState().xyX - 0.2) < 0.01);
  assert.ok(Math.abs(ctx.jam.getState().xyY - 0.2) < 0.01);
  for (const fn of winListeners.get('pointerup') || []) fn({ pointerId: 1, clientX: 64, clientY: 256 });
  assert.equal(ctx.jam.getState().autoSoloActive, true, 'Auto-solo keeps playing after releasing finger');

  // Subsequent pad clicks do not re-enable drums after manual off
  ctx.jam.setDrumPreset('off');
  canvasListeners.get('pointerdown')[0]({ pointerType: 'touch', button: 0, pointerId: 2, clientX: 64, clientY: 256, preventDefault: () => {} });
  for (const fn of winListeners.get('pointerup') || []) fn({ pointerId: 2, clientX: 64, clientY: 256 });
  assert.equal(ctx.jam.getState().drumPreset, 'off', 'Subsequent pad clicks keep drums off');

  // Same-spot tap tempo directly on the X/Y pad (3+ rhythmic taps within 26px)
  advanceTime(2500);
  const initialBpm = ctx.jam.getState().bpm;
  canvasListeners.get('pointerdown')[0]({ pointerType: 'touch', button: 0, pointerId: 10, clientX: 64, clientY: 256, preventDefault: () => {} });
  for (const fn of winListeners.get('pointerup') || []) fn({ pointerId: 10, clientX: 64, clientY: 256 });
  advanceTime(500);
  canvasListeners.get('pointerdown')[0]({ pointerType: 'touch', button: 0, pointerId: 11, clientX: 68, clientY: 252, preventDefault: () => {} });
  for (const fn of winListeners.get('pointerup') || []) fn({ pointerId: 11, clientX: 68, clientY: 252 });
  assert.equal(ctx.jam.getState().bpm, initialBpm, 'Two taps on same spot must not change BPM yet');
  advanceTime(500);
  canvasListeners.get('pointerdown')[0]({ pointerType: 'touch', button: 0, pointerId: 12, clientX: 64, clientY: 256, preventDefault: () => {} });
  for (const fn of winListeners.get('pointerup') || []) fn({ pointerId: 12, clientX: 64, clientY: 256 });
  assert.equal(ctx.jam.getState().bpm, 120, 'Third tap on same spot sets BPM to 120');
  advanceTime(500);
  canvasListeners.get('pointerdown')[0]({ pointerType: 'touch', button: 0, pointerId: 13, clientX: 64, clientY: 256, preventDefault: () => {} });
  for (const fn of winListeners.get('pointerup') || []) fn({ pointerId: 13, clientX: 64, clientY: 256 });
  assert.equal(ctx.jam.getState().bpm, 120, 'Fourth tap on same spot keeps BPM at 120');

  // Distant taps across the pad must not alter BPM
  advanceTime(2500);
  for (const [id, tx, ty] of [[14, 64, 256], [15, 220, 120], [16, 64, 256]]) {
    canvasListeners.get('pointerdown')[0]({ pointerType: 'touch', button: 0, pointerId: id, clientX: tx, clientY: ty, preventDefault: () => {} });
    for (const fn of winListeners.get('pointerup') || []) fn({ pointerId: id, clientX: tx, clientY: ty });
    advanceTime(400);
  }
  assert.equal(ctx.jam.getState().bpm, 120, 'Moving around the pad must not trigger tap tempo');

  // Dragging past threshold cancels pad tap tempo sequence
  advanceTime(2500);
  for (let i = 0; i < 3; i++) {
    const id = 20 + i;
    canvasListeners.get('pointerdown')[0]({ pointerType: 'touch', button: 0, pointerId: id, clientX: 64, clientY: 256, preventDefault: () => {} });
    for (const fn of winListeners.get('pointermove') || []) fn({ pointerId: id, clientX: 90, clientY: 256 });
    for (const fn of winListeners.get('pointerup') || []) fn({ pointerId: id, clientX: 90, clientY: 256 });
    advanceTime(300);
  }
  assert.equal(ctx.jam.getState().bpm, 120, 'Dragging on pad must not trigger tap tempo');
  ctx.jam.setXy(0.2, 0.2, { activate: true, preview: false });

  // Arrow keys nudge X/Y coordinates
  keyListeners[0]({ key: 'ArrowRight', code: 'ArrowRight', shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, preventDefault: () => {} });
  keyListeners[0]({ key: 'ArrowUp', code: 'ArrowUp', shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, preventDefault: () => {} });
  assert.ok(Math.abs(ctx.jam.getState().xyX - 0.3) < 0.01);
  assert.ok(Math.abs(ctx.jam.getState().xyY - 0.3) < 0.01);

  // Stopping groove stops auto-solo too; resuming restores it
  ctx.jam.toggleGroove();
  assert.equal(ctx.jam.getState().autoSoloActive, false);
  ctx.jam.toggleGroove();
  assert.equal(ctx.jam.getState().autoSoloActive, true);

  // 3. Hotkeys modal (.) opens and first Escape closes modal before second Escape exits Jam
  keyListeners[0]({ key: '.', code: 'Period', shiftKey: false, metaKey: false, ctrlKey: false, altKey: false, preventDefault: () => {} });
  assert.equal(ctx.jam.isHotkeysOpen(), true);
  keyListeners[0]({ key: 'Escape', code: 'Escape', shiftKey: false, metaKey: false, ctrlKey: false, altKey: false, preventDefault: () => {} });
  assert.equal(ctx.jam.isHotkeysOpen(), false);
  assert.equal(ctx.jam.isOpen(), true);

  // 4. Rhythm, bass, accomp presets, and Clean Mode work cleanly without 10-tap gating
  ctx.jam.setDrumPreset('beat');
  ctx.jam.setRhythmPattern('reggae');
  ctx.jam.setBassPattern('octave');
  ctx.jam.applyChordPreset('square');
  assert.deepEqual(Array.from(ctx.jam.getState().grid), ['III', 'VII', 'i', 'VI']);
  ctx.jam.toggleNotesHidden(false);
  assert.equal(ctx.jam.getState().notesHidden, false);
  ctx.jam.setKey('C#m');
  assert.equal(ctx.jam.getState().keyId, 'C#m');

  // 5. Exiting Jam stops auto-solo and resumes main audio
  keyListeners[0]({ key: 'Escape', code: 'Escape', shiftKey: false, metaKey: false, ctrlKey: false, altKey: false, preventDefault: () => {} });
  assert.equal(ctx.jam.isOpen(), false);
  assert.equal(ctx.jam.getState().autoSoloActive, false);
  assert.equal(mainPlayCalls, 1);

  // 6. Meditation return via #jamExitBtn
  breathOn = true;
  ctx.jam.open({ fromMeditation: true });
  assert.equal(breathOn, false);
  const exitBtnStub = Object.assign(new window.Element(), { id: 'jamExitBtn', closest: (sel) => (sel.includes('#jamExitBtn') ? exitBtnStub : null) });
  overlayListeners.get('click')[0]({ target: exitBtnStub });
  assert.equal(ctx.jam.isOpen(), false);
  assert.equal(breathOn, true);
  void advanceTime;
});

test('[beta/index.html] Jam Mode fades main music out smoothly on enter and fades back in on exit (including Meditation return)', async () => {
  const { api, window, advanceTime } = loadPlayerModule('beta/index.html');
  const ramps = [];
  let cancelDuckCalls = 0;
  let markLocalPauseCalls = 0;
  let breathOn = true;
  let pauseCalls = 0;
  let playCalls = 0;

  api.el.audio.src = 'blob:mix';
  api.el.audio.paused = false;
  api.el.audio.volume = 0.2;
  api.el.audio.pause = () => { pauseCalls++; api.el.audio.paused = true; };
  api.el.audio.play = () => { playCalls++; api.el.audio.paused = false; return Promise.resolve(); };

  const ctx = {
    el: api.el,
    state: { curVolume: 0.8, radioOn: false },
    ui: { showToast: () => {}, hideTooltip: () => {} },
    sound: {
      getSharedAudioCtx: () => null,
      rampAudioVolume: (from, to, ms) => { ramps.push([from, to, ms]); api.el.audio.volume = to; },
      cancelAudioDuck: () => { cancelDuckCalls++; },
      markLocalMainPause: () => { markLocalPauseCalls++; }
    },
    player: {
      getTargetAudioVolume: () => (breathOn ? 0.2 : 0.8)
    },
    clock: {
      getState: () => ({ analogClockOn: true, calendarOn: false, breathOn }),
      setClockBreath: (v) => { breathOn = Boolean(v); }
    }
  };
  const jam = window.TapeBeta.jam.createJamController(ctx);
  jam.init();

  // 1. Open from Meditation while music is playing: ramps down over 450ms, does NOT pause immediately
  jam.open({ fromMeditation: true });
  assert.equal(breathOn, false);
  assert.equal(pauseCalls, 0);
  assert.deepEqual(ramps[ramps.length - 1], [0.2, 0, 450]);
  advanceTime(470);
  assert.equal(pauseCalls, 1);
  assert.equal(markLocalPauseCalls, 1);
  assert.equal(api.el.audio.paused, true);

  // 2. Close restores Meditation AND fades music back in smoothly to Meditation target (0.2)
  const cancelsBeforeClose = cancelDuckCalls;
  jam.close();
  await new Promise(setImmediate);
  assert.equal(breathOn, true);
  assert.equal(playCalls, 1);
  assert.ok(cancelDuckCalls > cancelsBeforeClose);
  assert.deepEqual(ramps[ramps.length - 1], [0, 0.2, 650]);

  // 3. Closing mid-fade-out cancels pending pause and ramps smoothly back up
  pauseCalls = 0;
  ramps.length = 0;
  api.el.audio.paused = false;
  api.el.audio.volume = 0.2;
  jam.open({ fromMeditation: true });
  assert.deepEqual(ramps[0], [0.2, 0, 450]);
  advanceTime(200);
  assert.equal(pauseCalls, 0);
  jam.close();
  advanceTime(500);
  assert.equal(pauseCalls, 0, 'Pending fade-out pause must be canceled when closing mid-fade');
  assert.equal(ramps[1][1], 0.2);
  assert.equal(ramps[1][2], 650);

  // 4. When music was already paused before entering Jam Mode, closing never starts playback
  playCalls = 0;
  api.el.audio.paused = true;
  jam.open({ fromMeditation: false });
  jam.close();
  await new Promise(setImmediate);
  assert.equal(playCalls, 0);
});

test('[beta/index.html] clock timer voice reminder: prompt toast, 60-char word clamp, 10s timeout, edit while running, and TTS after chime', () => {
  const { api, window, advanceTime } = loadPlayerModule('beta/index.html');
  window.Element = class Element {};

  const makeEl = (tag) => {
    const listeners = new Map();
    const classes = new Set();
    const attrs = new Map();
    const node = {
      tagName: String(tag).toUpperCase(),
      className: '',
      textContent: '',
      value: '',
      type: '',
      maxLength: 0,
      placeholder: '',
      autocomplete: '',
      children: [],
      focused: false,
      selected: false,
      classList: {
        add: (...cs) => cs.forEach((c) => classes.add(c)),
        remove: (...cs) => cs.forEach((c) => classes.delete(c)),
        toggle: (c, f) => (f === undefined ? (classes.has(c) ? classes.delete(c) : classes.add(c)) : (f ? classes.add(c) : classes.delete(c))),
        contains: (c) => classes.has(c)
      },
      style: { setProperty: () => {}, transform: '' },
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
      append: (...cs) => { node.children.push(...cs); },
      replaceChildren: (...cs) => { node.children = cs; },
      focus: () => { node.focused = true; },
      select: () => { node.selected = true; },
      closest: () => null,
      setPointerCapture: () => {},
      hasPointerCapture: () => false,
      releasePointerCapture: () => {}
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
  const toastEl = makeEl('div');
  const { showToast, showSliderToast, showTimerNoteToast } = window.TapeBeta.ui.createToast(toastEl);

  const spoken = [];
  let cancelCalls = 0;
  const notifications = [];
  window.SpeechSynthesisUtterance = function SpeechSynthesisUtterance(text) {
    this.text = text;
    this.lang = '';
    this.rate = 1;
    this.volume = 1;
    this.onend = null;
    this.onerror = null;
  };
  window.speechSynthesis = {
    speak: (u) => { spoken.push(u); },
    cancel: () => { cancelCalls++; }
  };
  window.Notification = function Notification(title, opts) {
    notifications.push({ title, opts });
    this.close = () => {};
  };
  window.Notification.permission = 'granted';

  const clockEl = makeEl('button');
  const crownEl = makeEl('g');
  const timerDotEl = makeEl('g');
  const calArcEl = makeEl('g');
  const toasts = [];
  const clockCtrl = window.TapeBeta.clock.createClockController({
    el: {
      ...api.el,
      analogClock: clockEl,
      clockCrown: crownEl,
      clockTimerDot: timerDotEl,
      clockCalArc: calArcEl,
      clockHandHOffset: makeEl('g'),
      clockHandMOffset: makeEl('g'),
      clockFace: makeEl('g')
    },
    state: { curVolume: 0.5, bgNoiseOn: false, bgNoiseVol: 0, fadingToPause: false, uiHidden: false, ambient: { purr: { on: false } } },
    ui: {
      showToast: (m) => { toasts.push(m); showToast(m); },
      showSliderToast,
      showTimerNoteToast,
      syncBgColor: () => {}
    },
    sound: { getSharedAudioCtx: () => null, rampAudioVolume: () => {}, syncBgNoiseVolume: () => {}, showSheetPulse: () => {}, handleBgTap: () => {} },
    player: { setUiHidden: () => {}, getTargetAudioVolume: () => 0.5 },
    library: { savePrefs: () => {} },
    timers: { formatStopwatch: (sec) => `${sec}s` }
  });
  clockCtrl.setAnalogClock(true, false);
  clockCtrl.bindEvents();

  // 1. Prompt appears after dragging crown to set a 1m timer; without clicking "+ note", it auto-hides
  crownEl.emit('pointerdown', { pointerType: 'mouse', button: 0, pointerId: 1, clientY: 100 });
  emitWin('pointermove', { pointerId: 1, clientY: 116 });
  emitWin('pointerup', { pointerId: 1, clientY: 116 });
  assert.ok(clockCtrl.getState().clockTimerEndMs > 0);
  assert.equal(toastEl.classList.contains('toast-timer-note'), true);
  assert.equal(toastEl.children[0].children[1].textContent, '+ note');
  advanceTime(6100);
  assert.equal(toastEl.classList.contains('show'), false);
  assert.equal(clockCtrl.getState().clockTimerNote, '');

  // 2. Clicking clock while timer is active reopens prompt; clicking "+ note" focuses input and warms up speechSynthesis
  clockEl.emit('click');
  assert.equal(toastEl.classList.contains('toast-timer-note'), true);
  const addBtn = toastEl.children[0].children[1];
  addBtn.emit('click');
  assert.equal(spoken.length, 1);
  assert.equal(spoken[0].volume, 0);
  spoken.length = 0;

  let input = toastEl.children[0].children[0];
  assert.equal(input.focused, true);
  // Empty input auto-closes after 10s without saving
  advanceTime(10100);
  assert.equal(toastEl.classList.contains('show'), false);
  assert.equal(clockCtrl.getState().clockTimerNote, '');

  // 3. Dictated/pasted text > 60 chars trims cleanly at a word boundary and auto-saves after 10s
  clockEl.emit('click');
  toastEl.children[0].children[1].emit('click');
  spoken.length = 0;
  input = toastEl.children[0].children[0];
  const longPhrase = 'позвонить курьеру насчёт доставки заказа прямо сейчас пожалуйста';
  input.value = longPhrase;
  input.emit('input');
  assert.ok(input.value.length <= 60);
  assert.ok(longPhrase.startsWith(input.value + ' '), `Expected word-boundary trim, got "${input.value}"`);
  const expectedRu = input.value.trim();
  advanceTime(10100);
  assert.equal(clockCtrl.getState().clockTimerNote, expectedRu);
  assert.ok(crownEl.getAttribute('data-tip').includes(expectedRu));

  // 4. Active timer lets user view & edit the existing reminder
  clockEl.emit('click');
  assert.equal(toastEl.children[0].children[1].textContent, 'edit');
  toastEl.children[0].children[1].emit('click');
  spoken.length = 0;
  input = toastEl.children[0].children[0];
  assert.equal(input.selected, true);
  input.value = '   чайник готов  ';
  input.emit('keydown', { key: 'Enter' });
  assert.equal(clockCtrl.getState().clockTimerNote, 'чайник готов');

  // 5. Expiration plays chime immediately, shows toast + notification, then speaks ru-RU after 950ms
  advanceTime(Math.max(0, clockCtrl.getState().clockTimerEndMs - window.Date.now()) + 100);
  assert.equal(clockCtrl.getState().clockTimerRinging, true);
  assert.equal(toasts[toasts.length - 1], 'чайник готов');
  assert.equal(notifications[notifications.length - 1].opts.body, 'чайник готов');
  assert.equal(spoken.length, 0);
  advanceTime(960);
  assert.equal(spoken.length, 1);
  assert.equal(spoken[0].text, 'чайник готов');
  assert.equal(spoken[0].lang, 'ru-RU');

  // Stopping alarm cancels speechSynthesis
  const prevCancels = cancelCalls;
  clockCtrl.stopClockTimerAlarm(true);
  assert.ok(cancelCalls > prevCancels);

  // 6. Latin note uses en-US language
  spoken.length = 0;
  crownEl.emit('pointerdown', { pointerType: 'mouse', button: 0, pointerId: 2, clientY: 100 });
  emitWin('pointermove', { pointerId: 2, clientY: 116 });
  emitWin('pointerup', { pointerId: 2, clientY: 116 });
  toastEl.children[0].children[1].emit('click');
  spoken.length = 0;
  input = toastEl.children[0].children[0];
  input.value = 'Check the oven';
  input.emit('keydown', { key: 'Enter' });
  advanceTime(Math.max(0, clockCtrl.getState().clockTimerEndMs - window.Date.now()) + 100);
  advanceTime(960);
  assert.equal(spoken.length, 1);
  assert.equal(spoken[0].text, 'Check the oven');
  assert.equal(spoken[0].lang, 'en-US');
  clockCtrl.stopClockTimerAlarm(true);

  // 7. Tapping anywhere on the prompt toast opens editor even when note is empty
  crownEl.emit('pointerdown', { pointerType: 'mouse', button: 0, pointerId: 3, clientY: 100 });
  emitWin('pointermove', { pointerId: 3, clientY: 116 });
  emitWin('pointerup', { pointerId: 3, clientY: 116 });
  assert.equal(toastEl.classList.contains('toast-timer-prompt'), true);
  toastEl.children[0].emit('click');
  assert.equal(toastEl.classList.contains('toast-timer-prompt'), false);
  input = toastEl.children[0].children[0];
  assert.equal(input.focused, true);
  input.value = 'выключить плиту';
  input.emit('keydown', { key: 'Enter' });
  assert.equal(clockCtrl.getState().clockTimerNote, 'выключить плиту');

  // Reopen via clock click and verify clicking outer toastEl also opens editor
  clockEl.emit('click');
  assert.equal(toastEl.classList.contains('toast-timer-prompt'), true);
  toastEl.onclick({ stopPropagation: () => {} });
  input = toastEl.children[0].children[0];
  assert.equal(input.selected, true);
  input.emit('keydown', { key: 'Escape' });

  // 8. Cancelling a timer with a note shows the note in arm & off toasts and clears it
  crownEl.emit('pointerdown', { pointerType: 'mouse', button: 0, pointerId: 4, clientY: 100 });
  emitWin('pointerup', { pointerId: 4, clientY: 100 });
  assert.equal(toasts[toasts.length - 1], 'Tap crown again to cancel · выключить плиту');
  crownEl.emit('pointerdown', { pointerType: 'mouse', button: 0, pointerId: 5, clientY: 100 });
  emitWin('pointerup', { pointerId: 5, clientY: 100 });
  assert.equal(toasts[toasts.length - 1], 'Timer: Off · выключить плиту');
  assert.equal(clockCtrl.getState().clockTimerNote, '');
  assert.equal(clockCtrl.getState().clockTimerEndMs, 0);

  // Dragging crown to 0 with a note also displays the note in Timer: Off toast
  crownEl.emit('pointerdown', { pointerType: 'mouse', button: 0, pointerId: 6, clientY: 100 });
  emitWin('pointermove', { pointerId: 6, clientY: 116 });
  emitWin('pointerup', { pointerId: 6, clientY: 116 });
  toastEl.children[0].emit('click');
  input = toastEl.children[0].children[0];
  input.value = 'полив цветов';
  input.emit('keydown', { key: 'Enter' });
  crownEl.emit('pointerdown', { pointerType: 'mouse', button: 0, pointerId: 7, clientY: 100 });
  emitWin('pointermove', { pointerId: 7, clientY: 84 });
  emitWin('pointerup', { pointerId: 7, clientY: 84 });
  assert.equal(toasts[toasts.length - 1], 'Timer: Off · полив цветов');
  assert.equal(clockCtrl.getState().clockTimerNote, '');

  // 9. Saved reminder presets: bookmark toggle (max 5 deduped), hold/swipe-up menu selection, and delete
  window.localStorage.removeItem('tape_timer_notes');
  crownEl.emit('pointerdown', { pointerType: 'mouse', button: 0, pointerId: 8, clientY: 100 });
  emitWin('pointermove', { pointerId: 8, clientY: 116 });
  emitWin('pointerup', { pointerId: 8, clientY: 116 });
  // Set & save 6 distinct notes -> capped at 5 newest-first
  for (const label of ['Чай', 'Почта', 'Духовка', 'Стирка', 'Цветы', 'Кофе']) {
    clockCtrl.setClockTimerNote(label);
    clockEl.emit('click');
    const saveBtn = toastEl.children[0].children[2];
    assert.ok(saveBtn, 'Expected bookmark save button next to edit');
    assert.equal(saveBtn.getAttribute('aria-pressed'), 'false');
    saveBtn.emit('click');
    assert.equal(saveBtn.getAttribute('aria-pressed'), 'true');
  }
  assert.deepEqual(
    JSON.parse(window.localStorage.getItem('tape_timer_notes')),
    ['Кофе', 'Цветы', 'Стирка', 'Духовка', 'Почта']
  );

  // Toggling bookmark again unsaves the active note
  clockEl.emit('click');
  const unsaveBtn = toastEl.children[0].children[2];
  assert.equal(unsaveBtn.getAttribute('aria-pressed'), 'true');
  unsaveBtn.emit('click');
  assert.equal(unsaveBtn.getAttribute('aria-pressed'), 'false');
  assert.deepEqual(
    JSON.parse(window.localStorage.getItem('tape_timer_notes')),
    ['Цветы', 'Стирка', 'Духовка', 'Почта']
  );

  // Hold (280ms) & release straight off toast keeps menu open; swipe-up + slide selects a note
  const origElemFromPoint = window.document.elementFromPoint;
  try {
    clockEl.emit('click');
    let promptRow = toastEl.children[0];
    let menuEl = toastEl.children[1];
    assert.equal(toastEl.classList.contains('has-saved-notes'), true);
    promptRow.emit('pointerdown', { pointerType: 'touch', button: 0, pointerId: 20, clientY: 200 });
    advanceTime(280);
    assert.equal(menuEl.classList.contains('open'), true);
    window.document.elementFromPoint = () => null;
    emitWin('pointerup', { pointerId: 20, clientY: 200 });
    assert.equal(menuEl.classList.contains('open'), true, 'Releasing on toast without sliding keeps menu open');

    // Delete 'Стирка' via × button inside menu
    const stirkaOpt = menuEl.children[1];
    assert.equal(stirkaOpt.getAttribute('data-note'), 'Стирка');
    stirkaOpt.children[1].emit('click');
    assert.deepEqual(
      JSON.parse(window.localStorage.getItem('tape_timer_notes')),
      ['Цветы', 'Духовка', 'Почта']
    );

    // Slide directly onto × highlights .hover-del and deletes on release while keeping menu open
    const pochtaDel = menuEl.children[2].children[1]; // 'Почта' ×
    assert.equal(pochtaDel.getAttribute('data-note'), 'Почта');
    Object.setPrototypeOf(pochtaDel, window.Element.prototype);
    pochtaDel.closest = (sel) => (sel === '.toast-note-del' ? pochtaDel : null);
    window.document.elementFromPoint = () => pochtaDel;
    promptRow.emit('pointerdown', { pointerType: 'touch', button: 0, pointerId: 22, clientY: 200 });
    emitWin('pointermove', { pointerId: 22, clientY: 165 }); // dy = -35 >= 16px swipe up onto ×
    assert.equal(menuEl.classList.contains('open'), true);
    assert.equal(pochtaDel.classList.contains('hover-del'), true);
    emitWin('pointerup', { pointerId: 22, clientY: 165 });
    assert.deepEqual(
      JSON.parse(window.localStorage.getItem('tape_timer_notes')),
      ['Цветы', 'Духовка']
    );
    assert.equal(menuEl.classList.contains('open'), true, 'Menu stays open after slide-deleting one item');

    // Releasing on gap/toast inside .toast-timer-note after hovering menu still keeps menu open
    const gapEl = {};
    Object.setPrototypeOf(gapEl, window.Element.prototype);
    gapEl.closest = (sel) => (sel === '.toast-timer-note' ? toastEl : null);
    window.document.elementFromPoint = () => gapEl;
    promptRow.emit('pointerdown', { pointerType: 'touch', button: 0, pointerId: 23, clientY: 200 });
    emitWin('pointermove', { pointerId: 23, clientY: 170 });
    emitWin('pointerup', { pointerId: 23, clientY: 170 });
    assert.equal(menuEl.classList.contains('open'), true, 'Releasing on gap inside toast keeps menu open');

    // Swipe up opens menu immediately; releasing on an option picks it
    const targetOpt = menuEl.children[1]; // 'Духовка'
    Object.setPrototypeOf(targetOpt, window.Element.prototype);
    targetOpt.closest = (sel) => (sel === '.toast-note-opt' ? targetOpt : null);
    window.document.elementFromPoint = () => targetOpt;
    promptRow.emit('pointerdown', { pointerType: 'touch', button: 0, pointerId: 21, clientY: 200 });
    emitWin('pointermove', { pointerId: 21, clientY: 170 }); // dy = -30 >= 16px swipe up
    assert.equal(menuEl.classList.contains('open'), true);
    emitWin('pointerup', { pointerId: 21, clientY: 170 });
    assert.equal(clockCtrl.getState().clockTimerNote, 'Духовка');
    assert.equal(toastEl.classList.contains('toast-timer-prompt'), false);

    // Deleting remaining saved notes clears localStorage key completely
    clockEl.emit('click');
    menuEl = toastEl.children[1];
    while (menuEl.children.length > 0) {
      menuEl.children[0].children[1].emit('click');
    }
    assert.equal(window.localStorage.getItem('tape_timer_notes'), null);
    assert.equal(toastEl.classList.contains('has-saved-notes'), false);

    // 10. Trash button (.toast-note-clear-btn) clears the current reminder without opening editor
    clockCtrl.setClockTimerNote('проверить чай');
    clockEl.emit('click');
    const clearRow = toastEl.children[0];
    const clearBtn = clearRow.children.find((c) => c.className === 'toast-note-clear-btn');
    assert.ok(clearBtn, 'Expected trash clear button when timer has a note');
    clearBtn.emit('click');
    assert.equal(clockCtrl.getState().clockTimerNote, '');
    assert.equal(toasts[toasts.length - 1], 'Reminder cleared');
    assert.equal(toastEl.classList.contains('toast-timer-note'), false);

    // 11. Timer dot click priority over calendar week arc (active + ringing)
    clockCtrl.setCalendarScale(true, false);
    const calHit = {};
    Object.setPrototypeOf(calHit, window.Element.prototype);
    calHit.closest = (sel) => (sel === '.clock-cal-hit' ? calHit : null);
    timerDotEl.emit('click');
    assert.equal(toastEl.classList.contains('toast-timer-prompt'), true, 'Active timer dot click opens prompt');

    advanceTime(Math.max(0, clockCtrl.getState().clockTimerEndMs - window.Date.now()) + 100);
    assert.equal(clockCtrl.getState().clockTimerRinging, true);
    assert.equal(clockEl.classList.contains('timer-ringing'), true);
    // Even if click lands on .clock-cal-hit while ringing, alarm stops and calendar does NOT intercept
    clockEl.emit('click', { target: calHit });
    assert.equal(clockCtrl.getState().clockTimerRinging, false);
    assert.equal(clockEl.classList.contains('timer-ringing'), false);
    // And clicking ringing timer dot directly also stops alarm
    crownEl.emit('pointerdown', { pointerType: 'mouse', button: 0, pointerId: 25, clientY: 100 });
    emitWin('pointermove', { pointerId: 25, clientY: 116 });
    emitWin('pointerup', { pointerId: 25, clientY: 116 });
    advanceTime(Math.max(0, clockCtrl.getState().clockTimerEndMs - window.Date.now()) + 100);
    assert.equal(clockCtrl.getState().clockTimerRinging, true);
    timerDotEl.emit('click');
    assert.equal(clockCtrl.getState().clockTimerRinging, false);
  } finally {
    window.document.elementFromPoint = origElemFromPoint;
  }
});

test('[beta/index.html] ALLOWED_EXTS accepts audio-only video containers (.mp4, .m4v, .mov, .webm) and ignores .avi', async () => {
  const { api, window } = loadPlayerModule('beta/index.html');
  window.Audio = class {
    constructor() { this.src = ''; this.preload = ''; }
  };
  const allowed = window.TapeBeta.ALLOWED_EXTS;
  assert.ok(allowed && typeof allowed.has === 'function');
  for (const ext of ['mp4', 'm4v', 'mov', 'webm']) {
    assert.equal(allowed.has(ext), true, `Expected ALLOWED_EXTS to include .${ext}`);
  }
  assert.equal(allowed.has('avi'), false, 'Expected ALLOWED_EXTS to exclude .avi');
  assert.equal(window.TapeBeta.utils.stripExtension('01 lecture.mp4'), '01 lecture');

  const state = {
    tracks: [],
    trackIndexById: {},
    curIdx: -1,
    aboutMdText: null,
    progressCache: {},
    activeTrackId: null,
    activeTrackOffset: 0,
    initSnapshot: null,
    initRaw: '',
    mode: 0,
    shuffleOn: false,
    radioOn: false,
    bgNoiseOn: false,
    ambient: { purr: { on: false, vol: 0.35 }, fire: { on: false, vol: 0.35 } },
    applyingFolder: false
  };
  const noop = () => {};
  const library = window.TapeBeta.library.createLibraryController({
    el: api.el,
    KEYS: { last: 'tape_last', prefs: 'tape_prefs', init: 'tape_init', clockOffset: 'tape_clock_offset' },
    ALLOWED_EXTS: allowed,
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

  const makeMockFile = (name) => Object.defineProperties(new Blob(['media']), {
    name: { value: name },
    webkitRelativePath: { value: `mix/${name}` }
  });
  await library.applyFiles([
    makeMockFile('01 lecture.mp4'),
    makeMockFile('02 clip.m4v'),
    makeMockFile('03 talk.mov'),
    makeMockFile('04 podcast.webm'),
    makeMockFile('05 legacy.avi'),
    makeMockFile('notes.txt')
  ]);

  assert.deepEqual(
    Array.from(state.tracks.map((t) => t.name)),
    ['01 lecture.mp4', '02 clip.m4v', '03 talk.mov', '04 podcast.webm']
  );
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
  assert.equal(toastEl.textContent, 'Clipboard access denied');

  // Mobile (pointer: coarse) disables plain-text paste & clipboard TTS while preserving session paste
  const origMatchMedia = window.matchMedia;
  window.matchMedia = (q) => ({ matches: q === '(pointer: coarse)' });
  try {
    pastedSessions.length = 0;
    assert.equal(shareIo.handlePastedText('Обычный текст на мобилке.'), false);
    assert.equal(ctx.tts.getState().active, false);
    assert.equal(shareIo.handlePastedText(`https://example.com/#s=${validB64}`), true);
    assert.equal(pastedSessions.length, 1);
    clipMode = 'text';
    assert.equal(await shareIo.readClipboardToTts(), false);
    assert.equal(ctx.tts.getState().active, false);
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

test('[beta/index.html] Player Info modal opens on hold of i / Shift+I and branches Hotkeys vs Gestures + Read Clipboard by pointer: coarse', () => {
  const { api, window, advanceTime } = loadPlayerModule('beta/index.html');
  window.HTMLElement = class HTMLElement {};
  let coarse = false;
  window.matchMedia = (q) => ({ matches: q === '(pointer: coarse)' ? coarse : false });

  const makeEl = () => {
    const classes = new Set();
    const attrs = new Map();
    const listeners = new Map();
    return {
      textContent: '',
      innerHTML: '',
      hidden: false,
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
        const e = { stopPropagation: () => {}, preventDefault: () => {}, button: 0, ...ev };
        for (const fn of listeners.get(t) || []) fn(e);
      }
    };
  };

  // Verify markup contains Player Info modal without any QR code or mobile TTS button
  const html = readRepoFile('beta/index.html');
  const infoSectionMatch = html.match(/id="infoSheet"[\s\S]*?<\/div>\s*<\/div>\s*<\/div>/);
  assert.ok(infoSectionMatch, 'Expected #infoSheet in beta/index.html');
  const infoHtml = infoSectionMatch[0];
  assert.doesNotMatch(infoHtml, /qrCanvas|Session QR/i, 'Player Info modal must not include QR code');
  assert.doesNotMatch(infoHtml, /id="infoClipboardBtn"/, 'Mobile TTS button must be removed');
  assert.match(infoHtml, /github\.com\/albi-art\/offline-tape-player/);
  const idxGuide = infoHtml.indexOf('id="infoGuideBtn"');
  const idxShare = infoHtml.indexOf('id="infoShareBtn"');
  const idxFooterLeft = infoHtml.indexOf('class="info-footer-left"');
  const idxJam = infoHtml.indexOf('id="infoJamBtn"');
  const idxMed = infoHtml.indexOf('id="infoMeditationBtn"');
  const idxGh = infoHtml.indexOf('class="info-gh-link"');
  assert.ok(idxGuide > 0 && idxGuide < idxShare && idxShare < idxFooterLeft, 'Expected top actions: Hotkeys/Gestures -> Share QR');
  assert.ok(idxFooterLeft < idxJam && idxJam < idxMed && idxMed < idxGh, 'Expected footer: Jam & Meditation on left, GitHub on right');
  assert.match(infoHtml, /id="infoGuideKeysIco"><svg/);
  assert.match(infoHtml, /id="infoGuideTouchIco" hidden><svg/);
  const sheetsCss = readRepoFile('beta/css/sheets.css');
  assert.match(sheetsCss, /grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/);

  // Desktop branch: hotkeys icon visible
  assert.equal(window.TapeBeta.utils.isMobileDevice(), false);
  api.setSheets(false, false, false, true);
  assert.equal(api.el.infoSheet.classList.contains('open'), true);
  assert.equal(api.el.infoGuideBtn.getAttribute('aria-label'), 'Hotkeys');
  assert.equal(api.el.infoGuideBtn.getAttribute('data-tip'), 'Hotkeys');
  assert.equal(api.el.infoMeditationBtn.getAttribute('aria-label'), 'Meditation');
  assert.equal(api.el.infoMeditationBtn.getAttribute('aria-pressed'), 'false');
  assert.equal(api.el.infoGuideKeysIco.hidden, false);
  assert.equal(api.el.infoGuideTouchIco.hidden, true);
  api.setSheets(false, false, true, false);
  assert.equal(api.el.hotkeysSheet.classList.contains('open'), true);
  assert.equal(api.el.hotkeysTitle.textContent, 'Hotkeys');
  assert.match(api.el.hotkeysGrid.innerHTML, /Shift\+I/);
  assert.match(api.el.hotkeysGrid.innerHTML, /Player Info/);
  assert.match(api.el.hotkeysGrid.innerHTML, /Mouse & Gestures/);
  assert.match(api.el.hotkeysGrid.innerHTML, /RMB \/ bg ↔/);

  // Mobile branch: gestures icon visible, no TTS / Read Clipboard entries
  coarse = true;
  assert.equal(window.TapeBeta.utils.isMobileDevice(), true);
  api.setSheets(false, false, false, true);
  assert.equal(api.el.infoGuideBtn.getAttribute('aria-label'), 'Gestures');
  assert.equal(api.el.infoGuideBtn.getAttribute('data-tip'), 'Gestures');
  assert.equal(api.el.infoGuideKeysIco.hidden, true);
  assert.equal(api.el.infoGuideTouchIco.hidden, false);
  api.setSheets(false, false, true, false);
  assert.equal(api.el.hotkeysTitle.textContent, 'Gestures');
  assert.match(api.el.hotkeysGrid.innerHTML, /Hold i/);
  assert.doesNotMatch(api.el.hotkeysGrid.innerHTML, /Read Clipboard|TTS/i);
  assert.match(api.el.hotkeysGrid.innerHTML, /Jam: X\/Y pad/);
  assert.match(api.el.hotkeysGrid.innerHTML, /Tap clock \(Med\.\)/);

  // Shift+I toggles Player Info, Escape closes it
  const sheetCalls = [];
  const winListeners = new Map();
  const origAddWin = window.addEventListener.bind(window);
  window.addEventListener = (t, fn, opts) => {
    if (!winListeners.has(t)) winListeners.set(t, []);
    winListeners.get(t).push(fn);
    return origAddWin(t, fn, opts);
  };
  const infoSheetStub = makeEl();
  const closed = makeEl();
  const hidden = makeEl();
  hidden.classList.add('hidden');
  window.TapeBeta.hotkeys.bindHotkeys({
    el: { launcher: hidden, plSheet: closed, aboutSheet: closed, hotkeysSheet: closed, infoSheet: infoSheetStub, obsPopup: closed, qrPopup: closed, pastePrompt: closed },
    getState: () => ({ uiHidden: false, clock: {} }),
    actions: { setSheets: (...args) => sheetCalls.push(args) }
  });
  for (const fn of winListeners.get('keydown') || []) {
    fn({ key: 'I', code: 'KeyI', shiftKey: true, metaKey: false, ctrlKey: false, altKey: false, preventDefault: () => {} });
  }
  assert.deepEqual(sheetCalls[0], [false, false, false, true]);
  infoSheetStub.classList.add('open');
  for (const fn of winListeners.get('keydown') || []) {
    fn({ key: 'Escape', code: 'Escape', shiftKey: false, metaKey: false, ctrlKey: false, altKey: false, preventDefault: () => {} });
  }
  assert.deepEqual(sheetCalls[1], [false, false, false, false]);

  // App QR opens bare URL (no #s=) with Share session button that transitions to Session QR
  const qrLinks = [];
  const qrPopupStub = makeEl();
  const qrTitleStub = makeEl();
  const qrActiveWrapStub = makeEl();
  const qrZipStub = makeEl();
  const qrSessionStub = makeEl();
  const qrActionsStub = makeEl();
  qrActiveWrapStub.style = { display: '' };
  qrZipStub.style = { display: '' };
  qrSessionStub.style = { display: 'none' };
  qrActionsStub.style = { display: '' };
  window.location.href = 'https://example.com/beta/?foo=1#s=OLD';
  const shareIoQr = window.TapeBeta.shareIo.bindShareAndLifecycleEvents({
    el: {
      ...api.el,
      launcher: hidden,
      qrPopup: qrPopupStub,
      qrPopupTitle: qrTitleStub,
      qrActiveOnlyWrap: qrActiveWrapStub,
      qrShareZipBtn: qrZipStub,
      qrShareSessionBtn: qrSessionStub,
      qrActionsRow: qrActionsStub
    },
    state: { tracks: [{ id: '1', name: 'track.mp3' }] },
    ui: {
      showToast: () => {},
      renderQrPopup: (link) => qrLinks.push(link),
      closeQrPopup: () => {},
      getCurrentQrLink: () => qrLinks[qrLinks.length - 1] || ''
    },
    library: {
      buildRawStateBase64: () => 'SESSION_B64',
      getSyncedNowMs: () => 0,
      getShareableTracks: () => [{ id: '1', name: 'track.mp3' }],
      getShareableTotalBytes: () => 1024 * 1024
    }
  });
  shareIoQr.openAppQrPopup();
  assert.equal(qrTitleStub.textContent, 'App QR');
  assert.equal(qrLinks[0], 'https://example.com/beta/');
  assert.equal(qrSessionStub.style.display, '');
  assert.equal(qrZipStub.style.display, 'none');
  assert.equal(qrActiveWrapStub.style.display, 'none');
  assert.equal(qrActionsStub.style.display, '');
  qrSessionStub.emit('click');
  assert.equal(qrTitleStub.textContent, 'Session QR');
  assert.equal(qrLinks[1], 'https://example.com/beta/?foo=1#s=SESSION_B64');
  assert.equal(qrSessionStub.style.display, 'none');
  assert.equal(qrZipStub.style.display, '');
  void advanceTime;
});

test('[beta/index.html] Launcher quick bar places Meditation right of Jam and supports launcher Meditation state + hotkeys', () => {
  const html = readRepoFile('beta/index.html');
  const quickMatch = html.match(/id="launcherQuickBar"[\s\S]*?<\/div>/);
  assert.ok(quickMatch, 'Expected #launcherQuickBar in beta/index.html');
  const quickHtml = quickMatch[0];
  const idxJam = quickHtml.indexOf('id="launcherJamBtn"');
  const idxMed = quickHtml.indexOf('id="launcherMeditationBtn"');
  assert.ok(idxJam > 0 && idxMed > idxJam, 'Expected #launcherMeditationBtn immediately to the right of #launcherJamBtn');
  assert.match(quickHtml, /stroke-dasharray="2\.5 2\.5"/);

  const baseCss = readRepoFile('beta/css/base.css');
  assert.match(baseCss, /\.launcher-quick-bar\s*\{/);
  assert.match(baseCss, /body\.launcher-meditation\s+\.fullscreen-open-btn/);
  assert.match(baseCss, /body\.meditation-bg\s+\.fullscreen-launcher\s*\{\s*background-color:\s*#000000;/);

  const clockCss = readRepoFile('beta/css/clock.css');
  const idxMaxH = clockCss.indexOf('@media (max-height: 290px)');
  const idxLauncherMed = clockCss.indexOf('body.launcher-meditation .ambient-widgets');
  assert.ok(idxMaxH >= 0 && idxLauncherMed > idxMaxH, 'body.launcher-meditation .ambient-widgets must follow @media (max-height: 290px)');

  const { api, window } = loadPlayerModule('beta/index.html');
  window.HTMLElement = class HTMLElement {};
  const makeStub = () => {
    const classes = new Set();
    const attrs = new Map();
    const listeners = new Map();
    return {
      style: {},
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
        for (const fn of listeners.get(t) || []) fn({ preventDefault: () => {}, stopPropagation: () => {}, ...ev });
      }
    };
  };

  const launcher = makeStub();
  const medBtn = makeStub();
  api.el.launcher = launcher;
  api.el.launcherMeditationBtn = medBtn;
  api.el.openBtn = { click: () => { openClicked += 1; } };
  let openClicked = 0;

  const state = {
    curVolume: 0.5,
    bgNoiseOn: false,
    bgNoiseVol: 0.35,
    fadingToPause: false,
    minimalView: false,
    uiHidden: false,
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
    player: {
      getTargetAudioVolume: () => state.curVolume,
      setMinimalView: (v) => { state.minimalView = v; },
      setUiHidden: (v) => { state.uiHidden = Boolean(v); }
    }
  };
  ctx.sound = window.TapeBeta.sound.createSoundController(ctx);
  ctx.clock = window.TapeBeta.clock.createClockController(ctx);

  // Start Meditation while launcher is visible
  ctx.clock.setAnalogClock(true, false);
  ctx.clock.setClockBreath(true, false);
  assert.equal(window.document.body.classList.contains('launcher-meditation'), true);
  assert.equal(state.uiHidden, false, 'Launcher meditation must not hide player UI');
  assert.equal(medBtn.classList.contains('active'), true);
  assert.equal(medBtn.getAttribute('aria-pressed'), 'true');
  assert.equal(medBtn.getAttribute('aria-label'), 'Stop Meditation (Shift+M)');
  assert.equal(medBtn.getAttribute('data-tip'), 'Stop Meditation (Shift+M)');

  // Hotkeys on launcher: Enter is ignored during Meditation, Escape exits, Shift+M toggles
  const winListeners = new Map();
  const prevAdd = window.addEventListener;
  window.addEventListener = (t, fn) => {
    if (!winListeners.has(t)) winListeners.set(t, []);
    winListeners.get(t).push(fn);
  };
  const fireKey = (ev) => {
    for (const fn of winListeners.get('keydown') || []) fn({ preventDefault: () => {}, ...ev });
  };
  window.TapeBeta.hotkeys.bindHotkeys({
    el: api.el,
    getState: () => ({ ...state, clock: ctx.clock.getState() }),
    actions: {
      setAnalogClock: (v, p) => ctx.clock.setAnalogClock(v, p),
      setClockBreath: (v, p) => ctx.clock.setClockBreath(v, p),
      setUiHidden: (v) => { state.uiHidden = Boolean(v); },
      setSheets: noop
    }
  });
  window.addEventListener = prevAdd;

  fireKey({ key: 'Enter', code: 'Enter' });
  assert.equal(openClicked, 0, 'Enter on launcher must be ignored during Meditation');

  fireKey({ key: 'Escape', code: 'Escape' });
  assert.equal(ctx.clock.getState().breathOn, false);
  assert.equal(window.document.body.classList.contains('launcher-meditation'), false);
  assert.equal(medBtn.classList.contains('active'), false);
  assert.equal(medBtn.getAttribute('aria-pressed'), 'false');

  fireKey({ key: 'M', code: 'KeyM', shiftKey: true });
  assert.equal(ctx.clock.getState().breathOn, true);
  assert.equal(window.document.body.classList.contains('launcher-meditation'), true);

  fireKey({ key: 'M', code: 'KeyM', shiftKey: true });
  assert.equal(ctx.clock.getState().breathOn, false);
  assert.equal(window.document.body.classList.contains('launcher-meditation'), false);

  // Hiding launcher clears launcher-meditation class on syncAmbientClockShell
  ctx.clock.setClockBreath(true, false);
  assert.equal(window.document.body.classList.contains('launcher-meditation'), true);
  launcher.classList.add('hidden');
  ctx.clock.syncAmbientClockShell();
  assert.equal(window.document.body.classList.contains('launcher-meditation'), false);
});
