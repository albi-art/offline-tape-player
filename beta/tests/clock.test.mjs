import test from 'node:test';
import assert from 'node:assert/strict';
import { readRepoFile, loadPlayerModule } from '../../tests/harness.mjs';

test('[beta] filled clock dots do not inherit button SVG outlines', () => {
  const clockCss = readRepoFile('beta/css/clock.css');
  for (const selector of ['clock-dot', 'breath-dot', 'clock-timer-dot-vis']) {
    assert.match(clockCss, new RegExp(`\\.${selector}\\s*\\{[^}]*stroke:\\s*none\\s*;`));
  }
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

test('[beta/index.html] left reel analog clock and calendar arc toggle independently, render, and persist in tape_prefs', () => {
  const { api, window, advanceTime } = loadPlayerModule('beta/index.html');

  api.setAnalogClock(true, true);
  assert.equal(api.el.clockFace.classList.contains('visible'), true);
  assert.equal(api.el.analogClock.classList.contains('visible'), true);
  assert.equal(api.el.clockCalArc.classList.contains('visible'), false);
  assert.equal(JSON.parse(window.localStorage.getItem('tape_prefs')).clock.on, true);

  api.updateAnalogClock(new Date(2026, 11, 13, 3, 30, 0));
  assert.equal(api.el.clockHandM.getAttribute('transform'), 'rotate(180.0 60 60)');
  assert.equal(api.el.clockHandH.getAttribute('transform'), 'rotate(105.0 60 60)');

  // Turning calendar on with clock enabled, then hiding clock preserves calendar preference
  api.setCalendarScale(true, true);
  assert.equal(api.el.clockCalArc.classList.contains('visible'), true);
  assert.equal(JSON.parse(window.localStorage.getItem('tape_prefs')).clock.cal, true);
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
  assert.equal(JSON.parse(window.localStorage.getItem('tape_prefs')).clock.cal, true);

  // Re-opening clock restores the calendar arc automatically
  api.setAnalogClock(true, true);
  assert.equal(api.el.clockFace.classList.contains('visible'), true);
  assert.equal(api.el.clockCalArc.classList.contains('visible'), true);
  assert.equal(api.el.analogClock.classList.contains('visible'), true);
  assert.equal(JSON.parse(window.localStorage.getItem('tape_prefs')).clock.cal, true);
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
  const { showToast, showTimerNoteToast } = window.TapeBeta.ui.createToast(toastEl);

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
  window.localStorage.removeItem('tape_prefs');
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
    JSON.parse(window.localStorage.getItem('tape_prefs')).clock.notes,
    ['Кофе', 'Цветы', 'Стирка', 'Духовка', 'Почта']
  );
  assert.equal(window.localStorage.getItem('tape_timer_notes'), null);

  // Toggling bookmark again unsaves the active note
  clockEl.emit('click');
  const unsaveBtn = toastEl.children[0].children[2];
  assert.equal(unsaveBtn.getAttribute('aria-pressed'), 'true');
  unsaveBtn.emit('click');
  assert.equal(unsaveBtn.getAttribute('aria-pressed'), 'false');
  assert.deepEqual(
    JSON.parse(window.localStorage.getItem('tape_prefs')).clock.notes,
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
      JSON.parse(window.localStorage.getItem('tape_prefs')).clock.notes,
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
      JSON.parse(window.localStorage.getItem('tape_prefs')).clock.notes,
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

    // Deleting remaining saved notes clears clock.notes and tape_prefs key when empty
    clockEl.emit('click');
    menuEl = toastEl.children[1];
    while (menuEl.children.length > 0) {
      menuEl.children[0].children[1].emit('click');
    }
    assert.equal(window.localStorage.getItem('tape_prefs'), null);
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

test('[beta/index.html] clock 2-o-clock pusher toggles 6-segment elapsed interval hands and W hotkey', () => {
  const html = readRepoFile('beta/index.html');
  assert.match(html, /id="clockPusher"[^>]*transform="rotate\(-30 60 60\)"/);
  assert.match(html, /id="clockSegH"/);
  assert.match(html, /id="clockSegM"/);
  assert.equal((html.match(/class="clock-seg clock-seg-h"/g) || []).length, 3);
  assert.equal((html.match(/class="clock-seg clock-seg-m"/g) || []).length, 6);

  const { window, advanceTime } = loadPlayerModule('beta/index.html');
  window.Element = class Element {};
  const makeEl = () => {
    const cls = new Set();
    const attrs = new Map();
    const listeners = new Map();
    return {
      style: {},
      classList: {
        add: (...ks) => ks.forEach((k) => cls.add(k)),
        remove: (...ks) => ks.forEach((k) => cls.delete(k)),
        toggle: (k, f) => (f === undefined ? (cls.has(k) ? (cls.delete(k), false) : (cls.add(k), true)) : (f ? cls.add(k) : cls.delete(k), Boolean(f))),
        contains: (k) => cls.has(k)
      },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => attrs.get(k) ?? null,
      addEventListener: (t, fn) => { if (!listeners.has(t)) listeners.set(t, []); listeners.get(t).push(fn); },
      emit: (t, ev = {}) => { for (const fn of listeners.get(t) || []) fn({ stopPropagation() {}, preventDefault() {}, button: 0, pointerType: 'mouse', ...ev }); }
    };
  };

  const makeSegGroup = (count = 6) => {
    const segs = Array.from({ length: count }, () => makeEl());
    return Object.assign(makeEl(), {
      segs,
      querySelectorAll: () => segs,
      litCount: () => segs.filter((s) => s.classList.contains('lit')).length
    });
  };

  const clockFace = makeEl();
  const clockHandH = makeEl();
  const clockHandM = makeEl();
  const clockSegH = makeSegGroup(3);
  const clockSegM = makeSegGroup(6);
  const clockCrown = makeEl();
  const clockPusher = makeEl();
  const analogClock = makeEl();
  const toasts = [];

  const makeCtx = () => ({
    el: { analogClock, clockFace, clockHandH, clockHandM, clockSegH, clockSegM, clockCrown, clockPusher, ambientWidgets: makeEl(), eqPad: makeEl() },
    KEYS: { watch: 'tape_watch', timerNotes: 'tape_timer_notes' },
    state: { ambient: { purr: { on: false } } },
    ui: { showToast: (m) => toasts.push(m), showTimerNoteToast() {}, setTip: (n, t) => n?.setAttribute?.('data-tip', t) },
    player: { getTargetAudioVolume: () => 1 },
    sound: { getSharedAudioCtx: () => null, rampAudioVolume() {}, syncBgNoiseVolume() {}, showSheetPulse() {}, handleBgTap() {} },
    timers: { formatStopwatch: (s) => String(s) },
    library: { savePrefs() {} }
  });

  const clockCtrl = window.TapeBeta.clock.createClockController(makeCtx());
  clockCtrl.bindEvents();
  clockCtrl.setAnalogClock(true, false);

  // Showing crown reveals 2-o'clock pusher too
  clockCtrl.showClockCrown(2500);
  assert.equal(clockPusher.classList.contains('shown'), true);
  assert.equal(clockFace.classList.contains('elapsed-mode'), false);

  // Tap pusher starts elapsed mode & persists timestamp
  clockPusher.emit('click');
  const startTs = clockCtrl.getState().elapsedStartMs;
  assert.ok(startTs > 0);
  assert.equal(JSON.parse(window.localStorage.getItem('tape_watch'))?.elapsed, startTs);
  assert.equal(clockFace.classList.contains('elapsed-mode'), true);
  assert.equal(clockPusher.classList.contains('active'), true);
  assert.equal(clockSegH.getAttribute('transform'), clockHandH.getAttribute('transform'));
  assert.equal(clockSegM.getAttribute('transform'), clockHandM.getAttribute('transform'));

  // Exact two-phase segment checks: <1h rounds minutes half-up to nearest 10m (6×10m); >=1h turns minute hand solid dim (elapsed-hours) and rounds hours half-up (mod 3)
  const cases = [
    [0, false, 0, 0],
    [4, false, 0, 0],   // 4m -> 0
    [5, false, 0, 1],   // 5m -> ~10m -> 1
    [14, false, 0, 1],  // 14m -> ~10m -> 1
    [15, false, 0, 2],  // 15m -> ~20m -> 2
    [17, false, 0, 2],  // 17m -> ~20m -> 2
    [54, false, 0, 5],  // 54m -> ~50m -> 5
    [55, false, 0, 6],  // 55m -> ~60m -> 6
    [59, false, 0, 6],  // 59m -> ~60m -> 6
    [60, true, 1, 0],   // 1h 00m -> 1
    [89, true, 1, 0],   // 1h 29m -> 1
    [90, true, 2, 0],   // 1h 30m -> 2
    [149, true, 2, 0],  // 2h 29m -> 2
    [150, true, 3, 0],  // 2h 30m -> 3
    [209, true, 3, 0],  // 3h 29m -> 3
    [210, true, 1, 0],  // 3h 30m -> ~4h, wraps -> 1
    [240, true, 1, 0],  // 4h 00m -> 1
    [330, true, 3, 0],  // 5h 30m -> ~6h -> 3
    [390, true, 1, 0],  // 6h 30m -> ~7h, wraps -> 1
    [1410, true, 3, 0], // 23h 30m -> ~24h -> 3
    [1440, false, 0, 0], // 1d -> resets to minute phase 0m
    [1460, false, 0, 2], // 1d · 20m -> minute phase, 2 segments
    [1500, true, 1, 0],  // 1d · 1h -> hour phase, 1 segment
    [1530, true, 2, 0]   // 1d · 1h 30m -> hour phase, rounds to 2 segments
  ];
  for (const [mins, expHoursPhase, expH, expM] of cases) {
    const seg = clockCtrl.computeElapsedSegments(startTs + mins * 60000);
    assert.equal(seg.hoursPhase, expHoursPhase, `${mins}m hoursPhase`);
    assert.equal(seg.hourLit, expH, `${mins}m hourLit`);
    assert.equal(seg.minLit, expM, `${mins}m minLit`);
    clockCtrl.updateAnalogClock(new Date(startTs + mins * 60000));
    assert.equal(clockFace.classList.contains('elapsed-hours'), expHoursPhase, `${mins}m DOM elapsed-hours`);
    assert.equal(clockSegH.litCount(), expH, `${mins}m DOM hour segments`);
    assert.equal(clockSegM.litCount(), expM, `${mins}m DOM min segments`);
  }

  // Multi-day tooltip/toast formatting keeps minutes with '·' separator
  const tipCases = [
    [1440, 'Elapsed: 1d · 2× Tap: Reset · Hold: Presence'],
    [1460, 'Elapsed: 1d · 20m · 2× Tap: Reset · Hold: Presence'],
    [1500, 'Elapsed: 1d · 1h · 2× Tap: Reset · Hold: Presence'],
    [31 * 1440 + 13 * 60 + 24, 'Elapsed: 31d · 13h 24m · 2× Tap: Reset · Hold: Presence']
  ];
  for (const [mins, expTip] of tipCases) {
    clockCtrl.updateAnalogClock(new Date(startTs + mins * 60000));
    assert.equal(clockPusher.getAttribute('data-tip'), expTip, `${mins}m tip`);
  }

  // Persistence restore on fresh controller instance
  const freshCtrl = window.TapeBeta.clock.createClockController(makeCtx());
  assert.equal(freshCtrl.getState().elapsedStartMs, startTs);

  // After auto-hide, first click only reveals pusher; single click arms reset, timeout disarms cleanly
  toasts.length = 0;
  advanceTime(90 * 60000);
  clockPusher.emit('click');
  assert.equal(clockPusher.classList.contains('shown'), true);
  clockPusher.emit('click');
  assert.equal(clockCtrl.getState().elapsedStartMs, startTs);
  assert.deepEqual(toasts, ['Interval · 1h 30m · Tap again to reset']);
  advanceTime(2600);
  clockPusher.emit('click');
  assert.equal(clockPusher.classList.contains('shown'), true);
  clockPusher.emit('click');
  assert.equal(clockCtrl.getState().elapsedStartMs, startTs);
  assert.equal(toasts[toasts.length - 1], 'Interval · 1h 30m · Tap again to reset');

  // Holding (420ms) no longer resets interval
  advanceTime(2600);
  clockPusher.emit('click');
  clockPusher.emit('pointerdown', { pointerType: 'touch', button: 0 });
  advanceTime(420);
  clockPusher.emit('pointerup', { pointerType: 'touch', button: 0 });
  assert.equal(clockCtrl.getState().elapsedStartMs, startTs);

  // Two taps within 2500ms reset interval and clear localStorage; next tap starts fresh
  advanceTime(1);
  clockPusher.emit('click');
  assert.equal(clockCtrl.getState().elapsedStartMs, startTs);
  clockPusher.emit('click');
  assert.equal(clockCtrl.getState().elapsedStartMs, 0);
  assert.equal(window.localStorage.getItem('tape_watch'), null);
  assert.equal(clockFace.classList.contains('elapsed-mode'), false);
  assert.equal(clockPusher.classList.contains('active'), false);
  advanceTime(1);
  clockPusher.emit('click');
  assert.ok(clockCtrl.getState().elapsedStartMs > startTs);
  clockCtrl.stopElapsedInterval(false);

  // Hotkey W starts/peeks, hold W (400ms) stops running interval, Shift+W still toggles stopwatch
  window.HTMLElement = class HTMLElement {};
  const downListeners = [];
  const upListeners = [];
  const origAdd = window.addEventListener;
  window.addEventListener = (t, fn) => {
    if (t === 'keydown') downListeners.push(fn);
    if (t === 'keyup') upListeners.push(fn);
    return origAdd?.(t, fn);
  };
  let wCalls = 0;
  let wStops = 0;
  let swCalls = 0;
  let hkElapsed = 0;
  const hidden = { classList: { contains: () => true } };
  const closed = { classList: { contains: () => false } };
  window.TapeBeta.hotkeys.bindHotkeys({
    el: { launcher: hidden, jamOverlay: closed, obsPopup: closed, qrPopup: closed, pastePrompt: closed, plSheet: closed, aboutSheet: closed, hotkeysSheet: closed, infoSheet: closed },
    getState: () => ({ clock: { elapsedStartMs: hkElapsed } }),
    actions: {
      tapClockElapsed: () => { wCalls++; if (!hkElapsed) hkElapsed = window.Date.now(); },
      stopClockElapsed: () => { wStops++; hkElapsed = 0; },
      toggleStopwatch: () => { swCalls++; }
    }
  });
  const emitKey = (list, extra = {}) => {
    for (const fn of list) fn({ code: 'KeyW', key: 'w', metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, repeat: false, preventDefault() {}, ...extra });
  };
  // 1. Hold W while OFF starts interval and does NOT stop it
  emitKey(downListeners);
  advanceTime(450);
  emitKey(upListeners);
  assert.equal(wCalls, 1);
  assert.equal(wStops, 0);
  assert.ok(hkElapsed > 0);
  // 2. Short tap W while running only peeks
  emitKey(downListeners);
  advanceTime(100);
  emitKey(upListeners);
  advanceTime(500);
  assert.equal(wCalls, 2);
  assert.equal(wStops, 0);
  // 3. Hold W (>=400ms) while running stops interval
  emitKey(downListeners);
  advanceTime(420);
  emitKey(upListeners);
  assert.equal(wStops, 1);
  assert.equal(hkElapsed, 0);
  // 4. Shift+W still toggles stopwatch
  emitKey(downListeners, { key: 'W', shiftKey: true });
  assert.equal(swCalls, 1);
});

test('[beta/index.html] tapping idle crown toggles one-hand clock mode, ignores fine-mode hold, and persists in tape_prefs', () => {
  const html = readRepoFile('beta/index.html');
  assert.match(html, /id="clockCrown"[^>]*data-tip="Drag \/ Scroll: Timer · Click: 1-Hand"/);

  const { window, advanceTime } = loadPlayerModule('beta/index.html');
  window.Element = class Element {};
  const makeNode = () => {
    const cls = new Set();
    const attrs = new Map();
    const listeners = new Map();
    return {
      style: { setProperty() {} },
      classList: {
        add: (...ks) => ks.forEach((k) => cls.add(k)),
        remove: (...ks) => ks.forEach((k) => cls.delete(k)),
        toggle: (k, f) => (f === undefined ? (cls.has(k) ? (cls.delete(k), false) : (cls.add(k), true)) : (f ? cls.add(k) : cls.delete(k), Boolean(f))),
        contains: (k) => cls.has(k)
      },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => attrs.get(k) ?? null,
      querySelector: () => null,
      querySelectorAll: () => [],
      setPointerCapture() {},
      hasPointerCapture: () => false,
      releasePointerCapture() {},
      contains: () => false,
      addEventListener: (t, fn) => { if (!listeners.has(t)) listeners.set(t, []); listeners.get(t).push(fn); },
      emit: (t, ev = {}) => { for (const fn of listeners.get(t) || []) fn({ type: t, stopPropagation() {}, preventDefault() {}, button: 0, pointerType: 'touch', ...ev }); }
    };
  };

  const winListeners = new Map();
  const origAddWin = window.addEventListener.bind(window);
  window.addEventListener = (t, fn, opts) => {
    if (!winListeners.has(t)) winListeners.set(t, []);
    winListeners.get(t).push(fn);
    return origAddWin(t, fn, opts);
  };
  const emitWin = (t, ev = {}) => {
    for (const fn of winListeners.get(t) || []) fn({ type: t, stopPropagation() {}, preventDefault() {}, ...ev });
  };

  const toasts = [];
  const clockFace = makeNode();
  const clockCrown = makeNode();
  const state = {
    curVolume: 1, mode: 0, shuffleOn: false, loopOn: false, radioOn: false, chimeOn: false,
    bgNoiseOn: false, bgNoiseVol: 0.35, spatialMode: 0, audioBalance: 0, eqX: 0, eqY: 0,
    minimalView: false, appClean: false, minimalPinned: false, initClockPref: false, initCalPref: false, initOneHandPref: false,
    bgMode: 'color', bgLastColorHue: null, radioOffsetMs: 0, ambient: { purr: { on: false, vol: 0.35 }, fire: { on: false, vol: 0.35 } }
  };
  const ctx = {
    el: {
      analogClock: makeNode(), clockFace, clockHandH: makeNode(), clockHandM: makeNode(),
      clockHandHOffset: makeNode(), clockHandMOffset: makeNode(), clockCrown, clockPusher: makeNode(),
      clockTimerDot: makeNode(), ambientWidgets: makeNode(), eqPad: makeNode(), audio: { volume: 1 }
    },
    KEYS: { prefs: 'tape_prefs', watch: 'tape_watch', timerNotes: 'tape_timer_notes' },
    MODES: { MODE_NORMAL: 0, MODE_RANDOM_PLUS: 1, MODE_RADIO: 2 },
    state,
    ui: { showToast: (m) => toasts.push(m), showTimerNoteToast() {}, setTip: (n, t) => n?.setAttribute?.('data-tip', t) },
    player: { getTargetAudioVolume: () => 1 },
    sound: { getSharedAudioCtx: () => null, rampAudioVolume() {}, syncBgNoiseVolume() {}, showSheetPulse() {}, handleBgTap() {} },
    timers: { formatStopwatch: (s) => String(s) }
  };
  const libStorage = window.TapeBeta.libraryStorage.createLibraryStorage(ctx);
  ctx.library = libStorage;
  const clockCtrl = window.TapeBeta.clock.createClockController(ctx);
  ctx.clock = clockCtrl;
  clockCtrl.bindEvents();
  clockCtrl.setAnalogClock(true, false);

  // 1. First tap on hidden crown reveals ONLY crown without toggling One-Hand mode; second tap turns it ON
  clockCrown.emit('pointerdown', { pointerId: 1, clientY: 100 });
  emitWin('pointerup', { pointerId: 1, clientY: 100 });
  assert.equal(clockCrown.classList.contains('shown'), true);
  assert.equal(ctx.el.clockPusher.classList.contains('shown'), false);
  assert.equal(clockCtrl.getState().oneHandOn, false);
  clockCrown.emit('pointerdown', { pointerId: 10, clientY: 100 });
  emitWin('pointerup', { pointerId: 10, clientY: 100 });
  assert.equal(clockCtrl.getState().oneHandOn, true);
  assert.equal(clockFace.classList.contains('one-hand'), true);
  assert.equal(toasts[toasts.length - 1], 'Clock: One-Hand');
  assert.equal(JSON.parse(window.localStorage.getItem('tape_prefs')).clock.oneHand, true);

  // 2. Holding crown into fine mode (>=550ms) without dragging does NOT toggle One-Hand mode
  clockCrown.emit('pointerdown', { pointerId: 2, clientY: 100 });
  advanceTime(600);
  emitWin('pointerup', { pointerId: 2, clientY: 100 });
  assert.equal(clockCtrl.getState().oneHandOn, true);
  assert.equal(clockFace.classList.contains('one-hand'), true);
  assert.equal(toasts[toasts.length - 1], 'Timer: Off');

  // 3. Second short tap turns One-Hand mode OFF and omits oneHand from tape_prefs.clock
  clockCrown.emit('pointerdown', { pointerId: 3, clientY: 100 });
  emitWin('pointerup', { pointerId: 3, clientY: 100 });
  assert.equal(clockCtrl.getState().oneHandOn, false);
  assert.equal(clockFace.classList.contains('one-hand'), false);
  assert.equal(toasts[toasts.length - 1], 'Clock: Standard');
  assert.equal('oneHand' in (JSON.parse(window.localStorage.getItem('tape_prefs')).clock || {}), false);

  // 4. Active timer: tapping crown arms timer cancel and does NOT toggle One-Hand mode
  clockCrown.emit('pointerdown', { pointerId: 4, clientY: 100 });
  emitWin('pointermove', { pointerId: 4, clientY: 116 });
  emitWin('pointerup', { pointerId: 4, clientY: 116 });
  assert.ok(clockCtrl.getState().clockTimerEndMs > 0);
  clockCrown.emit('pointerdown', { pointerId: 5, clientY: 100 });
  emitWin('pointerup', { pointerId: 5, clientY: 100 });
  assert.equal(clockCtrl.getState().oneHandOn, false);
  assert.equal(toasts[toasts.length - 1], 'Tap crown again to cancel timer');

  // 5. Fresh loadPrefs restores oneHand from tape_prefs
  const fresh = loadPlayerModule('beta/index.html');
  fresh.window.localStorage.setItem('tape_prefs', JSON.stringify({ clock: true, oneHand: true }));
  const freshFace = makeNode();
  const freshState = { ...state, initClockPref: false, initCalPref: false, initOneHandPref: false };
  const freshCtx = {
    ...ctx,
    el: { ...ctx.el, clockFace: freshFace },
    state: freshState
  };
  const freshLib = fresh.window.TapeBeta.libraryStorage.createLibraryStorage(freshCtx);
  freshCtx.library = freshLib;
  const freshClock = fresh.window.TapeBeta.clock.createClockController(freshCtx);
  freshCtx.clock = freshClock;
  freshLib.loadPrefs();
  assert.equal(freshState.initOneHandPref, true);
  freshClock.setOneHandClock(freshState.initOneHandPref, false);
  assert.equal(freshClock.getState().oneHandOn, true);
  assert.equal(freshFace.classList.contains('one-hand'), true);
});

test('[beta/index.html] sleep timer smoothly dims Warm Lamp to 0 and suspends Wake Lock on finish, restoring on cancel', () => {
  const { api, window, advanceTime } = loadPlayerModule('beta/index.html');
  /** @type {Array<{ level: number, opts: any }>} */
  const lampCalls = [];
  const state = {
    curIdx: 0,
    curVolume: 0.8,
    bgNoiseOn: false,
    sleepEndMs: 0,
    sleepTotalMs: 0,
    sleepPreset: '0',
    sleepEndOfTrack: false,
    sleepWaitReturn: false,
    uiHidden: false,
    chimeOn: false,
    ambient: { purr: { on: false }, fire: { on: false } }
  };
  api.el.audio.src = 'blob:track';
  api.el.audio.paused = false;
  api.el.audio.currentTime = 0;
  api.el.audio.volume = 0.8;
  const timers = window.TapeBeta.timers.createTimersController({
    el: api.el,
    KEYS: { sleepTs: 'tape_sleep_ts' },
    state,
    ui: {
      setTip() {},
      showToast() {},
      setLampLevel: (level, opts) => lampCalls.push({ level, opts })
    },
    player: { getTrackDuration: () => 100 },
    modes: { syncAudioLoopToRadio() {}, exitRadioIfActive() {} },
    sound: {
      rampAudioVolume() {},
      setBgNoise() {},
      setAmbient() {},
      cancelAudioDuck() {},
      suppressKeepaliveForSleep() {}
    }
  });

  // 15m timer starts at 1, dims to ~0.55 halfway, and finishes at 0 with suspendWakeLock without flashing back to 1
  timers.setSleepTimer(15);
  assert.equal(lampCalls[lampCalls.length - 1].level, 1);

  advanceTime(7.5 * 60 * 1000);
  const midLevel = lampCalls[lampCalls.length - 1].level;
  assert.ok(midLevel > 0.5 && midLevel < 0.6, `Expected ~0.555 lamp level at halfway, got ${midLevel}`);

  lampCalls.length = 0;
  advanceTime(7.5 * 60 * 1000 + 6100);
  const firstZeroIdx = lampCalls.findIndex((c) => c.level === 0);
  assert.ok(firstZeroIdx >= 0, 'Expected lamp level to reach 0 on finish');
  const lastFinish = lampCalls[lampCalls.length - 1];
  assert.equal(lastFinish.level, 0);
  assert.equal(lastFinish.opts?.suspendWakeLock, true);
  assert.equal(lampCalls.slice(firstZeroIdx).some((c) => c.level > 0), false, 'Lamp must never flash back above 0 during finish');

  // Cancelling an active timer restores lamp brightness to 1
  lampCalls.length = 0;
  timers.setSleepTimer(15);
  advanceTime(5 * 60 * 1000);
  timers.clearSleepTimer({ silent: false });
  assert.equal(lampCalls[lampCalls.length - 1].level, 1);

  // End-of-track timer tracks remaining fraction of track duration
  lampCalls.length = 0;
  api.el.audio.currentTime = 50;
  timers.setSleepTimer('end');
  const endMidLevel = lampCalls[lampCalls.length - 1].level;
  assert.ok(endMidLevel > 0.5 && endMidLevel < 0.6, `Expected ~0.555 lamp level at 50% track, got ${endMidLevel}`);
  timers.clearSleepTimer({ silent: true });
});

test('[beta/index.html] dragging 2-o-clock pusher up or up-left rewinds interval in 10m steps up to -60m with CCW hand preview', () => {
  const html = readRepoFile('beta/index.html');
  assert.match(html, /id="clockPusher"[^>]*data-tip="Tap: Start \(W\) · Drag: -10\.\.60m · Hold: Presence"/);

  const { window, advanceTime } = loadPlayerModule('beta/index.html');
  window.Element = class Element {};
  const makeNode = () => {
    const cls = new Set();
    const attrs = new Map();
    const listeners = new Map();
    return {
      style: { transform: '' },
      classList: {
        add: (...ks) => ks.forEach((k) => cls.add(k)),
        remove: (...ks) => ks.forEach((k) => cls.delete(k)),
        toggle: (k, f) => (f === undefined ? (cls.has(k) ? (cls.delete(k), false) : (cls.add(k), true)) : (f ? cls.add(k) : cls.delete(k), Boolean(f))),
        contains: (k) => cls.has(k)
      },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => attrs.get(k) ?? null,
      querySelectorAll: () => [],
      setPointerCapture() {},
      hasPointerCapture: () => false,
      releasePointerCapture() {},
      addEventListener: (t, fn) => { if (!listeners.has(t)) listeners.set(t, []); listeners.get(t).push(fn); },
      emit: (t, ev = {}) => { for (const fn of listeners.get(t) || []) fn({ type: t, stopPropagation() {}, preventDefault() {}, button: 0, pointerType: 'touch', ...ev }); }
    };
  };

  const winListeners = new Map();
  const origAddWin = window.addEventListener.bind(window);
  window.addEventListener = (t, fn, opts) => {
    if (!winListeners.has(t)) winListeners.set(t, []);
    winListeners.get(t).push(fn);
    return origAddWin(t, fn, opts);
  };
  const emitWin = (t, ev = {}) => {
    for (const fn of winListeners.get(t) || []) fn({ type: t, stopPropagation() {}, preventDefault() {}, ...ev });
  };

  const makeSegGroup = (count = 6) => {
    const segs = Array.from({ length: count }, () => makeNode());
    return Object.assign(makeNode(), {
      segs,
      querySelectorAll: () => segs,
      litCount: () => segs.filter((s) => s.classList.contains('lit')).length
    });
  };

  const clockFace = makeNode();
  const clockSegH = makeSegGroup(3);
  const clockSegM = makeSegGroup(6);
  const clockHandMOffset = makeNode();
  const clockHandHOffset = makeNode();
  const clockPusher = makeNode();
  const toasts = [];
  const pulses = [];

  const clockCtrl = window.TapeBeta.clock.createClockController({
    el: {
      analogClock: makeNode(), clockFace, clockHandH: makeNode(), clockHandM: makeNode(),
      clockSegH, clockSegM,
      clockHandHOffset, clockHandMOffset, clockCrown: makeNode(), clockPusher,
      ambientWidgets: makeNode(), eqPad: makeNode()
    },
    KEYS: { watch: 'tape_watch', timerNotes: 'tape_timer_notes' },
    state: { ambient: { purr: { on: false } } },
    ui: { showToast: (m) => toasts.push(m), showTimerNoteToast() {}, setTip: (n, t) => n?.setAttribute?.('data-tip', t) },
    player: { getTargetAudioVolume: () => 1 },
    sound: { getSharedAudioCtx: () => null, rampAudioVolume() {}, syncBgNoiseVolume() {}, showSheetPulse: (l) => pulses.push(l), handleBgTap() {} },
    timers: { formatStopwatch: (s) => String(s) },
    library: { savePrefs() {} }
  });
  clockCtrl.bindEvents();
  clockCtrl.setAnalogClock(true, false);

  // 1. Live visual preview from OFF: drag up-left (-27, -47) -> -30m CCW, elapsed-mode & 3 min segs light up BEFORE release
  clockPusher.emit('pointerdown', { pointerId: 1, clientX: 200, clientY: 200 });
  emitWin('pointermove', { pointerId: 1, clientX: 173, clientY: 153 });
  assert.equal(clockPusher.classList.contains('dragging'), true);
  assert.equal(clockFace.classList.contains('elapsed-mode'), true);
  assert.equal(clockSegM.litCount(), 3);
  assert.equal(clockHandMOffset.style.transform, 'rotate(-180deg)');
  assert.equal(clockHandHOffset.style.transform, 'rotate(-15deg)');
  assert.equal(pulses[pulses.length - 1], '-30m');

  const elapsedModeToggles = [];
  const origToggle = clockFace.classList.toggle;
  clockFace.classList.toggle = (k, f) => {
    if (k === 'elapsed-mode') elapsedModeToggles.push(Boolean(f));
    return origToggle(k, f);
  };
  emitWin('pointerup', { pointerId: 1, clientX: 173, clientY: 153 });
  clockFace.classList.toggle = origToggle;
  assert.equal(elapsedModeToggles.includes(false), false, 'elapsed-mode must stay lit while hands return');
  assert.equal(clockPusher.classList.contains('dragging'), false);
  assert.equal(clockHandMOffset.style.transform, 'rotate(0deg)');
  assert.equal(clockHandHOffset.style.transform, 'rotate(0deg)');
  const firstStart = clockCtrl.getState().elapsedStartMs;
  assert.ok(firstStart > 0);
  assert.equal(clockCtrl.computeElapsedSegments().minLit, 3);
  assert.equal(JSON.parse(window.localStorage.getItem('tape_watch'))?.elapsed, firstStart);
  assert.equal(toasts[toasts.length - 1], 'Interval: 30m');

  // 2. While running (30m), dragging up-left or scrolling wheel is ignored so interval cannot be overwritten accidentally
  advanceTime(1);
  clockPusher.emit('pointerdown', { pointerId: 2, clientX: 200, clientY: 200 });
  emitWin('pointermove', { pointerId: 2, clientX: 191, clientY: 184 });
  assert.equal(clockPusher.classList.contains('dragging'), false);
  assert.equal(clockHandMOffset.style.transform, 'rotate(0deg)');
  emitWin('pointerup', { pointerId: 2, clientX: 191, clientY: 184 });
  assert.equal(clockCtrl.getState().elapsedStartMs, firstStart);
  clockPusher.emit('wheel', { deltaY: -100 });
  assert.equal(clockHandMOffset.style.transform, 'rotate(0deg)');
  assert.equal(clockCtrl.getState().elapsedStartMs, firstStart);

  // 3. After reset, dragging straight up beyond max (dy = -250) clamps to -60m from "now", live-switching to hour phase (1h)
  clockCtrl.stopElapsedInterval(false);
  advanceTime(1);
  clockPusher.emit('pointerdown', { pointerId: 3, clientX: 200, clientY: 200 });
  emitWin('pointermove', { pointerId: 3, clientX: 200, clientY: -50 });
  assert.equal(clockHandMOffset.style.transform, 'rotate(-360deg)');
  assert.equal(clockHandHOffset.style.transform, 'rotate(-30deg)');
  assert.equal(clockFace.classList.contains('elapsed-hours'), true);
  assert.equal(clockSegH.litCount(), 1);
  assert.equal(pulses[pulses.length - 1], '-60m');

  emitWin('pointerup', { pointerId: 3, clientX: 200, clientY: -50 });
  const shiftedSeg = clockCtrl.computeElapsedSegments();
  assert.equal(shiftedSeg.hoursPhase, true);
  assert.equal(shiftedSeg.hourLit, 1);
  assert.equal(toasts[toasts.length - 1], 'Interval: 1h');

  // 4. Reset, then drag up-left and back to 0m -> turns live preview back OFF and does NOT start interval
  clockCtrl.stopElapsedInterval(false);
  advanceTime(1);
  clockPusher.emit('pointerdown', { pointerId: 4, clientX: 200, clientY: 200 });
  emitWin('pointermove', { pointerId: 4, clientX: 173, clientY: 153 });
  assert.equal(clockFace.classList.contains('elapsed-mode'), true);
  assert.equal(clockHandMOffset.style.transform, 'rotate(-180deg)');
  emitWin('pointermove', { pointerId: 4, clientX: 200, clientY: 200 });
  assert.equal(clockFace.classList.contains('elapsed-mode'), false);
  assert.equal(clockHandMOffset.style.transform, 'rotate(0deg)');
  emitWin('pointerup', { pointerId: 4, clientX: 200, clientY: 200 });
  assert.equal(clockCtrl.getState().elapsedStartMs, 0);
  assert.equal(window.localStorage.getItem('tape_watch'), null);

  // 5. Cancelled drag restores hands AND turns live elapsed-mode preview back OFF
  advanceTime(1);
  clockPusher.emit('pointerdown', { pointerId: 5, clientX: 200, clientY: 200 });
  emitWin('pointermove', { pointerId: 5, clientX: 173, clientY: 153 });
  assert.equal(clockFace.classList.contains('elapsed-mode'), true);
  assert.equal(clockHandMOffset.style.transform, 'rotate(-180deg)');
  emitWin('pointercancel', { pointerId: 5, clientX: 173, clientY: 153 });
  assert.equal(clockFace.classList.contains('elapsed-mode'), false);
  assert.equal(clockHandMOffset.style.transform, 'rotate(0deg)');
  assert.equal(clockHandHOffset.style.transform, 'rotate(0deg)');
  assert.equal(clockCtrl.getState().elapsedStartMs, 0);

  // 6. Desktop wheel up (-20m) then down (-10m) from OFF commits 10m (minLit === 1); wheel while running is ignored
  clockPusher.emit('wheel', { deltaY: -100 });
  clockPusher.emit('wheel', { deltaY: -100 });
  assert.equal(clockFace.classList.contains('elapsed-mode'), true);
  assert.equal(clockHandMOffset.style.transform, 'rotate(-120deg)');
  assert.equal(clockSegM.litCount(), 2);
  clockPusher.emit('wheel', { deltaY: 100 });
  assert.equal(clockHandMOffset.style.transform, 'rotate(-60deg)');
  assert.equal(clockSegM.litCount(), 1);
  advanceTime(700);
  assert.equal(clockHandMOffset.style.transform, 'rotate(0deg)');
  assert.equal(clockCtrl.computeElapsedSegments().minLit, 1);
  const wheelStart = clockCtrl.getState().elapsedStartMs;
  clockPusher.emit('wheel', { deltaY: -100 });
  assert.equal(clockHandMOffset.style.transform, 'rotate(0deg)');
  assert.equal(clockCtrl.getState().elapsedStartMs, wheelStart);
});

test('[beta/index.html] tape_watch persists elapsed interval and crown timer with note, migrates legacy tape_elapsed_ts, and discards expired timer on boot', () => {
  const { window, advanceTime } = loadPlayerModule('beta/index.html');
  window.Element = class Element {};
  const makeNode = () => {
    const cls = new Set();
    const attrs = new Map();
    const listeners = new Map();
    return {
      style: { transform: '' },
      classList: {
        add: (...ks) => ks.forEach((k) => cls.add(k)),
        remove: (...ks) => ks.forEach((k) => cls.delete(k)),
        toggle: (k, f) => (f === undefined ? (cls.has(k) ? (cls.delete(k), false) : (cls.add(k), true)) : (f ? cls.add(k) : cls.delete(k), Boolean(f))),
        contains: (k) => cls.has(k)
      },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => attrs.get(k) ?? null,
      querySelectorAll: () => [],
      setPointerCapture() {},
      hasPointerCapture: () => false,
      releasePointerCapture() {},
      addEventListener: (t, fn) => { if (!listeners.has(t)) listeners.set(t, []); listeners.get(t).push(fn); },
      emit: (t, ev = {}) => { for (const fn of listeners.get(t) || []) fn({ type: t, stopPropagation() {}, preventDefault() {}, button: 0, pointerType: 'mouse', ...ev }); }
    };
  };

  const winListeners = new Map();
  const origAddWin = window.addEventListener.bind(window);
  window.addEventListener = (t, fn, opts) => {
    if (!winListeners.has(t)) winListeners.set(t, []);
    winListeners.get(t).push(fn);
    return origAddWin(t, fn, opts);
  };
  const emitWin = (t, ev = {}) => {
    for (const fn of winListeners.get(t) || []) fn({ type: t, stopPropagation() {}, preventDefault() {}, ...ev });
  };

  const makeCtx = () => {
    const clockCrown = makeNode();
    const clockTimerDot = makeNode();
    const clockHandMOffset = makeNode();
    const clockHandHOffset = makeNode();
    return {
      clockCrown,
      clockTimerDot,
      ctx: {
        el: {
          analogClock: makeNode(), clockFace: makeNode(), clockHandH: makeNode(), clockHandM: makeNode(),
          clockHandHOffset, clockHandMOffset, clockCrown, clockPusher: makeNode(),
          clockTimerDot, ambientWidgets: makeNode(), eqPad: makeNode(), audio: { volume: 1 }
        },
        KEYS: { watch: 'tape_watch', timerNotes: 'tape_timer_notes' },
        state: { curVolume: 0, bgNoiseOn: false, bgNoiseVol: 0, fadingToPause: false, ambient: { purr: { on: false } } },
        ui: { showToast() {}, showTimerNoteToast() {}, setTip: (n, t) => n?.setAttribute?.('data-tip', t) },
        player: { getTargetAudioVolume: () => 0 },
        sound: { getSharedAudioCtx: () => null, rampAudioVolume() {}, syncBgNoiseVolume() {}, showSheetPulse() {}, handleBgTap() {} },
        timers: { formatStopwatch: (s) => String(s) },
        library: { savePrefs() {} }
      }
    };
  };

  // 1. Legacy tape_elapsed_ts migrates transparently into tape_watch and is deleted
  const legacyTs = window.Date.now() - 12 * 60000;
  window.localStorage.setItem('tape_elapsed_ts', String(legacyTs));
  const first = makeCtx();
  const ctrl1 = window.TapeBeta.clock.createClockController(first.ctx);
  ctrl1.bindEvents();
  assert.equal(ctrl1.getState().elapsedStartMs, legacyTs);
  assert.equal(window.localStorage.getItem('tape_elapsed_ts'), null);
  assert.equal(JSON.parse(window.localStorage.getItem('tape_watch')).elapsed, legacyTs);

  // 2. Crown timer (15m + note) coexists with elapsed inside tape_watch
  first.clockCrown.emit('pointerdown', { pointerId: 1, clientY: 100 });
  emitWin('pointermove', { pointerId: 1, clientY: 180 }); // preset step -> 15m (idx 5)
  emitWin('pointerup', { pointerId: 1, clientY: 180 });
  ctrl1.setClockTimerNote('tea ready');
  const savedAfterSet = JSON.parse(window.localStorage.getItem('tape_watch'));
  assert.equal(savedAfterSet.elapsed, legacyTs);
  assert.ok(savedAfterSet.timer && savedAfterSet.timer.end > window.Date.now());
  assert.equal(savedAfterSet.timer.note, 'tea ready');
  const expectedMins = savedAfterSet.timer.mins;
  const expectedEnd = savedAfterSet.timer.end;

  // 3. Fresh controller restores both elapsed and active timer (dot transform, note, ringing at expiry)
  advanceTime(2000);
  const second = makeCtx();
  const ctrl2 = window.TapeBeta.clock.createClockController(second.ctx);
  assert.equal(ctrl2.getState().elapsedStartMs, legacyTs);
  assert.equal(ctrl2.getState().clockTimerEndMs, expectedEnd);
  assert.equal(ctrl2.getState().clockTimerMins, expectedMins);
  assert.equal(ctrl2.getState().clockTimerNote, 'tea ready');
  assert.equal(second.clockTimerDot.classList.contains('active'), true);
  assert.match(second.clockTimerDot.style.transform, /^rotate\([\d.]+deg\)$/);

  // Alarm expiry removes timer from tape_watch while preserving elapsed
  advanceTime(Math.max(0, expectedEnd - window.Date.now()) + 600);
  assert.equal(ctrl2.getState().clockTimerRinging, true);
  const savedAfterAlarm = JSON.parse(window.localStorage.getItem('tape_watch'));
  assert.equal(savedAfterAlarm.elapsed, legacyTs);
  assert.equal(savedAfterAlarm.timer, undefined);

  // 4. Stopping elapsed deletes tape_watch cleanly
  ctrl2.stopElapsedInterval(false);
  assert.equal(window.localStorage.getItem('tape_watch'), null);

  // 5. Cold boot with expired timer discards it cleanly without ringing
  window.localStorage.setItem('tape_watch', JSON.stringify({
    timer: { end: window.Date.now() - 5000, mins: 10, note: 'stale' }
  }));
  const third = makeCtx();
  const ctrl3 = window.TapeBeta.clock.createClockController(third.ctx);
  assert.equal(ctrl3.getState().clockTimerEndMs, 0);
  assert.equal(ctrl3.getState().clockTimerRinging, false);
  assert.equal(window.localStorage.getItem('tape_watch'), null);
});

test('[beta/index.html] hidden crown and pusher zones reveal independently while dial tap reveals both', () => {
  const { window, advanceTime } = loadPlayerModule('beta/index.html');
  window.Element = class Element {};
  const makeNode = () => {
    const cls = new Set();
    const attrs = new Map();
    const listeners = new Map();
    return {
      style: { transform: '' },
      classList: {
        add: (...ks) => ks.forEach((k) => cls.add(k)),
        remove: (...ks) => ks.forEach((k) => cls.delete(k)),
        toggle: (k, f) => (f === undefined ? (cls.has(k) ? (cls.delete(k), false) : (cls.add(k), true)) : (f ? cls.add(k) : cls.delete(k), Boolean(f))),
        contains: (k) => cls.has(k)
      },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => attrs.get(k) ?? null,
      querySelectorAll: () => [],
      setPointerCapture() {},
      hasPointerCapture: () => false,
      releasePointerCapture() {},
      addEventListener: (t, fn) => { if (!listeners.has(t)) listeners.set(t, []); listeners.get(t).push(fn); },
      emit: (t, ev = {}) => { for (const fn of listeners.get(t) || []) fn({ type: t, stopPropagation() {}, preventDefault() {}, button: 0, pointerType: 'touch', ...ev }); }
    };
  };

  const winListeners = new Map();
  const origAddWin = window.addEventListener.bind(window);
  window.addEventListener = (t, fn, opts) => {
    if (!winListeners.has(t)) winListeners.set(t, []);
    winListeners.get(t).push(fn);
    return origAddWin(t, fn, opts);
  };
  const emitWin = (t, ev = {}) => {
    for (const fn of winListeners.get(t) || []) fn({ type: t, stopPropagation() {}, preventDefault() {}, ...ev });
  };

  const analogClock = makeNode();
  const clockCrown = makeNode();
  const clockPusher = makeNode();
  const clockCtrl = window.TapeBeta.clock.createClockController({
    el: {
      analogClock, clockFace: makeNode(), clockHandH: makeNode(), clockHandM: makeNode(),
      clockHandHOffset: makeNode(), clockHandMOffset: makeNode(), clockCrown, clockPusher,
      ambientWidgets: makeNode(), eqPad: makeNode()
    },
    KEYS: { watch: 'tape_watch', timerNotes: 'tape_timer_notes' },
    state: { ambient: { purr: { on: false } } },
    ui: { showToast() {}, showTimerNoteToast() {}, setTip: (n, t) => n?.setAttribute?.('data-tip', t) },
    player: { getTargetAudioVolume: () => 1 },
    sound: { getSharedAudioCtx: () => null, rampAudioVolume() {}, syncBgNoiseVolume() {}, showSheetPulse() {}, handleBgTap() {} },
    timers: { formatStopwatch: (s) => String(s) },
    library: { savePrefs() {} }
  });
  clockCtrl.bindEvents();
  clockCtrl.setAnalogClock(true, false);

  // 1. Tap hidden crown zone -> reveals ONLY crown, does not toggle One-Hand mode
  clockCrown.emit('pointerdown', { pointerId: 1, clientY: 100 });
  emitWin('pointerup', { pointerId: 1, clientY: 100 });
  assert.equal(clockCrown.classList.contains('shown'), true);
  assert.equal(clockPusher.classList.contains('shown'), false);
  assert.equal(clockCtrl.getState().oneHandOn, false);

  // Wait for auto-hide
  advanceTime(2600);
  assert.equal(clockCrown.classList.contains('shown'), false);

  // 2. Tap hidden pusher zone -> reveals ONLY pusher, does not start interval; second tap starts it
  clockPusher.emit('pointerdown', { pointerId: 2, clientX: 200, clientY: 200 });
  emitWin('pointerup', { pointerId: 2, clientX: 200, clientY: 200 });
  assert.equal(clockPusher.classList.contains('shown'), true);
  assert.equal(clockCrown.classList.contains('shown'), false);
  assert.equal(clockCtrl.getState().elapsedStartMs, 0);
  advanceTime(1);
  clockPusher.emit('click');
  assert.ok(clockCtrl.getState().elapsedStartMs > 0);
  clockCtrl.stopElapsedInterval(false);

  advanceTime(2600);
  assert.equal(clockPusher.classList.contains('shown'), false);

  // 3. Tap clock dial -> reveals BOTH crown and pusher
  analogClock.emit('click', { target: analogClock });
  assert.equal(clockCrown.classList.contains('shown'), true);
  assert.equal(clockPusher.classList.contains('shown'), true);

  advanceTime(2600);
  assert.equal(clockCrown.classList.contains('shown'), false);
  assert.equal(clockPusher.classList.contains('shown'), false);

  // 4. Direct drag from hidden pusher zone rewinds & starts interval while showing ONLY pusher
  clockPusher.emit('pointerdown', { pointerId: 3, clientX: 200, clientY: 200 });
  emitWin('pointermove', { pointerId: 3, clientX: 173, clientY: 153 });
  assert.equal(clockPusher.classList.contains('shown'), true);
  assert.equal(clockCrown.classList.contains('shown'), false);
  emitWin('pointerup', { pointerId: 3, clientX: 173, clientY: 153 });
  assert.ok(clockCtrl.getState().elapsedStartMs > 0);
  assert.equal(clockCtrl.computeElapsedSegments().minLit, 3);
  clockCtrl.stopElapsedInterval(false);
});

test('[beta/index.html] circular swipe and wheel on calendar rim previews day, weekday, and signed delta', () => {
  const html = readRepoFile('beta/index.html');
  assert.match(html, /id="clockCalDelta"/);

  const { window, advanceTime } = loadPlayerModule('beta/index.html', {
    nowMs: new Date(2026, 11, 30, 12, 0, 0).getTime()
  });
  window.Element = class Element {};
  const makeNode = () => {
    const cls = new Set();
    const attrs = new Map();
    const listeners = new Map();
    const node = {
      innerHTML: '',
      textContent: '',
      style: { transform: '' },
      classList: {
        add: (...ks) => ks.forEach((k) => cls.add(k)),
        remove: (...ks) => ks.forEach((k) => cls.delete(k)),
        toggle: (k, f) => (f === undefined ? (cls.has(k) ? (cls.delete(k), false) : (cls.add(k), true)) : (f ? cls.add(k) : cls.delete(k), Boolean(f))),
        contains: (k) => cls.has(k)
      },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => attrs.get(k) ?? null,
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 188, height: 188 }),
      querySelectorAll: () => [],
      setPointerCapture() {},
      hasPointerCapture: () => false,
      releasePointerCapture() {},
      addEventListener: (t, fn) => { if (!listeners.has(t)) listeners.set(t, []); listeners.get(t).push(fn); },
      emit: (t, ev = {}) => { for (const fn of listeners.get(t) || []) fn({ type: t, stopPropagation() {}, preventDefault() {}, button: 0, pointerType: 'touch', ...ev }); }
    };
    Object.setPrototypeOf(node, window.Element.prototype);
    return node;
  };

  const winListeners = new Map();
  const origAddWin = window.addEventListener.bind(window);
  window.addEventListener = (t, fn, opts) => {
    if (!winListeners.has(t)) winListeners.set(t, []);
    winListeners.get(t).push(fn);
    return origAddWin(t, fn, opts);
  };
  const emitWin = (t, ev = {}) => {
    for (const fn of winListeners.get(t) || []) fn({ type: t, stopPropagation() {}, preventDefault() {}, ...ev });
  };

  const analogClock = makeNode();
  const clockCalArc = makeNode();
  const clockCalDay = makeNode();
  const clockCalWeekday = makeNode();
  const clockCalDelta = makeNode();
  const calHit = makeNode();
  calHit.closest = (sel) => (sel === '.clock-cal-hit' ? calHit : null);

  const clockCtrl = window.TapeBeta.clock.createClockController({
    el: {
      analogClock, clockFace: makeNode(), clockHandH: makeNode(), clockHandM: makeNode(),
      clockHandHOffset: makeNode(), clockHandMOffset: makeNode(),
      clockCalArc, clockCalDay, clockCalWeekday, clockCalDelta,
      ambientWidgets: makeNode(), eqPad: makeNode()
    },
    KEYS: { watch: 'tape_watch', timerNotes: 'tape_timer_notes' },
    state: { ambient: { purr: { on: false } } },
    ui: { showToast() {}, showTimerNoteToast() {}, setTip: (n, t) => n?.setAttribute?.('data-tip', t) },
    player: { getTargetAudioVolume: () => 1 },
    sound: { getSharedAudioCtx: () => null, rampAudioVolume() {}, syncBgNoiseVolume() {}, showSheetPulse() {}, handleBgTap() {} },
    timers: { formatStopwatch: (s) => String(s) },
    library: { savePrefs() {} }
  });
  clockCtrl.bindEvents();
  clockCtrl.setAnalogClock(true, false);
  clockCtrl.setCalendarScale(true, false);

  // 1. Plain click shows today without delta, and inactive timer dot hit area does not intercept 12 o'clock taps
  const clockCss = readRepoFile('beta/css/clock.css');
  assert.match(clockCss, /\.clock-timer-dot-hit\s*\{[^}]*pointer-events:\s*none;/);
  assert.match(clockCss, /\.clock-timer-dot\.active \.clock-timer-dot-hit,[\s\S]*?pointer-events:\s*all;/);

  clockCalArc.emit('click', { target: calHit });
  assert.equal(clockCalDay.textContent, '30');
  assert.equal(clockCalWeekday.textContent, 'Wednesday');
  assert.equal(clockCalDelta.textContent, '');
  assert.equal(clockCalDelta.classList.contains('show'), false);

  // 1b. Real pointerdown -> pointerup tap (setPointerCapture may retarget click to clockCalArc)
  advanceTime(2500);
  assert.equal(clockCalDay.classList.contains('show'), false);
  clockCalArc.emit('pointerdown', { pointerId: 9, target: calHit, clientX: 94, clientY: 19 });
  clockCalArc.emit('pointerup', { pointerId: 9, target: clockCalArc, clientX: 94, clientY: 19 });
  assert.equal(clockCalDay.textContent, '30');
  assert.equal(clockCalWeekday.textContent, 'Wednesday');
  assert.equal(clockCalDay.classList.contains('show'), true);
  let retargetStopped = false;
  clockCalArc.emit('click', { target: clockCalArc, stopPropagation() { retargetStopped = true; } });
  assert.equal(retargetStopped, true);

  // 2. Clockwise rim drag (+3 days across month boundary: Dec 30 -> Jan 2)
  const cx = 94, cy = 94, r = 75;
  const ptAt = (deg) => {
    const rad = ((deg - 90) * Math.PI) / 180;
    return { clientX: cx + r * Math.cos(rad), clientY: cy + r * Math.sin(rad) };
  };
  const stepDeg = 360 / 31;
  const p0 = ptAt(0);
  const p1 = ptAt(stepDeg * 3);
  clockCalArc.emit('pointerdown', { pointerId: 10, target: calHit, ...p0 });
  emitWin('pointermove', { pointerId: 10, ...p1 });
  assert.equal(clockCalArc.classList.contains('scrubbing'), true);
  assert.equal(clockCalDay.textContent, '2');
  assert.equal(clockCalWeekday.textContent, 'Saturday');
  assert.equal(clockCalDelta.textContent, 'Jan · +3d');
  assert.equal(clockCalDelta.classList.contains('show'), true);
  assert.ok(clockCalArc.innerHTML.includes('clock-cal-seg trail'));
  assert.ok(clockCalArc.innerHTML.includes('clock-cal-seg selected'));

  // Release keeps preview for CAL_PREVIEW_MS then restores active week arc
  emitWin('pointerup', { pointerId: 10, ...p1 });
  assert.equal(clockCalArc.classList.contains('scrubbing'), false);
  assert.equal(clockCalDay.classList.contains('show'), true);
  advanceTime(2500);
  assert.equal(clockCalDay.classList.contains('show'), false);
  assert.equal(clockCalDelta.classList.contains('show'), false);
  assert.ok(!clockCalArc.innerHTML.includes('clock-cal-seg selected'));

  // 3. Counter-clockwise rim drag within same month (-4 days: Dec 30 -> Dec 26)
  const pNeg = ptAt(-stepDeg * 4);
  clockCalArc.emit('pointerdown', { pointerId: 11, target: calHit, ...p0 });
  emitWin('pointermove', { pointerId: 11, ...pNeg });
  assert.equal(clockCalDay.textContent, '26');
  assert.equal(clockCalWeekday.textContent, 'Saturday');
  assert.equal(clockCalDelta.textContent, '-4d');
  emitWin('pointerup', { pointerId: 11, ...pNeg });
  advanceTime(2500);

  // 4. Wheel scroll steps day offset forward and backward
  clockCalArc.emit('wheel', { target: calHit, deltaY: 100 });
  assert.equal(clockCalDay.textContent, '31');
  assert.equal(clockCalDelta.textContent, '+1d');
  clockCalArc.emit('wheel', { target: calHit, deltaY: -100 });
  assert.equal(clockCalDay.textContent, '30');
  assert.equal(clockCalDelta.textContent, 'today');
  advanceTime(2500);

  // 5. Unlimited multi-month winding (~6 months ahead) keeps SVG node count <= 31
  clockCalArc.emit('pointerdown', { pointerId: 12, target: calHit, ...ptAt(0) });
  for (let q = 1; q <= 24; q++) {
    emitWin('pointermove', { pointerId: 12, ...ptAt(q * 90) });
  }
  const sixMoSegCount = (clockCalArc.innerHTML.match(/clock-cal-seg/g) || []).length;
  assert.ok(sixMoSegCount >= 1 && sixMoSegCount <= 31, `expected <= 31 segments, got ${sixMoSegCount}`);
  assert.match(clockCalDelta.textContent, /^[A-Z][a-z]{2} · \+18[23]d$/);
  // Continue winding past 1 full year (24 -> 48 quarter-turns = 12 revolutions = +365d)
  for (let q = 25; q <= 48; q++) {
    emitWin('pointermove', { pointerId: 12, ...ptAt(q * 90) });
  }
  assert.equal(clockCalDay.textContent, '30');
  assert.equal(clockCalWeekday.textContent, "Thu · Dec '27");
  assert.equal(clockCalDelta.textContent, '+365d');
  emitWin('pointerup', { pointerId: 12, ...ptAt(0) });
  advanceTime(2500);
});

test('[beta/index.html] winding ticks + haptics on crown/pusher and Away toast only on demand (decoupled from chime)', () => {
  const { window, advanceTime, oscillatorLog } = loadPlayerModule('beta/index.html');
  window.Element = class Element {};
  const vibLog = [];
  window.navigator.vibrate = (ms) => { vibLog.push(ms); return true; };
  const ac = new window.AudioContext();

  const makeNode = () => {
    const cls = new Set();
    const attrs = new Map();
    const listeners = new Map();
    const node = {
      innerHTML: '',
      textContent: '',
      style: { transform: '' },
      classList: {
        add: (...ks) => ks.forEach((k) => cls.add(k)),
        remove: (...ks) => ks.forEach((k) => cls.delete(k)),
        toggle: (k, f) => (f === undefined ? (cls.has(k) ? (cls.delete(k), false) : (cls.add(k), true)) : (f ? cls.add(k) : cls.delete(k), Boolean(f))),
        contains: (k) => cls.has(k)
      },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => attrs.get(k) ?? null,
      querySelectorAll: () => [],
      setPointerCapture() {},
      hasPointerCapture: () => false,
      releasePointerCapture() {},
      addEventListener: (t, fn) => { if (!listeners.has(t)) listeners.set(t, []); listeners.get(t).push(fn); },
      emit: (t, ev = {}) => { for (const fn of listeners.get(t) || []) fn({ type: t, stopPropagation() {}, preventDefault() {}, button: 0, pointerType: 'touch', ...ev }); }
    };
    Object.setPrototypeOf(node, window.Element.prototype);
    return node;
  };

  const winListeners = new Map();
  const origAddWin = window.addEventListener.bind(window);
  window.addEventListener = (t, fn, opts) => {
    if (!winListeners.has(t)) winListeners.set(t, []);
    winListeners.get(t).push(fn);
    return origAddWin(t, fn, opts);
  };
  const emitWin = (t, ev = {}) => {
    for (const fn of winListeners.get(t) || []) fn({ type: t, stopPropagation() {}, preventDefault() {}, ...ev });
  };

  const toasts = [];
  const clockCrown = makeNode();
  const clockPusher = makeNode();
  const launcher = makeNode();
  launcher.classList.add('hidden');
  const el = {
    launcher, analogClock: makeNode(), clockFace: makeNode(), clockHandH: makeNode(), clockHandM: makeNode(),
    clockHandHOffset: makeNode(), clockHandMOffset: makeNode(), clockCrown, clockPusher,
    ambientWidgets: makeNode(), eqPad: makeNode(),
    pasteApplyBtn: makeNode(), pasteCancelBtn: makeNode(), qrActiveOnlyChk: makeNode(),
    qrCopyBtn: makeNode(), qrShareZipBtn: makeNode(), qrShareSessionBtn: makeNode(),
    qrSharePrefsBtn: makeNode(), qrCloseBtn: makeNode(), qrPopup: makeNode(),
    prefsApplyBtn: makeNode(), prefsCancelBtn: makeNode(), prefsCloseBtn: makeNode(), prefsPrompt: makeNode()
  };
  const clockCtrl = window.TapeBeta.clock.createClockController({
    el,
    KEYS: { watch: 'tape_watch', timerNotes: 'tape_timer_notes' },
    state: { ambient: { purr: { on: false } } },
    ui: { showToast: (m) => toasts.push(m), showTimerNoteToast() {}, setTip: (n, t) => n?.setAttribute?.('data-tip', t) },
    player: { getTargetAudioVolume: () => 1 },
    sound: { getSharedAudioCtx: () => ac, rampAudioVolume() {}, syncBgNoiseVolume() {}, showSheetPulse() {}, handleBgTap() {} },
    timers: { formatStopwatch: (s) => String(s) },
    library: { savePrefs() {} }
  });
  clockCtrl.bindEvents();
  clockCtrl.setAnalogClock(true, false);

  // 1. Crown preset wheel emits mechanical tick (2 oscillators) + haptic
  const oscBeforeCrown = oscillatorLog.length;
  const vibBeforeCrown = vibLog.length;
  clockCrown.emit('wheel', { deltaY: 100 });
  assert.ok(oscillatorLog.length >= oscBeforeCrown + 2, 'crown preset wheel should play mechanical tick');
  assert.ok(vibLog.length > vibBeforeCrown, 'crown preset wheel should vibrate');

  // 2. Crown fine mode (Shift+wheel) emits fine tick
  const oscBeforeFine = oscillatorLog.length;
  clockCrown.emit('wheel', { deltaY: 100, shiftKey: true });
  assert.ok(oscillatorLog.length >= oscBeforeFine + 2, 'crown fine wheel should play fine tick');

  // 3. Pusher drag and wheel emit pusher ticks + haptics
  const oscBeforePusher = oscillatorLog.length;
  const vibBeforePusher = vibLog.length;
  clockPusher.emit('pointerdown', { pointerId: 1, clientX: 200, clientY: 200 });
  emitWin('pointermove', { pointerId: 1, clientX: 185, clientY: 175 });
  assert.ok(oscillatorLog.length >= oscBeforePusher + 2, 'pusher rewind drag should play mechanical tick');
  assert.ok(vibLog.length > vibBeforePusher, 'pusher rewind drag should vibrate');
  emitWin('pointerup', { pointerId: 1, clientX: 185, clientY: 175 });
  clockCtrl.stopElapsedInterval(false);

  const oscBeforePusherWheel = oscillatorLog.length;
  clockPusher.emit('wheel', { deltaY: -100 });
  assert.ok(oscillatorLog.length >= oscBeforePusherWheel + 2, 'pusher wheel should play mechanical tick');
  advanceTime(700);
  clockCtrl.stopElapsedInterval(false);

  // 4. Away toast via share-io: NEVER auto-shown even with chimeOn: true
  window.TapeBeta.shareIo.bindShareAndLifecycleEvents({
    el,
    state: { chimeOn: true },
    ui: { showToast: (m) => toasts.push(m), onToastHostVisible() {} },
    timers: { updateSleepBarUI() {} },
    sound: { scheduleHalfHourChime() {} },
    clock: { onReturnFocus() {}, recordAwayDuration: (sec) => clockCtrl.recordAwayDuration(sec) },
    library: { persistCurrentProgress() {} }
  });
  toasts.length = 0;
  emitWin('blur');
  advanceTime(25 * 60 * 1000);
  emitWin('focus');
  assert.equal(toasts.some((m) => String(m).includes('Away')), false, 'must never auto-show Away toast on return');

  // Micro-blur (< 60s) must not overwrite recorded 25m away duration
  emitWin('blur');
  advanceTime(10 * 1000);
  emitWin('focus');

  // Tapping hidden pusher reveals Away · 25m without clearing it
  clockPusher.classList.remove('shown');
  clockPusher.emit('pointerdown', { pointerId: 2, clientX: 200, clientY: 200 });
  emitWin('pointerup', { pointerId: 2, clientX: 200, clientY: 200 });
  assert.equal(toasts[toasts.length - 1], 'Away · 25m');

  // Starting backward drag also surfaces Away · 25m; committing clears it
  toasts.length = 0;
  clockPusher.emit('pointerdown', { pointerId: 3, clientX: 200, clientY: 200 });
  emitWin('pointermove', { pointerId: 3, clientX: 185, clientY: 175 });
  assert.equal(toasts[0], 'Away · 25m');
  emitWin('pointerup', { pointerId: 3, clientX: 185, clientY: 175 });
  clockCtrl.stopElapsedInterval(false);

  // Next pusher tap after consuming shows plain Interval: 0m
  toasts.length = 0;
  clockCtrl.tapElapsedPusher();
  assert.equal(toasts[toasts.length - 1], 'Interval: 0m');
  clockCtrl.stopElapsedInterval(false);

  // 5. Recording 18m away and tapping visible pusher shows combined Interval + Away and consumes it
  clockCtrl.recordAwayDuration(18 * 60);
  toasts.length = 0;
  clockCtrl.tapElapsedPusher();
  assert.equal(toasts[toasts.length - 1], 'Interval: 0m · Away 18m');
  toasts.length = 0;
  clockCtrl.tapElapsedPusher();
  assert.equal(toasts[toasts.length - 1], 'Interval · 0m · Tap again to reset');
  clockCtrl.stopElapsedInterval(false);

  // 6. Away duration expires after 15 minutes
  clockCtrl.recordAwayDuration(20 * 60);
  advanceTime(16 * 60 * 1000);
  toasts.length = 0;
  clockCtrl.tapElapsedPusher();
  assert.equal(toasts[toasts.length - 1], 'Interval: 0m');
});

test('[beta/index.html] holding 2-o-clock pusher for 450ms opens Presence without disturbing elapsed interval', () => {
  const { window, advanceTime } = loadPlayerModule('beta/index.html');
  window.Element = class Element {};
  const makeNode = () => {
    const cls = new Set();
    const attrs = new Map();
    const listeners = new Map();
    return {
      style: { transform: '' },
      classList: {
        add: (...ks) => ks.forEach((k) => cls.add(k)),
        remove: (...ks) => ks.forEach((k) => cls.delete(k)),
        toggle: (k, f) => (f === undefined ? (cls.has(k) ? (cls.delete(k), false) : (cls.add(k), true)) : (f ? cls.add(k) : cls.delete(k), Boolean(f))),
        contains: (k) => cls.has(k)
      },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => attrs.get(k) ?? null,
      querySelectorAll: () => [],
      addEventListener: (t, fn) => {
        if (!listeners.has(t)) listeners.set(t, []);
        listeners.get(t).push(fn);
      },
      emit: (t, ev = {}) => {
        for (const fn of listeners.get(t) || []) fn({ preventDefault() {}, stopPropagation() {}, ...ev });
      },
      hasPointerCapture: () => false,
      setPointerCapture() {},
      releasePointerCapture() {}
    };
  };

  const winListeners = new Map();
  const prevAdd = window.addEventListener;
  window.addEventListener = (t, fn) => {
    if (!winListeners.has(t)) winListeners.set(t, []);
    winListeners.get(t).push(fn);
  };
  const emitWin = (t, ev = {}) => {
    for (const fn of winListeners.get(t) || []) fn({ preventDefault() {}, stopPropagation() {}, ...ev });
  };

  const clockPusher = makeNode();
  const toasts = [];
  const haptics = [];
  let tapperOpens = 0;
  window.navigator.vibrate = (ms) => { haptics.push(ms); return true; };

  const clockCtrl = window.TapeBeta.clock.createClockController({
    el: {
      analogClock: makeNode(), clockFace: makeNode(), clockHandH: makeNode(), clockHandM: makeNode(),
      clockSegH: makeNode(), clockSegM: makeNode(), clockHandHOffset: makeNode(), clockHandMOffset: makeNode(),
      clockCrown: makeNode(), clockPusher, ambientWidgets: makeNode(), eqPad: makeNode()
    },
    ICONS: {},
    state: { curVolume: 1, bgNoiseOn: false, bgNoiseVol: 0.35, ambient: { purr: { on: false, vol: 0.35 }, fire: { on: false, vol: 0.35 } } },
    ui: { showToast: (msg) => toasts.push(msg) },
    library: { savePrefs() {} },
    timers: { formatStopwatch: (sec) => `${sec}s` },
    sound: { getSharedAudioCtx: () => null, rampAudioVolume() {}, showSheetPulse() {} },
    player: { getTargetAudioVolume: () => 1, setMinimalView() {}, setUiHidden() {} },
    tapper: { open: () => { tapperOpens++; } }
  });
  clockCtrl.bindEvents();
  window.addEventListener = prevAdd;

  // 1. Releasing before 450ms does not open Tapper
  clockPusher.emit('pointerdown', { pointerId: 1, pointerType: 'touch', button: 0, clientX: 200, clientY: 200 });
  advanceTime(400);
  emitWin('pointerup', { pointerId: 1, pointerType: 'touch', button: 0, clientX: 200, clientY: 200 });
  clockPusher.emit('click');
  assert.equal(tapperOpens, 0);
  assert.equal(clockCtrl.getState().elapsedStartMs, 0);

  // 2. Holding hidden pusher for 450ms opens Tapper, pulses haptic(12), emits no Away toast, suppresses click
  clockPusher.classList.remove('shown');
  clockCtrl.recordAwayDuration(20 * 60);
  toasts.length = 0;
  haptics.length = 0;
  clockPusher.emit('pointerdown', { pointerId: 2, pointerType: 'touch', button: 0, clientX: 200, clientY: 200 });
  advanceTime(450);
  assert.equal(tapperOpens, 1);
  assert.deepEqual(haptics, [12]);
  emitWin('pointerup', { pointerId: 2, pointerType: 'touch', button: 0, clientX: 200, clientY: 200 });
  clockPusher.emit('click');
  assert.equal(toasts.length, 0, 'hold must not emit Away toast');
  assert.equal(clockCtrl.getState().elapsedStartMs, 0, 'hold must not start interval');
  advanceTime(1);

  // 3. Holding while elapsed interval is running opens Tapper without modifying elapsedStartMs or arming reset
  clockCtrl.startElapsedInterval(window.Date.now(), { announce: false });
  const runningStart = clockCtrl.getState().elapsedStartMs;
  toasts.length = 0;
  clockPusher.emit('pointerdown', { pointerId: 3, pointerType: 'touch', button: 0, clientX: 200, clientY: 200 });
  advanceTime(450);
  emitWin('pointerup', { pointerId: 3, pointerType: 'touch', button: 0, clientX: 200, clientY: 200 });
  clockPusher.emit('click');
  assert.equal(tapperOpens, 2);
  assert.equal(clockCtrl.getState().elapsedStartMs, runningStart);
  assert.equal(toasts.length, 0, 'post-hold click must not arm/reset running interval');
  clockCtrl.stopElapsedInterval(false);
  advanceTime(1);

  // 4. Dragging >= 10px before 450ms cancels hold and rewinds interval without opening Tapper
  clockPusher.emit('pointerdown', { pointerId: 4, pointerType: 'touch', button: 0, clientX: 200, clientY: 200 });
  advanceTime(200);
  emitWin('pointermove', { pointerId: 4, pointerType: 'touch', clientX: 185, clientY: 175 });
  advanceTime(300);
  emitWin('pointerup', { pointerId: 4, pointerType: 'touch', clientX: 185, clientY: 175 });
  assert.equal(tapperOpens, 2, 'drag must cancel pusher hold');
  assert.ok(clockCtrl.getState().elapsedStartMs > 0, 'drag must rewind/start interval');
});
