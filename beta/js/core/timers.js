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

    /** @type {number | undefined} */
    let sleepTimer;
    /** @type {number | undefined} */
    let sleepTickTimer;
    /** @type {number | undefined} */
    let sleepFadeTimer;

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
        s.sleepWaitReturn = true;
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
      const is45 = remMs > 30 * 60 * 1000;
      const is30 = !is45 && remMs > 15 * 60 * 1000;
      s.sleepPreset = is45 ? '45' : (is30 ? '30' : '15');
      s.sleepTotalMs = (is45 ? 45 : (is30 ? 30 : 15)) * 60 * 1000;
      s.sleepEndMs = ts;
      s.sleepWaitReturn = true;
      sleepTimer = window.setTimeout(finishSleepTimer, remMs);
      sleepTickTimer = window.setInterval(updateSleepBarUI, 1000);
      updateSleepBarUI();
    }

    function updateSleepBarUI() {
      if (!el.sheetBtn || !el.sheetSleepFill) {
        ctx.jam?.syncSleepBarUI?.();
        return;
      }
      if (el.sheetBtn.classList.contains('sleep-dragging')) return;
      if (s.sleepEndMs > 0 && Date.now() >= s.sleepEndMs) {
        finishSleepTimer();
        return;
      }
      const active = s.sleepEndMs > 0 || s.sleepEndOfTrack;
      el.sheetBtn.classList.toggle('sleep-active', active);
      if (!active) {
        el.sheetSleepFill.style.width = '0%';
        const chimeTxt = `Hold: Chime ${s.chimeOn ? 'OFF' : 'ON'} · Drag ↔: Sleep Timer · Swipe ↕: Clock`;
        setTip(el.sheetBtn, s.uiHidden
          ? `Click: Show Player · ${chimeTxt}`
          : `Click: Cassette / Minimal · Double-Click: Hide Player · ${chimeTxt}`);
        ctx.jam?.syncSleepBarUI?.();
        return;
      }
      if (s.sleepEndOfTrack) {
        const dur = ctx.player.getTrackDuration(s.curIdx);
        const ct = el.audio.currentTime || 0;
        const frac = dur > 0 ? clamp((dur - ct) / dur, 0, 1) : 1;
        const pct = frac * 100;
        el.sheetSleepFill.style.width = `${pct.toFixed(2)}%`;
        setTip(el.sheetBtn, 'Sleep: End of track · Drag left to cancel');
        ctx.ui?.setLampLevel?.(Math.pow(frac, 0.85));
        ctx.jam?.syncSleepBarUI?.();
        return;
      }
      const remMs = Math.max(0, s.sleepEndMs - Date.now());
      const frac = s.sleepTotalMs > 0 ? clamp(remMs / s.sleepTotalMs, 0, 1) : 1;
      const basePct = s.sleepPreset === '15' ? 33.33 : (s.sleepPreset === '30' ? 66.67 : 100);
      const pct = s.sleepTotalMs > 0 ? clamp(frac * basePct, 0, basePct) : 0;
      el.sheetSleepFill.style.width = `${pct.toFixed(2)}%`;
      setTip(el.sheetBtn, `Sleep: ${formatTime(Math.ceil(remMs / 1000))} · Drag left to cancel`);
      ctx.ui?.setLampLevel?.(Math.pow(frac, 0.85));
      ctx.jam?.syncSleepBarUI?.();
    }

    function clearSleepTimer({ silent = true } = {}) {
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
      ctx.ui?.setLampLevel?.(1);
      if (!silent && wasActive) showToast('Sleep timer: OFF');
      s.sleepWaitReturn = false;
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

      const shouldFade = !immediate && Boolean(el.audio.src && !el.audio.paused && s.curVolume > 0.01);
      const jamPlaying = Boolean(ctx.jam?.isPlaying?.());
      const fadeMs = (shouldFade || (!immediate && jamPlaying)) ? SLEEP_FADE_MS : 0;
      if (shouldFade) ctx.sound.rampAudioVolume(el.audio.volume, 0, fadeMs);
      if (jamPlaying) ctx.jam?.sleepFadeOut?.(fadeMs);
      ctx.ui?.setLampLevel?.(0);
      ctx.sound.suppressKeepaliveForSleep?.();
      if (s.bgNoiseOn) ctx.sound.setBgNoise(false, { persist: false, silent: true, fadeMs: fadeMs || 450 });
      for (const kind of ['purr', 'fire']) {
        if (s.ambient[kind].on) ctx.sound.setAmbient(kind, false, { persist: false, silent: true, fadeMs: fadeMs || 450 });
      }

      const finalizePause = () => {
        sleepFadeTimer = undefined;
        if (el.audio.src && !el.audio.paused) el.audio.pause();
        else ctx.modes.exitRadioIfActive();
        ctx.sound.cancelAudioDuck();
        ctx.ui?.setLampLevel?.(0, { suspendWakeLock: true });
        showToast('Sleep timer paused');
      };
      if (fadeMs > 0) sleepFadeTimer = window.setTimeout(finalizePause, fadeMs + 60);
      else finalizePause();
    }

    /** @param {number | string | null} val */
    function setSleepTimer(val) {
      const key = String(val ?? '0');
      clearSleepTimer({ silent: true });
      if (key === 'end') {
        s.sleepPreset = 'end';
        s.sleepEndOfTrack = true;
        s.sleepWaitReturn = true;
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
      saveSleepTimer();
      sleepTimer = window.setTimeout(finishSleepTimer, ms);
      sleepTickTimer = window.setInterval(updateSleepBarUI, 1000);
      updateSleepBarUI();
      showToast(`Sleep timer: ${m}m`);
      s.sleepWaitReturn = true;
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
