// @ts-check
(() => {
  'use strict';

  const ns = /** @type {any} */ (window).TapeBeta = /** @type {any} */ (window).TapeBeta || {};
  const { CONST } = ns.jamView;

  /** @param {number} totalMins */
  function formatSessionMinutes(totalMins) {
    if (totalMins >= 60) {
      const h = Math.floor(totalMins / 60);
      const m = totalMins % 60;
      return m > 0 ? `${h}h${m < 10 ? '0' : ''}${m}` : `${h}h`;
    }
    return `${totalMins}m`;
  }

  /** @param {number} elapsedSec */
  function formatExitSessionDuration(elapsedSec) {
    const totalMins = Math.max(1, Math.round(Math.max(0, elapsedSec) / 60));
    const h = Math.floor(totalMins / 60);
    const m = totalMins % 60;
    if (h > 0) return m > 0 ? `${h}h${m}m` : `${h}h`;
    return `${totalMins}m`;
  }

  /** @param {any} deps */
  function createSessionController(deps) {
    let sessionStartMs = 0;
    let lastSessionMilestone = 0;
    /** @type {number | undefined} */
    let sessionAnchorTimer;
    /** @type {number | undefined} */
    let sandRingTimer;
    /** @type {number | undefined} */
    let sandCompleteTimer;
    let sandCycleComplete = false;
    let sandGrainsLit = 0;
    /** @type {Date | null} */
    let clockPeekDate = null;
    /** @type {number | undefined} */
    let clockPeekTimer;
    /** @type {number | undefined} */
    let bpmFlashTimer;
    /** @type {number | undefined} */
    let exitSummaryTimer;
    /** @type {number | undefined} */
    let exitCleanTimer;

    function clearExitTimers() {
      if (exitSummaryTimer !== undefined) {
        clearTimeout(exitSummaryTimer);
        exitSummaryTimer = undefined;
      }
      if (exitCleanTimer !== undefined) {
        clearTimeout(exitCleanTimer);
        exitCleanTimer = undefined;
      }
    }

    function clearSessionAnchorTimer() {
      if (sessionAnchorTimer !== undefined) {
        clearTimeout(sessionAnchorTimer);
        sessionAnchorTimer = undefined;
      }
    }

    function clearBpmFlash() {
      if (bpmFlashTimer !== undefined) {
        clearTimeout(bpmFlashTimer);
        bpmFlashTimer = undefined;
      }
      const bpmFlashEl = deps.getDom()?.bpmFlashEl;
      bpmFlashEl?.classList?.remove('show');
      bpmFlashEl?.classList?.remove('session-flash');
    }

    /**
     * @param {number} bpm
     * @param {number} [durationMs]
     */
    function showBpmFlash(bpm, durationMs = CONST.BPM_FLASH_MS) {
      if (bpmFlashTimer !== undefined) {
        clearTimeout(bpmFlashTimer);
        bpmFlashTimer = undefined;
      }
      const bpmFlashEl = deps.getDom()?.bpmFlashEl;
      if (!bpmFlashEl) return;
      bpmFlashEl.classList?.remove('session-flash');
      bpmFlashEl.textContent = String(bpm);
      bpmFlashEl.classList?.add('show');
      if (durationMs > 0) {
        bpmFlashTimer = window.setTimeout(() => {
          bpmFlashTimer = undefined;
          bpmFlashEl?.classList?.remove('show');
        }, durationMs);
      }
    }

    /**
     * @param {string} text
     * @param {number} [durationMs]
     */
    function showSessionFlash(text, durationMs = CONST.SESSION_FLASH_MS) {
      if (bpmFlashTimer !== undefined) {
        clearTimeout(bpmFlashTimer);
        bpmFlashTimer = undefined;
      }
      const bpmFlashEl = deps.getDom()?.bpmFlashEl;
      if (!bpmFlashEl) return;
      bpmFlashEl.textContent = text;
      bpmFlashEl.classList?.add('session-flash');
      bpmFlashEl.classList?.add('show');
      if (durationMs > 0) {
        bpmFlashTimer = window.setTimeout(() => {
          bpmFlashTimer = undefined;
          bpmFlashEl?.classList?.remove('show');
          bpmFlashEl?.classList?.remove('session-flash');
        }, durationMs);
      }
    }

    function clearSandRingTimers() {
      if (sandRingTimer !== undefined) {
        clearTimeout(sandRingTimer);
        sandRingTimer = undefined;
      }
      if (sandCompleteTimer !== undefined) {
        clearTimeout(sandCompleteTimer);
        sandCompleteTimer = undefined;
      }
    }

    /**
     * @param {number} count
     * @param {boolean} complete
     */
    function applySandRingCount(count, complete) {
      const dom = deps.getDom();
      const n = Math.max(0, Math.min(CONST.SESSION_SAND_COUNT, count));
      sandGrainsLit = n;
      dom?.sandRingEl?.classList?.toggle('complete', Boolean(complete));
      const els = dom?.sandGrainEls || [];
      for (let i = 0; i < els.length; i++) {
        els[i]?.classList?.toggle('lit', i < n);
      }
    }

    function triggerSandCycleComplete() {
      if (sandCompleteTimer !== undefined) {
        clearTimeout(sandCompleteTimer);
        sandCompleteTimer = undefined;
      }
      sandCycleComplete = true;
      applySandRingCount(CONST.SESSION_SAND_COUNT, true);
      sandCompleteTimer = window.setTimeout(() => {
        sandCompleteTimer = undefined;
        sandCycleComplete = false;
        syncSandRingUI();
      }, CONST.SESSION_FLASH_MS);
    }

    function syncSandRingUI() {
      if (sandRingTimer !== undefined) {
        clearTimeout(sandRingTimer);
        sandRingTimer = undefined;
      }
      if (!deps.isOpen() || deps.isTabHidden() || !(sessionStartMs > 0)) {
        if (!deps.isOpen()) applySandRingCount(0, false);
        return;
      }
      const elapsedMs = Math.max(0, Date.now() - sessionStartMs);
      if (!sandCycleComplete) {
        const minsInCycle = Math.floor(elapsedMs / 60000) % CONST.SESSION_SAND_COUNT;
        applySandRingCount(minsInCycle, false);
      }
      const delayMs = Math.max(500, 60000 - (elapsedMs % 60000) + 40);
      sandRingTimer = window.setTimeout(() => {
        sandRingTimer = undefined;
        syncSandRingUI();
      }, delayMs);
    }

    /** @param {boolean} [redraw] */
    function clearClockPeek(redraw = true) {
      if (clockPeekTimer !== undefined) {
        clearTimeout(clockPeekTimer);
        clockPeekTimer = undefined;
      }
      const wasActive = clockPeekDate !== null;
      clockPeekDate = null;
      if (redraw && wasActive && deps.isOpen()) deps.drawXyCanvas();
    }

    /**
     * Show minimalist dot-clock around the pad rim for a brief duration.
     * @param {Date} [date]
     * @param {number} [durationMs]
     */
    function showClockPeek(date = new Date(), durationMs = CONST.CLOCK_PEEK_MS) {
      if (!deps.isOpen() || deps.isTabHidden()) return;
      if (clockPeekTimer !== undefined) {
        clearTimeout(clockPeekTimer);
        clockPeekTimer = undefined;
      }
      clockPeekDate = date instanceof Date ? new Date(date.getTime()) : new Date();
      deps.drawXyCanvas();
      const waitMs = Math.max(500, Number(durationMs) || CONST.CLOCK_PEEK_MS);
      clockPeekTimer = window.setTimeout(() => {
        clockPeekTimer = undefined;
        clockPeekDate = null;
        if (deps.isOpen()) deps.drawXyCanvas();
      }, waitMs);
    }

    /**
     * Triggered by half-hour Chime to display the dot-clock on the Jam pad.
     * @param {Date} [displayDate]
     * @param {number} [durationMs]
     */
    function onChime(displayDate, durationMs = 7000) {
      showClockPeek(displayDate instanceof Date ? displayDate : new Date(), durationMs);
    }

    function scheduleSessionAnchor() {
      clearSessionAnchorTimer();
      if (!deps.isOpen() || deps.isTabHidden() || !(sessionStartMs > 0)) return;
      const elapsedMs = Math.max(0, Date.now() - sessionStartMs);
      const milestone = Math.floor(elapsedMs / CONST.SESSION_ANCHOR_MS);
      if (milestone > lastSessionMilestone) {
        lastSessionMilestone = milestone;
        triggerSandCycleComplete();
        showSessionFlash(formatSessionMinutes(milestone * 45), CONST.SESSION_FLASH_MS);
        showClockPeek(new Date(), CONST.SESSION_FLASH_MS);
      }
      const nextAtMs = (lastSessionMilestone + 1) * CONST.SESSION_ANCHOR_MS;
      const delayMs = Math.max(1000, nextAtMs - elapsedMs + 50);
      sessionAnchorTimer = window.setTimeout(() => {
        sessionAnchorTimer = undefined;
        scheduleSessionAnchor();
      }, delayMs);
    }

    function onOpen() {
      clearExitTimers();
      const dom = deps.getDom();
      const overlay = deps.getOverlay();
      overlay?.classList?.remove('exiting-slow');
      dom?.exitSummaryEl?.classList?.remove('open');
      dom?.exitSummaryEl?.setAttribute?.('aria-hidden', 'true');
      sessionStartMs = Date.now();
      lastSessionMilestone = 0;
      sandCycleComplete = false;
      clearSandRingTimers();
      clearClockPeek(false);
      scheduleSessionAnchor();
      syncSandRingUI();
    }

    /** @param {boolean} hidden */
    function onVisibilityChange(hidden) {
      if (hidden) {
        clearSessionAnchorTimer();
        clearSandRingTimers();
        sandCycleComplete = false;
        clearClockPeek(false);
      } else {
        scheduleSessionAnchor();
        syncSandRingUI();
      }
    }

    function clearForRequestExit() {
      clearSessionAnchorTimer();
      clearSandRingTimers();
      sandCycleComplete = false;
      clearClockPeek(false);
      clearBpmFlash();
    }

    function onCloseReset() {
      clearExitTimers();
      sessionStartMs = 0;
      lastSessionMilestone = 0;
      clearSessionAnchorTimer();
      clearSandRingTimers();
      sandCycleComplete = false;
      applySandRingCount(0, false);
      clearClockPeek(false);
      clearBpmFlash();
    }

    function getElapsedSec() {
      return sessionStartMs > 0 ? Math.max(0, Math.round((Date.now() - sessionStartMs) / 1000)) : 0;
    }

    /**
     * @param {number} elapsedSec
     * @param {() => void} onComplete
     */
    function startExitSummary(elapsedSec, onComplete) {
      const dom = deps.getDom();
      if (dom?.exitSummaryTimeEl) dom.exitSummaryTimeEl.textContent = formatExitSessionDuration(elapsedSec);
      dom?.exitSummaryEl?.classList?.add('open');
      dom?.exitSummaryEl?.setAttribute?.('aria-hidden', 'false');
      exitSummaryTimer = window.setTimeout(() => {
        exitSummaryTimer = undefined;
        onComplete();
      }, CONST.EXIT_SUMMARY_MS);
    }

    /** @param {boolean} smooth */
    function scheduleExitCleanup(smooth) {
      const dom = deps.getDom();
      const overlay = deps.getOverlay();
      if (smooth) {
        overlay?.classList?.add('exiting-slow');
        overlay?.classList?.remove('open');
        exitCleanTimer = window.setTimeout(() => {
          exitCleanTimer = undefined;
          if (deps.isOpen()) return;
          overlay?.classList?.remove('exiting-slow');
          dom?.exitSummaryEl?.classList?.remove('open');
          dom?.exitSummaryEl?.setAttribute?.('aria-hidden', 'true');
        }, CONST.EXIT_FADE_OUT_MS + 50);
      } else {
        overlay?.classList?.remove('exiting-slow');
        dom?.exitSummaryEl?.classList?.remove('open');
        dom?.exitSummaryEl?.setAttribute?.('aria-hidden', 'true');
        overlay?.classList?.remove('open');
      }
    }

    /** @param {number} [durationMs] */
    function peekSessionAndClock(durationMs = CONST.CLOCK_PEEK_MS) {
      showClockPeek(new Date(), durationMs);
      if (sessionStartMs > 0) {
        const elapsedSec = Math.max(0, Math.round((Date.now() - sessionStartMs) / 1000));
        showSessionFlash(formatExitSessionDuration(elapsedSec), durationMs);
      }
    }

    return {
      onOpen,
      onVisibilityChange,
      onCloseReset,
      clearForRequestExit,
      getElapsedSec,
      isExitSummaryActive: () => exitSummaryTimer !== undefined,
      startExitSummary,
      scheduleExitCleanup,
      clearExitTimers,
      showClockPeek,
      clearClockPeek,
      getClockPeekDate: () => clockPeekDate,
      onChime,
      showBpmFlash,
      showSessionFlash,
      clearBpmFlash,
      peekSessionAndClock,
      getSandGrainsLit: () => sandGrainsLit
    };
  }

  ns.jamSession = {
    formatSessionMinutes,
    formatExitSessionDuration,
    createSessionController
  };
})();
