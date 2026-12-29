// @ts-check
(() => {
  'use strict';

  const ns = /** @type {any} */ (window).TapeBeta = /** @type {any} */ (window).TapeBeta || {};
  const { closestEl } = ns.utils;
  const { CONST, clamp01 } = ns.jamView;

  /** @param {any} deps */
  function createEventsController(deps) {
    // Next Motif button long-tap (toggles curated <-> random melody mode)
    /** @type {number | undefined} */
    let motifHoldTimer;
    let motifHoldPointerId = -1;
    let suppressNextMotifClick = false;

    // Random Timbre dice button long-tap (rerolls timbre with animation)
    /** @type {number | undefined} */
    let randTimbreHoldTimer;
    let randTimbreHoldPointerId = -1;
    let suppressNextRandTimbreClick = false;

    // Center BPM button tap / drag / hold state
    /** @type {number | undefined} */
    let centerHoldTimer;
    /** @type {any} */
    let centerTempoSnap = null;
    let centerPointerId = -1;
    let centerStartX = 0;
    let centerStartY = 0;
    let centerDragOriginY = 0;
    let centerDragBaseBpm = 60;
    let centerDragging = false;

    // Background double-tap Clean Mode & hold Chime state
    let lastBgTapMs = 0;
    let lastBgTapX = 0;
    let lastBgTapY = 0;
    /** @type {number | undefined} */
    let bgHoldTimer;
    let bgHoldPointerId = -1;
    let bgHoldStartX = 0;
    let bgHoldStartY = 0;
    let bgHoldDownMs = 0;
    let bgTwoFingerActive = false;
    let bgTwoFingerCancelled = false;
    let bgTwoFingerStartMs = 0;
    /** @type {Map<number, { startX: number, startY: number }>} */
    const bgTwoFingerPointers = new Map();

    // Flyout hover / long-tap / auto-close timers
    /** @type {number | undefined} */
    let hoverOpenTimer;
    /** @type {number | undefined} */
    let hoverCloseTimer;
    /** @type {number | undefined} */
    let flyoutHoldTimer;
    /** @type {number | undefined} */
    let flyoutIdleTimer;
    let flyoutPointerId = -1;
    /** @type {HTMLElement | null} */
    let flyoutBtnEl = null;
    let flyoutHoldFired = false;
    /** @type {null | 'drums' | 'bass' | 'accomp' | 'ambient' | 'spatial'} */
    let flyoutMouseHovered = null;
    let ignoreNextBgClick = false;
    let suppressNextActionClick = false;

    // Ambient layer volume hold-drag state
    /** @type {number | undefined} */
    let ambVolHoldTimer;
    let ambVolPointerId = -1;
    /** @type {null | 'purr' | 'noise' | 'fire'} */
    let ambVolPendingKind = null;
    /** @type {null | 'purr' | 'noise' | 'fire'} */
    let ambVolActiveKind = null;
    /** @type {HTMLElement | null} */
    let ambVolBtnEl = null;
    let ambVolStartY = 0;
    let ambVolLastY = 0;
    let ambVolStartVol = 0.35;
    let ambVolDragged = false;
    let suppressNextAmbientClick = false;

    // Master volume popover / drag state
    /** @type {number | undefined} */
    let masterVolPeekTimer;
    let masterVolBarPointerId = -1;
    let masterVolBarIsTouch = false;
    let masterVolHoldDragActive = false;
    let masterVolHoldStartY = 0;
    let masterVolHoldStartVal = 0.85;
    let masterVolHoldDragged = false;

    // Stop button pull-cord sleep timer state
    /** @type {number | undefined} */
    let stopSleepHoldTimer;
    let stopSleepPointerId = -1;
    let stopSleepStartY = 0;
    let stopSleepLastY = 0;
    let stopSleepActive = false;
    let stopSleepPreviewMins = 0;
    let suppressNextStopClick = false;

    // Loop strip long-press chord replacement popover state
    /** @type {number | undefined} */
    let stripHoldTimer;
    let stripHoldPointerId = -1;
    let stripHoldStartX = 0;
    let stripHoldStartY = 0;
    let suppressNextStripClick = false;

    // X/Y pad pointer, tap-tempo, and 2-finger gesture state
    let xyPointerId = -1;
    /** @type {number[]} */
    let padTapTimes = [];
    let padTapAnchorX = 0;
    let padTapAnchorY = 0;
    let padPressStartX = 0;
    let padPressStartY = 0;
    let padDownMs = 0;
    /** @type {{ xyX: number, xyY: number, autoSoloActive: boolean, drumPreset: string, padDrumsAutoStarted: boolean } | null} */
    let padDownSnap = null;
    let padTwoFingerActive = false;
    let padTwoFingerCancelled = false;
    let padTwoFingerStartMs = 0;
    /** @type {Map<number, { startX: number, startY: number }>} */
    const padTwoFingerPointers = new Map();

    /**
     * @param {'purr' | 'noise' | 'fire'} kind
     * @param {number} vol
     * @param {boolean} isOpen
     */
    function syncAmbientVolUI(kind, vol, isOpen) {
      const pop = deps.getOverlay()?.querySelector?.(`[data-jam-ambient-vol="${kind}"]`);
      if (!pop) return;
      pop.classList.toggle('open', Boolean(isOpen));
      pop.setAttribute('aria-hidden', String(!isOpen));
      const fill = pop.querySelector?.('.jam-amb-vol-fill');
      if (fill?.style) fill.style.height = `${Math.round(Math.max(0.05, Math.min(1, vol)) * 100)}%`;
    }

    /**
     * @param {'purr' | 'noise' | 'fire'} kind
     * @param {number} vol
     * @param {boolean} [persist]
     */
    function setAmbientLayerVolume(kind, vol, persist = true) {
      const clamped = Math.round(Math.max(0.05, Math.min(1, vol)) * 100) / 100;
      const ctx = deps.getCtx();
      if (kind === 'noise') ctx.sound?.setBgNoiseVolume?.(clamped, persist);
      else ctx.sound?.setAmbientVolume?.(kind, clamped, persist);
      syncAmbientVolUI(kind, clamped, ambVolActiveKind === kind);
    }

    function cancelAmbVolHold() {
      if (ambVolHoldTimer !== undefined) {
        clearTimeout(ambVolHoldTimer);
        ambVolHoldTimer = undefined;
      }
      if (ambVolBtnEl) {
        try { if (ambVolPointerId !== -1 && ambVolBtnEl.hasPointerCapture?.(ambVolPointerId)) ambVolBtnEl.releasePointerCapture(ambVolPointerId); } catch {}
        ambVolBtnEl.classList?.remove('holding');
      }
      if (ambVolActiveKind) {
        syncAmbientVolUI(ambVolActiveKind, deps.getAmbientLayerVolume(ambVolActiveKind), false);
      }
      ambVolPointerId = -1;
      ambVolPendingKind = null;
      ambVolActiveKind = null;
      ambVolBtnEl = null;
      ambVolDragged = false;
    }

    /** @param {boolean} isOpen */
    function setMasterVolPopOpen(isOpen) {
      const masterVolPopEl = deps.getDom()?.masterVolPopEl;
      if (!masterVolPopEl) return;
      masterVolPopEl.classList.toggle('open', Boolean(isOpen));
      masterVolPopEl.setAttribute('aria-hidden', String(!isOpen));
    }

    /** @param {number} [ms] */
    function peekMasterVolPop(ms = 1100) {
      const masterVolPopEl = deps.getDom()?.masterVolPopEl;
      if (!masterVolPopEl) return;
      if (masterVolPeekTimer !== undefined) clearTimeout(masterVolPeekTimer);
      setMasterVolPopOpen(true);
      masterVolPeekTimer = window.setTimeout(() => {
        masterVolPeekTimer = undefined;
        if (deps.getActivePanel() !== 'spatial' && masterVolBarPointerId === -1 && !masterVolHoldDragActive) {
          setMasterVolPopOpen(false);
        }
      }, ms);
    }

    function cancelMasterVolState() {
      if (masterVolPeekTimer !== undefined) {
        clearTimeout(masterVolPeekTimer);
        masterVolPeekTimer = undefined;
      }
      const masterVolPopEl = deps.getDom()?.masterVolPopEl;
      if (masterVolPopEl) {
        try { if (masterVolBarPointerId !== -1 && masterVolPopEl.hasPointerCapture?.(masterVolBarPointerId)) masterVolPopEl.releasePointerCapture(masterVolBarPointerId); } catch {}
        masterVolPopEl.classList?.remove('dragging');
      }
      masterVolBarPointerId = -1;
      masterVolBarIsTouch = false;
      masterVolHoldDragActive = false;
      masterVolHoldDragged = false;
      setMasterVolPopOpen(deps.getActivePanel() === 'spatial');
    }

    function syncVolStripUI() {
      const dom = deps.getDom();
      const masterVolume = deps.getMasterVolume();
      const spatialMode = deps.getSpatialMode();
      const pct = Math.round(masterVolume * 100);
      if (dom?.volFillEl?.style) dom.volFillEl.style.height = `${pct}%`;
      if (dom?.masterVolPopEl) {
        dom.masterVolPopEl.setAttribute('aria-valuenow', String(pct));
        dom.masterVolPopEl.classList?.toggle('spatial-on', spatialMode === 1);
        dom.masterVolPopEl.classList?.toggle('spatial-hrtf', spatialMode === 2);
      }
    }

    /** @param {number} frac */
    function setStopRingProgress(frac) {
      const stopRingFillEl = deps.getDom()?.stopRingFillEl;
      if (!stopRingFillEl?.style) return;
      const p = Math.max(0, Math.min(1, Number.isFinite(frac) ? frac : 0));
      stopRingFillEl.style.strokeDashoffset = (CONST.STOP_RING_CIRCUMFERENCE * (1 - p)).toFixed(2);
    }

    /** @param {number} dy */
    function stopSleepMinsForPull(dy) {
      if (dy < 14) return 0;
      const ratio = Math.max(0, Math.min(1, (dy - 14) / Math.max(1, CONST.STOP_CORD_MAX_PX - 14)));
      const idx = 1 + Math.round(ratio * (CONST.STOP_SLEEP_STEPS.length - 2));
      return CONST.STOP_SLEEP_STEPS[Math.max(1, Math.min(CONST.STOP_SLEEP_STEPS.length - 1, idx))];
    }

    /** @param {number} dy */
    function updateStopCordPreview(dy) {
      const dom = deps.getDom();
      const clamped = Math.max(8, Math.min(CONST.STOP_CORD_MAX_PX, dy));
      if (dom?.stopCordLineEl?.style) dom.stopCordLineEl.style.height = `${Math.round(clamped)}px`;
      const mins = stopSleepMinsForPull(dy);
      stopSleepPreviewMins = mins;
      if (dom?.stopCordValEl) dom.stopCordValEl.textContent = mins > 0 ? `${mins}m` : 'Off';
      setStopRingProgress(mins / CONST.STOP_SLEEP_MAX_MINS);
    }

    function cancelStopSleepPull() {
      if (stopSleepHoldTimer !== undefined) {
        clearTimeout(stopSleepHoldTimer);
        stopSleepHoldTimer = undefined;
      }
      const dom = deps.getDom();
      if (dom?.grooveToggleBtnEl) {
        try { if (stopSleepPointerId !== -1 && dom.grooveToggleBtnEl.hasPointerCapture?.(stopSleepPointerId)) dom.grooveToggleBtnEl.releasePointerCapture(stopSleepPointerId); } catch {}
        dom.grooveToggleBtnEl.classList?.remove('holding');
      }
      dom?.grooveToggleWrapEl?.classList?.remove('pulling');
      if (dom?.stopCordLineEl?.style) dom.stopCordLineEl.style.height = '0px';
      stopSleepPointerId = -1;
      stopSleepActive = false;
    }

    function syncSleepBarUI() {
      if (stopSleepActive) return;
      const dom = deps.getDom();
      const ctx = deps.getCtx();
      const st = ctx.state;
      const endMs = Number(st?.sleepEndMs) || 0;
      const endOfTrack = Boolean(st?.sleepEndOfTrack);
      const active = endMs > 0 || endOfTrack;
      const showStopToggle = deps.hasActiveGroove() || deps.isGroovePaused() || active;
      if (dom?.grooveToggleWrapEl) {
        dom.grooveToggleWrapEl.classList?.toggle('visible', showStopToggle);
        dom.grooveToggleWrapEl.classList?.toggle('sleep-active', active);
      }
      if (dom?.grooveToggleBtnEl) dom.grooveToggleBtnEl.classList?.toggle('visible', showStopToggle);
      if (!active) {
        setStopRingProgress(0);
        if (dom?.stopTimerReadoutEl) dom.stopTimerReadoutEl.textContent = '';
        return;
      }
      if (endOfTrack) {
        const dur = Number(ctx.player?.getTrackDuration?.(st?.curIdx)) || 0;
        const ct = Number(ctx.el?.audio?.currentTime) || 0;
        const frac = dur > 0 ? Math.max(0, Math.min(1, (dur - ct) / dur)) : 1;
        setStopRingProgress(frac);
        if (dom?.stopTimerReadoutEl) dom.stopTimerReadoutEl.textContent = 'End';
        return;
      }
      const remMs = Math.max(0, endMs - Date.now());
      const frac = Math.max(0, Math.min(1, remMs / CONST.STOP_SLEEP_MAX_MS));
      const remMin = Math.max(1, Math.ceil(remMs / 60000));
      setStopRingProgress(frac);
      if (dom?.stopTimerReadoutEl) dom.stopTimerReadoutEl.textContent = `${remMin}m`;
    }

    function cancelCenterHold() {
      if (centerHoldTimer !== undefined) {
        clearTimeout(centerHoldTimer);
        centerHoldTimer = undefined;
      }
      centerPointerId = -1;
      centerDragging = false;
      deps.getDom()?.centerBtnEl?.classList?.remove('dragging-bpm');
    }

    function cancelMotifHold() {
      if (motifHoldTimer !== undefined) {
        clearTimeout(motifHoldTimer);
        motifHoldTimer = undefined;
      }
      motifHoldPointerId = -1;
    }

    function cancelRandTimbreHold() {
      if (randTimbreHoldTimer !== undefined) {
        clearTimeout(randTimbreHoldTimer);
        randTimbreHoldTimer = undefined;
      }
      randTimbreHoldPointerId = -1;
    }

    function cancelStripHold() {
      if (stripHoldTimer !== undefined) {
        clearTimeout(stripHoldTimer);
        stripHoldTimer = undefined;
      }
      stripHoldPointerId = -1;
    }

    function cancelBgHold() {
      if (bgHoldTimer !== undefined) {
        clearTimeout(bgHoldTimer);
        bgHoldTimer = undefined;
      }
      bgHoldPointerId = -1;
    }

    function clearFlyoutIdleTimer() {
      if (flyoutIdleTimer !== undefined) {
        clearTimeout(flyoutIdleTimer);
        flyoutIdleTimer = undefined;
      }
    }

    function resetFlyoutIdleTimer() {
      clearFlyoutIdleTimer();
      const activePanel = deps.getActivePanel();
      if (activePanel === null || flyoutMouseHovered === activePanel) return;
      flyoutIdleTimer = window.setTimeout(() => {
        flyoutIdleTimer = undefined;
        const curPanel = deps.getActivePanel();
        if (curPanel !== null && flyoutMouseHovered !== curPanel) deps.openPanel(null);
      }, CONST.FLYOUT_IDLE_MS);
    }

    function cancelFlyoutTimers() {
      if (hoverOpenTimer !== undefined) { clearTimeout(hoverOpenTimer); hoverOpenTimer = undefined; }
      if (hoverCloseTimer !== undefined) { clearTimeout(hoverCloseTimer); hoverCloseTimer = undefined; }
      if (flyoutHoldTimer !== undefined) { clearTimeout(flyoutHoldTimer); flyoutHoldTimer = undefined; }
      try {
        if (flyoutBtnEl && flyoutPointerId !== -1 && flyoutBtnEl.hasPointerCapture?.(flyoutPointerId)) {
          flyoutBtnEl.releasePointerCapture(flyoutPointerId);
        }
      } catch {}
      flyoutBtnEl?.classList?.remove('holding');
      flyoutPointerId = -1;
      flyoutBtnEl = null;
      flyoutHoldFired = false;
    }

    /** @param {any} target */
    function isInsideActiveFlyoutOrTrigger(target) {
      const activePanel = deps.getActivePanel();
      if (activePanel === null) return false;
      if (activePanel === 'spatial') {
        return Boolean(closestEl(target, '#jamMasterVolPop') || closestEl(target, '#jamSpatialBtn'));
      }
      const wrapSel = activePanel === 'drums' ? '#jamDrumsWrap' : activePanel === 'bass' ? '#jamBassWrap' : activePanel === 'ambient' ? '#jamAmbientWrap' : '#jamAccompWrap';
      const btnSel = activePanel === 'drums' ? '#jamDrumsBtn' : activePanel === 'bass' ? '#jamBassBtn' : activePanel === 'ambient' ? '#jamAmbientBtn' : '#jamAccompBtn';
      return Boolean(closestEl(target, `${wrapSel} .jam-flyout`) || closestEl(target, btnSel));
    }

    /** @param {any} target */
    function isBgTarget(target) {
      return !closestEl(target, '.jam-xy-wrap, .jam-top-bar, .jam-side-col, .jam-panel, .jam-flyout, .jam-chord-popover, .jam-timeline-strip, .jam-hotkeys-modal, #jamExitSummary, #jamBottomBar, #jamExitBtn, #jamHotkeysBtn, button, input');
    }

    /**
     * Detect rhythmic taps on the same spot of the X/Y pad to set BPM.
     * @param {number} x
     * @param {number} y
     * @param {number} [nowMs]
     */
    function recordPadTap(x, y, nowMs = performance.now()) {
      const sameSpot =
        padTapTimes.length > 0 &&
        (nowMs - padTapTimes[padTapTimes.length - 1]) <= CONST.PAD_TAP_RESET_MS &&
        Math.hypot(x - padTapAnchorX, y - padTapAnchorY) <= CONST.PAD_TAP_MAX_DIST_PX;
      if (!sameSpot) {
        padTapAnchorX = x;
        padTapAnchorY = y;
        padTapTimes = [nowMs];
        return;
      }
      padTapTimes.push(nowMs);
      if (padTapTimes.length > 8) padTapTimes = padTapTimes.slice(-8);
      if (padTapTimes.length >= CONST.PAD_TAP_MIN_TAPS) {
        const nextBpm = deps.getJamAudio()?.computeTapTempoBpm?.(padTapTimes, {
          minBpm: CONST.BPM_MIN,
          maxBpm: CONST.BPM_MAX,
          resetMs: CONST.PAD_TAP_RESET_MS
        });
        if (typeof nextBpm === 'number') {
          deps.applyPadTapBpm(nextBpm);
        }
      }
    }

    /**
     * @param {PointerEvent} e
     * @param {boolean} preview
     * @param {number} debounceMs
     */
    function updateXyFromPointer(e, preview, debounceMs = 0) {
      const canvas = deps.getDom()?.xyCanvasEl;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect?.() || { left: 0, top: 0, width: canvas.width || 320, height: canvas.height || 320 };
      const w = rect.width > 0 ? rect.width : 320;
      const h = rect.height > 0 ? rect.height : 320;
      const nx = clamp01((e.clientX - rect.left) / w);
      const ny = clamp01(1 - (e.clientY - rect.top) / h);
      deps.setXy(nx, ny, { activate: true, preview, debounceMs });
    }

    /** @param {{ forClose?: boolean, forBlur?: boolean }} [opts] */
    function cancelAll({ forClose = false, forBlur = false } = {}) {
      if (!forBlur) cancelCenterHold();
      cancelMasterVolState();
      cancelStopSleepPull();
      deps.cancelZenExitHold();
      cancelBgHold();
      bgTwoFingerActive = false;
      bgTwoFingerCancelled = false;
      bgTwoFingerPointers.clear();
      suppressNextStopClick = false;
      cancelMotifHold();
      cancelRandTimbreHold();
      cancelAmbVolHold();
      suppressNextAmbientClick = false;
      cancelFlyoutTimers();
      clearFlyoutIdleTimer();
      if (forClose || forBlur) {
        xyPointerId = -1;
        padDownSnap = null;
        padTwoFingerActive = false;
        padTwoFingerCancelled = false;
        padTwoFingerPointers.clear();
        padTapTimes = [];
        lastBgTapMs = 0;
        flyoutMouseHovered = null;
        ignoreNextBgClick = false;
        suppressNextActionClick = false;
      }
      if (forClose) {
        suppressNextMotifClick = false;
        suppressNextRandTimbreClick = false;
        cancelStripHold();
      }
    }

    function bind() {
      const overlay = deps.getOverlay();
      const dom = deps.getDom();
      if (!overlay || !dom) return;

      overlay.addEventListener('pointerdown', (/** @type {PointerEvent} */ e) => {
        const motifBtn = closestEl(e.target, '#jamMotifNextBtn');
        if (motifBtn && !(e.pointerType === 'mouse' && e.button !== 0)) {
          cancelMotifHold();
          motifHoldPointerId = e.pointerId;
          suppressNextMotifClick = false;
          motifHoldTimer = window.setTimeout(() => {
            motifHoldTimer = undefined;
            suppressNextMotifClick = true;
            deps.toggleRandomMotifMode(true);
          }, CONST.MOTIF_HOLD_MS);
        }
        const randTimbreBtn = closestEl(e.target, '[data-jam-timbre="random"]');
        if (randTimbreBtn && !(e.pointerType === 'mouse' && e.button !== 0)) {
          cancelRandTimbreHold();
          randTimbreHoldPointerId = e.pointerId;
          suppressNextRandTimbreClick = false;
          randTimbreHoldTimer = window.setTimeout(() => {
            randTimbreHoldTimer = undefined;
            suppressNextRandTimbreClick = true;
            deps.setMelodyTimbre('random', { reroll: true, announce: true });
          }, CONST.MOTIF_HOLD_MS);
        }
        const ambLayerBtn = closestEl(e.target, '[data-jam-ambient]');
        if (ambLayerBtn && !(e.pointerType === 'mouse' && e.button !== 0)) {
          const kind = ambLayerBtn.getAttribute('data-jam-ambient');
          if (kind === 'purr' || kind === 'noise' || kind === 'fire') {
            cancelAmbVolHold();
            ambVolPointerId = e.pointerId;
            ambVolPendingKind = kind;
            ambVolBtnEl = ambLayerBtn;
            ambVolStartY = typeof e.clientY === 'number' ? e.clientY : 0;
            ambVolLastY = ambVolStartY;
            ambVolDragged = false;
            suppressNextAmbientClick = false;
            try { ambLayerBtn.setPointerCapture?.(e.pointerId); } catch {}
            ambVolHoldTimer = window.setTimeout(() => {
              if (ambVolPointerId !== e.pointerId || ambVolPendingKind !== kind) return;
              ambVolHoldTimer = undefined;
              ambVolActiveKind = kind;
              suppressNextAmbientClick = true;
              clearFlyoutIdleTimer();
              ambLayerBtn.classList?.add('holding');
              const flags = deps.getAmbientFlags();
              if (!flags[kind]) deps.toggleAmbientLayer(kind);
              ambVolStartY = ambVolLastY;
              ambVolStartVol = deps.getAmbientLayerVolume(kind);
              syncAmbientVolUI(kind, ambVolStartVol, true);
            }, CONST.AMBIENT_VOL_HOLD_MS);
          }
        }
        if (deps.getActivePanel() === null) {
          if (
            !deps.isZenMode() &&
            deps.getPopoverCellIdx() === -1 &&
            !deps.isHotkeysOpen() &&
            !(e.pointerType === 'mouse' && e.button !== 0) &&
            isBgTarget(e.target)
          ) {
            const now = performance.now();
            const px = typeof e.clientX === 'number' ? e.clientX : 0;
            const py = typeof e.clientY === 'number' ? e.clientY : 0;
            if (bgTwoFingerActive) {
              if (e.pointerType === 'touch') {
                bgTwoFingerCancelled = true;
                bgTwoFingerPointers.set(e.pointerId, { startX: px, startY: py });
              }
            } else if (e.pointerType === 'touch' && bgHoldPointerId !== -1 && e.pointerId !== bgHoldPointerId && (now - bgHoldDownMs) <= CONST.PAD_TWO_FINGER_WINDOW_MS) {
              const prevId = bgHoldPointerId;
              const prevX = bgHoldStartX;
              const prevY = bgHoldStartY;
              cancelBgHold();
              bgTwoFingerPointers.clear();
              bgTwoFingerPointers.set(prevId, { startX: prevX, startY: prevY });
              bgTwoFingerPointers.set(e.pointerId, { startX: px, startY: py });
              bgTwoFingerActive = true;
              bgTwoFingerCancelled = false;
              bgTwoFingerStartMs = now;
              ignoreNextBgClick = true;
            } else if (bgHoldPointerId === -1) {
              bgHoldPointerId = e.pointerId;
              bgHoldStartX = px;
              bgHoldStartY = py;
              bgHoldDownMs = now;
              bgHoldTimer = window.setTimeout(() => {
                bgHoldTimer = undefined;
                if (!deps.isOpen() || deps.isZenMode() || bgHoldPointerId !== e.pointerId) return;
                bgHoldPointerId = -1;
                ignoreNextBgClick = true;
                lastBgTapMs = 0;
                deps.toggleChime();
              }, CONST.BG_HOLD_MS);
            }
          }
          return;
        }
        if (isInsideActiveFlyoutOrTrigger(e.target)) {
          resetFlyoutIdleTimer();
          return;
        }
        if (isBgTarget(e.target)) ignoreNextBgClick = true;
        deps.openPanel(null);
      });

      overlay.addEventListener('contextmenu', (/** @type {Event} */ e) => {
        e.preventDefault();
        if (deps.isZenMode()) return;
        if (closestEl(e.target, '#jamXyCanvas')) {
          if (!deps.isJamMobile()) deps.togglePadFloat(true);
          return;
        }
        if (isBgTarget(e.target) && !deps.isJamMobile()) deps.toggleNotesHidden();
      });

      overlay.addEventListener('click', (/** @type {MouseEvent} */ e) => {
        if (deps.isZenMode()) return;
        if (!isBgTarget(e.target)) lastBgTapMs = 0;

        if (closestEl(e.target, '#jamExitBtn')) { deps.requestExit(); return; }
        if (closestEl(e.target, '#jamExitSummary')) { deps.close({ smooth: true }); return; }
        if (closestEl(e.target, '#jamZenBtn')) { deps.toggleZenMode(); return; }
        if (closestEl(e.target, '#jamSpatialBtn')) {
          if (suppressNextActionClick) { suppressNextActionClick = false; return; }
          deps.cycleSpatialMode();
          if (deps.getActivePanel() !== null) resetFlyoutIdleTimer();
          return;
        }
        if (closestEl(e.target, '#jamHotkeysBtn')) { deps.toggleHotkeys(); return; }
        if (closestEl(e.target, '#jamHotkeysCloseBtn')) { deps.closeHotkeys(); return; }
        if (deps.isHotkeysOpen() && closestEl(e.target, '.jam-hotkeys-modal') && !closestEl(e.target, '.jam-hotkeys-card')) {
          deps.closeHotkeys();
          return;
        }
        if (closestEl(e.target, '.jam-hotkeys-card')) return;

        const keyBtn = closestEl(e.target, '[data-jam-key]');
        if (keyBtn) { deps.setKey(keyBtn.getAttribute('data-jam-key') || 'Am'); return; }

        const timbreBtn = closestEl(e.target, '[data-jam-timbre]');
        if (timbreBtn) {
          const tid = timbreBtn.getAttribute('data-jam-timbre') || '';
          if (tid === 'random' && suppressNextRandTimbreClick) { suppressNextRandTimbreClick = false; return; }
          deps.selectMelodyTimbre(tid);
          return;
        }
        if (closestEl(e.target, '#jamMotifNextBtn')) {
          if (suppressNextMotifClick) { suppressNextMotifClick = false; return; }
          deps.nextMotif(true);
          return;
        }

        if (closestEl(e.target, '#jamDrumsBtn')) {
          if (suppressNextActionClick) { suppressNextActionClick = false; return; }
          deps.cycleDrumPresetWithOff();
          if (deps.getActivePanel() !== null) resetFlyoutIdleTimer();
          return;
        }
        if (closestEl(e.target, '#jamGrooveToggleBtn')) {
          if (suppressNextStopClick) { suppressNextStopClick = false; return; }
          const ctx = deps.getCtx();
          const wasActive = deps.hasActiveGroove();
          deps.toggleGroove();
          if (wasActive && ((Number(ctx.state?.sleepEndMs) || 0) > 0 || ctx.state?.sleepEndOfTrack)) {
            ctx.timers?.clearSleepTimer?.({ silent: false });
          }
          syncSleepBarUI();
          return;
        }
        if (closestEl(e.target, '#jamBassBtn')) {
          if (suppressNextActionClick) { suppressNextActionClick = false; return; }
          deps.toggleBass(false);
          if (deps.getActivePanel() !== null) resetFlyoutIdleTimer();
          return;
        }
        if (closestEl(e.target, '#jamAccompBtn')) {
          if (suppressNextActionClick) { suppressNextActionClick = false; return; }
          deps.cycleAccompPreset({ announce: false });
          if (deps.getActivePanel() !== null) resetFlyoutIdleTimer();
          return;
        }
        if (closestEl(e.target, '#jamAmbientBtn')) {
          if (suppressNextActionClick) { suppressNextActionClick = false; return; }
          deps.toggleAmbientAll();
          if (deps.getActivePanel() !== null) resetFlyoutIdleTimer();
          return;
        }

        const ambBtn = closestEl(e.target, '[data-jam-ambient]');
        if (ambBtn) {
          if (suppressNextAmbientClick) { suppressNextAmbientClick = false; return; }
          const kind = ambBtn.getAttribute('data-jam-ambient');
          if (kind === 'purr' || kind === 'noise' || kind === 'fire') deps.toggleAmbientLayer(kind);
          if (deps.getActivePanel() !== null) resetFlyoutIdleTimer();
          return;
        }

        const patBtn = closestEl(e.target, '[data-jam-pattern]');
        if (patBtn) { deps.setRhythmPattern(patBtn.getAttribute('data-jam-pattern') || 'straight'); if (deps.getActivePanel() !== null) resetFlyoutIdleTimer(); return; }

        const bassPatBtn = closestEl(e.target, '[data-jam-bass-pattern]');
        if (bassPatBtn) { deps.setBassPattern(bassPatBtn.getAttribute('data-jam-bass-pattern') || 'groove'); if (deps.getActivePanel() !== null) resetFlyoutIdleTimer(); return; }

        const accompPatBtn = closestEl(e.target, '[data-jam-accomp-pattern]');
        if (accompPatBtn) { deps.setAccompPattern(accompPatBtn.getAttribute('data-jam-accomp-pattern') || 'pad'); if (deps.getActivePanel() !== null) resetFlyoutIdleTimer(); return; }

        if (closestEl(e.target, '#jamRateBtn')) { deps.setBeatsPerCell(deps.getBeatsPerCell() === 4 ? 2 : 4); return; }

        const chip = closestEl(e.target, '.jam-chord-chip');
        if (chip && deps.getPopoverCellIdx() >= 0) {
          const cid = chip.getAttribute('data-chord');
          if (cid) {
            const chord = deps.getJamAudio()?.getChordById?.(deps.getKeyId(), cid);
            if (chord) deps.getEngine()?.playChordPreview?.(chord);
            deps.setGridCell(deps.getPopoverCellIdx(), cid);
          }
          deps.closeChordPopover();
          return;
        }

        const stripCell = closestEl(e.target, '.jam-strip-cell');
        if (stripCell) {
          if (suppressNextStripClick) { suppressNextStripClick = false; return; }
          const idx = Number(stripCell.getAttribute('data-cell'));
          if (deps.getPopoverCellIdx() === idx) deps.closeChordPopover();
          else if (Number.isInteger(idx)) deps.openChordPopover(idx);
          return;
        }

        if (deps.getPopoverCellIdx() !== -1 && !closestEl(e.target, '.jam-chord-popover')) {
          deps.closeChordPopover();
          return;
        }

        if (isBgTarget(e.target)) {
          if (ignoreNextBgClick) {
            ignoreNextBgClick = false;
            lastBgTapMs = 0;
            return;
          }
          if (deps.getActivePanel() !== null) {
            lastBgTapMs = 0;
            deps.openPanel(null);
            return;
          }
          const now = performance.now();
          const x = typeof e.clientX === 'number' ? e.clientX : 0;
          const y = typeof e.clientY === 'number' ? e.clientY : 0;
          if (
            lastBgTapMs > 0 &&
            (now - lastBgTapMs) <= CONST.BG_DOUBLE_TAP_MS &&
            Math.hypot(x - lastBgTapX, y - lastBgTapY) <= CONST.BG_DOUBLE_TAP_MAX_DIST_PX
          ) {
            lastBgTapMs = 0;
            deps.clearClockPeek(false);
            deps.clearBpmFlash();
            deps.toggleNotesHidden();
          } else {
            lastBgTapMs = now;
            lastBgTapX = x;
            lastBgTapY = y;
            deps.peekSessionAndClock(CONST.CLOCK_PEEK_MS);
          }
        }
      });

      /** @param {PointerEvent} e @param {boolean} persist */
      const updateMasterVolFromBarPointer = (e, persist) => {
        const masterVolPopEl = dom.masterVolPopEl;
        if (!masterVolPopEl) return;
        const rect = masterVolPopEl.getBoundingClientRect?.() || { top: 0, height: 112 };
        const h = rect.height > 0 ? rect.height : 112;
        const nextVol = clamp01(1 - ((typeof e.clientY === 'number' ? e.clientY : 0) - rect.top) / h);
        deps.setMasterVolume(nextVol, { syncPlayer: true, persist });
      };

      dom.grooveToggleBtnEl?.addEventListener('pointerdown', (/** @type {PointerEvent} */ e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        cancelStopSleepPull();
        stopSleepPointerId = e.pointerId;
        stopSleepStartY = typeof e.clientY === 'number' ? e.clientY : 0;
        stopSleepLastY = stopSleepStartY;
        stopSleepActive = false;
        stopSleepPreviewMins = 0;
        suppressNextStopClick = false;
        try { dom.grooveToggleBtnEl?.setPointerCapture?.(e.pointerId); } catch {}
        stopSleepHoldTimer = window.setTimeout(() => {
          if (stopSleepPointerId !== e.pointerId) return;
          stopSleepHoldTimer = undefined;
          stopSleepActive = true;
          suppressNextStopClick = true;
          dom.grooveToggleWrapEl?.classList?.add('pulling');
          dom.grooveToggleBtnEl?.classList?.add('holding');
          updateStopCordPreview(Math.max(0, stopSleepLastY - stopSleepStartY));
        }, CONST.STOP_SLEEP_HOLD_MS);
      });
      dom.grooveToggleBtnEl?.addEventListener('contextmenu', (/** @type {Event} */ e) => e.preventDefault());

      dom.masterVolPopEl?.addEventListener('pointerdown', (/** @type {PointerEvent} */ e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        clearFlyoutIdleTimer();
        masterVolBarPointerId = e.pointerId;
        masterVolBarIsTouch = e.pointerType !== 'mouse';
        dom.masterVolPopEl?.classList?.add('dragging');
        try { dom.masterVolPopEl?.setPointerCapture?.(e.pointerId); } catch {}
        updateMasterVolFromBarPointer(e, false);
      });
      dom.masterVolPopEl?.addEventListener('keydown', (/** @type {KeyboardEvent} */ e) => {
        if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
          e.preventDefault();
          deps.adjustMasterVolume(0.05);
        } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
          e.preventDefault();
          deps.adjustMasterVolume(-0.05);
        }
      });
      dom.spatialWrapEl?.addEventListener('wheel', (/** @type {WheelEvent} */ e) => {
        e.preventDefault();
        deps.adjustMasterVolume(e.deltaY < 0 ? 0.05 : -0.05);
        if (deps.getActivePanel() !== 'spatial') peekMasterVolPop(1100);
      }, { passive: false });

      // X/Y pad: gentle motif corrector (Y register shift, X sparseness); two-finger tap toggles Pad Float
      dom.xyCanvasEl?.addEventListener('pointerdown', (/** @type {PointerEvent} */ e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        e.preventDefault();
        const now = performance.now();
        const px = typeof e.clientX === 'number' ? e.clientX : 0;
        const py = typeof e.clientY === 'number' ? e.clientY : 0;
        if (deps.isZenMode()) {
          deps.handleZenPadPointerDown(e);
          return;
        }
        if (padTwoFingerActive) {
          if (e.pointerType === 'touch') {
            padTwoFingerCancelled = true;
            padTwoFingerPointers.set(e.pointerId, { startX: px, startY: py });
          }
          return;
        }
        if (e.pointerType === 'touch' && xyPointerId !== -1 && e.pointerId !== xyPointerId && (now - padDownMs) <= CONST.PAD_TWO_FINGER_WINDOW_MS) {
          const prevId = xyPointerId;
          try { if (dom.xyCanvasEl?.hasPointerCapture?.(prevId)) dom.xyCanvasEl.releasePointerCapture(prevId); } catch {}
          xyPointerId = -1;
          padTapTimes = [];
          if (padDownSnap) {
            deps.restorePadDownSnap(padDownSnap);
            padDownSnap = null;
          }
          padTwoFingerPointers.clear();
          padTwoFingerPointers.set(prevId, { startX: padPressStartX, startY: padPressStartY });
          padTwoFingerPointers.set(e.pointerId, { startX: px, startY: py });
          padTwoFingerActive = true;
          padTwoFingerCancelled = false;
          padTwoFingerStartMs = now;
          return;
        }
        if (deps.getActivePanel() !== null) deps.openPanel(null);
        deps.clearPadFloatAnimTimer();
        padDownMs = now;
        padDownSnap = deps.snapshotPadDown();
        const wasActive = padDownSnap.autoSoloActive;
        padPressStartX = px;
        padPressStartY = py;
        recordPadTap(px, py, now);
        deps.ensurePadDrumsAutoStarted();
        xyPointerId = e.pointerId;
        try { dom.xyCanvasEl?.setPointerCapture?.(e.pointerId); } catch {}
        updateXyFromPointer(e, !wasActive, 0);
      });

      // BPM button: tap tempo, drag ↕ fine-tune BPM, hold stop/resume
      dom.centerBtnEl?.addEventListener('pointerdown', (/** @type {PointerEvent} */ e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        e.preventDefault();
        cancelCenterHold();
        centerTempoSnap = deps.snapshotTempoState();
        deps.tapCenter(performance.now());
        centerPointerId = e.pointerId;
        centerStartX = e.clientX;
        centerStartY = e.clientY;
        centerDragging = false;
        if (deps.hasActiveGroove() || deps.isGroovePaused()) {
          centerHoldTimer = window.setTimeout(() => {
            centerHoldTimer = undefined;
            deps.restoreTempoState(centerTempoSnap);
            centerTempoSnap = null;
            deps.clearBpmFlash();
            deps.toggleGroove();
          }, CONST.CENTER_HOLD_MS);
        }
      });

      // Desktop hover flyouts & touch long-tap toggle (drums, bass, accomp style, ambient & spatial volume)
      /** @type {Array<[HTMLElement | null, HTMLElement | null, 'drums' | 'bass' | 'accomp' | 'ambient' | 'spatial']>} */
      const flyoutPairs = [
        [dom.drumsWrapEl, dom.drumsBtnEl, 'drums'],
        [dom.bassWrapEl, dom.bassBtnEl, 'bass'],
        [dom.accompWrapEl, dom.accompBtnEl, 'accomp'],
        [dom.ambientWrapEl, dom.ambientBtnEl, 'ambient'],
        [dom.spatialWrapEl, dom.spatialBtnEl, 'spatial']
      ];
      for (const [wrap, btn, kind] of flyoutPairs) {
        wrap?.addEventListener('pointerenter', (/** @type {PointerEvent} */ e) => {
          if (e.pointerType !== 'mouse') return;
          flyoutMouseHovered = kind;
          clearFlyoutIdleTimer();
          if (hoverCloseTimer !== undefined) { clearTimeout(hoverCloseTimer); hoverCloseTimer = undefined; }
          if (hoverOpenTimer !== undefined) clearTimeout(hoverOpenTimer);
          hoverOpenTimer = window.setTimeout(() => {
            hoverOpenTimer = undefined;
            if (deps.getActivePanel() !== kind) deps.openPanel(kind);
          }, CONST.FLYOUT_HOVER_OPEN_MS);
        });
        wrap?.addEventListener('pointerleave', (/** @type {PointerEvent} */ e) => {
          if (e.pointerType !== 'mouse') return;
          if (kind === 'ambient' && ambVolActiveKind !== null) return;
          if (kind === 'spatial' && (masterVolBarPointerId !== -1 || masterVolHoldDragActive)) return;
          if (flyoutMouseHovered === kind) flyoutMouseHovered = null;
          if (hoverOpenTimer !== undefined) { clearTimeout(hoverOpenTimer); hoverOpenTimer = undefined; }
          if (hoverCloseTimer !== undefined) clearTimeout(hoverCloseTimer);
          hoverCloseTimer = window.setTimeout(() => {
            hoverCloseTimer = undefined;
            if (deps.getActivePanel() === kind) deps.openPanel(null);
          }, CONST.FLYOUT_HOVER_CLOSE_MS);
        });
        btn?.addEventListener('pointerdown', (/** @type {PointerEvent} */ e) => {
          if (e.pointerType === 'mouse' && e.button !== 0) return;
          cancelFlyoutTimers();
          flyoutPointerId = e.pointerId;
          flyoutBtnEl = btn;
          flyoutHoldFired = false;
          suppressNextActionClick = false;
          if (kind === 'spatial') {
            masterVolHoldStartY = typeof e.clientY === 'number' ? e.clientY : 0;
            masterVolHoldStartVal = deps.getMasterVolume();
            masterVolHoldDragActive = false;
            masterVolHoldDragged = false;
          }
          try { btn.setPointerCapture?.(e.pointerId); } catch {}
          flyoutHoldTimer = window.setTimeout(() => {
            if (flyoutPointerId !== e.pointerId) return;
            flyoutHoldTimer = undefined;
            flyoutHoldFired = true;
            suppressNextActionClick = true;
            btn.classList?.add('holding');
            if (kind === 'spatial') {
              masterVolHoldDragActive = true;
              masterVolHoldStartVal = deps.getMasterVolume();
            }
            deps.openPanel(kind);
          }, CONST.FLYOUT_HOLD_MS);
        });
        btn?.addEventListener('contextmenu', (/** @type {Event} */ e) => e.preventDefault());
      }

      dom.timelineStripEl?.addEventListener('pointerdown', (/** @type {PointerEvent} */ e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        const cell = closestEl(e.target, '.jam-strip-cell');
        if (!cell) return;
        const idx = Number(cell.getAttribute('data-cell'));
        if (!Number.isInteger(idx) || idx < 0 || idx >= CONST.LOOP_BARS) return;
        cancelStripHold();
        stripHoldPointerId = e.pointerId;
        stripHoldStartX = e.clientX;
        stripHoldStartY = e.clientY;
        stripHoldTimer = window.setTimeout(() => {
          stripHoldTimer = undefined;
          stripHoldPointerId = -1;
          suppressNextStripClick = true;
          window.setTimeout(() => { suppressNextStripClick = false; }, 500);
          deps.openChordPopover(idx);
        }, CONST.STRIP_HOLD_MS);
      });

      window.addEventListener('pointermove', (/** @type {PointerEvent} */ e) => {
        if (ambVolPointerId !== -1 && e.pointerId === ambVolPointerId) {
          ambVolLastY = typeof e.clientY === 'number' ? e.clientY : ambVolLastY;
          if (ambVolActiveKind) {
            const nextVol = Math.round(Math.max(0.05, Math.min(1, ambVolStartVol + (ambVolStartY - ambVolLastY) / CONST.AMBIENT_VOL_DRAG_PX)) * 100) / 100;
            if (!ambVolDragged || Math.abs(nextVol - deps.getAmbientLayerVolume(ambVolActiveKind)) >= 0.005) {
              ambVolDragged = true;
              setAmbientLayerVolume(ambVolActiveKind, nextVol, false);
            }
          }
          return;
        }
        if (stopSleepPointerId !== -1 && e.pointerId === stopSleepPointerId) {
          stopSleepLastY = typeof e.clientY === 'number' ? e.clientY : stopSleepLastY;
          const dy = Math.max(0, stopSleepLastY - stopSleepStartY);
          if (!stopSleepActive && dy >= 14) {
            if (stopSleepHoldTimer !== undefined) {
              clearTimeout(stopSleepHoldTimer);
              stopSleepHoldTimer = undefined;
            }
            stopSleepActive = true;
            suppressNextStopClick = true;
            dom.grooveToggleWrapEl?.classList?.add('pulling');
            dom.grooveToggleBtnEl?.classList?.add('holding');
          }
          if (stopSleepActive) updateStopCordPreview(dy);
          return;
        }
        if (masterVolBarPointerId !== -1 && e.pointerId === masterVolBarPointerId) {
          updateMasterVolFromBarPointer(e, false);
          return;
        }
        if (masterVolHoldDragActive && flyoutPointerId !== -1 && e.pointerId === flyoutPointerId) {
          const dy = masterVolHoldStartY - (typeof e.clientY === 'number' ? e.clientY : masterVolHoldStartY);
          if (Math.abs(dy) >= 6 || masterVolHoldDragged) {
            masterVolHoldDragged = true;
            deps.setMasterVolume(clamp01(masterVolHoldStartVal + dy / CONST.MASTER_VOL_DRAG_PX), { syncPlayer: true, persist: false });
          }
          return;
        }
        if (deps.handleZenPointerMove(e)) return;
        if (bgTwoFingerActive && bgTwoFingerPointers.has(e.pointerId)) {
          const p = bgTwoFingerPointers.get(e.pointerId);
          if (p && Math.hypot((e.clientX || 0) - p.startX, (e.clientY || 0) - p.startY) > CONST.PAD_TWO_FINGER_MAX_MOVE_PX) {
            bgTwoFingerCancelled = true;
          }
          return;
        }
        if (bgHoldPointerId !== -1 && e.pointerId === bgHoldPointerId) {
          if (Math.hypot((e.clientX || 0) - bgHoldStartX, (e.clientY || 0) - bgHoldStartY) > CONST.BG_HOLD_MAX_MOVE_PX) {
            cancelBgHold();
          }
          return;
        }
        if (padTwoFingerActive && padTwoFingerPointers.has(e.pointerId)) {
          const p = padTwoFingerPointers.get(e.pointerId);
          if (p && Math.hypot((e.clientX || 0) - p.startX, (e.clientY || 0) - p.startY) > CONST.PAD_TWO_FINGER_MAX_MOVE_PX) {
            padTwoFingerCancelled = true;
          }
          return;
        }
        if (xyPointerId !== -1 && e.pointerId === xyPointerId) {
          if (padTapTimes.length > 0 && Math.hypot((e.clientX || 0) - padPressStartX, (e.clientY || 0) - padPressStartY) > CONST.PAD_TAP_DRAG_PX) {
            padTapTimes = [];
          }
          updateXyFromPointer(e, false, CONST.PAD_RENDER_DEBOUNCE_MS);
          return;
        }
        if (centerPointerId !== -1 && e.pointerId === centerPointerId) {
          const dx = e.clientX - centerStartX;
          const dy = e.clientY - centerStartY;
          if (!centerDragging) {
            if (Math.hypot(dx, dy) > CONST.BPM_DRAG_THRESHOLD_PX && centerHoldTimer !== undefined) {
              clearTimeout(centerHoldTimer);
              centerHoldTimer = undefined;
            }
            if (Math.abs(dy) >= CONST.BPM_DRAG_THRESHOLD_PX && Math.abs(dy) >= Math.abs(dx)) {
              centerDragging = true;
              deps.restoreTempoState(centerTempoSnap);
              centerTempoSnap = null;
              centerDragOriginY = e.clientY;
              centerDragBaseBpm = deps.getBpm();
              deps.markBpmRevealed();
              dom.centerBtnEl?.classList?.add('dragging-bpm');
              deps.showBpmFlash(0);
              deps.syncTopControlsUI();
              deps.renderGridAndStrip();
            }
          }
          if (centerDragging) {
            const delta = Math.round((centerDragOriginY - e.clientY) / CONST.BPM_DRAG_PX_PER_STEP);
            const nextBpm = Math.max(CONST.BPM_MIN, Math.min(CONST.BPM_MAX, centerDragBaseBpm + delta));
            if (nextBpm !== deps.getBpm()) deps.setBpm(nextBpm);
          }
          return;
        }
        if (stripHoldPointerId !== -1 && e.pointerId === stripHoldPointerId) {
          if (Math.hypot(e.clientX - stripHoldStartX, e.clientY - stripHoldStartY) > 10) {
            cancelStripHold();
          }
        }
      });

      /** @param {PointerEvent | null} e */
      const endFlyoutHold = (e) => {
        if (flyoutPointerId === -1 || (e && e.pointerId !== flyoutPointerId)) return;
        const fired = flyoutHoldFired;
        cancelFlyoutTimers();
        if (fired) window.setTimeout(() => { suppressNextActionClick = false; }, 0);
      };

      /** @param {PointerEvent} e @param {boolean} cancelled */
      const finishBgTwoFingerPointer = (e, cancelled) => {
        if (!bgTwoFingerActive || !bgTwoFingerPointers.has(e.pointerId)) return false;
        if (cancelled) bgTwoFingerCancelled = true;
        bgTwoFingerPointers.delete(e.pointerId);
        if (bgTwoFingerPointers.size === 0) {
          const ok = !bgTwoFingerCancelled && (performance.now() - bgTwoFingerStartMs) <= CONST.PAD_TWO_FINGER_MAX_DURATION_MS;
          bgTwoFingerActive = false;
          bgTwoFingerCancelled = false;
          if (ok && !deps.isZenMode()) {
            lastBgTapMs = 0;
            deps.clearClockPeek(false);
            deps.clearBpmFlash();
            deps.toggleNotesHidden();
          }
        }
        return true;
      };

      /** @param {PointerEvent} e @param {boolean} cancelled */
      const finishPadTwoFingerPointer = (e, cancelled) => {
        if (!padTwoFingerActive || !padTwoFingerPointers.has(e.pointerId)) return false;
        if (cancelled) padTwoFingerCancelled = true;
        padTwoFingerPointers.delete(e.pointerId);
        if (padTwoFingerPointers.size === 0) {
          const ok = !padTwoFingerCancelled && (performance.now() - padTwoFingerStartMs) <= CONST.PAD_TWO_FINGER_MAX_DURATION_MS;
          padTwoFingerActive = false;
          padTwoFingerCancelled = false;
          if (ok) deps.togglePadFloat(true);
        }
        return true;
      };

      /** @param {boolean} cancelled */
      const finishAmbVolHold = (cancelled) => {
        const activeKind = ambVolActiveKind;
        const didDrag = ambVolDragged;
        const finalVol = activeKind ? deps.getAmbientLayerVolume(activeKind) : 0;
        cancelAmbVolHold();
        if (activeKind && !cancelled && didDrag) {
          setAmbientLayerVolume(activeKind, finalVol, true);
        }
        if (activeKind) {
          suppressNextAmbientClick = true;
          window.setTimeout(() => { suppressNextAmbientClick = false; }, 0);
          if (deps.getActivePanel() === 'ambient' && flyoutMouseHovered !== 'ambient') resetFlyoutIdleTimer();
        }
      };

      /** @param {boolean} cancelled */
      const finishStopSleepPull = (cancelled) => {
        const wasActive = stopSleepActive;
        const chosenMins = stopSleepPreviewMins;
        cancelStopSleepPull();
        if (wasActive) {
          suppressNextStopClick = true;
          window.setTimeout(() => { suppressNextStopClick = false; }, 0);
          if (!cancelled) {
            const ctx = deps.getCtx();
            if (chosenMins > 0) {
              ctx.timers?.setSleepTimer?.(String(chosenMins));
            } else if ((Number(ctx.state?.sleepEndMs) || 0) > 0 || ctx.state?.sleepEndOfTrack) {
              ctx.timers?.clearSleepTimer?.({ silent: false });
            }
          }
          syncSleepBarUI();
        }
      };

      const onWindowPointerUp = (/** @type {PointerEvent} */ e) => {
        if (stopSleepPointerId !== -1 && e.pointerId === stopSleepPointerId) {
          finishStopSleepPull(false);
          return;
        }
        if (masterVolBarPointerId !== -1 && e.pointerId === masterVolBarPointerId) {
          try { if (dom.masterVolPopEl?.hasPointerCapture?.(e.pointerId)) dom.masterVolPopEl.releasePointerCapture(e.pointerId); } catch {}
          const wasTouch = masterVolBarIsTouch;
          masterVolBarPointerId = -1;
          masterVolBarIsTouch = false;
          dom.masterVolPopEl?.classList?.remove('dragging');
          deps.setMasterVolume(deps.getMasterVolume(), { syncPlayer: true, persist: true });
          if (wasTouch) deps.openPanel(null);
          else if (deps.getActivePanel() === 'spatial' && flyoutMouseHovered !== 'spatial') resetFlyoutIdleTimer();
          return;
        }
        if (ambVolPointerId !== -1 && e.pointerId === ambVolPointerId) {
          finishAmbVolHold(false);
          return;
        }
        if (deps.handleZenPointerUp(e)) return;
        if (finishBgTwoFingerPointer(e, false)) return;
        if (bgHoldPointerId !== -1 && e.pointerId === bgHoldPointerId) {
          cancelBgHold();
        }
        if (finishPadTwoFingerPointer(e, false)) return;
        if (xyPointerId !== -1 && e.pointerId === xyPointerId) {
          try { if (dom.xyCanvasEl?.hasPointerCapture?.(e.pointerId)) dom.xyCanvasEl.releasePointerCapture(e.pointerId); } catch {}
          xyPointerId = -1;
          padDownSnap = null;
          // Flush any debounced render immediately on release so the final motif shaping plays cleanly
          deps.flushPendingRender();
          deps.afterPadRelease();
        }
        if (motifHoldPointerId !== -1 && e.pointerId === motifHoldPointerId) {
          cancelMotifHold();
        }
        if (randTimbreHoldPointerId !== -1 && e.pointerId === randTimbreHoldPointerId) {
          cancelRandTimbreHold();
        }
        if (centerPointerId !== -1 && e.pointerId === centerPointerId) {
          if (centerDragging) {
            deps.clearTapTimes();
            deps.showBpmFlash(1000);
            deps.syncSequencerConfig({ debounceMs: 0 });
          }
          cancelCenterHold();
        }
        if (stripHoldPointerId !== -1 && e.pointerId === stripHoldPointerId) {
          cancelStripHold();
        }
        if (masterVolHoldDragActive && flyoutPointerId !== -1 && e.pointerId === flyoutPointerId) {
          const didDrag = masterVolHoldDragged;
          masterVolHoldDragActive = false;
          masterVolHoldDragged = false;
          if (didDrag) {
            deps.setMasterVolume(deps.getMasterVolume(), { syncPlayer: true, persist: true });
            deps.openPanel(null);
          }
        }
        endFlyoutHold(e);
      };

      const onWindowPointerCancel = (/** @type {PointerEvent} */ e) => {
        if (stopSleepPointerId !== -1 && e.pointerId === stopSleepPointerId) {
          finishStopSleepPull(true);
          return;
        }
        if (masterVolBarPointerId !== -1 && e.pointerId === masterVolBarPointerId) {
          try { if (dom.masterVolPopEl?.hasPointerCapture?.(e.pointerId)) dom.masterVolPopEl.releasePointerCapture(e.pointerId); } catch {}
          masterVolBarPointerId = -1;
          masterVolBarIsTouch = false;
          dom.masterVolPopEl?.classList?.remove('dragging');
          return;
        }
        if (ambVolPointerId !== -1 && e.pointerId === ambVolPointerId) {
          finishAmbVolHold(true);
          return;
        }
        if (deps.handleZenPointerCancel(e)) return;
        if (finishBgTwoFingerPointer(e, true)) return;
        if (bgHoldPointerId !== -1 && e.pointerId === bgHoldPointerId) {
          cancelBgHold();
        }
        if (finishPadTwoFingerPointer(e, true)) return;
        if (xyPointerId !== -1 && e.pointerId === xyPointerId) {
          try { if (dom.xyCanvasEl?.hasPointerCapture?.(e.pointerId)) dom.xyCanvasEl.releasePointerCapture(e.pointerId); } catch {}
          xyPointerId = -1;
          padDownSnap = null;
          padTapTimes = [];
        }
        if (motifHoldPointerId !== -1 && e.pointerId === motifHoldPointerId) cancelMotifHold();
        if (randTimbreHoldPointerId !== -1 && e.pointerId === randTimbreHoldPointerId) cancelRandTimbreHold();
        if (centerPointerId !== -1 && e.pointerId === centerPointerId) cancelCenterHold();
        if (stripHoldPointerId !== -1 && e.pointerId === stripHoldPointerId) cancelStripHold();
        if (flyoutPointerId !== -1 && e.pointerId === flyoutPointerId) {
          masterVolHoldDragActive = false;
          masterVolHoldDragged = false;
          endFlyoutHold(null);
        }
      };

      window.addEventListener('pointerup', onWindowPointerUp);
      window.addEventListener('pointercancel', onWindowPointerCancel);
      window.addEventListener('blur', () => {
        cancelAll({ forBlur: true });
        deps.cancelSpaceHold();
        deps.clearBpmFlash();
      });
    }

    return {
      bind,
      cancelAll,
      syncVolStripUI,
      syncSleepBarUI,
      syncAmbientVolUI,
      getAmbVolActiveKind: () => ambVolActiveKind,
      isMasterVolPeeking: () => masterVolPeekTimer !== undefined,
      isCenterDragging: () => centerDragging,
      isXyPointerDown: () => xyPointerId !== -1,
      resetFlyoutIdleTimer,
      clearFlyoutIdleTimer,
      cancelFlyoutTimers,
      cancelStripHold,
      cancelAmbVolHold,
      cancelCenterHold,
      cancelMotifHold,
      cancelRandTimbreHold,
      cancelMasterVolState,
      cancelStopSleepPull,
      cancelBgHold,
      clearPadTapTimes: () => { padTapTimes = []; }
    };
  }

  ns.jamEvents = { createEventsController };
})();
