// @ts-check
(() => {
  'use strict';

  const ns = /** @type {any} */ (window).TapeBeta || (/** @type {any} */ (window).TapeBeta = {});
  const { clamp, storage, formatTime } = ns.utils;

  /**
   * Create timers controller: sleep timer (15m / 30m / End of track) and stopwatch.
   * @param {any} ctx
   */
  function createTimersController(ctx) {
    const { el, KEYS, state: s, ui } = ctx;
    const { setTip, showToast } = ui;

    const SLEEP_FADE_MS = 6000;
    const CHIME_SLEEP_MS = 9 * 60 * 60 * 1000;

    /** @type {number | undefined} */
    let sleepTimer;
    /** @type {number | undefined} */
    let sleepTickTimer;
    /** @type {number | undefined} */
    let sleepFadeTimer;
    /** @type {number | undefined} */
    let chimeResumeTimer;

    let stopwatchStartMs = 0;
    /** @type {number | undefined} */
    let stopwatchTickTimer;

    // =========================================================================
    // Sleep Timer
    // =========================================================================

    function saveSleepTimer() {
      if (s.sleepEndOfTrack) {
        storage.set(KEYS.sleepTs, '-1');
      } else if (s.sleepEndMs > 0) {
        storage.set(KEYS.sleepTs, String(s.sleepEndMs));
      } else {
        storage.del(KEYS.sleepTs);
      }
    }

    function loadSleepTimer() {
      const raw = storage.get(KEYS.sleepTs);
      if (raw === null) return;
      const ts = Number(raw);
      if (ts === -1) {
        s.sleepPreset = 'end';
        s.sleepEndOfTrack = true;
        ctx.modes.syncAudioLoopToRadio();
        sleepTickTimer = window.setInterval(updateSleepBarUI, 1000);
        updateSleepBarUI();
        return;
      }
      if (!Number.isFinite(ts) || ts <= Date.now()) {
        storage.del(KEYS.sleepTs);
        return;
      }
      const remMs = ts - Date.now();
      const is30 = remMs > 15 * 60 * 1000;
      s.sleepPreset = is30 ? '30' : '15';
      s.sleepTotalMs = (is30 ? 30 : 15) * 60 * 1000;
      s.sleepEndMs = ts;
      sleepTimer = window.setTimeout(finishSleepTimer, remMs);
      sleepTickTimer = window.setInterval(updateSleepBarUI, 1000);
      updateSleepBarUI();
    }

    function updateSleepBarUI() {
      if (!el.sheetBtn || !el.sheetSleepFill) return;
      if (el.sheetBtn.classList.contains('sleep-dragging')) return;
      if (s.sleepEndMs > 0 && Date.now() >= s.sleepEndMs) {
        finishSleepTimer();
        return;
      }
      const active = s.sleepEndMs > 0 || s.sleepEndOfTrack;
      el.sheetBtn.classList.toggle('sleep-active', active);
      if (!active) {
        el.sheetSleepFill.style.width = '0%';
        setTip(el.sheetBtn, `Click: Cassette / Minimal · Hold: Chime ${s.chimeOn ? 'OFF' : 'ON'} · Drag: Sleep Timer`);
        return;
      }
      if (s.sleepEndOfTrack) {
        const dur = ctx.player.getTrackDuration(s.curIdx);
        const ct = el.audio.currentTime || 0;
        const pct = dur > 0 ? clamp(((dur - ct) / dur) * 100, 0, 100) : 100;
        el.sheetSleepFill.style.width = `${pct.toFixed(2)}%`;
        setTip(el.sheetBtn, 'Sleep: End of track · Drag left to cancel');
        return;
      }
      const remMs = Math.max(0, s.sleepEndMs - Date.now());
      const basePct = s.sleepPreset === '15' ? 33.33 : (s.sleepPreset === '30' ? 66.67 : 100);
      const pct = s.sleepTotalMs > 0 ? clamp((remMs / s.sleepTotalMs) * basePct, 0, basePct) : 0;
      el.sheetSleepFill.style.width = `${pct.toFixed(2)}%`;
      setTip(el.sheetBtn, `Sleep: ${formatTime(Math.ceil(remMs / 1000))} · Drag left to cancel`);
    }

    function clearSleepTimer({ silent = true, restoreChime = true } = {}) {
      const wasFading = sleepFadeTimer !== undefined;
      const wasActive = s.sleepEndMs > 0 || s.sleepEndOfTrack || sleepTimer !== undefined || wasFading;
      clearTimeout(sleepTimer);
      sleepTimer = undefined;
      clearInterval(sleepTickTimer);
      sleepTickTimer = undefined;
      clearTimeout(sleepFadeTimer);
      sleepFadeTimer = undefined;
      s.sleepEndMs = 0;
      s.sleepTotalMs = 0;
      s.sleepPreset = '0';
      s.sleepEndOfTrack = false;
      storage.del(KEYS.sleepTs);
      if (wasFading) ctx.sound.cancelAudioDuck();
      ctx.modes.syncAudioLoopToRadio();
      updateSleepBarUI();
      if (wasActive && restoreChime) resumeChimeAfterSleep();
      if (!silent && wasActive) showToast('Sleep timer: OFF');
    }

    function clearChimeSleep() {
      clearTimeout(chimeResumeTimer);
      chimeResumeTimer = undefined;
      storage.del(KEYS.chimeSleepTs);
    }

    function resumeChimeAfterSleep() {
      if (s.sleepEndMs > 0 || s.sleepEndOfTrack) {
        chimeResumeTimer = window.setTimeout(resumeChimeAfterSleep, 60 * 1000);
        return;
      }
      clearChimeSleep();
      if (!s.chimeOn) {
        s.chimeOn = true;
        ctx.library.savePrefs();
        updateSleepBarUI();
      }
    }

    function loadChimeSleep() {
      const raw = storage.get(KEYS.chimeSleepTs);
      if (raw === null) return;
      const ts = Number(raw);
      if (!Number.isFinite(ts)) {
        clearChimeSleep();
        return;
      }
      if (ts <= Date.now()) {
        resumeChimeAfterSleep();
        return;
      }
      if (s.chimeOn) {
        clearChimeSleep();
        return;
      }
      chimeResumeTimer = window.setTimeout(resumeChimeAfterSleep, ts - Date.now());
    }

    function scheduleChimeResumeAt(ts) {
      clearTimeout(chimeResumeTimer);
      chimeResumeTimer = window.setTimeout(resumeChimeAfterSleep, Math.max(0, ts - Date.now()));
      storage.set(KEYS.chimeSleepTs, String(ts));
    }

    function cancelChimeSleep() {
      clearChimeSleep();
    }

    function suppressChimeForSleep(durationMs) {
      const alreadySuppressed = storage.get(KEYS.chimeSleepTs) !== null;
      if (!s.chimeOn && !alreadySuppressed) return;
      if (s.chimeOn) {
        s.chimeOn = false;
        ctx.sound.clearSheetChime();
        ctx.sound.cancelAudioDuck();
        ctx.library.savePrefs();
      }
      scheduleChimeResumeAt(Date.now() + durationMs + CHIME_SLEEP_MS);
      updateSleepBarUI();
    }

    function extendChimeSleepAfterTimer() {
      if (storage.get(KEYS.chimeSleepTs) === null) return;
      scheduleChimeResumeAt(Date.now() + CHIME_SLEEP_MS);
    }

    function finishSleepTimer({ immediate = false } = {}) {
      clearTimeout(sleepTimer);
      sleepTimer = undefined;
      clearInterval(sleepTickTimer);
      sleepTickTimer = undefined;
      s.sleepEndMs = 0;
      s.sleepTotalMs = 0;
      s.sleepPreset = '0';
      s.sleepEndOfTrack = false;
      storage.del(KEYS.sleepTs);
      ctx.modes.syncAudioLoopToRadio();
      updateSleepBarUI();
      extendChimeSleepAfterTimer();

      const shouldFade = !immediate && Boolean(el.audio.src && !el.audio.paused && s.curVolume > 0.01);
      const fadeMs = shouldFade ? SLEEP_FADE_MS : 0;
      if (shouldFade) ctx.sound.rampAudioVolume(el.audio.volume, 0, fadeMs);
      if (s.bgNoiseOn) ctx.sound.setBgNoise(false, { persist: false, silent: true, fadeMs: fadeMs || 450 });

      const finalizePause = () => {
        sleepFadeTimer = undefined;
        if (el.audio.src && !el.audio.paused) el.audio.pause();
        else ctx.modes.exitRadioIfActive();
        ctx.sound.cancelAudioDuck();
        showToast('Sleep timer paused');
      };
      if (fadeMs > 0) sleepFadeTimer = window.setTimeout(finalizePause, fadeMs + 60);
      else finalizePause();
    }

    /** @param {number | string | null} val */
    function setSleepTimer(val) {
      const key = String(val ?? '0');
      clearSleepTimer({ silent: true, restoreChime: key === '0' });
      if (key === 'end') {
        s.sleepPreset = 'end';
        s.sleepEndOfTrack = true;
        const remainingMs = Math.max(0, (ctx.player.getTrackDuration(s.curIdx) - (el.audio.currentTime || 0)) * 1000);
        suppressChimeForSleep(remainingMs);
        saveSleepTimer();
        ctx.modes.syncAudioLoopToRadio();
        sleepTickTimer = window.setInterval(updateSleepBarUI, 1000);
        updateSleepBarUI();
        showToast('Sleep: End of track');
        return;
      }
      const m = Math.max(0, Math.round(Number(key) || 0));
      if (m <= 0) {
        showToast('Sleep timer: OFF');
        return;
      }
      const ms = m * 60 * 1000;
      s.sleepPreset = String(m);
      s.sleepTotalMs = ms;
      s.sleepEndMs = Date.now() + ms;
      suppressChimeForSleep(ms);
      saveSleepTimer();
      sleepTimer = window.setTimeout(finishSleepTimer, ms);
      sleepTickTimer = window.setInterval(updateSleepBarUI, 1000);
      updateSleepBarUI();
      showToast(`Sleep timer: ${m}m`);
    }

    // =========================================================================
    // Stopwatch
    // =========================================================================

    /** @param {number} sec */
    function formatStopwatch(sec) {
      if (sec < 3600) return formatTime(sec);
      const h = Math.floor(sec / 3600);
      const m = Math.floor((sec % 3600) / 60);
      return `${h}h${String(m).padStart(2, '0')}m`;
    }

    function renderStopwatchRunning() {
      if (stopwatchStartMs <= 0) return;
      if (el.sheetBtn.classList.contains('sleep-dragging') || ctx.sound.isSheetChimeActive()) return;
      const sec = Math.max(0, Math.floor((performance.now() - stopwatchStartMs) / 1000));
      el.sheetBtn.classList.add('chime');
      const span = document.createElement('span');
      span.className = 'sheet-sw-readout';
      span.textContent = formatStopwatch(sec);
      el.chevron.replaceChildren(span);
    }

    function toggleStopwatch() {
      ctx.sound.clearSheetChimeTimer();
      if (stopwatchStartMs > 0) {
        const sec = Math.max(0, Math.floor((performance.now() - stopwatchStartMs) / 1000));
        clearInterval(stopwatchTickTimer);
        stopwatchTickTimer = undefined;
        stopwatchStartMs = 0;
        const span = document.createElement('span');
        span.className = 'sheet-sw-readout stopped';
        span.style.animationDuration = '5000ms';
        span.textContent = formatStopwatch(sec);
        ctx.sound.showSheetOverlay(span, 5000);
        return;
      }
      stopwatchStartMs = performance.now();
      renderStopwatchRunning();
      stopwatchTickTimer = window.setInterval(renderStopwatchRunning, 250);
    }

    return {
      loadSleepTimer,
      updateSleepBarUI,
      clearSleepTimer,
      loadChimeSleep,
      cancelChimeSleep,
      finishSleepTimer,
      setSleepTimer,
      formatStopwatch,
      renderStopwatchRunning,
      toggleStopwatch,
      isStopwatchRunning: () => stopwatchStartMs > 0
    };
  }

  ns.timers = { createTimersController };
})();
