// @ts-check
(() => {
  'use strict';

  const ns = /** @type {any} */ (window).TapeBeta = /** @type {any} */ (window).TapeBeta || {};
  const { clamp, storage, createTimerBag } = ns.utils;
  const { pulseHaptic, playWindingTick } = ns.clockMeditation;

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

  /** @param {any} deps */
  function createAlarmController(deps) {
    const {
      el, ctx, getState, TIMER_NOTES_KEY, PREFS_KEY = 'tape_prefs', getSharedAudioCtx, getTargetAudioVolume,
      rampAudioVolume, syncBgNoiseVolume, showSheetPulse, showToast, showTimerNoteToast
    } = deps;
    const timers = createTimerBag();

    let clockTimerPresetIdx = 0;
    let clockTimerMins = 0;
    let clockTimerEndMs = 0;
    let clockTimerNote = '';
    let clockTimerRinging = false;
    let clockTimerDucking = false;
    let clockTimerNoiseDucking = false;
    let clockHandPreviewing = false;
    /** @type {Notification | null} */
    let clockTimerNotification = null;

    function playClockTimerTone() {
      try {
        const ac = getSharedAudioCtx();
        if (!ac) return;
        const now = ac.currentTime;
        [659.25, 493.88, 830.61].forEach((f, i) => {
          const t = now + i * 0.26;
          const osc = ac.createOscillator();
          const g = ac.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(f, t);
          g.gain.setValueAtTime(0.0001, t);
          g.gain.linearRampToValueAtTime(0.26, t + 0.035);
          g.gain.exponentialRampToValueAtTime(0.0001, t + 1.15);
          osc.connect(g);
          g.connect(ac.destination);
          osc.start(t);
          osc.stop(t + 1.2);
        });
      } catch {}
    }

    /** @param {number} [ms] @param {'both' | 'crown' | 'pusher'} [which] */
    function showClockCrown(ms = 2500, which = 'both') {
      if (!deps.isAnalogClockOn()) return;
      const showC = which === 'both' || which === 'crown';
      const showP = (which === 'both' || which === 'pusher') && !clockTimerRinging;
      if (showC && el.clockCrown) {
        timers.clear('crownHide');
        el.clockCrown.classList.add('shown');
        if (ms > 0 && !clockTimerRinging) {
          timers.set('crownHide', () => {
            if (!clockTimerRinging && !el.clockCrown?.classList.contains('dragging')) {
              el.clockCrown?.classList.remove('shown');
            }
          }, ms);
        }
      }
      if (showP && el.clockPusher) {
        timers.clear('pusherHide');
        el.clockPusher.classList?.add('shown');
        if (ms > 0 && !clockTimerRinging) {
          timers.set('pusherHide', () => {
            if (!clockTimerRinging && !el.clockPusher?.classList?.contains('holding') && !el.clockPusher?.classList?.contains('dragging')) {
              el.clockPusher?.classList?.remove('shown');
            }
          }, ms);
        }
      }
    }

    function hideClockCrown() {
      timers.clear('crownHide');
      timers.clear('pusherHide');
      el.clockCrown?.classList.remove('shown');
      el.clockPusher?.classList?.remove('shown', 'holding', 'dragging');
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
      timers.clear('crownWheel');
      el.clockHandMOffset?.classList.remove('winding');
      el.clockHandHOffset?.classList.remove('winding');
      if (el.clockHandMOffset) el.clockHandMOffset.style.transform = 'rotate(0deg)';
      if (el.clockHandHOffset) el.clockHandHOffset.style.transform = 'rotate(0deg)';
      if (!clockHandPreviewing) return;
      clockHandPreviewing = false;
      deps.updateAnalogClock();
    }

    function updateClockTimerVisual() {
      const crown = el.clockCrown;
      const dot = el.clockTimerDot;
      if (clockTimerRinging) {
        el.analogClock?.classList.add('timer-ringing');
        crown?.classList.add('shown', 'active', 'ringing');
        el.clockPusher?.classList?.remove('shown', 'holding');
        dot?.classList.remove('active');
        dot?.classList.add('ringing');
        return;
      }
      el.analogClock?.classList.remove('timer-ringing');
      crown?.classList.remove('ringing');
      dot?.classList.remove('ringing');
      const active = clockTimerEndMs > 0;
      crown?.classList.toggle('active', active);
      dot?.classList.toggle('active', active);
    }

    function closeClockTimerNotification() {
      try { clockTimerNotification?.close(); } catch {}
      clockTimerNotification = null;
    }

    const syncClockCrownTip = () => el.clockCrown?.setAttribute?.('data-tip', clockTimerNote ? `Timer: ${clockTimerNote}` : 'Drag / Scroll: Timer · Click: 1-Hand');

    function warmUpSpeech() {
      try {
        if (typeof window.speechSynthesis?.speak !== 'function' || typeof window.SpeechSynthesisUtterance !== 'function') return;
        const utt = new window.SpeechSynthesisUtterance('');
        utt.volume = 0;
        window.speechSynthesis.speak(utt);
      } catch {}
    }

    function cancelTimerSpeech() {
      timers.clear('speech');
      try { window.speechSynthesis?.cancel?.(); } catch {}
    }

    /** @param {string} text @param {() => void} [onDone] */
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
        const finish = () => { if (!done) { done = true; onDone?.(); } };
        utt.onend = finish;
        utt.onerror = finish;
        window.speechSynthesis.speak(utt);
      } catch {
        onDone?.();
      }
    }

    const formatRemainingTimerLabel = () => `${clockTimerEndMs > 0 ? Math.max(1, Math.ceil((clockTimerEndMs - Date.now()) / 60000)) : clockTimerMins}m`;

    function persistClockTimer() {
      if (clockTimerEndMs > 0) {
        deps.saveTimerState?.({
          end: clockTimerEndMs,
          mins: clockTimerMins,
          ...(clockTimerNote ? { note: clockTimerNote } : {})
        });
      } else {
        deps.saveTimerState?.(null);
      }
    }

    function restoreSavedTimer() {
      const saved = deps.loadSavedTimer?.();
      if (!saved || typeof saved !== 'object') return;
      const end = Number(saved.end);
      const now = Date.now();
      if (!Number.isFinite(end) || end <= now || end > now + (CLOCK_TIMER_MAX_MINS + 1) * 60000) {
        deps.saveTimerState?.(null);
        return;
      }
      clockTimerEndMs = end;
      clockTimerMins = clamp(Math.round(Number(saved.mins) || Math.ceil((end - now) / 60000)), 1, CLOCK_TIMER_MAX_MINS);
      clockTimerPresetIdx = nearestPresetIdx(clockTimerMins);
      clockTimerNote = normalizeTimerNote(saved.note || '');
      if (el.clockTimerDot) {
        const targetDate = new Date(clockTimerEndMs);
        const deg = (targetDate.getMinutes() + targetDate.getSeconds() / 60) * 6;
        el.clockTimerDot.style.transform = `rotate(${deg.toFixed(1)}deg)`;
      }
      syncClockCrownTip();
      updateClockTimerVisual();
      timers.setInterval('tick', () => {
        if (clockTimerEndMs > 0 && Date.now() >= clockTimerEndMs) triggerClockTimerAlarm();
      }, 500);
    }

    /** @param {string} raw */
    function setClockTimerNote(raw) {
      clockTimerNote = normalizeTimerNote(raw);
      syncClockCrownTip();
      if (clockTimerEndMs > 0) persistClockTimer();
    }

    /** @returns {string[]} */
    function loadSavedTimerNotes() {
      const prefs = PREFS_KEY ? storage.getJson(PREFS_KEY) : null;
      const fromPrefs = prefs && typeof prefs === 'object' && prefs.clock && typeof prefs.clock === 'object'
        ? prefs.clock.notes
        : undefined;
      const fromLegacy = TIMER_NOTES_KEY ? storage.getJson(TIMER_NOTES_KEY) : undefined;
      const fromState = ctx?.state?.savedTimerNotes;
      const raw = Array.isArray(fromPrefs)
        ? fromPrefs
        : (Array.isArray(fromLegacy) ? fromLegacy : (Array.isArray(fromState) ? fromState : []));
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
    const persistSavedTimerNotes = (list) => {
      if (ctx?.state) ctx.state.savedTimerNotes = list;
      if (ctx?.library?.buildPrefsObject) {
        ctx.library.savePrefs();
        return;
      }
      if (PREFS_KEY) {
        const rawPrev = storage.getJson(PREFS_KEY);
        /** @type {Record<string, any>} */
        const prev = rawPrev && typeof rawPrev === 'object' && !Array.isArray(rawPrev) ? { ...rawPrev } : {};
        /** @type {Record<string, any>} */
        const clockObj = prev.clock === true
          ? { on: true }
          : (prev.clock && typeof prev.clock === 'object' && !Array.isArray(prev.clock) ? { ...prev.clock } : {});
        if (list.length) clockObj.notes = list;
        else delete clockObj.notes;
        if (Object.keys(clockObj).length) prev.clock = clockObj;
        else delete prev.clock;
        if (Object.keys(prev).length) storage.setJson(PREFS_KEY, prev);
        else storage.del(PREFS_KEY);
      }
      if (TIMER_NOTES_KEY) storage.del(TIMER_NOTES_KEY);
    };
    /** @param {string} raw */
    const isTimerNoteSaved = (raw) => {
      const clean = normalizeTimerNote(raw);
      return Boolean(clean) && loadSavedTimerNotes().some((item) => item.toLowerCase() === clean.toLowerCase());
    };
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
      persistSavedTimerNotes([clean, ...list].slice(0, CLOCK_TIMER_SAVED_MAX));
      return true;
    }
    /** @param {string} raw */
    function deleteSavedTimerNote(raw) {
      const key = normalizeTimerNote(raw).toLowerCase();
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
        onToggleSave: toggleSavedTimerNote,
        onDeleteSaved: deleteSavedTimerNote,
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
      const opts = { body: note || 'Timer finished', tag: 'tape-clock-timer' };
      if (location.protocol === 'http:' || location.protocol === 'https:') {
        try { opts.icon = new URL('../assets/icons/icon-192.png', location.href).href; } catch {}
      }
      try {
        const n = new Notification('Offline Tape Player', opts);
        n.onclick = () => { try { window.focus(); } catch {} stopClockTimerAlarm(true); n.close(); };
        clockTimerNotification = n;
      } catch {
        try { navigator.serviceWorker?.ready?.then((reg) => reg.showNotification('Offline Tape Player', opts)).catch(() => {}); } catch {}
      }
    }

    function stopClockTimerAlarm(restoreAudio = true) {
      const { fadingToPause } = getState();
      const wasRinging = clockTimerRinging;
      clockTimerRinging = false;
      timers.clear('alarmInterval');
      timers.clear('alarmStop');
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
      deps.syncAmbientClockShell();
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
      timers.clear('wheelPrompt');
      timers.clear('tick');
      clockTimerEndMs = 0;
      clockTimerMins = 0;
      clockTimerPresetIdx = 0;
      persistClockTimer();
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
      deps.syncAmbientClockShell();
      showClockTimerNotification(note);
      const ringOnce = () => {
        if (!clockTimerRinging) return;
        pulseHaptic(22);
        playClockTimerTone();
      };
      ringOnce();
      if (note) {
        showToast(note, 9000, { recallable: true });
        timers.set('speech', () => {
          if (!clockTimerRinging) return;
          speakTimerNote(note, () => {
            if (!clockTimerRinging) return;
            timers.set('alarmStop', () => stopClockTimerAlarm(true), 600);
          });
        }, CLOCK_TIMER_SPEECH_DELAY_MS);
        timers.set('alarmStop', () => stopClockTimerAlarm(true), 12000);
      } else {
        timers.setInterval('alarmInterval', ringOnce, 2600);
        timers.set('alarmStop', () => stopClockTimerAlarm(true), 10000);
      }
    }

    /** @param {boolean} [announce] */
    function clearClockTimer(announce = false) {
      const prevNote = clockTimerNote;
      timers.clear('wheelPrompt');
      timers.clear('tick');
      clockTimerEndMs = 0;
      clockTimerMins = 0;
      clockTimerPresetIdx = 0;
      clockTimerNote = '';
      persistClockTimer();
      syncClockCrownTip();
      stopClockTimerAlarm(true);
      updateClockTimerVisual();
      if (announce) showToast(prevNote ? `Timer: Off · ${prevNote}` : 'Timer: Off', prevNote ? 2600 : 1500);
    }

    /** @param {number} mins @param {{ promptNote?: boolean }} [opts] */
    function startClockTimer(mins, { promptNote = false } = {}) {
      const wasActive = clockTimerEndMs > 0;
      stopClockTimerAlarm(true);
      timers.clear('tick');
      const rounded = clamp(Math.round(Number(mins) || 0), 0, CLOCK_TIMER_MAX_MINS);
      if (rounded <= 0) { clearClockTimer(true); return; }
      clockTimerMins = rounded;
      if (!wasActive) clockTimerNote = '';
      syncClockCrownTip();
      clockTimerEndMs = Date.now() + clockTimerMins * 60 * 1000;
      clockTimerPresetIdx = nearestPresetIdx(clockTimerMins);
      persistClockTimer();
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
      deps.syncAmbientClockShell();
      timers.setInterval('tick', () => {
        if (clockTimerEndMs > 0 && Date.now() >= clockTimerEndMs) triggerClockTimerAlarm();
      }, 500);
      if (promptNote) showTimerNotePrompt();
    }

    function bindCrownEvents() {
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
      let crownCancelArmed = false;
      let crownWasShownOnDown = false;

      const disarmCrownCancel = () => { crownCancelArmed = false; timers.clear('crownCancelArm'); };
      /** @param {number} mins */
      const resetCrownPresetAnchor = (mins) => {
        const bounds = presetBounds(mins);
        crownPresetLoIdx = bounds.loIdx;
        crownPresetHiIdx = bounds.hiIdx;
        crownPresetBaseMins = mins;
        crownCurIdx = crownPresetLoIdx === crownPresetHiIdx ? crownPresetLoIdx : -1;
      };
      /** @param {number} mins @param {boolean} [fine] */
      const previewCrownMins = (mins, fine = false) => {
        disarmCrownCancel();
        crownCurMins = clamp(Math.round(mins), 0, CLOCK_TIMER_MAX_MINS);
        pulseHaptic(fine ? 5 : 8);
        playWindingTick(getSharedAudioCtx(), fine ? 'fine' : 'crown');
        previewClockMinuteOffset(crownCurMins);
        showSheetPulse(crownCurMins > 0 ? `${crownCurMins}m` : 'Off', {
          visMs: 2500, unit: fine ? '±1' : '', counting: fine || crownCurMins === 0
        });
      };
      /** @param {number} anchorY */
      const armCrownModeTimer = (anchorY) => {
        crownHoldAnchorY = anchorY;
        timers.set('crownFine', () => {
          if (crownPointerId === -1 || clockTimerRinging) return;
          crownHoldAnchorY = crownLastY;
          if (!crownFineMode) {
            crownFineMode = true;
            crownDragged = true;
            crownFineAnchorY = crownLastY;
            crownFineStartMins = crownCurMins;
            el.clockCrown?.classList.add('fine');
            pulseHaptic([12, 30, 16]);
            playWindingTick(getSharedAudioCtx(), 'fine');
            previewClockMinuteOffset(crownCurMins);
            showSheetPulse(crownCurMins > 0 ? `${crownCurMins}m` : 'Off', { visMs: 2500, unit: '±1', counting: true });
          } else {
            crownFineMode = false;
            crownStartY = crownLastY;
            resetCrownPresetAnchor(crownCurMins);
            el.clockCrown?.classList.remove('fine');
            pulseHaptic(12);
            playWindingTick(getSharedAudioCtx(), 'fine');
            previewClockMinuteOffset(crownCurMins);
            showSheetPulse(crownCurMins > 0 ? `${crownCurMins}m` : 'Off', { visMs: 2500, unit: '', counting: crownCurMins === 0 });
          }
        }, CROWN_FINE_HOLD_MS);
      };

      el.clockCrown?.addEventListener('pointerdown', (/** @type {PointerEvent} */ e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        deps.hideCalDay();
        getSharedAudioCtx();
        crownWasShownOnDown = el.clockCrown.classList.contains('shown');
        showClockCrown(0, 'crown');
        crownPointerId = e.pointerId;
        crownStartY = crownLastY = e.clientY;
        crownCurMins = clockTimerEndMs > 0 ? clockTimerMins : 0;
        resetCrownPresetAnchor(crownCurMins);
        crownDragged = false;
        crownFineMode = false;
        el.clockCrown.classList.remove('fine');
        el.clockCrown.classList.add('dragging');
        try { el.clockCrown.setPointerCapture(e.pointerId); } catch {}
        if (!clockTimerRinging) armCrownModeTimer(e.clientY);
      });
      window.addEventListener('pointermove', (/** @type {PointerEvent} */ e) => {
        if (crownPointerId === -1 || e.pointerId !== crownPointerId) return;
        crownLastY = e.clientY;
        if (crownFineMode) {
          if (Math.abs(e.clientY - crownHoldAnchorY) >= CROWN_FINE_MOVE_TOL_PX) armCrownModeTimer(e.clientY);
          const nextMins = clamp(crownFineStartMins + Math.round((e.clientY - crownFineAnchorY) / CROWN_FINE_STEP_PX), 0, CLOCK_TIMER_MAX_MINS);
          if (nextMins !== crownCurMins) { previewCrownMins(nextMins, true); armCrownModeTimer(e.clientY); }
          return;
        }
        if (Math.abs(e.clientY - crownHoldAnchorY) >= CROWN_FINE_MOVE_TOL_PX) armCrownModeTimer(e.clientY);
        const dy = e.clientY - crownStartY;
        if (!crownDragged && Math.abs(dy) < 10) return;
        crownDragged = true;
        const step = Math.round(dy / 16);
        const lastIdx = CLOCK_TIMER_PRESETS.length - 1;
        const nextIdx = crownPresetLoIdx === crownPresetHiIdx
          ? clamp(crownPresetLoIdx + step, 0, lastIdx)
          : (step > 0 ? clamp(crownPresetLoIdx + step, 0, lastIdx) : step < 0 ? clamp(crownPresetHiIdx + step, 0, lastIdx) : -1);
        if (nextIdx !== crownCurIdx) {
          crownCurIdx = nextIdx;
          previewCrownMins(nextIdx === -1 ? crownPresetBaseMins : CLOCK_TIMER_PRESETS[nextIdx], false);
          armCrownModeTimer(e.clientY);
        }
      });
      window.addEventListener('touchmove', (e) => { if (crownPointerId !== -1) e.preventDefault(); }, { passive: false });
      const finishCrownDrag = (/** @type {PointerEvent} */ e, /** @type {boolean} */ cancelled) => {
        if (crownPointerId === -1 || e.pointerId !== crownPointerId) return;
        crownPointerId = -1;
        timers.clear('crownFine');
        const wasFine = crownFineMode;
        crownFineMode = false;
        el.clockCrown?.classList.remove('dragging', 'fine');
        try { if (el.clockCrown?.hasPointerCapture?.(e.pointerId)) el.clockCrown.releasePointerCapture(e.pointerId); } catch {}
        restoreClockMinuteHand();
        if (cancelled) { updateClockTimerVisual(); showClockCrown(2500, 'crown'); return; }
        if (!crownDragged) {
          if (clockTimerRinging) { disarmCrownCancel(); stopClockTimerAlarm(true); }
          else if (clockTimerEndMs > 0) {
            if (crownCancelArmed) { disarmCrownCancel(); clearClockTimer(true); showClockCrown(2500, 'crown'); }
            else {
              crownCancelArmed = true;
              showClockCrown(2500, 'crown');
              showToast(clockTimerNote ? `Tap crown again to cancel · ${clockTimerNote}` : 'Tap crown again to cancel timer', clockTimerNote ? 2500 : 1500);
              timers.set('crownCancelArm', disarmCrownCancel, 2500);
            }
          } else {
            disarmCrownCancel();
            if (crownWasShownOnDown && !wasFine) deps.toggleOneHandClock?.();
            showClockCrown(2500, 'crown');
          }
          return;
        }
        disarmCrownCancel();
        if (crownCurMins > 0) startClockTimer(crownCurMins, { promptNote: true });
        else clearClockTimer(true);
        if (wasFine) showSheetPulse(crownCurMins > 0 ? `${crownCurMins}m` : 'Off', { visMs: 2000 });
        showClockCrown(2500, 'crown');
      };
      window.addEventListener('pointerup', (e) => finishCrownDrag(e, false));
      window.addEventListener('pointercancel', (e) => finishCrownDrag(e, true));
      el.clockCrown?.addEventListener('click', (e) => e.stopPropagation());
      el.clockCrown?.addEventListener('wheel', (/** @type {WheelEvent} */ e) => {
        e.preventDefault();
        e.stopPropagation();
        deps.hideCalDay();
        getSharedAudioCtx();
        showClockCrown(2500, 'crown');
        const dir = e.deltaY > 0 ? 1 : -1;
        let mins = 0;
        if (e.shiftKey) {
          const baseMins = clockTimerEndMs > 0 ? clockTimerMins : 0;
          mins = clamp(baseMins + dir, 0, CLOCK_TIMER_MAX_MINS);
          if (mins === baseMins) return;
          previewCrownMins(mins, true);
        } else {
          const baseIdx = clockTimerEndMs > 0 ? nearestPresetIdx(clockTimerMins) : 0;
          const nextIdx = clamp(baseIdx + dir, 0, CLOCK_TIMER_PRESETS.length - 1);
          if (nextIdx === baseIdx) return;
          mins = CLOCK_TIMER_PRESETS[nextIdx];
          previewCrownMins(mins, false);
        }
        timers.set('crownWheel', restoreClockMinuteHand, 650);
        if (mins > 0) {
          startClockTimer(mins, { promptNote: false });
          timers.set('wheelPrompt', showTimerNotePrompt, 700);
        } else clearClockTimer(true);
      }, { passive: false });
    }

    return {
      isBusy: () => clockTimerRinging || clockTimerEndMs > 0,
      isHandPreviewing: () => clockHandPreviewing,
      getState: () => ({ clockTimerDucking, clockTimerNoiseDucking, clockTimerRinging, clockTimerEndMs, clockTimerMins, clockTimerNote }),
      clearAudioDuck: () => { clockTimerDucking = false; },
      clearNoiseDuck: () => { clockTimerNoiseDucking = false; },
      showClockCrown,
      hideClockCrown,
      previewClockMinuteOffset,
      restoreClockMinuteHand,
      updateClockTimerVisual,
      stopClockTimerAlarm,
      triggerClockTimerAlarm,
      restoreSavedTimer,
      setClockTimerNote,
      getSavedTimerNotes: loadSavedTimerNotes,
      showTimerNotePrompt,
      bindCrownEvents
    };
  }

  ns.clockAlarm = { createAlarmController };
})();
