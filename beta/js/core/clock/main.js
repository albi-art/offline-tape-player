// @ts-check
(() => {
  'use strict';

  const ns = /** @type {any} */ (window).TapeBeta = /** @type {any} */ (window).TapeBeta || {};
  const { closestEl, createTimerBag } = ns.utils;
  const { bindHoldAction } = ns.ui;
  const { createMeditationController } = ns.clockMeditation;
  const { createAlarmController } = ns.clockAlarm;

  const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const SWIPE_ACTIVATE_PX = 10;

  /** @param {any} ctx */
  function createClockController(ctx) {
    const { el, state: s, ui: { showToast, showTimerNoteToast } } = ctx;
    const timers = createTimerBag();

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
    let purrCatPreferred = false;
    let purrCatResume = false;
    let calendarOn = false;
    let renderedCalKey = '';
    let eqSwipeId = -1;
    /** @type {HTMLElement | null} */
    let eqSwipeTarget = null;
    let eqSwiping = false;
    let eqStartX = 0;
    let eqStartY = 0;
    let eqStartValX = 0;
    let eqStartValY = 0;

    function closeClockEqPad() {
      eqSwipeId = -1;
      eqSwipeTarget = null;
      eqSwiping = false;
      el.eqPad?.classList.remove('open');
      el.ambientWidgets?.classList.remove('eq-open');
    }

    function updateAnalogClock(date = new Date()) {
      if (alarmCtrl.isHandPreviewing()) return;
      const m = date.getMinutes() + date.getSeconds() / 60;
      const h = (date.getHours() % 12) + m / 60;
      el.clockHandH?.setAttribute('transform', `rotate(${(h * 30).toFixed(1)} 60 60)`);
      el.clockHandM?.setAttribute('transform', `rotate(${(m * 6).toFixed(1)} 60 60)`);
    }

    const stopAnalogClockLoop = () => timers.clear('clockTick');
    function startAnalogClockLoop() {
      stopAnalogClockLoop();
      if (!analogClockOn || document.hidden) return;
      updateAnalogClock();
      timers.setInterval('clockTick', updateAnalogClock, 10000);
    }

    /** @param {number|string} day @param {number} [autoHideMs] @param {string} [weekday] */
    function showCalDay(day, autoHideMs = 2500, weekday = '') {
      if (!el.clockCalDay || !el.analogClock) return;
      timers.clear('calDay');
      el.clockCalDay.textContent = String(day);
      el.clockCalDay.classList.add('show');
      if (el.clockCalWeekday) {
        el.clockCalWeekday.textContent = weekday;
        el.clockCalWeekday.classList.toggle('show', Boolean(weekday));
      }
      el.analogClock.classList.add('cal-day-visible');
      if (autoHideMs > 0) timers.set('calDay', hideCalDay, autoHideMs);
    }

    function hideCalDay() {
      timers.clear('calDay');
      el.clockCalDay?.classList.remove('show');
      el.clockCalWeekday?.classList.remove('show');
      el.analogClock?.classList.remove('cal-day-visible');
    }

    function syncCompactClockSlot() {
      if (!el.analogClock || !el.cassetteWindow || !el.ambientWidgets) return;
      el.analogClock.classList.remove('compact');
      el.cassetteWindow.classList.remove('clock-in-deck');
      if (el.analogClock.parentNode !== el.ambientWidgets && typeof el.ambientWidgets.appendChild === 'function') {
        el.ambientWidgets.appendChild(el.analogClock);
      }
    }

    const isPurrCatVisible = () => Boolean(s?.ambient?.purr?.on) && purrCatPreferred && !medCtrl.isOn() && !alarmCtrl.isBusy();

    function syncAmbientClockShell() {
      const showCat = isPurrCatVisible();
      const showClock = analogClockOn && !showCat;
      el.purrCat?.classList.toggle('visible', showCat);
      el.analogClock?.classList.toggle('visible', showClock);
      el.ambientWidgets?.classList.toggle('has-widget', showClock || showCat);
      if (!showClock && !showCat) closeClockEqPad();
      if (!showClock) {
        alarmCtrl.hideClockCrown();
        hideCalDay();
        stopAnalogClockLoop();
      } else {
        startAnalogClockLoop();
      }
      if (!showClock && medCtrl.isOn()) medCtrl.setClockBreath(false);
      const launcherVisible = Boolean(el.launcher && !el.launcher.classList.contains('hidden'));
      document.body?.classList?.toggle('launcher-meditation', medCtrl.isOn() && launcherVisible);
      if (el.launcherMeditationBtn) {
        const medLabel = medCtrl.isOn() ? 'Stop Meditation (Shift+M)' : 'Meditation (Shift+M)';
        el.launcherMeditationBtn.classList.toggle('active', medCtrl.isOn());
        el.launcherMeditationBtn.setAttribute('aria-pressed', String(medCtrl.isOn()));
        el.launcherMeditationBtn.setAttribute('aria-label', medLabel);
        el.launcherMeditationBtn.setAttribute('data-tip', medLabel);
      }
      syncCompactClockSlot();
    }

    const medCtrl = createMeditationController({
      el, getState, getSharedAudioCtx, getTargetAudioVolume, rampAudioVolume,
      syncBgNoiseVolume, showSheetPulse, formatStopwatch, showToast,
      closeClockEqPad, hideCalDay, syncAmbientClockShell,
      setPlayerUiHidden: (/** @type {boolean} */ hidden) => ctx.player?.setUiHidden?.(hidden),
      syncBgColor: () => ctx.ui?.syncBgColor?.()
    });

    const alarmCtrl = createAlarmController({
      el, ctx, getState, TIMER_NOTES_KEY: ctx.KEYS?.timerNotes || 'tape_timer_notes',
      getSharedAudioCtx, getTargetAudioVolume, rampAudioVolume, syncBgNoiseVolume,
      showSheetPulse, showToast, showTimerNoteToast,
      isAnalogClockOn: () => analogClockOn,
      updateAnalogClock, hideCalDay, syncAmbientClockShell
    });

    /** @param {boolean} isOn */
    function onPurrChange(isOn) {
      purrCatResume = false;
      purrCatPreferred = isOn ? (!medCtrl.isOn() && !alarmCtrl.isBusy()) : false;
      syncAmbientClockShell();
    }

    /** @param {boolean} next @param {boolean} [persist] */
    function setAnalogClock(next, persist = true) {
      analogClockOn = Boolean(next);
      purrCatPreferred = false;
      purrCatResume = false;
      el.clockFace?.classList.toggle('visible', analogClockOn);
      el.clockCalArc?.classList.toggle('visible', analogClockOn && calendarOn);
      if (analogClockOn && calendarOn) renderCalendarScale();
      else if (!analogClockOn) hideCalDay();
      syncAmbientClockShell();
      if (persist) savePrefs();
    }

    /** @param {boolean} [persist] */
    function hideClockSlot(persist = true) {
      const wasCat = isPurrCatVisible();
      setAnalogClock(false, persist);
      if (wasCat) purrCatResume = true;
    }

    function showPurrCat() {
      if (!Boolean(s?.ambient?.purr?.on) || medCtrl.isOn() || alarmCtrl.isBusy()) return;
      purrCatResume = false;
      purrCatPreferred = true;
      syncAmbientClockShell();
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
        if ((new Date(y, m, d).getDay() + 6) % 7 === 0 && curWeek.length > 0) {
          weeks.push(curWeek);
          curWeek = [];
        }
        curWeek.push(d);
      }
      if (curWeek.length > 0) weeks.push(curWeek);
      const activeWeekDays = weeks.find((wk) => wk.includes(today)) || [];
      const stepDeg = 360 / daysInMonth;
      const R = 48;
      const pt = (/** @type {number} */ deg) => {
        const rad = ((deg - 90) * Math.PI) / 180;
        return [60 + R * Math.cos(rad), 60 + R * Math.sin(rad)];
      };
      const parts = [];
      for (const d of activeWeekDays) {
        const [x1, y1] = pt((d - 1) * stepDeg + 1.4);
        const [x2, y2] = pt(d * stepDeg - 1.4);
        parts.push(`<path class="${d === today ? 'clock-cal-seg today' : 'clock-cal-seg'}" data-day="${d}" d="M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${R} ${R} 0 0 1 ${x2.toFixed(2)} ${y2.toFixed(2)}"/>`);
      }
      if (activeWeekDays.length > 0) {
        const hitA1 = (activeWeekDays[0] - 1) * stepDeg;
        const hitA2 = activeWeekDays[activeWeekDays.length - 1] * stepDeg;
        const [hx1, hy1] = pt(hitA1);
        const [hx2, hy2] = pt(hitA2);
        parts.push(`<path class="clock-cal-hit" d="M ${hx1.toFixed(2)} ${hy1.toFixed(2)} A ${R} ${R} 0 ${(hitA2 - hitA1) > 180 ? 1 : 0} 1 ${hx2.toFixed(2)} ${hy2.toFixed(2)}"/>`);
      }
      el.clockCalArc.innerHTML = parts.join('');
    }

    /** @param {boolean} next @param {boolean} [persist] */
    function setCalendarScale(next, persist = true) {
      const wasOn = calendarOn;
      calendarOn = Boolean(next);
      el.clockCalArc?.classList.toggle('visible', analogClockOn && calendarOn);
      syncAmbientClockShell();
      if (analogClockOn && calendarOn) {
        renderCalendarScale();
        if (persist && !wasOn && !medCtrl.isOn() && !alarmCtrl.getState().clockTimerRinging && !isPurrCatVisible()) {
          const now = new Date();
          showCalDay(now.getDate(), 2500, WEEKDAYS[now.getDay()]);
        }
      } else {
        hideCalDay();
      }
      if (persist) savePrefs();
    }

    function bindEvents() {
      bindHoldAction(el.reelL, {
        delayMs: 400,
        holdClass: false,
        onClick: () => (isPurrCatVisible() ? setAnalogClock(true, true) : setAnalogClock(!analogClockOn, true)),
        onHold: () => {
          if (!analogClockOn) { showToast('Turn on Clock first'); return; }
          setCalendarScale(!calendarOn, true);
        }
      });

      let analogClockDownMs = 0;
      let analogClockHeld = false;
      let lastClockClickMs = 0;
      let suppressNextClockClick = false;
      let suppressNextCatClick = false;
      const cancelClockHold = () => timers.clear('clockHold');

      /** @param {HTMLElement | null} targetEl @param {PointerEvent} e */
      const beginEqSwipeTrack = (targetEl, e) => {
        eqSwipeId = e.pointerId;
        eqSwipeTarget = targetEl;
        eqSwiping = false;
        eqStartX = e.clientX;
        eqStartY = e.clientY;
        eqStartValX = Number(s.eqX) || 0;
        eqStartValY = Number(s.eqY) || 0;
      };

      /** @param {PointerEvent} e */
      const handleEqSwipeMove = (e) => {
        if (eqSwipeId === -1 || e.pointerId !== eqSwipeId) return;
        const ringing = alarmCtrl.getState().clockTimerRinging;
        if (medCtrl.isOn() || ringing || (eqSwipeTarget === el.analogClock && analogClockHeld)) {
          eqSwipeId = -1;
          eqSwipeTarget = null;
          return;
        }
        if (!eqSwiping) {
          if (Math.hypot(e.clientX - eqStartX, e.clientY - eqStartY) < SWIPE_ACTIVATE_PX) return;
          cancelClockHold();
          alarmCtrl.hideClockCrown();
          hideCalDay();
          ctx.sound?.resetPulseTaps?.();
          eqSwiping = true;
          if (eqSwipeTarget === el.analogClock) suppressNextClockClick = true;
          else if (eqSwipeTarget === el.purrCat) suppressNextCatClick = true;
          try { eqSwipeTarget?.setPointerCapture?.(e.pointerId); } catch {}
          el.ambientWidgets?.classList.add('eq-open');
          el.eqPad?.classList.add('open');
          ctx.sound?.updateEqUI?.();
        }
        const rect = (el.eqPad || eqSwipeTarget)?.getBoundingClientRect?.();
        const rawW = el.eqPad?.offsetWidth || rect?.width || 188;
        const cx = rect ? rect.left + rect.width / 2 : eqStartX;
        const cy = rect ? rect.top + rect.height / 2 : eqStartY;
        const scale = rawW > 0 ? rawW * 0.3 : 56.4;
        ctx.sound?.setEq?.((e.clientX - cx) / scale, (cy - e.clientY) / scale, false);
        showToast(ctx.sound?.formatEqLabel?.(s.eqX, s.eqY) || 'EQ', 900);
      };

      /** @param {PointerEvent} e @param {boolean} cancelled */
      const finishEqSwipe = (e, cancelled) => {
        if (eqSwipeId === -1 || e.pointerId !== eqSwipeId) return;
        const wasSwiping = eqSwiping;
        const target = eqSwipeTarget;
        eqSwipeId = -1;
        eqSwipeTarget = null;
        eqSwiping = false;
        el.ambientWidgets?.classList.remove('eq-open');
        el.eqPad?.classList.remove('open');
        try { if (target?.hasPointerCapture?.(e.pointerId)) target.releasePointerCapture(e.pointerId); } catch {}
        if (wasSwiping) {
          if (cancelled) ctx.sound?.setEq?.(eqStartValX, eqStartValY, false);
          else { ctx.sound?.setEq?.(s.eqX, s.eqY, true); showToast(ctx.sound?.formatEqLabel?.(s.eqX, s.eqY) || 'EQ', 1400); }
        }
      };

      el.purrCat?.addEventListener('pointerdown', (/** @type {PointerEvent} */ e) => {
        if ((e.pointerType === 'mouse' && e.button !== 0) || medCtrl.isOn() || alarmCtrl.getState().clockTimerRinging) return;
        suppressNextCatClick = false;
        getSharedAudioCtx();
        beginEqSwipeTrack(el.purrCat, e);
      });
      el.purrCat?.addEventListener('pointermove', handleEqSwipeMove);
      el.purrCat?.addEventListener('pointerup', (/** @type {PointerEvent} */ e) => finishEqSwipe(e, false));
      el.purrCat?.addEventListener('pointercancel', (/** @type {PointerEvent} */ e) => finishEqSwipe(e, true));
      el.purrCat?.addEventListener('click', () => {
        if (suppressNextCatClick) { suppressNextCatClick = false; return; }
        purrCatPreferred = false;
        if (!analogClockOn) setAnalogClock(true, true);
        else syncAmbientClockShell();
      });

      el.clockTimerDot?.addEventListener('pointerdown', (/** @type {PointerEvent} */ e) => { if (alarmCtrl.isBusy()) e.stopPropagation(); });
      el.clockTimerDot?.addEventListener('click', (/** @type {MouseEvent} */ e) => {
        e.stopPropagation();
        const ast = alarmCtrl.getState();
        if (ast.clockTimerRinging) { lastClockClickMs = 0; alarmCtrl.stopClockTimerAlarm(true); return; }
        if (ast.clockTimerEndMs > 0) { lastClockClickMs = 0; alarmCtrl.showClockCrown(2500); alarmCtrl.showTimerNotePrompt(); }
      });

      el.analogClock?.addEventListener('pointerdown', (/** @type {PointerEvent} */ e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        if (closestEl(e.target, '.clock-cal-hit, .clock-crown, .clock-timer-dot')) return;
        getSharedAudioCtx();
        analogClockDownMs = performance.now();
        analogClockHeld = false;
        suppressNextClockClick = false;
        cancelClockHold();
        if (alarmCtrl.getState().clockTimerRinging) return;
        if (!medCtrl.isOn()) beginEqSwipeTrack(el.analogClock, e);
        timers.set('clockHold', () => {
          analogClockHeld = true;
          medCtrl.setClockBreath(!medCtrl.isOn(), true);
        }, 400);
      });
      el.analogClock?.addEventListener('pointermove', handleEqSwipeMove);
      el.analogClock?.addEventListener('pointerup', (/** @type {PointerEvent} */ e) => { cancelClockHold(); finishEqSwipe(e, false); });
      el.analogClock?.addEventListener('pointercancel', (/** @type {PointerEvent} */ e) => { cancelClockHold(); finishEqSwipe(e, true); });
      el.analogClock?.addEventListener('pointerleave', cancelClockHold);
      el.analogClock?.addEventListener('click', (/** @type {MouseEvent} */ e) => {
        if (closestEl(e.target, '.clock-crown, .clock-timer-dot')) return;
        if (suppressNextClockClick) { suppressNextClockClick = false; analogClockDownMs = 0; return; }
        const ast = alarmCtrl.getState();
        if (ast.clockTimerRinging) { lastClockClickMs = 0; alarmCtrl.stopClockTimerAlarm(true); analogClockDownMs = 0; return; }
        if (closestEl(e.target, '.clock-cal-hit')) return;
        if (analogClockHeld) { lastClockClickMs = 0; analogClockHeld = false; return; }
        const nowMs = analogClockDownMs || performance.now();
        if (Boolean(s?.ambient?.purr?.on) && !medCtrl.isOn() && !alarmCtrl.isBusy() && lastClockClickMs > 0 && (nowMs - lastClockClickMs) <= 380) {
          lastClockClickMs = 0;
          alarmCtrl.hideClockCrown();
          ctx.sound?.resetPulseTaps?.();
          purrCatPreferred = true;
          syncAmbientClockShell();
          analogClockDownMs = 0;
          return;
        }
        lastClockClickMs = nowMs;
        alarmCtrl.showClockCrown(2500);
        if (ast.clockTimerEndMs > 0) alarmCtrl.showTimerNotePrompt();
        handleBgTap(nowMs);
        analogClockDownMs = 0;
      });
      el.clockCalArc?.addEventListener('click', (/** @type {MouseEvent} */ e) => {
        const hit = closestEl(e.target, '.clock-cal-hit');
        if (!hit || medCtrl.isOn() || alarmCtrl.getState().clockTimerRinging) return;
        e.stopPropagation();
        const now = new Date();
        showCalDay(now.getDate(), 2500, WEEKDAYS[now.getDay()]);
      });

      alarmCtrl.bindCrownEvents();
    }

    return {
      updateAnalogClock,
      setAnalogClock,
      hideClockSlot,
      showPurrCat,
      startAnalogClockLoop,
      stopAnalogClockLoop,
      renderCalendarScale,
      setCalendarScale,
      setClockBreath: (/** @type {boolean} */ next, /** @type {boolean} */ announce) => medCtrl.setClockBreath(next, announce),
      showClockCrown: (/** @type {number} */ ms) => alarmCtrl.showClockCrown(ms),
      syncAmbientClockShell,
      syncCompactClockSlot,
      onPurrChange,
      stopClockTimerAlarm: (/** @type {boolean} */ restore) => alarmCtrl.stopClockTimerAlarm(restore),
      setClockTimerNote: (/** @type {string} */ raw) => alarmCtrl.setClockTimerNote(raw),
      getSavedTimerNotes: () => alarmCtrl.getSavedTimerNotes(),
      showTimerNotePrompt: () => alarmCtrl.showTimerNotePrompt(),
      onTabVisible: () => {
        if (analogClockOn && !isPurrCatVisible()) startAnalogClockLoop();
        if (calendarOn) renderCalendarScale();
        const ast = alarmCtrl.getState();
        if (ast.clockTimerEndMs > 0 && Date.now() >= ast.clockTimerEndMs) alarmCtrl.triggerClockTimerAlarm();
        else if (ast.clockTimerEndMs > 0) alarmCtrl.updateClockTimerVisual();
      },
      onReturnFocus: () => {
        if (alarmCtrl.getState().clockTimerRinging) alarmCtrl.stopClockTimerAlarm(true);
      },
      clearAudioDuckFlags: () => { medCtrl.clearAudioDuck(); alarmCtrl.clearAudioDuck(); },
      clearNoiseDuckFlags: () => { medCtrl.clearNoiseDuck(); alarmCtrl.clearNoiseDuck(); },
      getState: () => ({
        analogClockOn,
        purrCatVisible: isPurrCatVisible(),
        purrCatResume: purrCatResume && Boolean(s?.ambient?.purr?.on),
        calendarOn,
        breathOn: medCtrl.isOn(),
        breathDucking: medCtrl.isDucking(),
        breathNoiseDucking: medCtrl.isNoiseDucking(),
        ...alarmCtrl.getState()
      }),
      bindEvents
    };
  }

  ns.clock = { createClockController };
})();
