// @ts-check
(() => {
  'use strict';

  const ns = /** @type {any} */ (window).TapeBeta = /** @type {any} */ (window).TapeBeta || {};
  const { closestEl, clamp, storage } = ns.utils;

  const CLOCK_TIMER_PRESETS = [0, 1, 2, 5, 10, 15, 20, 30, 40, 60];
  const CLOCK_TIMER_MAX_MINS = 60;
  const CLOCK_TIMER_NOTE_MAX_LEN = 60;
  const CLOCK_TIMER_SAVED_MAX = 5;
  const CLOCK_TIMER_SPEECH_DELAY_MS = 950;
  const CROWN_FINE_HOLD_MS = 550;
  const CROWN_FINE_STEP_PX = 14;
  const CROWN_FINE_MOVE_TOL_PX = 6;

  /** @param {number} mins */
  function nearestPresetIdx(mins) {
    let bestIdx = 0;
    let bestDiff = Infinity;
    for (let i = 0; i < CLOCK_TIMER_PRESETS.length; i++) {
      const diff = Math.abs(CLOCK_TIMER_PRESETS[i] - mins);
      if (diff < bestDiff) { bestDiff = diff; bestIdx = i; }
    }
    return bestIdx;
  }

  /** @param {number} mins */
  function presetBounds(mins) {
    let loIdx = 0;
    let hiIdx = CLOCK_TIMER_PRESETS.length - 1;
    for (let i = 0; i < CLOCK_TIMER_PRESETS.length; i++) {
      if (CLOCK_TIMER_PRESETS[i] <= mins) loIdx = i;
      if (CLOCK_TIMER_PRESETS[i] >= mins) { hiIdx = i; break; }
    }
    return { loIdx, hiIdx };
  }

  /**
   * @param {any} ctx
   */
  function createClockController(ctx) {
    const { el, state: s, ui: { showToast, showTimerNoteToast } } = ctx;
    const { bindHoldAction } = ns.ui;
    const TIMER_NOTES_KEY = ctx.KEYS?.timerNotes || 'tape_timer_notes';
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
    let breathOn = false;
    let breathDucking = false;
    let breathNoiseDucking = false;
    let breathStartedMs = 0;
    /** @type {number[]} */
    let breathTimers = [];

    let clockTimerPresetIdx = 0;
    let clockTimerMins = 0;
    let clockTimerEndMs = 0;
    let clockTimerNote = '';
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
    let clockTimerSpeechTimer;
    /** @type {number | undefined} */
    let clockTimerWheelPromptTimer;
    /** @type {number | undefined} */
    let clockCrownHideTimer;
    /** @type {number | undefined} */
    let clockCrownWheelTimer;
    /** @type {Notification | null} */
    let clockTimerNotification = null;

    /** @type {number | undefined} */
    let analogClockTimer;
    /** @type {number | undefined} */
    let calDayTimer;
    let renderedCalKey = '';
    const SWIPE_ACTIVATE_PX = 10;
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
      if (clockHandPreviewing) return;
      const m = date.getMinutes() + date.getSeconds() / 60;
      const h = (date.getHours() % 12) + m / 60;
      el.clockHandH?.setAttribute('transform', `rotate(${(h * 30).toFixed(1)} 60 60)`);
      el.clockHandM?.setAttribute('transform', `rotate(${(m * 6).toFixed(1)} 60 60)`);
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

    /** @param {number | number[]} [ms] */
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
      el.ambientWidgets?.classList.toggle('breathing', breathOn);
      if (breathOn) {
        closeClockEqPad();
        try { void ring?.getBoundingClientRect(); } catch {}
        ring?.classList.add('breathing');
        guide?.classList.add('breathing');
      }
      if (breathOn) {
        hideCalDay();
        const launcherVisible = Boolean(el.launcher && !el.launcher.classList.contains('hidden'));
        if (!launcherVisible && !getState().uiHidden) ctx.player?.setUiHidden?.(true);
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
      syncAmbientClockShell();
      ctx.ui?.syncBgColor?.();
      if (announce) showToast(breathOn ? 'Meditation · Click circle for Jam' : 'Meditation: Done');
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
      if (ms > 0 && !clockTimerRinging) {
        clockCrownHideTimer = window.setTimeout(() => {
          clockCrownHideTimer = undefined;
          if (!clockTimerRinging && !el.clockCrown?.classList.contains('dragging')) {
            el.clockCrown?.classList.remove('shown');
          }
        }, ms);
      }
    }

    function hideClockCrown() {
      clearTimeout(clockCrownHideTimer);
      clockCrownHideTimer = undefined;
      el.clockCrown?.classList.remove('shown');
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
        el.analogClock?.classList.add('timer-ringing');
        crown?.classList.add('shown', 'active', 'ringing');
        dot?.classList.remove('active');
        dot?.classList.add('ringing');
        return;
      }
      el.analogClock?.classList.remove('timer-ringing');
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

    /** @param {string} raw */
    function normalizeTimerNote(raw) {
      const s = String(raw || '').replace(/\s+/g, ' ').trim();
      if (s.length <= CLOCK_TIMER_NOTE_MAX_LEN) return s;
      const cut = s.slice(0, CLOCK_TIMER_NOTE_MAX_LEN);
      const nextChar = s[CLOCK_TIMER_NOTE_MAX_LEN];
      if (nextChar && nextChar !== ' ') {
        const sp = cut.lastIndexOf(' ');
        if (sp >= Math.floor(CLOCK_TIMER_NOTE_MAX_LEN * 0.5)) return cut.slice(0, sp).trim();
      }
      return cut.trim();
    }

    function syncClockCrownTip() {
      el.clockCrown?.setAttribute?.('data-tip', clockTimerNote ? `Timer: ${clockTimerNote}` : 'Drag / Scroll: Timer');
    }

    function warmUpSpeech() {
      try {
        if (typeof window.speechSynthesis?.speak !== 'function' || typeof window.SpeechSynthesisUtterance !== 'function') return;
        const utt = new window.SpeechSynthesisUtterance('');
        utt.volume = 0;
        window.speechSynthesis.speak(utt);
      } catch {}
    }

    function cancelTimerSpeech() {
      clearTimeout(clockTimerSpeechTimer);
      clockTimerSpeechTimer = undefined;
      try { window.speechSynthesis?.cancel?.(); } catch {}
    }

    /**
     * @param {string} text
     * @param {() => void} [onDone]
     */
    function speakTimerNote(text, onDone) {
      if (!text || typeof window.speechSynthesis?.speak !== 'function' || typeof window.SpeechSynthesisUtterance !== 'function') {
        onDone?.();
        return;
      }
      try {
        try { window.speechSynthesis.cancel?.(); } catch {}
        const utt = new window.SpeechSynthesisUtterance(text);
        utt.lang = /[А-Яа-яЁё]/.test(text) ? 'ru-RU' : 'en-US';
        utt.rate = 0.96;
        utt.volume = 1;
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          onDone?.();
        };
        utt.onend = finish;
        utt.onerror = finish;
        window.speechSynthesis.speak(utt);
      } catch {
        onDone?.();
      }
    }

    function formatRemainingTimerLabel() {
      const rem = clockTimerEndMs > 0 ? Math.max(1, Math.ceil((clockTimerEndMs - Date.now()) / 60000)) : clockTimerMins;
      return `${rem}m`;
    }

    /** @param {string} raw */
    function setClockTimerNote(raw) {
      clockTimerNote = normalizeTimerNote(raw);
      syncClockCrownTip();
    }

    /** @returns {string[]} */
    function loadSavedTimerNotes() {
      const raw = storage.getJson(TIMER_NOTES_KEY);
      if (!Array.isArray(raw)) return [];
      /** @type {string[]} */
      const out = [];
      const seen = new Set();
      for (const item of raw) {
        const clean = normalizeTimerNote(item);
        if (!clean) continue;
        const key = clean.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(clean);
        if (out.length >= CLOCK_TIMER_SAVED_MAX) break;
      }
      return out;
    }

    /** @param {string[]} list */
    function persistSavedTimerNotes(list) {
      if (list.length) storage.setJson(TIMER_NOTES_KEY, list);
      else storage.del(TIMER_NOTES_KEY);
    }

    /** @param {string} raw */
    function isTimerNoteSaved(raw) {
      const clean = normalizeTimerNote(raw);
      if (!clean) return false;
      const key = clean.toLowerCase();
      return loadSavedTimerNotes().some((item) => item.toLowerCase() === key);
    }

    /** @param {string} raw */
    function toggleSavedTimerNote(raw) {
      const clean = normalizeTimerNote(raw);
      if (!clean) return false;
      const key = clean.toLowerCase();
      const list = loadSavedTimerNotes();
      const idx = list.findIndex((item) => item.toLowerCase() === key);
      if (idx >= 0) {
        list.splice(idx, 1);
        persistSavedTimerNotes(list);
        return false;
      }
      const next = [clean, ...list].slice(0, CLOCK_TIMER_SAVED_MAX);
      persistSavedTimerNotes(next);
      return true;
    }

    /** @param {string} raw */
    function deleteSavedTimerNote(raw) {
      const clean = normalizeTimerNote(raw);
      const key = clean.toLowerCase();
      const next = loadSavedTimerNotes().filter((item) => item.toLowerCase() !== key);
      persistSavedTimerNotes(next);
      return next;
    }

    function showTimerNotePrompt() {
      if (clockTimerEndMs <= 0 || clockTimerRinging || typeof showTimerNoteToast !== 'function') return;
      showTimerNoteToast({
        label: `Timer: ${formatRemainingTimerLabel()}`,
        note: clockTimerNote,
        maxLen: CLOCK_TIMER_NOTE_MAX_LEN,
        promptDurationMs: 6000,
        editDurationMs: 10000,
        savedNotes: loadSavedTimerNotes(),
        isSaved: isTimerNoteSaved(clockTimerNote),
        onToggleSave: (/** @type {string} */ txt) => toggleSavedTimerNote(txt),
        onDeleteSaved: (/** @type {string} */ txt) => deleteSavedTimerNote(txt),
        onOpenEditor: warmUpSpeech,
        onSave: (/** @type {string} */ next) => {
          setClockTimerNote(next);
          if (clockTimerNote) showToast(`${formatRemainingTimerLabel()} · ${clockTimerNote}`, 1600);
        },
        onClear: () => {
          setClockTimerNote('');
          showToast('Reminder cleared', 1400);
        }
      });
    }

    /** @param {string} [note] */
    function showClockTimerNotification(note = '') {
      if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
      closeClockTimerNotification();
      /** @type {NotificationOptions} */
      const opts = {
        body: note || 'Timer finished',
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
      cancelTimerSpeech();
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
      syncAmbientClockShell();
      if (wasRinging) {
        hideClockCrown();
        ctx.tts?.onAlarmEnded?.();
      }
    }

    function triggerClockTimerAlarm() {
      const { curVolume, bgNoiseOn, bgNoiseVol } = getState();
      const note = clockTimerNote;
      clockTimerNote = '';
      syncClockCrownTip();
      clearTimeout(clockTimerWheelPromptTimer);
      clockTimerWheelPromptTimer = undefined;
      clearInterval(clockTimerTickId);
      clockTimerTickId = undefined;
      clockTimerEndMs = 0;
      clockTimerMins = 0;
      clockTimerPresetIdx = 0;
      clockTimerRinging = true;
      ctx.tts?.pauseForAlarm?.();
      if (curVolume > 0.15) {
        clockTimerDucking = true;
        rampAudioVolume(el.audio.volume, getTargetAudioVolume(), 450);
      }
      if (bgNoiseOn && bgNoiseVol > 0.3) {
        clockTimerNoiseDucking = true;
        syncBgNoiseVolume(0.22);
      }
      updateClockTimerVisual();
      syncAmbientClockShell();
      showClockTimerNotification(note);
      const ringOnce = () => {
        if (!clockTimerRinging) return;
        pulseHaptic(22);
        playClockTimerTone();
      };
      ringOnce();
      if (note) {
        showToast(note, 9000);
        clockTimerSpeechTimer = window.setTimeout(() => {
          clockTimerSpeechTimer = undefined;
          if (!clockTimerRinging) return;
          speakTimerNote(note, () => {
            if (!clockTimerRinging) return;
            clearTimeout(clockTimerAlarmStopTimer);
            clockTimerAlarmStopTimer = window.setTimeout(() => stopClockTimerAlarm(true), 600);
          });
        }, CLOCK_TIMER_SPEECH_DELAY_MS);
        clockTimerAlarmStopTimer = window.setTimeout(() => stopClockTimerAlarm(true), 12000);
      } else {
        clockTimerAlarmInterval = window.setInterval(ringOnce, 2600);
        clockTimerAlarmStopTimer = window.setTimeout(() => stopClockTimerAlarm(true), 10000);
      }
    }

    /** @param {boolean} [announce] */
    function clearClockTimer(announce = false) {
      const prevNote = clockTimerNote;
      clearTimeout(clockTimerWheelPromptTimer);
      clockTimerWheelPromptTimer = undefined;
      clearInterval(clockTimerTickId);
      clockTimerTickId = undefined;
      clockTimerEndMs = 0;
      clockTimerMins = 0;
      clockTimerPresetIdx = 0;
      clockTimerNote = '';
      syncClockCrownTip();
      stopClockTimerAlarm(true);
      updateClockTimerVisual();
      if (announce) showToast(prevNote ? `Timer: Off · ${prevNote}` : 'Timer: Off', prevNote ? 2600 : 1500);
    }

    /**
     * @param {number} mins
     * @param {{ promptNote?: boolean }} [opts]
     */
    function startClockTimer(mins, { promptNote = false } = {}) {
      const wasActive = clockTimerEndMs > 0;
      stopClockTimerAlarm(true);
      clearInterval(clockTimerTickId);
      clockTimerTickId = undefined;
      const m = Number(mins) || 0;
      if (m <= 0) {
        clearClockTimer(true);
        return;
      }
      clockTimerMins = clamp(Math.round(m), 0, CLOCK_TIMER_MAX_MINS);
      if (clockTimerMins <= 0) {
        clearClockTimer(true);
        return;
      }
      if (!wasActive) clockTimerNote = '';
      syncClockCrownTip();
      clockTimerEndMs = Date.now() + clockTimerMins * 60 * 1000;
      clockTimerPresetIdx = nearestPresetIdx(clockTimerMins);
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
      syncAmbientClockShell();
      clockTimerTickId = window.setInterval(() => {
        if (clockTimerEndMs <= 0) return;
        if (Date.now() >= clockTimerEndMs) triggerClockTimerAlarm();
      }, 500);
      if (promptNote) showTimerNotePrompt();
    }

    function syncCompactClockSlot() {
      if (!el.analogClock || !el.cassetteWindow || !el.ambientWidgets) return;
      el.analogClock.classList.remove('compact');
      el.cassetteWindow.classList.remove('clock-in-deck');
      if (el.analogClock.parentNode !== el.ambientWidgets && typeof el.ambientWidgets.appendChild === 'function') {
        el.ambientWidgets.appendChild(el.analogClock);
      }
    }

    function isPurrCatVisible() {
      const purrOn = Boolean(s?.ambient?.purr?.on);
      const clockBusy = breathOn || clockTimerRinging || clockTimerEndMs > 0;
      return purrOn && purrCatPreferred && !clockBusy;
    }

    function syncAmbientClockShell() {
      const showCat = isPurrCatVisible();
      const showClock = analogClockOn && !showCat;
      el.purrCat?.classList.toggle('visible', showCat);
      el.analogClock?.classList.toggle('visible', showClock);
      el.ambientWidgets?.classList.toggle('has-widget', showClock || showCat);
      if (!showClock && !showCat) closeClockEqPad();
      if (!showClock) {
        hideClockCrown();
        hideCalDay();
        stopAnalogClockLoop();
      } else {
        startAnalogClockLoop();
      }
      if (!showClock && breathOn) setClockBreath(false);
      const launcherVisible = Boolean(el.launcher && !el.launcher.classList.contains('hidden'));
      document.body?.classList?.toggle('launcher-meditation', breathOn && launcherVisible);
      if (el.launcherMeditationBtn) {
        const medLabel = breathOn ? 'Stop Meditation (Shift+M)' : 'Meditation (Shift+M)';
        el.launcherMeditationBtn.classList.toggle('active', breathOn);
        el.launcherMeditationBtn.setAttribute('aria-pressed', String(breathOn));
        el.launcherMeditationBtn.setAttribute('aria-label', medLabel);
        el.launcherMeditationBtn.setAttribute('data-tip', medLabel);
      }
      syncCompactClockSlot();
    }

    /** @param {boolean} isOn */
    function onPurrChange(isOn) {
      purrCatResume = false;
      if (isOn) {
        const clockBusy = breathOn || clockTimerRinging || clockTimerEndMs > 0;
        if (!clockBusy) purrCatPreferred = true;
      } else {
        purrCatPreferred = false;
      }
      syncAmbientClockShell();
    }

    /**
     * @param {boolean} next
     * @param {boolean} [persist]
     */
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
      const clockBusy = breathOn || clockTimerRinging || clockTimerEndMs > 0;
      if (!Boolean(s?.ambient?.purr?.on) || clockBusy) return;
      purrCatResume = false;
      purrCatPreferred = true;
      syncAmbientClockShell();
    }

    const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

    /** @param {number|string} day @param {number} [autoHideMs] @param {string} [weekday] */
    function showCalDay(day, autoHideMs = 2500, weekday = '') {
      if (!el.clockCalDay || !el.analogClock) return;
      clearTimeout(calDayTimer);
      calDayTimer = undefined;
      el.clockCalDay.textContent = String(day);
      el.clockCalDay.classList.add('show');
      if (el.clockCalWeekday) {
        el.clockCalWeekday.textContent = weekday;
        el.clockCalWeekday.classList.toggle('show', Boolean(weekday));
      }
      el.analogClock.classList.add('cal-day-visible');
      if (autoHideMs > 0) {
        calDayTimer = window.setTimeout(hideCalDay, autoHideMs);
      }
    }

    function hideCalDay() {
      clearTimeout(calDayTimer);
      calDayTimer = undefined;
      el.clockCalDay?.classList.remove('show');
      el.clockCalWeekday?.classList.remove('show');
      el.analogClock?.classList.remove('cal-day-visible');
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

      const stepDeg = 360 / daysInMonth;
      const dashPad = 1.4;
      const R = 48;
      const pt = (/** @type {number} */ deg) => {
        const rad = ((deg - 90) * Math.PI) / 180;
        return [60 + R * Math.cos(rad), 60 + R * Math.sin(rad)];
      };
      const parts = [];
      for (const d of activeWeekDays) {
        const a1 = (d - 1) * stepDeg + dashPad;
        const a2 = d * stepDeg - dashPad;
        const [x1, y1] = pt(a1);
        const [x2, y2] = pt(a2);
        const segD = `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${R} ${R} 0 0 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`;
        const cls = d === today ? 'clock-cal-seg today' : 'clock-cal-seg';
        parts.push(`<path class="${cls}" data-day="${d}" d="${segD}"/>`);
      }
      if (activeWeekDays.length > 0) {
        const hitA1 = (activeWeekDays[0] - 1) * stepDeg;
        const hitA2 = activeWeekDays[activeWeekDays.length - 1] * stepDeg;
        const [hx1, hy1] = pt(hitA1);
        const [hx2, hy2] = pt(hitA2);
        const largeArc = (hitA2 - hitA1) > 180 ? 1 : 0;
        const hitD = `M ${hx1.toFixed(2)} ${hy1.toFixed(2)} A ${R} ${R} 0 ${largeArc} 1 ${hx2.toFixed(2)} ${hy2.toFixed(2)}`;
        parts.push(`<path class="clock-cal-hit" d="${hitD}"/>`);
      }
      el.clockCalArc.innerHTML = parts.join('');
    }

    /**
     * @param {boolean} next
     * @param {boolean} [persist]
     */
    function setCalendarScale(next, persist = true) {
      const wasOn = calendarOn;
      calendarOn = Boolean(next);
      el.clockCalArc?.classList.toggle('visible', analogClockOn && calendarOn);
      syncAmbientClockShell();
      if (analogClockOn && calendarOn) {
        renderCalendarScale();
        if (persist && !wasOn && !breathOn && !clockTimerRinging && !isPurrCatVisible()) {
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
        onClick: () => {
          if (isPurrCatVisible()) setAnalogClock(true, true);
          else setAnalogClock(!analogClockOn, true);
        },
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
      /** @type {number | undefined} */
      let analogClockHoldTimer;
      const cancelClockHold = () => {
        clearTimeout(analogClockHoldTimer);
        analogClockHoldTimer = undefined;
      };

      /**
       * @param {HTMLElement | null} targetEl
       * @param {PointerEvent} e
       */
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
        if (breathOn || clockTimerRinging || (eqSwipeTarget === el.analogClock && analogClockHeld)) {
          eqSwipeId = -1;
          eqSwipeTarget = null;
          return;
        }
        const dx = e.clientX - eqStartX;
        const dy = e.clientY - eqStartY;
        if (!eqSwiping) {
          if (Math.hypot(dx, dy) < SWIPE_ACTIVATE_PX) return;
          cancelClockHold();
          hideClockCrown();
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

      /**
       * @param {PointerEvent} e
       * @param {boolean} cancelled
       */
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
          if (cancelled) {
            ctx.sound?.setEq?.(eqStartValX, eqStartValY, false);
          } else {
            ctx.sound?.setEq?.(s.eqX, s.eqY, true);
            showToast(ctx.sound?.formatEqLabel?.(s.eqX, s.eqY) || 'EQ', 1400);
          }
        }
      };

      el.purrCat?.addEventListener('pointerdown', (/** @type {PointerEvent} */ e) => {
        if ((e.pointerType === 'mouse' && e.button !== 0) || breathOn || clockTimerRinging) return;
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

      el.clockTimerDot?.addEventListener('pointerdown', (e) => {
        if (clockTimerRinging || clockTimerEndMs > 0) e.stopPropagation();
      });
      el.clockTimerDot?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (clockTimerRinging) {
          lastClockClickMs = 0;
          stopClockTimerAlarm(true);
          return;
        }
        if (clockTimerEndMs > 0) {
          lastClockClickMs = 0;
          showClockCrown(2500);
          showTimerNotePrompt();
        }
      });

      el.analogClock?.addEventListener('pointerdown', (e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        if (closestEl(e.target, '.clock-cal-hit, .clock-crown, .clock-timer-dot')) return;
        getSharedAudioCtx();
        analogClockDownMs = performance.now();
        analogClockHeld = false;
        suppressNextClockClick = false;
        cancelClockHold();
        if (clockTimerRinging) return;
        if (!breathOn) beginEqSwipeTrack(el.analogClock, e);
        analogClockHoldTimer = window.setTimeout(() => {
          analogClockHoldTimer = undefined;
          analogClockHeld = true;
          setClockBreath(!breathOn, true);
        }, 400);
      });
      el.analogClock?.addEventListener('pointermove', handleEqSwipeMove);
      el.analogClock?.addEventListener('pointerup', (e) => { cancelClockHold(); finishEqSwipe(e, false); });
      el.analogClock?.addEventListener('pointercancel', (e) => { cancelClockHold(); finishEqSwipe(e, true); });
      el.analogClock?.addEventListener('pointerleave', cancelClockHold);
      el.analogClock?.addEventListener('click', (e) => {
        if (closestEl(e.target, '.clock-crown, .clock-timer-dot')) return;
        if (suppressNextClockClick) {
          suppressNextClockClick = false;
          analogClockDownMs = 0;
          return;
        }
        if (clockTimerRinging) {
          lastClockClickMs = 0;
          stopClockTimerAlarm(true);
          analogClockDownMs = 0;
          return;
        }
        if (closestEl(e.target, '.clock-cal-hit')) return;
        if (analogClockHeld) {
          lastClockClickMs = 0;
          analogClockHeld = false;
          return;
        }
        if (breathOn && ctx.jam?.open) {
          lastClockClickMs = 0;
          analogClockDownMs = 0;
          ctx.jam.open({ fromMeditation: true });
          return;
        }
        const nowMs = analogClockDownMs || performance.now();
        if (Boolean(s?.ambient?.purr?.on) && !breathOn && !clockTimerRinging && clockTimerEndMs <= 0
          && lastClockClickMs > 0 && (nowMs - lastClockClickMs) <= 380) {
          lastClockClickMs = 0;
          hideClockCrown();
          ctx.sound?.resetPulseTaps?.();
          purrCatPreferred = true;
          syncAmbientClockShell();
          analogClockDownMs = 0;
          return;
        }
        lastClockClickMs = nowMs;
        showClockCrown(2500);
        if (clockTimerEndMs > 0) showTimerNotePrompt();
        handleBgTap(nowMs);
        analogClockDownMs = 0;
      });
      el.clockCalArc?.addEventListener('click', (e) => {
        const hit = closestEl(e.target, '.clock-cal-hit');
        if (!hit || breathOn || clockTimerRinging) return;
        e.stopPropagation();
        const now = new Date();
        showCalDay(now.getDate(), 2500, WEEKDAYS[now.getDay()]);
      });

      let crownPointerId = -1;
      let crownStartY = 0;
      let crownLastY = 0;
      let crownHoldAnchorY = 0;
      let crownPresetLoIdx = 0;
      let crownPresetHiIdx = 0;
      let crownPresetBaseMins = 0;
      let crownCurIdx = 0;
      let crownCurMins = 0;
      let crownDragged = false;
      let crownFineMode = false;
      let crownFineAnchorY = 0;
      let crownFineStartMins = 0;
      /** @type {number | undefined} */
      let crownFineTimer;
      let crownCancelArmed = false;
      /** @type {number | undefined} */
      let crownCancelArmTimer;
      const clearCrownFineTimer = () => {
        clearTimeout(crownFineTimer);
        crownFineTimer = undefined;
      };
      const disarmCrownCancel = () => {
        crownCancelArmed = false;
        clearTimeout(crownCancelArmTimer);
        crownCancelArmTimer = undefined;
      };
      /** @param {number} mins */
      const resetCrownPresetAnchor = (mins) => {
        const bounds = presetBounds(mins);
        crownPresetLoIdx = bounds.loIdx;
        crownPresetHiIdx = bounds.hiIdx;
        crownPresetBaseMins = mins;
        crownCurIdx = crownPresetLoIdx === crownPresetHiIdx ? crownPresetLoIdx : -1;
      };
      /**
       * @param {number} mins
       * @param {boolean} [fine]
       */
      const previewCrownMins = (mins, fine = false) => {
        disarmCrownCancel();
        crownCurMins = clamp(Math.round(mins), 0, CLOCK_TIMER_MAX_MINS);
        pulseHaptic(fine ? 5 : 8);
        previewClockMinuteOffset(crownCurMins);
        showSheetPulse(crownCurMins > 0 ? `${crownCurMins}m` : 'Off', {
          visMs: 2500,
          unit: fine ? '±1' : '',
          counting: fine || crownCurMins === 0
        });
      };
      /** @param {number} anchorY */
      const armCrownModeTimer = (anchorY) => {
        clearCrownFineTimer();
        crownHoldAnchorY = anchorY;
        crownFineTimer = window.setTimeout(() => {
          crownFineTimer = undefined;
          if (crownPointerId === -1 || clockTimerRinging) return;
          crownHoldAnchorY = crownLastY;
          if (!crownFineMode) {
            crownFineMode = true;
            crownDragged = true;
            crownFineAnchorY = crownLastY;
            crownFineStartMins = crownCurMins;
            el.clockCrown?.classList.add('fine');
            pulseHaptic([12, 30, 16]);
            previewClockMinuteOffset(crownCurMins);
            showSheetPulse(crownCurMins > 0 ? `${crownCurMins}m` : 'Off', {
              visMs: 2500,
              unit: '±1',
              counting: true
            });
          } else {
            crownFineMode = false;
            crownStartY = crownLastY;
            resetCrownPresetAnchor(crownCurMins);
            el.clockCrown?.classList.remove('fine');
            pulseHaptic(12);
            previewClockMinuteOffset(crownCurMins);
            showSheetPulse(crownCurMins > 0 ? `${crownCurMins}m` : 'Off', {
              visMs: 2500,
              unit: '',
              counting: crownCurMins === 0
            });
          }
        }, CROWN_FINE_HOLD_MS);
      };
      el.clockCrown?.addEventListener('pointerdown', (e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        hideCalDay();
        getSharedAudioCtx();
        clearTimeout(clockCrownHideTimer);
        clockCrownHideTimer = undefined;
        crownPointerId = e.pointerId;
        crownStartY = e.clientY;
        crownLastY = e.clientY;
        crownCurMins = clockTimerEndMs > 0 ? clockTimerMins : 0;
        resetCrownPresetAnchor(crownCurMins);
        crownDragged = false;
        crownFineMode = false;
        el.clockCrown.classList.remove('fine');
        el.clockCrown.classList.add('dragging');
        try { el.clockCrown.setPointerCapture(e.pointerId); } catch {}
        if (!clockTimerRinging) armCrownModeTimer(e.clientY);
      });
      window.addEventListener('pointermove', (e) => {
        if (crownPointerId === -1 || e.pointerId !== crownPointerId) return;
        crownLastY = e.clientY;
        if (crownFineMode) {
          if (Math.abs(e.clientY - crownHoldAnchorY) >= CROWN_FINE_MOVE_TOL_PX) {
            armCrownModeTimer(e.clientY);
          }
          const step = Math.round((e.clientY - crownFineAnchorY) / CROWN_FINE_STEP_PX);
          const nextMins = clamp(crownFineStartMins + step, 0, CLOCK_TIMER_MAX_MINS);
          if (nextMins !== crownCurMins) {
            previewCrownMins(nextMins, true);
            armCrownModeTimer(e.clientY);
          }
          return;
        }
        if (Math.abs(e.clientY - crownHoldAnchorY) >= CROWN_FINE_MOVE_TOL_PX) {
          armCrownModeTimer(e.clientY);
        }
        const dy = e.clientY - crownStartY;
        if (!crownDragged && Math.abs(dy) < 10) return;
        crownDragged = true;
        const step = Math.round(dy / 16);
        const lastIdx = CLOCK_TIMER_PRESETS.length - 1;
        let nextIdx;
        if (crownPresetLoIdx === crownPresetHiIdx) {
          nextIdx = clamp(crownPresetLoIdx + step, 0, lastIdx);
        } else if (step > 0) {
          nextIdx = clamp(crownPresetLoIdx + step, 0, lastIdx);
        } else if (step < 0) {
          nextIdx = clamp(crownPresetHiIdx + step, 0, lastIdx);
        } else {
          nextIdx = -1;
        }
        if (nextIdx !== crownCurIdx) {
          crownCurIdx = nextIdx;
          const nextMins = nextIdx === -1 ? crownPresetBaseMins : CLOCK_TIMER_PRESETS[nextIdx];
          previewCrownMins(nextMins, false);
          armCrownModeTimer(e.clientY);
        }
      });
      window.addEventListener('touchmove', (e) => {
        if (crownPointerId !== -1) e.preventDefault();
      }, { passive: false });
      const finishCrownDrag = (/** @type {PointerEvent} */ e, /** @type {boolean} */ cancelled) => {
        if (crownPointerId === -1 || e.pointerId !== crownPointerId) return;
        crownPointerId = -1;
        clearCrownFineTimer();
        const wasFine = crownFineMode;
        crownFineMode = false;
        el.clockCrown?.classList.remove('dragging', 'fine');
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
              showToast(clockTimerNote ? `Tap crown again to cancel · ${clockTimerNote}` : 'Tap crown again to cancel timer', clockTimerNote ? 2500 : 1500);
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
        if (crownCurMins > 0) startClockTimer(crownCurMins, { promptNote: true });
        else clearClockTimer(true);
        if (wasFine) {
          showSheetPulse(crownCurMins > 0 ? `${crownCurMins}m` : 'Off', { visMs: 2000 });
        }
        showClockCrown(2500);
      };
      window.addEventListener('pointerup', (e) => finishCrownDrag(e, false));
      window.addEventListener('pointercancel', (e) => finishCrownDrag(e, true));
      el.clockCrown?.addEventListener('click', (e) => e.stopPropagation());
      el.clockCrown?.addEventListener('wheel', (e) => {
        e.preventDefault();
        e.stopPropagation();
        hideCalDay();
        getSharedAudioCtx();
        showClockCrown(2500);
        const dir = e.deltaY > 0 ? 1 : -1;
        if (e.shiftKey) {
          const baseMins = clockTimerEndMs > 0 ? clockTimerMins : 0;
          const nextMins = clamp(baseMins + dir, 0, CLOCK_TIMER_MAX_MINS);
          if (nextMins === baseMins) return;
          previewCrownMins(nextMins, true);
          clearTimeout(clockCrownWheelTimer);
          clockCrownWheelTimer = window.setTimeout(restoreClockMinuteHand, 650);
          if (nextMins > 0) {
            startClockTimer(nextMins, { promptNote: false });
            clearTimeout(clockTimerWheelPromptTimer);
            clockTimerWheelPromptTimer = window.setTimeout(() => {
              clockTimerWheelPromptTimer = undefined;
              showTimerNotePrompt();
            }, 700);
          } else clearClockTimer(true);
          return;
        }
        const baseIdx = clockTimerEndMs > 0 ? nearestPresetIdx(clockTimerMins) : 0;
        const nextIdx = clamp(baseIdx + dir, 0, CLOCK_TIMER_PRESETS.length - 1);
        if (nextIdx === baseIdx) return;
        const mins = CLOCK_TIMER_PRESETS[nextIdx];
        previewCrownMins(mins, false);
        clearTimeout(clockCrownWheelTimer);
        clockCrownWheelTimer = window.setTimeout(restoreClockMinuteHand, 650);
        if (mins > 0) {
          startClockTimer(mins, { promptNote: false });
          clearTimeout(clockTimerWheelPromptTimer);
          clockTimerWheelPromptTimer = window.setTimeout(() => {
            clockTimerWheelPromptTimer = undefined;
            showTimerNotePrompt();
          }, 700);
        } else clearClockTimer(true);
      }, { passive: false });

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
      setClockBreath,
      showClockCrown,
      syncAmbientClockShell,
      syncCompactClockSlot,
      onPurrChange,
      stopClockTimerAlarm,
      setClockTimerNote,
      getSavedTimerNotes: () => loadSavedTimerNotes(),
      showTimerNotePrompt,
      onTabVisible: () => {
        if (analogClockOn && !isPurrCatVisible()) startAnalogClockLoop();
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
        analogClockOn, purrCatVisible: isPurrCatVisible(), purrCatResume: purrCatResume && Boolean(s?.ambient?.purr?.on),
        calendarOn, breathOn,
        breathDucking, breathNoiseDucking,
        clockTimerDucking, clockTimerNoiseDucking,
        clockTimerRinging, clockTimerEndMs, clockTimerMins, clockTimerNote
      }),
      bindEvents
    };
  }

  ns.clock = { createClockController };
})();
