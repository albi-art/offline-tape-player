// @ts-check
(() => {
  'use strict';

  const ns = /** @type {any} */ (window).TapeBeta = /** @type {any} */ (window).TapeBeta || {};
  const { createTimerBag } = ns.utils;

  /** @param {number | number[]} [ms] */
  function pulseHaptic(ms = 15) {
    try { if (typeof navigator.vibrate === 'function') navigator.vibrate(ms); } catch {}
  }

  /** @param {any} deps */
  function createMeditationController(deps) {
    const { el, getState, getSharedAudioCtx, getTargetAudioVolume, rampAudioVolume, syncBgNoiseVolume, showSheetPulse, formatStopwatch, showToast } = deps;
    const timers = createTimerBag();

    let breathOn = false;
    let breathDucking = false;
    let breathNoiseDucking = false;
    let breathStartedMs = 0;

    function stopBreathHaptics() {
      timers.clearAll();
    }

    /** @param {'in' | 'out'} phase @param {boolean} [isPre] */
    function playBreathCue(phase, isPre = false) {
      try {
        const ac = getSharedAudioCtx();
        if (!ac) return;
        const t0 = ac.currentTime;
        const osc = ac.createOscillator();
        const gain = ac.createGain();
        osc.type = 'sine';
        const isIn = phase === 'in';
        const dur = isPre ? 0.07 : (isIn ? 0.105 : 0.125);
        osc.frequency.setValueAtTime(isIn ? 165 : 130, t0);
        osc.frequency.exponentialRampToValueAtTime(isIn ? 78 : 62, t0 + dur);
        gain.gain.setValueAtTime(0.0001, t0);
        gain.gain.linearRampToValueAtTime(isPre ? 0.8 : 1.0, t0 + 0.006);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
        osc.connect(gain);
        gain.connect(ac.destination);
        osc.start(t0);
        osc.stop(t0 + dur + 0.01);
      } catch {}
    }

    function scheduleBreathHaptics() {
      stopBreathHaptics();
      if (!breathOn) return;
      pulseHaptic(20);
      playBreathCue('in', false);
      timers.set('b3', () => { if (breathOn) { pulseHaptic(10); playBreathCue('out', true); } }, 3000);
      timers.set('b4', () => { if (breathOn) { pulseHaptic(16); playBreathCue('out', false); } }, 4000);
      timers.set('b9', () => { if (breathOn) { pulseHaptic(10); playBreathCue('in', true); } }, 9000);
      timers.set('b10', () => { if (breathOn) scheduleBreathHaptics(); }, 10000);
    }

    /** @param {boolean} next @param {boolean} [announce] */
    function setClockBreath(next, announce = false) {
      const { curVolume, bgNoiseOn, bgNoiseVol, fadingToPause } = getState();
      breathOn = Boolean(next);
      const ring = el.clockBreathRing;
      const guide = el.clockBreathGuide;
      ring?.classList.remove('breathing');
      guide?.classList.remove('breathing');
      el.clockFace?.classList.toggle('breathing', breathOn);
      el.analogClock?.classList.toggle('breathing', breathOn);
      el.ambientWidgets?.classList.toggle('breathing', breathOn);
      if (breathOn) {
        deps.closeClockEqPad();
        try { void ring?.getBoundingClientRect(); } catch {}
        ring?.classList.add('breathing');
        guide?.classList.add('breathing');
        deps.hideCalDay();
        const launcherVisible = Boolean(el.launcher && !el.launcher.classList.contains('hidden'));
        if (!launcherVisible && !getState().uiHidden) deps.setPlayerUiHidden(true);
        breathStartedMs = Date.now();
        const audioCap = bgNoiseOn ? 0.1 : 0.2;
        if (curVolume > audioCap) {
          breathDucking = true;
          rampAudioVolume(el.audio.volume, audioCap, 450);
        }
        if (bgNoiseOn && bgNoiseVol > 0.5) {
          breathNoiseDucking = true;
          syncBgNoiseVolume(0.22);
        }
        scheduleBreathHaptics();
      } else {
        const elapsedSec = breathStartedMs > 0 ? Math.max(1, Math.round((Date.now() - breathStartedMs) / 1000)) : 0;
        breathStartedMs = 0;
        stopBreathHaptics();
        if (breathDucking) {
          breathDucking = false;
          if (!fadingToPause) rampAudioVolume(el.audio.volume, getTargetAudioVolume(), 1400);
        }
        if (breathNoiseDucking) {
          breathNoiseDucking = false;
          syncBgNoiseVolume(0.45);
        }
        if (announce && elapsedSec > 0) showSheetPulse(formatStopwatch(elapsedSec), { visMs: 5000 });
      }
      deps.syncAmbientClockShell();
      deps.syncBgColor();
      if (announce) showToast(breathOn ? 'Meditation: Begin' : 'Meditation: Done');
    }

    return {
      isOn: () => breathOn,
      isDucking: () => breathDucking,
      isNoiseDucking: () => breathNoiseDucking,
      clearAudioDuck: () => { breathDucking = false; },
      clearNoiseDuck: () => { breathNoiseDucking = false; },
      setClockBreath,
      pulseHaptic
    };
  }

  ns.clockMeditation = { createMeditationController, pulseHaptic };
})();
