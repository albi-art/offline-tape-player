// @ts-check
(() => {
  'use strict';

  const ns = /** @type {any} */ (window).TapeBeta = /** @type {any} */ (window).TapeBeta || {};
  const { createTimerBag } = ns.utils;

  /** @param {number | number[]} [ms] */
  function pulseHaptic(ms = 15) {
    try { if (typeof navigator.vibrate === 'function') navigator.vibrate(ms); } catch {}
  }

  /**
   * Short mechanical detent click for crown/pusher winding.
   * @param {AudioContext | null | undefined} ac
   * @param {'crown' | 'fine' | 'pusher'} [kind]
   */
  function playWindingTick(ac, kind = 'crown') {
    if (!ac) return;
    try {
      if (ac.state === 'suspended') ac.resume?.().catch?.(() => {});
      const t0 = ac.currentTime;
      const spec = kind === 'fine'
        ? { hi0: 3200, hi1: 1050, lo0: 460, lo1: 180, dur: 0.016, hiGain: 0.075, loGain: 0.095 }
        : kind === 'pusher'
          ? { hi0: 1950, hi1: 620, lo0: 300, lo1: 110, dur: 0.022, hiGain: 0.09, loGain: 0.13 }
          : { hi0: 2500, hi1: 780, lo0: 370, lo1: 135, dur: 0.02, hiGain: 0.085, loGain: 0.115 };

      const hi = ac.createOscillator();
      const hiGain = ac.createGain();
      hi.type = 'triangle';
      hi.frequency.setValueAtTime(spec.hi0, t0);
      hi.frequency.exponentialRampToValueAtTime?.(spec.hi1, t0 + spec.dur);
      hiGain.gain.setValueAtTime(0.0001, t0);
      hiGain.gain.linearRampToValueAtTime(spec.hiGain, t0 + 0.0015);
      hiGain.gain.exponentialRampToValueAtTime(0.0001, t0 + spec.dur);
      hi.connect(hiGain);
      hiGain.connect(ac.destination);
      hi.start(t0);
      hi.stop(t0 + spec.dur + 0.005);

      const lo = ac.createOscillator();
      const loGain = ac.createGain();
      lo.type = 'sine';
      lo.frequency.setValueAtTime(spec.lo0, t0);
      lo.frequency.exponentialRampToValueAtTime?.(spec.lo1, t0 + spec.dur);
      loGain.gain.setValueAtTime(0.0001, t0);
      loGain.gain.linearRampToValueAtTime(spec.loGain, t0 + 0.0015);
      loGain.gain.exponentialRampToValueAtTime(0.0001, t0 + spec.dur);
      lo.connect(loGain);
      loGain.connect(ac.destination);
      lo.start(t0);
      lo.stop(t0 + spec.dur + 0.005);
    } catch {}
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

  ns.clockMeditation = { createMeditationController, pulseHaptic, playWindingTick };
})();
