// @ts-check
(() => {
  'use strict';

  const ns = /** @type {any} */ (window).TapeBeta = /** @type {any} */ (window).TapeBeta || {};
  const { closestEl, clamp, storage, createTimerBag, formatCompactDuration } = ns.utils;
  const { bindHoldAction } = ns.ui;
  const { createMeditationController, pulseHaptic, playWindingTick } = ns.clockMeditation;
  const { createAlarmController } = ns.clockAlarm;

  const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const CAL_DRAG_PX = 8;
  const CAL_DEG_PER_DAY = 360 / 30.4375;
  const CAL_YEAR_LABEL_DAYS = 330;
  const CAL_PREVIEW_MS = 2400;
  const SWIPE_ACTIVATE_PX = 10;
  const PUSHER_CANCEL_ARM_MS = 2500;
  const PUSHER_HOLD_MS = 450;
  const PUSHER_DRAG_PX = 10;
  const PUSHER_STEP_PX = 18;
  const PUSHER_STEP_MINS = 10;
  const PUSHER_MAX_MINS = 60;
  const AWAY_MIN_SEC = 60;
  const AWAY_TTL_MS = 15 * 60 * 1000;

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
    let oneHandOn = false;
    let renderedCalKey = '';
    let calPreviewOffset = 0;
    let lastAwaySec = 0;
    let lastAwayAtMs = 0;
    let pusherCancelArmed = false;
    const disarmPusherCancel = () => { pusherCancelArmed = false; timers.clear('pusherCancelArm'); };
    let eqSwipeId = -1;

    /** @param {number} sec @param {number} [nowMs] */
    function recordAwayDuration(sec, nowMs = Date.now()) {
      if (Number.isFinite(sec) && sec >= AWAY_MIN_SEC) {
        lastAwaySec = Math.round(sec);
        lastAwayAtMs = nowMs;
      }
    }

    /** @param {number} [nowMs] */
    function getFreshAwaySec(nowMs = Date.now()) {
      if (lastAwaySec >= AWAY_MIN_SEC && (nowMs - lastAwayAtMs) <= AWAY_TTL_MS) return lastAwaySec;
      lastAwaySec = 0;
      lastAwayAtMs = 0;
      return 0;
    }

    function clearAwayDuration() {
      lastAwaySec = 0;
      lastAwayAtMs = 0;
    }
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

    const WATCH_KEY = ctx.KEYS?.watch || 'tape_watch';
    const LEGACY_ELAPSED_KEY = 'tape_elapsed_ts';
    /** @returns {{ elapsed?: number, timer?: { end: number, mins: number, note?: string } }} */
    function loadWatchState() {
      const raw = storage?.getJson?.(WATCH_KEY);
      if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw;
      const legacyRaw = storage?.get?.(LEGACY_ELAPSED_KEY);
      const legacyNum = legacyRaw ? Number(legacyRaw) : 0;
      if (Number.isFinite(legacyNum) && legacyNum > 0 && legacyNum <= Date.now() + 60000) {
        const migrated = { elapsed: legacyNum };
        storage?.setJson?.(WATCH_KEY, migrated);
        storage?.del?.(LEGACY_ELAPSED_KEY);
        return migrated;
      }
      if (legacyRaw !== null) storage?.del?.(LEGACY_ELAPSED_KEY);
      return {};
    }
    /** @param {{ elapsed?: number, timer?: { end: number, mins: number, note?: string } | null }} patch */
    function saveWatchState(patch) {
      const cur = storage?.getJson?.(WATCH_KEY);
      /** @type {Record<string, any>} */
      const next = (cur && typeof cur === 'object' && !Array.isArray(cur)) ? { ...cur } : {};
      if ('elapsed' in patch) {
        if (patch.elapsed && patch.elapsed > 0) next.elapsed = patch.elapsed;
        else delete next.elapsed;
      }
      if ('timer' in patch) {
        if (patch.timer && patch.timer.end > 0) next.timer = patch.timer;
        else delete next.timer;
      }
      if (Object.keys(next).length > 0) storage?.setJson?.(WATCH_KEY, next);
      else storage?.del?.(WATCH_KEY);
    }
    const initialWatch = loadWatchState();
    let elapsedStartMs = (() => {
      const n = Number(initialWatch.elapsed) || 0;
      return Number.isFinite(n) && n > 0 && n <= Date.now() + 60000 ? n : 0;
    })();

    /** @param {number} ms */
    function formatElapsedDuration(ms) {
      const totalMins = Math.floor(Math.max(0, ms) / 60000);
      if (totalMins < 60) return `${totalMins}m`;
      if (totalMins < 1440) {
        const h = Math.floor(totalMins / 60);
        const m = totalMins % 60;
        return m > 0 ? `${h}h ${m}m` : `${h}h`;
      }
      const d = Math.floor(totalMins / 1440);
      const dayMins = totalMins % 1440;
      const h = Math.floor(dayMins / 60);
      const m = dayMins % 60;
      if (h === 0 && m === 0) return `${d}d`;
      if (h === 0) return `${d}d · ${m}m`;
      return m > 0 ? `${d}d · ${h}h ${m}m` : `${d}d · ${h}h`;
    }

    /** @param {number} [nowMs] @param {number} [startMs] */
    function computeElapsedSegments(nowMs = Date.now(), startMs = elapsedStartMs) {
      if (!(startMs > 0)) return { active: false, hoursPhase: false, hourLit: 0, minLit: 0, elapsedMs: 0 };
      const elapsedMs = Math.max(0, nowMs - startMs);
      const totalMins = Math.floor(elapsedMs / 60000);
      const dayMins = totalMins % 1440;
      const hoursPhase = dayMins >= 60;
      const minLit = hoursPhase ? 0 : Math.floor((dayMins + 5) / 10);
      const roundedHours = Math.floor((dayMins + 30) / 60);
      const hourLit = hoursPhase ? ((roundedHours - 1) % 3) + 1 : 0;
      return { active: true, hoursPhase, hourLit, minLit, elapsedMs };
    }

    /** @param {number} [nowMs] @param {number} [startMs] */
    function updateElapsedHandsUI(nowMs = Date.now(), startMs = elapsedStartMs) {
      const seg = computeElapsedSegments(nowMs, startMs);
      el.clockFace?.classList?.toggle('elapsed-mode', seg.active);
      el.clockFace?.classList?.toggle('elapsed-hours', Boolean(seg.active && seg.hoursPhase));
      el.clockPusher?.classList?.toggle('active', seg.active);
      const hSegs = el.clockSegH?.querySelectorAll?.('[data-seg]') || [];
      for (let i = 0; i < hSegs.length; i++) {
        hSegs[i]?.classList?.toggle('lit', seg.active && i < seg.hourLit);
      }
      const mSegs = el.clockSegM?.querySelectorAll?.('[data-seg]') || [];
      for (let i = 0; i < mSegs.length; i++) {
        mSegs[i]?.classList?.toggle('lit', seg.active && !seg.hoursPhase && i < seg.minLit);
      }
      if (el.clockPusher) {
        const tip = seg.active
          ? `Elapsed: ${formatElapsedDuration(seg.elapsedMs)} · 2× Tap: Reset · Hold: Presence`
          : 'Tap: Start (W) · Drag: -10..60m · Hold: Presence';
        if (ctx.ui?.setTip) ctx.ui.setTip(el.clockPusher, tip);
        else el.clockPusher.setAttribute?.('data-tip', tip);
        el.clockPusher.setAttribute?.('aria-label', tip);
      }
    }

    /** @param {number} [nowMs] @param {{ announce?: boolean }} [opts] */
    function startElapsedInterval(nowMs = Date.now(), { announce = true } = {}) {
      disarmPusherCancel();
      elapsedStartMs = nowMs;
      saveWatchState({ elapsed: nowMs });
      updateElapsedHandsUI(nowMs);
      pulseHaptic(12);
      if (announce) showToast('Interval: 0m', 1500);
    }

    /** @param {boolean} [announce] */
    function stopElapsedInterval(announce = true) {
      disarmPusherCancel();
      const prevMs = elapsedStartMs > 0 ? Math.max(0, Date.now() - elapsedStartMs) : 0;
      elapsedStartMs = 0;
      saveWatchState({ elapsed: 0 });
      updateElapsedHandsUI();
      pulseHaptic(14);
      if (announce) showToast(prevMs >= 60000 ? `Interval: Off · ${formatElapsedDuration(prevMs)}` : 'Interval: Off', 1800);
    }

    /**
     * Live-preview elapsed interval rewound by `mins` directly from `nowMs`.
     * @param {number} mins
     * @param {number} nowMs
     */
    function applyPusherPreview(mins, nowMs) {
      alarmCtrl.previewClockMinuteOffset(-mins);
      if (mins > 0) {
        updateElapsedHandsUI(nowMs, nowMs - mins * 60000);
        showSheetPulse(`-${mins}m`, { visMs: 2500, counting: mins < 60 });
      } else {
        updateElapsedHandsUI(nowMs, elapsedStartMs);
        showSheetPulse(elapsedStartMs > 0 ? formatElapsedDuration(nowMs - elapsedStartMs) : 'Off', { visMs: 2500, counting: true });
      }
    }

    /** @param {number} mins @param {number} [nowMs] */
    function rewindElapsedInterval(mins, nowMs = Date.now()) {
      const clamped = clamp(Math.round(Number(mins) || 0), 0, PUSHER_MAX_MINS);
      if (clamped <= 0 || elapsedStartMs > 0) return;
      clearAwayDuration();
      startElapsedInterval(nowMs - clamped * 60000, { announce: false });
      showToast(`Interval: ${formatElapsedDuration(clamped * 60000)}`, 1800);
    }

    function tapElapsedPusher() {
      if (!analogClockOn) setAnalogClock(true, true);
      alarmCtrl.showClockCrown(2500, 'pusher');
      const awaySec = getFreshAwaySec();
      if (awaySec > 0) clearAwayDuration();
      if (!(elapsedStartMs > 0)) {
        startElapsedInterval(Date.now(), { announce: false });
        showToast(awaySec > 0 ? `Interval: 0m · Away ${formatCompactDuration(awaySec)}` : 'Interval: 0m', awaySec > 0 ? 3500 : 1500);
        return;
      }
      if (pusherCancelArmed) {
        disarmPusherCancel();
        stopElapsedInterval(true);
        return;
      }
      pusherCancelArmed = true;
      timers.set('pusherCancelArm', disarmPusherCancel, PUSHER_CANCEL_ARM_MS);
      const durStr = formatElapsedDuration(Date.now() - elapsedStartMs);
      showToast(
        awaySec > 0 ? `Interval · ${durStr} · Away ${formatCompactDuration(awaySec)}` : `Interval · ${durStr} · Tap again to reset`,
        awaySec > 0 ? 3500 : PUSHER_CANCEL_ARM_MS
      );
    }

    function updateAnalogClock(date = new Date()) {
      if (alarmCtrl.isHandPreviewing()) return;
      const m = date.getMinutes() + date.getSeconds() / 60;
      const h = (date.getHours() % 12) + m / 60;
      const rotH = `rotate(${(h * 30).toFixed(1)} 60 60)`;
      const rotM = `rotate(${(m * 6).toFixed(1)} 60 60)`;
      el.clockHandH?.setAttribute('transform', rotH);
      el.clockHandM?.setAttribute('transform', rotM);
      el.clockSegH?.setAttribute?.('transform', rotH);
      el.clockSegM?.setAttribute?.('transform', rotM);
      updateElapsedHandsUI(date.getTime());
    }

    const stopAnalogClockLoop = () => timers.clear('clockTick');
    function startAnalogClockLoop() {
      stopAnalogClockLoop();
      if (!analogClockOn || document.hidden) return;
      updateAnalogClock();
      timers.setInterval('clockTick', updateAnalogClock, 10000);
    }

    /**
     * @param {Date} baseDate
     * @param {Date} targetDate
     * @param {number} offsetDays
     */
    function formatCalPreviewLabels(baseDate, targetDate, offsetDays) {
      if (offsetDays === 0) return { weekday: WEEKDAYS[targetDate.getDay()], delta: 'today' };
      const daysStr = `${offsetDays > 0 ? '+' : ''}${offsetDays}d`;
      if (Math.abs(offsetDays) >= CAL_YEAR_LABEL_DAYS) {
        const yr = String(targetDate.getFullYear()).slice(-2);
        return {
          weekday: `${WEEKDAYS_SHORT[targetDate.getDay()]} · ${MONTHS_SHORT[targetDate.getMonth()]} '${yr}`,
          delta: daysStr
        };
      }
      if (targetDate.getFullYear() === baseDate.getFullYear() && targetDate.getMonth() === baseDate.getMonth()) {
        return { weekday: WEEKDAYS[targetDate.getDay()], delta: daysStr };
      }
      return { weekday: WEEKDAYS[targetDate.getDay()], delta: `${MONTHS_SHORT[targetDate.getMonth()]} · ${daysStr}` };
    }

    /** @param {number|string} day @param {number} [autoHideMs] @param {string} [weekday] @param {string} [delta] */
    function showCalDay(day, autoHideMs = 2500, weekday = '', delta = '') {
      if (!el.clockCalDay || !el.analogClock) return;
      timers.clear('calDay');
      el.clockCalDay.textContent = String(day);
      el.clockCalDay.classList.add('show');
      if (el.clockCalWeekday) {
        el.clockCalWeekday.textContent = weekday;
        el.clockCalWeekday.classList.toggle('show', Boolean(weekday));
      }
      if (el.clockCalDelta) {
        el.clockCalDelta.textContent = delta;
        el.clockCalDelta.classList.toggle('show', Boolean(delta));
      }
      el.analogClock.classList.add('cal-day-visible');
      if (autoHideMs > 0) timers.set('calDay', hideCalDay, autoHideMs);
    }

    function hideCalDay() {
      timers.clear('calDay');
      el.clockCalDay?.classList.remove('show');
      el.clockCalWeekday?.classList.remove('show');
      el.clockCalDelta?.classList.remove('show');
      el.analogClock?.classList.remove('cal-day-visible');
      el.clockCalArc?.classList.remove('scrubbing');
      if (calPreviewOffset !== 0) {
        calPreviewOffset = 0;
        if (analogClockOn && calendarOn) renderCalendarScale();
      }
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
      const launcherVisible = Boolean(el.launcher && !el.launcher.classList.contains('hidden'));
      const showTapper = Boolean(ctx.tapper?.isWidgetOpen?.()) && !launcherVisible && !medCtrl.isOn() && !alarmCtrl.isBusy();
      if (!showTapper && ctx.tapper?.isWidgetOpen?.()) ctx.tapper?.closeWidget?.(true);
      const showCat = !showTapper && isPurrCatVisible();
      const showClock = !showTapper && analogClockOn && !showCat;
      el.purrCat?.classList.toggle('visible', showCat);
      el.analogClock?.classList.toggle('visible', showClock);
      el.tapperWidget?.classList.toggle('visible', showTapper);
      el.tapperWidget?.setAttribute?.('aria-hidden', showTapper ? 'false' : 'true');
      el.ambientWidgets?.classList.toggle('has-widget', showClock || showCat || showTapper);
      if (!showClock && !showCat) closeClockEqPad();
      if (!showClock) {
        alarmCtrl.hideClockCrown();
        hideCalDay();
        stopAnalogClockLoop();
      } else {
        startAnalogClockLoop();
      }
      if (!showClock && medCtrl.isOn()) medCtrl.setClockBreath(false);
      document.body?.classList?.toggle('launcher-meditation', medCtrl.isOn() && launcherVisible);
      if (el.launcherMeditationBtn) {
        const medLabel = medCtrl.isOn() ? 'Stop Meditation (Shift+M)' : 'Meditation (Shift+M)';
        el.launcherMeditationBtn.classList.toggle('active', medCtrl.isOn());
        el.launcherMeditationBtn.setAttribute('aria-pressed', String(medCtrl.isOn()));
        el.launcherMeditationBtn.setAttribute('aria-label', medLabel);
        el.launcherMeditationBtn.setAttribute('data-tip', medLabel);
      }
      syncCompactClockSlot();
      ctx.syncRoomHash?.();
    }

    const medCtrl = createMeditationController({
      el, getState, getSharedAudioCtx, getTargetAudioVolume, rampAudioVolume,
      syncBgNoiseVolume, showSheetPulse, formatStopwatch, showToast,
      closeClockEqPad, hideCalDay, syncAmbientClockShell,
      setPlayerUiHidden: (/** @type {boolean} */ hidden) => ctx.player?.setUiHidden?.(hidden),
      syncBgColor: () => ctx.ui?.syncBgColor?.()
    });

    const alarmCtrl = createAlarmController({
      el, ctx, getState,
      TIMER_NOTES_KEY: ctx.KEYS?.timerNotes || 'tape_timer_notes',
      PREFS_KEY: ctx.KEYS?.prefs || 'tape_prefs',
      getSharedAudioCtx, getTargetAudioVolume, rampAudioVolume, syncBgNoiseVolume,
      showSheetPulse, showToast, showTimerNoteToast,
      isAnalogClockOn: () => analogClockOn,
      toggleOneHandClock: () => setOneHandClock(!oneHandOn, true, true),
      loadSavedTimer: () => initialWatch.timer || null,
      saveTimerState: (/** @type {{ end: number, mins: number, note?: string } | null} */ t) => saveWatchState({ timer: t }),
      updateAnalogClock, hideCalDay, syncAmbientClockShell
    });

    /** @param {boolean} isOn */
    function onPurrChange(isOn) {
      if (isOn) ctx.tapper?.closeWidget?.(true);
      purrCatResume = false;
      purrCatPreferred = isOn ? (!medCtrl.isOn() && !alarmCtrl.isBusy()) : false;
      syncAmbientClockShell();
    }

    /** @param {boolean} next @param {boolean} [persist] */
    function setAnalogClock(next, persist = true) {
      ctx.tapper?.closeWidget?.(true);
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
      ctx.tapper?.closeWidget?.(true);
      purrCatResume = false;
      purrCatPreferred = true;
      syncAmbientClockShell();
    }

    /** @param {Date} [date] @param {number} [offsetDays] */
    function renderCalendarScale(date = new Date(), offsetDays = 0) {
      if (!el.clockCalArc) return;
      const y = date.getFullYear();
      const m = date.getMonth();
      const today = date.getDate();
      const off = Math.round(Number(offsetDays) || 0);
      const key = `${y}-${m}-${today}-${off}`;
      if (key === renderedCalKey && el.clockCalArc.innerHTML) return;
      renderedCalKey = key;

      const daysInMonth = new Date(y, m + 1, 0).getDate();
      const R = 48;
      const pt = (/** @type {number} */ deg) => {
        const rad = ((deg - 90) * Math.PI) / 180;
        return [60 + R * Math.cos(rad), 60 + R * Math.sin(rad)];
      };
      const parts = [];
      const absOff = Math.abs(off);
      if (off !== 0 && absOff >= daysInMonth) {
        const target = new Date(y, m, today + off);
        const targetDay = target.getDate();
        const targetDim = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
        const tStep = 360 / targetDim;
        const startD = off > 0 ? 1 : targetDay;
        const endD = off > 0 ? targetDay : targetDim;
        for (let d = startD; d <= endD; d++) {
          const [x1, y1] = pt((d - 1) * tStep + 1.4);
          const [x2, y2] = pt(d * tStep - 1.4);
          const cls = d === targetDay ? 'clock-cal-seg selected' : 'clock-cal-seg trail';
          parts.push(`<path class="${cls}" data-day="${d}" d="M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${R} ${R} 0 0 1 ${x2.toFixed(2)} ${y2.toFixed(2)}"/>`);
        }
        parts.push(`<circle class="clock-cal-hit" cx="60" cy="60" r="${R}"/>`);
        el.clockCalArc.innerHTML = parts.join('');
        return;
      }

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
      for (const d of activeWeekDays) {
        const [x1, y1] = pt((d - 1) * stepDeg + 1.4);
        const [x2, y2] = pt(d * stepDeg - 1.4);
        parts.push(`<path class="${d === today ? 'clock-cal-seg today' : 'clock-cal-seg'}" data-day="${d}" d="M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${R} ${R} 0 0 1 ${x2.toFixed(2)} ${y2.toFixed(2)}"/>`);
      }
      if (off !== 0) {
        const dir = off > 0 ? 1 : -1;
        for (let k = 1; k <= absOff; k++) {
          const dObj = new Date(y, m, today + dir * k);
          const dNum = dObj.getDate();
          const dDim = new Date(dObj.getFullYear(), dObj.getMonth() + 1, 0).getDate();
          const dStep = 360 / dDim;
          const [x1, y1] = pt((dNum - 1) * dStep + 1.4);
          const [x2, y2] = pt(dNum * dStep - 1.4);
          const cls = k === absOff ? 'clock-cal-seg selected' : 'clock-cal-seg trail';
          parts.push(`<path class="${cls}" data-day="${dNum}" d="M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${R} ${R} 0 0 1 ${x2.toFixed(2)} ${y2.toFixed(2)}"/>`);
        }
        parts.push(`<circle class="clock-cal-hit" cx="60" cy="60" r="${R}"/>`);
      } else if (activeWeekDays.length > 0) {
        const hitA1 = (activeWeekDays[0] - 1) * stepDeg;
        const hitA2 = activeWeekDays[activeWeekDays.length - 1] * stepDeg;
        const [hx1, hy1] = pt(hitA1);
        const [hx2, hy2] = pt(hitA2);
        parts.push(`<path class="clock-cal-hit" d="M ${hx1.toFixed(2)} ${hy1.toFixed(2)} A ${R} ${R} 0 ${(hitA2 - hitA1) > 180 ? 1 : 0} 1 ${hx2.toFixed(2)} ${hy2.toFixed(2)}"/>`);
      }
      el.clockCalArc.innerHTML = parts.join('');
    }

    /**
     * @param {Date} baseDate
     * @param {number} offsetDays
     * @param {number} [autoHideMs]
     */
    function applyCalScrubPreview(baseDate, offsetDays, autoHideMs = 0) {
      const off = Math.round(Number(offsetDays) || 0);
      calPreviewOffset = off;
      const target = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate() + off);
      renderCalendarScale(baseDate, off);
      const { weekday, delta } = formatCalPreviewLabels(baseDate, target, off);
      showCalDay(target.getDate(), autoHideMs, weekday, delta);
    }

    /** @param {boolean} next @param {boolean} [persist] @param {boolean} [announce] */
    function setOneHandClock(next, persist = true, announce = false) {
      oneHandOn = Boolean(next);
      el.clockFace?.classList?.toggle('one-hand', oneHandOn);
      if (persist) savePrefs();
      if (announce) {
        pulseHaptic(10);
        showToast(oneHandOn ? 'Clock: One-Hand' : 'Clock: Standard', 1500);
      }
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
        onClick: () => (isPurrCatVisible() || ctx.tapper?.isWidgetOpen?.() ? setAnalogClock(true, true) : setAnalogClock(!analogClockOn, true)),
        onHold: () => {
          if (!analogClockOn) { showToast('Turn on Clock first'); return; }
          setCalendarScale(!calendarOn, true);
        },
        onSwipeUp: () => {
          if (!analogClockOn) setAnalogClock(true, true);
          medCtrl.setClockBreath(!medCtrl.isOn(), true);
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
        if (ast.clockTimerEndMs > 0) { lastClockClickMs = 0; alarmCtrl.showClockCrown(2500, 'crown'); alarmCtrl.showTimerNotePrompt(); }
      });

      el.analogClock?.addEventListener('pointerdown', (/** @type {PointerEvent} */ e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        if (closestEl(e.target, '.clock-cal-hit, .clock-crown, .clock-pusher, .clock-timer-dot')) return;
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
        if (closestEl(e.target, '.clock-crown, .clock-pusher, .clock-timer-dot')) return;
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
      if (el.clockCalArc) {
        let calPointerId = -1;
        let calStartX = 0;
        let calStartY = 0;
        let calCx = 94;
        let calCy = 94;
        let calPrevAngle = 0;
        let calAccumDeg = 0;
        let calBaseOffset = 0;
        let calOffsetDays = 0;
        let calStepDeg = 360 / 30;
        let calBaseDate = new Date();
        let calDragged = false;
        let suppressCalClick = false;
        const getClockAngleDeg = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ cx, /** @type {number} */ cy) =>
          (Math.atan2(y - cy, x - cx) * 180 / Math.PI + 90 + 360) % 360;
        const showTodayCal = () => {
          if (medCtrl.isOn() || alarmCtrl.getState().clockTimerRinging) return;
          const now = new Date();
          calPreviewOffset = 0;
          renderCalendarScale(now, 0);
          showCalDay(now.getDate(), 2500, WEEKDAYS[now.getDay()]);
        };

        el.clockCalArc.addEventListener('pointerdown', (/** @type {PointerEvent} */ e) => {
          if (e.pointerType === 'mouse' && e.button !== 0) return;
          const hit = closestEl(e.target, '.clock-cal-hit');
          if (!hit || medCtrl.isOn() || alarmCtrl.getState().clockTimerRinging) return;
          e.preventDefault();
          e.stopPropagation();
          const rect = el.analogClock?.getBoundingClientRect?.();
          calCx = rect && rect.width > 0 ? rect.left + rect.width / 2 : 94;
          calCy = rect && rect.height > 0 ? rect.top + rect.height / 2 : 94;
          calPointerId = e.pointerId ?? 0;
          calStartX = e.clientX || 0;
          calStartY = e.clientY || 0;
          calPrevAngle = getClockAngleDeg(calStartX, calStartY, calCx, calCy);
          calAccumDeg = 0;
          calBaseOffset = calPreviewOffset;
          calOffsetDays = calPreviewOffset;
          calBaseDate = new Date();
          calStepDeg = CAL_DEG_PER_DAY;
          calDragged = false;
          try { el.clockCalArc.setPointerCapture?.(calPointerId); } catch {}
        });
        const handleCalMove = (/** @type {PointerEvent} */ e) => {
          if (calPointerId === -1 || (e.pointerId ?? 0) !== calPointerId) return;
          const mx = e.clientX || 0;
          const my = e.clientY || 0;
          const justStarted = !calDragged;
          if (justStarted) {
            if (Math.hypot(mx - calStartX, my - calStartY) < CAL_DRAG_PX) return;
            calDragged = true;
            suppressCalClick = true;
            alarmCtrl.hideClockCrown();
            el.clockCalArc.classList.add('scrubbing');
          }
          const angle = getClockAngleDeg(mx, my, calCx, calCy);
          const dDeg = ((angle - calPrevAngle + 540) % 360) - 180;
          calPrevAngle = angle;
          calAccumDeg += dDeg;
          const nextOffset = calBaseOffset + Math.round(calAccumDeg / calStepDeg);
          if (justStarted || nextOffset !== calOffsetDays) {
            calOffsetDays = nextOffset;
            applyCalScrubPreview(calBaseDate, calOffsetDays, 0);
            if (!justStarted || nextOffset !== 0) pulseHaptic(6);
          }
        };
        const finishCalPointer = (/** @type {PointerEvent} */ e, /** @type {boolean} */ cancelled) => {
          const pid = e.pointerId ?? 0;
          if (calPointerId === -1 || pid !== calPointerId) return;
          const wasDragged = calDragged;
          const commitOffset = calOffsetDays;
          const commitBase = calBaseDate;
          calPointerId = -1;
          calDragged = false;
          el.clockCalArc.classList.remove('scrubbing');
          try { if (el.clockCalArc.hasPointerCapture?.(pid)) el.clockCalArc.releasePointerCapture(pid); } catch {}
          if (wasDragged) {
            if (cancelled) {
              hideCalDay();
            } else {
              applyCalScrubPreview(commitBase, commitOffset, CAL_PREVIEW_MS);
            }
            timers.set('calSuppress', () => { suppressCalClick = false; }, 350);
          } else if (!cancelled) {
            suppressCalClick = true;
            timers.set('calSuppress', () => { suppressCalClick = false; }, 350);
            showTodayCal();
          }
        };
        window.addEventListener('pointermove', handleCalMove);
        el.clockCalArc.addEventListener('pointerup', (/** @type {PointerEvent} */ e) => finishCalPointer(e, false));
        el.clockCalArc.addEventListener('pointercancel', (/** @type {PointerEvent} */ e) => finishCalPointer(e, true));
        window.addEventListener('pointerup', (/** @type {PointerEvent} */ e) => finishCalPointer(e, false));
        window.addEventListener('pointercancel', (/** @type {PointerEvent} */ e) => finishCalPointer(e, true));
        window.addEventListener('touchmove', (e) => { if (calPointerId !== -1) e.preventDefault(); }, { passive: false });
        el.clockCalArc.addEventListener('click', (/** @type {MouseEvent} */ e) => {
          if (suppressCalClick) {
            suppressCalClick = false;
            timers.clear('calSuppress');
            e.stopPropagation();
            return;
          }
          const hit = closestEl(e.target, '.clock-cal-hit');
          if (!hit || medCtrl.isOn() || alarmCtrl.getState().clockTimerRinging) return;
          e.stopPropagation();
          showTodayCal();
        });
        el.clockCalArc.addEventListener('wheel', (/** @type {WheelEvent} */ e) => {
          if (!closestEl(e.target, '.clock-cal-hit') || medCtrl.isOn() || alarmCtrl.getState().clockTimerRinging) return;
          e.preventDefault();
          e.stopPropagation();
          alarmCtrl.hideClockCrown();
          const next = calPreviewOffset + (e.deltaY > 0 ? 1 : -1);
          applyCalScrubPreview(new Date(), next, CAL_PREVIEW_MS);
        }, { passive: false });
      }

      alarmCtrl.bindCrownEvents();

      if (el.clockPusher) {
        let pusherPointerId = -1;
        let pusherStartX = 0;
        let pusherStartY = 0;
        let pusherDragged = false;
        let pusherHoldFired = false;
        let pusherWasRunning = false;
        let pusherWasShownOnDown = false;
        let pusherNowMs = 0;
        let pusherMins = 0;
        let pusherWheelMins = 0;
        let suppressPusherClick = false;
        const clearPusherHold = () => {
          timers.clear('pusherHold');
        };
        const scheduleClearSuppress = () => {
          timers.set('pusherSuppress', () => { suppressPusherClick = false; }, 0);
        };
        el.clockPusher.addEventListener('pointerdown', (/** @type {PointerEvent} */ e) => {
          if (e.pointerType === 'mouse' && e.button !== 0) return;
          e.preventDefault();
          e.stopPropagation();
          hideCalDay();
          getSharedAudioCtx();
          timers.clear('pusherWheel');
          if (pusherWheelMins > 0) {
            pusherWheelMins = 0;
            alarmCtrl.restoreClockMinuteHand();
            updateElapsedHandsUI();
          }
          const pid = e.pointerId ?? 0;
          pusherPointerId = pid;
          pusherStartX = e.clientX || 0;
          pusherStartY = e.clientY || 0;
          pusherDragged = false;
          pusherHoldFired = false;
          suppressPusherClick = false;
          clearPusherHold();
          pusherWasRunning = elapsedStartMs > 0;
          pusherWasShownOnDown = el.clockPusher.classList.contains('shown');
          pusherNowMs = Date.now();
          pusherMins = 0;
          alarmCtrl.showClockCrown(0, 'pusher');
          timers.set('pusherHold', () => {
            if (pusherPointerId !== pid || pusherDragged) return;
            pusherHoldFired = true;
            suppressPusherClick = true;
            pulseHaptic(12);
            alarmCtrl.showClockCrown(2500, 'pusher');
            ctx.tapper?.open?.();
          }, PUSHER_HOLD_MS);
          try { el.clockPusher.setPointerCapture?.(pid); } catch {}
        });
        const handlePusherMove = (/** @type {PointerEvent} */ e) => {
          if (pusherPointerId === -1 || (e.pointerId ?? 0) !== pusherPointerId) return;
          if (pusherHoldFired) return;
          const dx = (e.clientX || 0) - pusherStartX;
          const dy = (e.clientY || 0) - pusherStartY;
          const justStarted = !pusherDragged;
          if (justStarted) {
            if (Math.hypot(dx, dy) < PUSHER_DRAG_PX) return;
            clearPusherHold();
            if (pusherWasRunning) {
              suppressPusherClick = true;
              return;
            }
            pusherDragged = true;
            suppressPusherClick = true;
            el.clockPusher?.classList.add('dragging');
            const awaySec = getFreshAwaySec();
            if (awaySec > 0) showToast(`Away · ${formatCompactDuration(awaySec)}`, 4500);
          }
          // Tangent parallel to 2-o'clock pusher: up-left (-0.5, -0.866) winds CCW from "now".
          const alongPx = -(dx * 0.5 + dy * 0.866);
          const mins = clamp(Math.round(alongPx / PUSHER_STEP_PX), 0, PUSHER_MAX_MINS / PUSHER_STEP_MINS) * PUSHER_STEP_MINS;
          if (justStarted || mins !== pusherMins) {
            pusherMins = mins;
            applyPusherPreview(mins, pusherNowMs);
            if (!justStarted || mins > 0) {
              pulseHaptic(8);
              playWindingTick(getSharedAudioCtx(), 'pusher');
            }
          }
        };
        const finishPusherPointer = (/** @type {PointerEvent} */ e, /** @type {boolean} */ cancelled) => {
          const pid = e.pointerId ?? 0;
          if (pusherPointerId === -1 || pid !== pusherPointerId) return;
          clearPusherHold();
          const wasHold = pusherHoldFired;
          const wasDragged = pusherDragged;
          const commitMins = pusherMins;
          pusherPointerId = -1;
          pusherHoldFired = false;
          pusherDragged = false;
          pusherMins = 0;
          el.clockPusher?.classList.remove('dragging');
          try { if (el.clockPusher?.hasPointerCapture?.(pid)) el.clockPusher.releasePointerCapture(pid); } catch {}
          if (wasHold) {
            scheduleClearSuppress();
            return;
          }
          if (wasDragged) {
            if (!cancelled && commitMins > 0) {
              rewindElapsedInterval(commitMins, Date.now());
              alarmCtrl.restoreClockMinuteHand();
            } else {
              alarmCtrl.restoreClockMinuteHand();
              updateElapsedHandsUI();
            }
            scheduleClearSuppress();
            alarmCtrl.showClockCrown(2500, 'pusher');
          } else {
            if (!pusherWasShownOnDown) {
              suppressPusherClick = true;
              scheduleClearSuppress();
              const awaySec = getFreshAwaySec();
              if (awaySec > 0) showToast(`Away · ${formatCompactDuration(awaySec)}`, 4000);
            } else if (suppressPusherClick) {
              scheduleClearSuppress();
            }
            alarmCtrl.showClockCrown(2500, 'pusher');
          }
        };
        window.addEventListener('pointermove', handlePusherMove);
        el.clockPusher.addEventListener('pointerup', (/** @type {PointerEvent} */ e) => finishPusherPointer(e, false));
        el.clockPusher.addEventListener('pointercancel', (/** @type {PointerEvent} */ e) => finishPusherPointer(e, true));
        window.addEventListener('pointerup', (/** @type {PointerEvent} */ e) => finishPusherPointer(e, false));
        window.addEventListener('pointercancel', (/** @type {PointerEvent} */ e) => finishPusherPointer(e, true));
        window.addEventListener('touchmove', (e) => { if (pusherPointerId !== -1) e.preventDefault(); }, { passive: false });
        el.clockPusher.addEventListener('click', (/** @type {MouseEvent} */ e) => {
          e.stopPropagation();
          if (suppressPusherClick) return;
          if (!el.clockPusher?.classList.contains('shown')) {
            alarmCtrl.showClockCrown(2500, 'pusher');
            return;
          }
          tapElapsedPusher();
        });
        el.clockPusher.addEventListener('wheel', (/** @type {WheelEvent} */ e) => {
          e.preventDefault();
          e.stopPropagation();
          hideCalDay();
          getSharedAudioCtx();
          alarmCtrl.showClockCrown(2500, 'pusher');
          if (elapsedStartMs > 0 && pusherWheelMins === 0) return;
          const dir = e.deltaY < 0 ? 1 : -1;
          const next = clamp(pusherWheelMins + dir * PUSHER_STEP_MINS, 0, PUSHER_MAX_MINS);
          if (next === pusherWheelMins) return;
          if (pusherWheelMins === 0 && next > 0) {
            const awaySec = getFreshAwaySec();
            if (awaySec > 0) showToast(`Away · ${formatCompactDuration(awaySec)}`, 4500);
          }
          pusherWheelMins = next;
          pulseHaptic(8);
          playWindingTick(getSharedAudioCtx(), 'pusher');
          applyPusherPreview(pusherWheelMins, Date.now());
          timers.set('pusherWheel', () => {
            const commit = pusherWheelMins;
            pusherWheelMins = 0;
            if (commit > 0) {
              rewindElapsedInterval(commit, Date.now());
              alarmCtrl.restoreClockMinuteHand();
            } else {
              alarmCtrl.restoreClockMinuteHand();
              updateElapsedHandsUI();
            }
          }, 650);
        }, { passive: false });
      }
    }

    updateElapsedHandsUI();
    alarmCtrl.restoreSavedTimer();

    return {
      updateAnalogClock,
      setAnalogClock,
      hideClockSlot,
      showPurrCat,
      startAnalogClockLoop,
      stopAnalogClockLoop,
      renderCalendarScale,
      setCalendarScale,
      setOneHandClock,
      setClockBreath: (/** @type {boolean} */ next, /** @type {boolean} */ announce) => medCtrl.setClockBreath(next, announce),
      showClockCrown: (/** @type {number} */ ms, /** @type {'both' | 'crown' | 'pusher' | undefined} */ which) => alarmCtrl.showClockCrown(ms, which),
      syncAmbientClockShell,
      syncCompactClockSlot,
      onPurrChange,
      stopClockTimerAlarm: (/** @type {boolean} */ restore) => alarmCtrl.stopClockTimerAlarm(restore),
      setClockTimerNote: (/** @type {string} */ raw) => alarmCtrl.setClockTimerNote(raw),
      getSavedTimerNotes: () => alarmCtrl.getSavedTimerNotes(),
      showTimerNotePrompt: () => alarmCtrl.showTimerNotePrompt(),
      tapElapsedPusher,
      startElapsedInterval,
      stopElapsedInterval,
      rewindElapsedInterval,
      computeElapsedSegments,
      recordAwayDuration,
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
        oneHandOn,
        breathOn: medCtrl.isOn(),
        breathDucking: medCtrl.isDucking(),
        breathNoiseDucking: medCtrl.isNoiseDucking(),
        elapsedStartMs,
        ...alarmCtrl.getState()
      }),
      bindEvents
    };
  }

  ns.clock = { createClockController };
})();
