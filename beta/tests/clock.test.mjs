import test from 'node:test';
import assert from 'node:assert/strict';
import { loadPlayerModule } from '../../tests/harness.mjs';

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
