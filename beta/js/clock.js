// @ts-check
(() => {
  'use strict';

  const ns = /** @type {any} */ (window).TapeBeta = /** @type {any} */ (window).TapeBeta || {};
  const { closestEl, clamp, escapeHtml } = ns.utils;

  const CLOCK_TIMER_PRESETS = [0, 1, 2, 5, 10, 15, 20, 30, 40, 60];

  /**
   * @param {any} ctx
   */
  function createClockController(ctx) {
    const { el, state: s, ui: { showToast } } = ctx;
    const { bindHoldAction } = ns.ui;
    const getState = () => s;
    const getTargetAudioVolume = () => ctx.player.getTargetAudioVolume();
    const getSharedAudioCtx = () => ctx.sound.getSharedAudioCtx();
    const rampAudioVolume = (/** @type {number} */ f, /** @type {number} */ t, /** @type {number} */ ms) => ctx.sound.rampAudioVolume(f, t, ms);
    const syncBgNoiseVolume = (/** @type {number | undefined} */ tau) => ctx.sound.syncBgNoiseVolume(tau);
    const savePrefs = () => ctx.library.savePrefs();
    const showSheetPulse = (/** @type {string} */ lbl, /** @type {any} */ opts) => ctx.sound.showSheetPulse(lbl, opts);
    const formatStopwatch = (/** @type {number} */ sec) => ctx.timers.formatStopwatch(sec);
    const handleBgTap = (/** @type {number} */ ms) => ctx.sound.handleBgTap(ms);

    let analogClockOn = false;
    let calendarOn = false;
    let breathOn = false;
    let breathDucking = false;
    let breathNoiseDucking = false;
    let breathStartedMs = 0;
    /** @type {number[]} */
    let breathTimers = [];

    let clockTimerPresetIdx = 0;
    let clockTimerEndMs = 0;
    let clockTimerRinging = false;
    let clockTimerDucking = false;
    let clockTimerNoiseDucking = false;
    let clockHandPreviewing = false;
    /** @type {number | undefined} */
    let clockTimerTickId;
    /** @type {number | undefined} */
    let clockTimerAlarmInterval;
    /** @type {number | undefined} */
    let clockTimerAlarmStopTimer;
    /** @type {number | undefined} */
    let clockCrownHideTimer;
    /** @type {number | undefined} */
    let clockCrownWheelTimer;
    /** @type {Notification | null} */
    let clockTimerNotification = null;

    /** @type {number | undefined} */
    let analogClockTimer;
    /** @type {number | undefined} */
    let calReadoutTimer;
    let renderedCalKey = '';

    function updateAnalogClock(date = new Date()) {
      if (clockHandPreviewing) return;
      const m = date.getMinutes() + date.getSeconds() / 60;
      const h = (date.getHours() % 12) + m / 60;
      el.clockHandH?.setAttribute('transform', `rotate(${(h * 30).toFixed(1)} 60 60)`);
      el.clockHandM?.setAttribute('transform', `rotate(${(m * 6).toFixed(1)} 60 60)`);
      ctx.weather?.syncRainSoon?.(date);
    }

    function stopAnalogClockLoop() {
      clearInterval(analogClockTimer);
      analogClockTimer = undefined;
    }

    function startAnalogClockLoop() {
      stopAnalogClockLoop();
      if (!analogClockOn || document.hidden) return;
      updateAnalogClock();
      analogClockTimer = window.setInterval(updateAnalogClock, 10000);
    }

    function stopBreathHaptics() {
      for (const id of breathTimers) clearTimeout(id);
      breathTimers = [];
    }

    function pulseHaptic(ms = 15) {
      try { if (typeof navigator.vibrate === 'function') navigator.vibrate(ms); } catch {}
    }

    /**
     * @param {'in' | 'out'} phase
     * @param {boolean} [isPre]
     */
    function playBreathCue(phase, isPre = false) {
      try {
        const ctx = getSharedAudioCtx();
        if (!ctx) return;
        const t0 = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        const isIn = phase === 'in';
        const fStart = isIn ? 165 : 130;
        const fEnd = isIn ? 78 : 62;
        const dur = isPre ? 0.07 : (isIn ? 0.105 : 0.125);
        const peak = isPre ? 0.8 : 1.0;
        osc.frequency.setValueAtTime(fStart, t0);
        osc.frequency.exponentialRampToValueAtTime(fEnd, t0 + dur);
        gain.gain.setValueAtTime(0.0001, t0);
        gain.gain.linearRampToValueAtTime(peak, t0 + 0.006);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t0);
        osc.stop(t0 + dur + 0.01);
      } catch {}
    }

    function scheduleBreathHaptics() {
      stopBreathHaptics();
      if (!breathOn) return;
      pulseHaptic(20);
      playBreathCue('in', false);
      breathTimers.push(window.setTimeout(() => {
        if (breathOn) {
          pulseHaptic(10);
          playBreathCue('out', true);
        }
      }, 3000));
      breathTimers.push(window.setTimeout(() => {
        if (breathOn) {
          pulseHaptic(16);
          playBreathCue('out', false);
        }
      }, 4000));
      breathTimers.push(window.setTimeout(() => {
        if (breathOn) {
          pulseHaptic(10);
          playBreathCue('in', true);
        }
      }, 9000));
      breathTimers.push(window.setTimeout(() => {
        if (breathOn) scheduleBreathHaptics();
      }, 10000));
    }

    /**
     * @param {boolean} next
     * @param {boolean} [announce]
     */
    function setClockBreath(next, announce = false) {
      const { curVolume, bgNoiseOn, bgNoiseVol, fadingToPause } = getState();
      breathOn = Boolean(next);
      const ring = el.clockBreathRing;
      const guide = el.clockBreathGuide;
      ring?.classList.remove('breathing');
      guide?.classList.remove('breathing');
      el.clockFace?.classList.toggle('breathing', breathOn);
      el.analogClock?.classList.toggle('breathing', breathOn);
      if (breathOn) {
        try { void ring?.getBoundingClientRect(); } catch {}
        ring?.classList.add('breathing');
        guide?.classList.add('breathing');
      }
      if (breathOn) {
        showCalReadout('');
        ctx.weather?.showWeatherReadout('');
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
      if (announce) showToast(breathOn ? 'Meditation: Begin' : 'Meditation: Done');
    }

    function playClockTimerTone() {
      try {
        const ctx = getSharedAudioCtx();
        if (!ctx) return;
        const now = ctx.currentTime;
        const notes = [659.25, 493.88, 830.61];
        notes.forEach((f, i) => {
          const t = now + i * 0.26;
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(f, t);
          g.gain.setValueAtTime(0.0001, t);
          g.gain.linearRampToValueAtTime(0.26, t + 0.035);
          g.gain.exponentialRampToValueAtTime(0.0001, t + 1.15);
          osc.connect(g);
          g.connect(ctx.destination);
          osc.start(t);
          osc.stop(t + 1.2);
        });
      } catch {}
    }

    /** @param {number} [ms] */
    function showClockCrown(ms = 2500) {
      if (!analogClockOn || !el.clockCrown) return;
      clearTimeout(clockCrownHideTimer);
      clockCrownHideTimer = undefined;
      el.clockCrown.classList.add('shown');
      if (!breathOn) el.clockRainArc?.classList.add('shown');
      if (ms > 0 && !clockTimerRinging) {
        clockCrownHideTimer = window.setTimeout(() => {
          clockCrownHideTimer = undefined;
          if (!clockTimerRinging && !el.clockCrown?.classList.contains('dragging')) {
            el.clockCrown?.classList.remove('shown');
            el.clockRainArc?.classList.remove('shown');
          }
        }, ms);
      }
    }

    function hideClockCrown() {
      clearTimeout(clockCrownHideTimer);
      clockCrownHideTimer = undefined;
      el.clockCrown?.classList.remove('shown');
      el.clockRainArc?.classList.remove('shown');
      ctx.weather?.showWeatherReadout('');
    }

    /** @param {number} mins */
    function previewClockMinuteOffset(mins) {
      if (!el.clockHandMOffset) return;
      clockHandPreviewing = true;
      el.clockHandMOffset.classList.add('winding');
      el.clockHandHOffset?.classList.add('winding');
      el.clockHandMOffset.style.transform = `rotate(${mins * 6}deg)`;
      if (el.clockHandHOffset) el.clockHandHOffset.style.transform = `rotate(${mins * 0.5}deg)`;
    }

    function restoreClockMinuteHand() {
      clearTimeout(clockCrownWheelTimer);
      clockCrownWheelTimer = undefined;
      el.clockHandMOffset?.classList.remove('winding');
      el.clockHandHOffset?.classList.remove('winding');
      if (el.clockHandMOffset) el.clockHandMOffset.style.transform = 'rotate(0deg)';
      if (el.clockHandHOffset) el.clockHandHOffset.style.transform = 'rotate(0deg)';
      if (!clockHandPreviewing) return;
      clockHandPreviewing = false;
      updateAnalogClock();
    }

    function updateClockTimerVisual() {
      const crown = el.clockCrown;
      const dot = el.clockTimerDot;
      if (clockTimerRinging) {
        crown?.classList.add('shown', 'active', 'ringing');
        dot?.classList.remove('active');
        dot?.classList.add('ringing');
        return;
      }
      crown?.classList.remove('ringing');
      dot?.classList.remove('ringing');
      if (clockTimerEndMs <= 0) {
        crown?.classList.remove('active');
        dot?.classList.remove('active');
        return;
      }
      crown?.classList.add('active');
      dot?.classList.add('active');
    }

    function closeClockTimerNotification() {
      try { clockTimerNotification?.close(); } catch {}
      clockTimerNotification = null;
    }

    function showClockTimerNotification() {
      if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
      closeClockTimerNotification();
      /** @type {NotificationOptions} */
      const opts = {
        body: 'Timer finished',
        tag: 'tape-clock-timer'
      };
      if (location.protocol === 'http:' || location.protocol === 'https:') {
        try { opts.icon = new URL('../assets/icons/icon-192.png', location.href).href; } catch {}
      }
      try {
        const n = new Notification('Offline Tape Player', opts);
        n.onclick = () => {
          try { window.focus(); } catch {}
          stopClockTimerAlarm(true);
          n.close();
        };
        clockTimerNotification = n;
      } catch {
        try {
          navigator.serviceWorker?.ready?.then((reg) => reg.showNotification('Offline Tape Player', opts)).catch(() => {});
        } catch {}
      }
    }

    function stopClockTimerAlarm(restoreAudio = true) {
      const { fadingToPause } = getState();
      const wasRinging = clockTimerRinging;
      clockTimerRinging = false;
      clearInterval(clockTimerAlarmInterval);
      clockTimerAlarmInterval = undefined;
      clearTimeout(clockTimerAlarmStopTimer);
      clockTimerAlarmStopTimer = undefined;
      closeClockTimerNotification();
      if (restoreAudio) {
        if (clockTimerDucking) {
          clockTimerDucking = false;
          if (!fadingToPause) rampAudioVolume(el.audio.volume, getTargetAudioVolume(), 1400);
        }
        if (clockTimerNoiseDucking) {
          clockTimerNoiseDucking = false;
          syncBgNoiseVolume(0.45);
        }
      }
      updateClockTimerVisual();
      if (wasRinging) hideClockCrown();
    }

    function triggerClockTimerAlarm() {
      const { curVolume, bgNoiseOn, bgNoiseVol } = getState();
      clearInterval(clockTimerTickId);
      clockTimerTickId = undefined;
      clockTimerEndMs = 0;
      clockTimerPresetIdx = 0;
      clockTimerRinging = true;
      if (curVolume > 0.15) {
        clockTimerDucking = true;
        rampAudioVolume(el.audio.volume, getTargetAudioVolume(), 450);
      }
      if (bgNoiseOn && bgNoiseVol > 0.3) {
        clockTimerNoiseDucking = true;
        syncBgNoiseVolume(0.22);
      }
      updateClockTimerVisual();
      showClockTimerNotification();
      const ringOnce = () => {
        if (!clockTimerRinging) return;
        pulseHaptic(22);
        playClockTimerTone();
      };
      ringOnce();
      clockTimerAlarmInterval = window.setInterval(ringOnce, 2600);
      clockTimerAlarmStopTimer = window.setTimeout(() => stopClockTimerAlarm(true), 10000);
    }

    /** @param {boolean} [announce] */
    function clearClockTimer(announce = false) {
      clearInterval(clockTimerTickId);
      clockTimerTickId = undefined;
      clockTimerEndMs = 0;
      clockTimerPresetIdx = 0;
      stopClockTimerAlarm(true);
      updateClockTimerVisual();
      if (announce) showToast('Timer: Off');
    }

    /** @param {number} mins */
    function startClockTimer(mins) {
      stopClockTimerAlarm(true);
      clearInterval(clockTimerTickId);
      clockTimerTickId = undefined;
      const m = Number(mins) || 0;
      if (m <= 0) {
        clearClockTimer(true);
        return;
      }
      clockTimerEndMs = Date.now() + m * 60 * 1000;
      clockTimerPresetIdx = Math.max(0, CLOCK_TIMER_PRESETS.indexOf(m));
      try {
        if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
          Notification.requestPermission().catch(() => {});
        }
      } catch {}
      if (el.clockTimerDot) {
        const targetDate = new Date(clockTimerEndMs);
        const deg = (targetDate.getMinutes() + targetDate.getSeconds() / 60) * 6;
        el.clockTimerDot.style.transform = `rotate(${deg.toFixed(1)}deg)`;
      }
      updateClockTimerVisual();
      clockTimerTickId = window.setInterval(() => {
        if (clockTimerEndMs <= 0) return;
        if (Date.now() >= clockTimerEndMs) triggerClockTimerAlarm();
      }, 500);
    }

    function syncCompactClockSlot() {
      if (!el.analogClock || !el.cassetteWindow || !el.ambientWidgets) return;
      const { minimalView } = getState();
      const compact = Boolean(analogClockOn && !minimalView && window.innerHeight <= 480);
      el.analogClock.classList.toggle('compact', compact);
      el.cassetteWindow.classList.toggle('clock-in-deck', compact);
      if (compact) {
        if (el.analogClock.parentNode !== el.cassetteWindow && typeof el.cassetteWindow.appendChild === 'function') {
          el.cassetteWindow.appendChild(el.analogClock);
        }
      } else if (el.analogClock.parentNode !== el.ambientWidgets && typeof el.ambientWidgets.insertBefore === 'function') {
        el.ambientWidgets.insertBefore(el.analogClock, el.calReadout || null);
      }
    }

    function syncAmbientClockShell() {
      const visible = analogClockOn || calendarOn;
      el.analogClock?.classList.toggle('visible', visible);
      if (!analogClockOn) hideClockCrown();
      if (!visible && breathOn) setClockBreath(false);
      syncCompactClockSlot();
    }

    /**
     * @param {boolean} next
     * @param {boolean} [persist]
     */
    function setAnalogClock(next, persist = true) {
      analogClockOn = Boolean(next);
      el.clockFace?.classList.toggle('visible', analogClockOn);
      if (!analogClockOn && calendarOn) {
        calendarOn = false;
        el.clockCalArc?.classList.remove('visible');
        showCalReadout('');
      }
      syncAmbientClockShell();
      if (analogClockOn) startAnalogClockLoop();
      else stopAnalogClockLoop();
      if (persist) savePrefs();
    }

    /** @param {string} text @param {number} [autoHideMs] */
    function showCalReadout(text, autoHideMs = 0) {
      if (!el.calReadout) return;
      clearTimeout(calReadoutTimer);
      calReadoutTimer = undefined;
      el.calReadout.textContent = text;
      el.calReadout.classList.toggle('show', Boolean(text));
      if (autoHideMs > 0 && text) {
        calReadoutTimer = window.setTimeout(() => {
          calReadoutTimer = undefined;
          el.calReadout?.classList.remove('show');
        }, autoHideMs);
      }
    }

    function renderCalendarScale(date = new Date()) {
      if (!el.clockCalArc) return;
      const y = date.getFullYear();
      const m = date.getMonth();
      const today = date.getDate();
      const key = `${y}-${m}-${today}`;
      if (key === renderedCalKey && el.clockCalArc.innerHTML) return;
      renderedCalKey = key;

      const daysInMonth = new Date(y, m + 1, 0).getDate();
      /** @type {number[][]} */
      const weeks = [];
      /** @type {number[]} */
      let curWeek = [];
      for (let d = 1; d <= daysInMonth; d++) {
        const dow = (new Date(y, m, d).getDay() + 6) % 7;
        if (dow === 0 && curWeek.length > 0) {
          weeks.push(curWeek);
          curWeek = [];
        }
        curWeek.push(d);
      }
      if (curWeek.length > 0) weeks.push(curWeek);

      const activeWeekDays = weeks.find((wk) => wk.includes(today)) || [];
      let fmt;
      try { fmt = new Intl.DateTimeFormat('en-US', { day: 'numeric', weekday: 'short' }); } catch {}

      const stepDeg = 360 / daysInMonth;
      const dashPad = 1.4;
      const weekPad = 2.4;
      const R = 48;
      const pt = (/** @type {number} */ deg) => {
        const rad = ((deg - 90) * Math.PI) / 180;
        return [60 + R * Math.cos(rad), 60 + R * Math.sin(rad)];
      };
      const parts = [];
      for (const wk of weeks) {
        if (wk === activeWeekDays || !wk.length) continue;
        const a1 = (wk[0] - 1) * stepDeg + weekPad;
        const a2 = wk[wk.length - 1] * stepDeg - weekPad;
        if (a2 <= a1) continue;
        const [x1, y1] = pt(a1);
        const [x2, y2] = pt(a2);
        const largeArc = (a2 - a1) > 180 ? 1 : 0;
        parts.push(`<path class="clock-cal-other" d="M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${R} ${R} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}"/>`);
      }
      const activeSet = new Set(activeWeekDays);
      for (let d = 1; d <= daysInMonth; d++) {
        const a1 = (d - 1) * stepDeg + dashPad;
        const a2 = d * stepDeg - dashPad;
        const [x1, y1] = pt(a1);
        const [x2, y2] = pt(a2);
        const segD = `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${R} ${R} 0 0 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`;
        const [hx1, hy1] = pt((d - 1) * stepDeg);
        const [hx2, hy2] = pt(d * stepDeg);
        const hitD = `M ${hx1.toFixed(2)} ${hy1.toFixed(2)} A ${R} ${R} 0 0 1 ${hx2.toFixed(2)} ${hy2.toFixed(2)}`;
        const label = fmt ? fmt.format(new Date(y, m, d)) : String(d);
        const cls = activeSet.has(d)
          ? (d === today ? 'clock-cal-seg today' : 'clock-cal-seg')
          : 'clock-cal-seg other-day';
        parts.push(`<path class="${cls}" data-cal-day="${d}" d="${segD}"/>`);
        parts.push(`<path class="clock-cal-hit" data-cal-day="${d}" data-label="${escapeHtml(label)}" d="${hitD}"/>`);
      }
      el.clockCalArc.innerHTML = parts.join('');
    }

    /**
     * @param {boolean} next
     * @param {boolean} [persist]
     */
    function setCalendarScale(next, persist = true) {
      calendarOn = Boolean(next) && analogClockOn;
      el.clockCalArc?.classList.toggle('visible', calendarOn);
      syncAmbientClockShell();
      if (calendarOn) renderCalendarScale();
      else showCalReadout('');
      if (persist) savePrefs();
    }

    function bindEvents() {
      bindHoldAction(el.reelL, {
        delayMs: 400,
        holdClass: false,
        onClick: () => setAnalogClock(!analogClockOn, true),
        onHold: () => {
          if (!analogClockOn) { showToast('Turn on Clock first'); return; }
          setCalendarScale(!calendarOn, true);
        }
      });

      let analogClockDownMs = 0;
      let analogClockHeld = false;
      /** @type {number | undefined} */
      let analogClockHoldTimer;
      const cancelClockHold = () => {
        clearTimeout(analogClockHoldTimer);
        analogClockHoldTimer = undefined;
      };
      el.analogClock?.addEventListener('pointerdown', (e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        if (closestEl(e.target, '.clock-cal-hit, .clock-crown, .clock-rain-hit, .clock-rain-drop-hit')) return;
        getSharedAudioCtx();
        analogClockDownMs = performance.now();
        analogClockHeld = false;
        cancelClockHold();
        if (clockTimerRinging) return;
        analogClockHoldTimer = window.setTimeout(() => {
          analogClockHoldTimer = undefined;
          analogClockHeld = true;
          setClockBreath(!breathOn, true);
        }, 400);
      });
      el.analogClock?.addEventListener('pointerup', cancelClockHold);
      el.analogClock?.addEventListener('pointercancel', cancelClockHold);
      el.analogClock?.addEventListener('pointerleave', cancelClockHold);
      el.analogClock?.addEventListener('click', (e) => {
        if (closestEl(e.target, '.clock-cal-hit, .clock-crown, .clock-rain-hit, .clock-rain-drop-hit')) return;
        if (clockTimerRinging) {
          stopClockTimerAlarm(true);
          analogClockDownMs = 0;
          return;
        }
        if (analogClockHeld) { analogClockHeld = false; return; }
        showClockCrown(2500);
        ctx.weather?.refreshIfStale();
        if (!breathOn) ctx.weather?.flashWeatherReadout(2500);
        if (calendarOn && !breathOn) {
          const now = new Date();
          let label = String(now.getDate());
          try { label = new Intl.DateTimeFormat('en-US', { day: 'numeric', weekday: 'short' }).format(now); } catch {}
          showCalReadout(label, 2500);
        }
        handleBgTap(analogClockDownMs || performance.now());
        analogClockDownMs = 0;
      });

      let crownPointerId = -1;
      let crownStartY = 0;
      let crownStartIdx = 0;
      let crownCurIdx = 0;
      let crownDragged = false;
      let crownCancelArmed = false;
      /** @type {number | undefined} */
      let crownCancelArmTimer;
      const disarmCrownCancel = () => {
        crownCancelArmed = false;
        clearTimeout(crownCancelArmTimer);
        crownCancelArmTimer = undefined;
      };
      const previewCrownIdx = (/** @type {number} */ idx) => {
        disarmCrownCancel();
        crownCurIdx = clamp(idx, 0, CLOCK_TIMER_PRESETS.length - 1);
        const mins = CLOCK_TIMER_PRESETS[crownCurIdx];
        pulseHaptic(8);
        previewClockMinuteOffset(mins);
        showSheetPulse(mins > 0 ? `${mins}m` : 'Off', { visMs: 2500, counting: mins === 0 });
      };
      el.clockCrown?.addEventListener('pointerdown', (e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        getSharedAudioCtx();
        clearTimeout(clockCrownHideTimer);
        clockCrownHideTimer = undefined;
        crownPointerId = e.pointerId;
        crownStartY = e.clientY;
        crownStartIdx = clockTimerEndMs > 0 ? clockTimerPresetIdx : 0;
        crownCurIdx = crownStartIdx;
        crownDragged = false;
        el.clockCrown.classList.add('dragging');
        try { el.clockCrown.setPointerCapture(e.pointerId); } catch {}
      });
      window.addEventListener('pointermove', (e) => {
        if (crownPointerId === -1 || e.pointerId !== crownPointerId) return;
        const dy = e.clientY - crownStartY;
        if (!crownDragged && Math.abs(dy) < 10) return;
        crownDragged = true;
        const step = Math.round(dy / 16);
        const nextIdx = clamp(crownStartIdx + step, 0, CLOCK_TIMER_PRESETS.length - 1);
        if (nextIdx !== crownCurIdx) previewCrownIdx(nextIdx);
      });
      window.addEventListener('touchmove', (e) => {
        if (crownPointerId !== -1) e.preventDefault();
      }, { passive: false });
      const finishCrownDrag = (/** @type {PointerEvent} */ e, /** @type {boolean} */ cancelled) => {
        if (crownPointerId === -1 || e.pointerId !== crownPointerId) return;
        crownPointerId = -1;
        el.clockCrown?.classList.remove('dragging');
        try { if (el.clockCrown?.hasPointerCapture?.(e.pointerId)) el.clockCrown.releasePointerCapture(e.pointerId); } catch {}
        restoreClockMinuteHand();
        if (cancelled) {
          updateClockTimerVisual();
          showClockCrown(2500);
          return;
        }
        if (!crownDragged) {
          if (clockTimerRinging) {
            disarmCrownCancel();
            stopClockTimerAlarm(true);
          } else if (clockTimerEndMs > 0) {
            if (crownCancelArmed) {
              disarmCrownCancel();
              clearClockTimer(true);
              showClockCrown(2500);
            } else {
              crownCancelArmed = true;
              showClockCrown(2500);
              showToast('Tap crown again to cancel timer');
              clearTimeout(crownCancelArmTimer);
              crownCancelArmTimer = window.setTimeout(disarmCrownCancel, 2500);
            }
          } else {
            disarmCrownCancel();
            showClockCrown(2500);
          }
          return;
        }
        disarmCrownCancel();
        const mins = CLOCK_TIMER_PRESETS[crownCurIdx];
        if (mins > 0) startClockTimer(mins);
        else clearClockTimer(true);
        showClockCrown(2500);
      };
      window.addEventListener('pointerup', (e) => finishCrownDrag(e, false));
      window.addEventListener('pointercancel', (e) => finishCrownDrag(e, true));
      el.clockCrown?.addEventListener('click', (e) => e.stopPropagation());
      el.clockCrown?.addEventListener('wheel', (e) => {
        e.preventDefault();
        e.stopPropagation();
        getSharedAudioCtx();
        showClockCrown(2500);
        const baseIdx = clockTimerEndMs > 0 ? clockTimerPresetIdx : 0;
        const dir = e.deltaY > 0 ? 1 : -1;
        const nextIdx = clamp(baseIdx + dir, 0, CLOCK_TIMER_PRESETS.length - 1);
        if (nextIdx === baseIdx) return;
        previewCrownIdx(nextIdx);
        clearTimeout(clockCrownWheelTimer);
        clockCrownWheelTimer = window.setTimeout(restoreClockMinuteHand, 650);
        const mins = CLOCK_TIMER_PRESETS[nextIdx];
        if (mins > 0) startClockTimer(mins);
        else clearClockTimer(true);
      }, { passive: false });

      /** @type {number | undefined} */
      let calTapHoverTimer;
      el.clockCalArc?.addEventListener('pointerover', (e) => {
        if (e.pointerType !== 'mouse') return;
        const hit = closestEl(e.target, '.clock-cal-hit');
        if (!hit) return;
        clearTimeout(calTapHoverTimer);
        calTapHoverTimer = undefined;
        const d = hit.getAttribute('data-cal-day');
        el.clockCalArc.classList.add('hovering');
        el.clockCalArc.querySelectorAll('.clock-cal-seg.hovered').forEach((n) => n.classList.remove('hovered'));
        el.clockCalArc.querySelector(`.clock-cal-seg[data-cal-day="${d}"]`)?.classList.add('hovered');
        showCalReadout(hit.getAttribute('data-label') || '');
      });
      el.clockCalArc?.addEventListener('pointerout', (e) => {
        if (!closestEl(e.relatedTarget, '.clock-cal-hit')) {
          el.clockCalArc.classList.remove('hovering');
          el.clockCalArc.querySelectorAll('.clock-cal-seg.hovered').forEach((n) => n.classList.remove('hovered'));
          if (calReadoutTimer === undefined) showCalReadout('');
        }
      });
      el.clockCalArc?.addEventListener('click', (e) => {
        const hit = closestEl(e.target, '.clock-cal-hit');
        if (!hit) return;
        e.stopPropagation();
        const d = hit.getAttribute('data-cal-day');
        clearTimeout(calTapHoverTimer);
        el.clockCalArc.querySelectorAll('.clock-cal-seg.hovered').forEach((n) => n.classList.remove('hovered'));
        const seg = el.clockCalArc.querySelector(`.clock-cal-seg[data-cal-day="${d}"]`);
        el.clockCalArc.classList.add('hovering');
        seg?.classList.add('hovered');
        calTapHoverTimer = window.setTimeout(() => {
          calTapHoverTimer = undefined;
          seg?.classList.remove('hovered');
          el.clockCalArc.classList.remove('hovering');
        }, 1500);
        showCalReadout(hit.getAttribute('data-label') || '', 1500);
      });
    }

    return {
      updateAnalogClock,
      setAnalogClock,
      startAnalogClockLoop,
      stopAnalogClockLoop,
      renderCalendarScale,
      setCalendarScale,
      setClockBreath,
      showClockCrown,
      syncCompactClockSlot,
      stopClockTimerAlarm,
      onTabVisible: () => {
        if (analogClockOn) startAnalogClockLoop();
        if (calendarOn) renderCalendarScale();
        if (clockTimerEndMs > 0 && Date.now() >= clockTimerEndMs) triggerClockTimerAlarm();
        else if (clockTimerEndMs > 0) updateClockTimerVisual();
      },
      onReturnFocus: () => {
        if (clockTimerRinging) stopClockTimerAlarm(true);
      },
      clearAudioDuckFlags: () => { breathDucking = false; clockTimerDucking = false; },
      clearNoiseDuckFlags: () => { breathNoiseDucking = false; clockTimerNoiseDucking = false; },
      getState: () => ({
        analogClockOn, calendarOn, breathOn,
        breathDucking, breathNoiseDucking,
        clockTimerDucking, clockTimerNoiseDucking,
        clockTimerRinging, clockTimerEndMs
      }),
      bindEvents
    };
  }

  ns.clock = { createClockController };
})();
