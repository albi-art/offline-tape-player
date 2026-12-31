// @ts-check
(() => {
  'use strict';

  const ns = /** @type {any} */ (window).TapeBeta = /** @type {any} */ (window).TapeBeta || {};
  const { closestEl, createTimerBag } = ns.utils;
  const { createTwoFingerTap, createHoldTracker } = ns.ui;
  const { CONST, clamp01 } = ns.jamView;

  /** @param {any} deps */
  function createEventsController(deps) {
    const timers = createTimerBag();

    // Shared long-press trackers
    const motifHold = createHoldTracker({
      delayMs: CONST.MOTIF_HOLD_MS,
      onHold: () => deps.toggleRandomMotifMode(true)
    });
    const randTimbreHold = createHoldTracker({
      delayMs: CONST.MOTIF_HOLD_MS,
      onHold: () => deps.setMelodyTimbre('random', { reroll: true, announce: true })
    });
    const bgHold = createHoldTracker({
      delayMs: CONST.BG_HOLD_MS,
      moveTolPx: CONST.BG_HOLD_MAX_MOVE_PX,
      onHold: () => {
        if (!deps.s.open || deps.isZenMode()) return;
        ignoreNextBgClick = true;
        lastBgTapMs = 0;
        deps.toggleChime();
      }
    });
    const stripHold = createHoldTracker({
      delayMs: CONST.STRIP_HOLD_MS,
      moveTolPx: 10,
      onHold: () => {
        const idx = pendingStripCellIdx;
        pendingStripCellIdx = -1;
        timers.set('stripSuppressClear', () => stripHold.consumeSuppressed(), 500);
        deps.openChordPopover(idx);
      }
    });
    let pendingStripCellIdx = -1;

    // Two-finger tap recognizers
    const bgTwoFinger = createTwoFingerTap({
      maxDurationMs: CONST.PAD_TWO_FINGER_MAX_DURATION_MS,
      maxMovePx: CONST.PAD_TWO_FINGER_MAX_MOVE_PX,
      onTrigger: () => {
        if (deps.isZenMode()) return;
        lastBgTapMs = 0;
        deps.clearClockPeek(false);
        deps.clearBpmFlash();
        deps.toggleNotesHidden();
      }
    });
    const padTwoFinger = createTwoFingerTap({
      maxDurationMs: CONST.PAD_TWO_FINGER_MAX_DURATION_MS,
      maxMovePx: CONST.PAD_TWO_FINGER_MAX_MOVE_PX,
      onTrigger: () => deps.togglePadFloat(true)
    });

    // Center BPM tap / drag / hold state
    /** @type {any} */
    let centerTempoSnap = null;
    let centerPointerId = -1;
    let centerStartX = 0;
    let centerStartY = 0;
    let centerDragOriginY = 0;
    let centerDragBaseBpm = 60;
    let centerDragging = false;

    // Background double-tap Clean Mode state
    let lastBgTapMs = 0;
    let lastBgTapX = 0;
    let lastBgTapY = 0;
    let bgHoldDownMs = 0;
    let ignoreNextBgClick = false;

    // Flyout hover / long-tap state
    let flyoutPointerId = -1;
    /** @type {HTMLElement | null} */
    let flyoutBtnEl = null;
    let flyoutHoldFired = false;
    /** @type {null | 'drums' | 'bass' | 'accomp' | 'ambient' | 'spatial'} */
    let flyoutMouseHovered = null;
    let suppressNextActionClick = false;

    // Ambient layer volume hold-drag state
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
    let masterVolBarPointerId = -1;
    let masterVolBarIsTouch = false;
    let masterVolHoldDragActive = false;
    let masterVolHoldStartY = 0;
    let masterVolHoldStartVal = 0.85;
    let masterVolHoldDragged = false;

    // Stop button pull-cord sleep timer state
    let stopSleepPointerId = -1;
    let stopSleepStartY = 0;
    let stopSleepLastY = 0;
    let stopSleepActive = false;
    let stopSleepPreviewMins = 0;
    let suppressNextStopClick = false;

    // X/Y pad pointer & tap-tempo state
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

    /** @param {HTMLElement | null} el @param {number} pid */
    const releaseCap = (el, pid) => {
      try { if (el && pid !== -1 && el.hasPointerCapture?.(pid)) el.releasePointerCapture(pid); } catch {}
    };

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
      timers.clear('ambVolHold');
      releaseCap(ambVolBtnEl, ambVolPointerId);
      ambVolBtnEl?.classList?.remove('holding');
      if (ambVolActiveKind) syncAmbientVolUI(ambVolActiveKind, deps.getAmbientLayerVolume(ambVolActiveKind), false);
      ambVolPointerId = -1;
      ambVolPendingKind = null;
      ambVolActiveKind = null;
      ambVolBtnEl = null;
      ambVolDragged = false;
    }

    /** @param {boolean} isOpen */
    function setMasterVolPopOpen(isOpen) {
      const pop = deps.getDom()?.masterVolPopEl;
      if (!pop) return;
      pop.classList.toggle('open', Boolean(isOpen));
      pop.setAttribute('aria-hidden', String(!isOpen));
    }

    /** @param {number} [ms] */
    function peekMasterVolPop(ms = 1100) {
      if (!deps.getDom()?.masterVolPopEl) return;
      setMasterVolPopOpen(true);
      timers.set('masterVolPeek', () => {
        if (deps.s.activePanel !== 'spatial' && masterVolBarPointerId === -1 && !masterVolHoldDragActive) {
          setMasterVolPopOpen(false);
        }
      }, ms);
    }

    function cancelMasterVolState() {
      timers.clear('masterVolPeek');
      const pop = deps.getDom()?.masterVolPopEl;
      releaseCap(pop, masterVolBarPointerId);
      pop?.classList?.remove('dragging');
      masterVolBarPointerId = -1;
      masterVolBarIsTouch = false;
      masterVolHoldDragActive = false;
      masterVolHoldDragged = false;
      setMasterVolPopOpen(deps.s.activePanel === 'spatial');
    }

    function syncVolStripUI() {
      const dom = deps.getDom();
      const pct = Math.round(deps.s.masterVolume * 100);
      if (dom?.volFillEl?.style) dom.volFillEl.style.height = `${pct}%`;
      if (dom?.masterVolPopEl) {
        dom.masterVolPopEl.setAttribute('aria-valuenow', String(pct));
        dom.masterVolPopEl.classList?.toggle('spatial-on', deps.s.spatialMode === 1);
        dom.masterVolPopEl.classList?.toggle('spatial-hrtf', deps.s.spatialMode === 2);
      }
    }

    /** @param {number} frac */
    function setStopRingProgress(frac) {
      const el = deps.getDom()?.stopRingFillEl;
      if (!el?.style) return;
      const p = Math.max(0, Math.min(1, Number.isFinite(frac) ? frac : 0));
      el.style.strokeDashoffset = (CONST.STOP_RING_CIRCUMFERENCE * (1 - p)).toFixed(2);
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
      stopSleepPreviewMins = stopSleepMinsForPull(dy);
      if (dom?.stopCordValEl) dom.stopCordValEl.textContent = stopSleepPreviewMins > 0 ? `${stopSleepPreviewMins}m` : 'Off';
      setStopRingProgress(stopSleepPreviewMins / CONST.STOP_SLEEP_MAX_MINS);
    }

    function cancelStopSleepPull() {
      timers.clear('stopSleepHold');
      const dom = deps.getDom();
      releaseCap(dom?.grooveToggleBtnEl, stopSleepPointerId);
      dom?.grooveToggleBtnEl?.classList?.remove('holding');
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
      const showStopToggle = deps.hasActiveGroove() || deps.s.groovePaused || active;
      dom?.grooveToggleWrapEl?.classList?.toggle('visible', showStopToggle);
      dom?.grooveToggleWrapEl?.classList?.toggle('sleep-active', active);
      dom?.grooveToggleBtnEl?.classList?.toggle('visible', showStopToggle);
      if (!active) {
        setStopRingProgress(0);
        if (dom?.stopTimerReadoutEl) dom.stopTimerReadoutEl.textContent = '';
        return;
      }
      if (endOfTrack) {
        const dur = Number(ctx.player?.getTrackDuration?.(st?.curIdx)) || 0;
        const ct = Number(ctx.el?.audio?.currentTime) || 0;
        setStopRingProgress(dur > 0 ? Math.max(0, Math.min(1, (dur - ct) / dur)) : 1);
        if (dom?.stopTimerReadoutEl) dom.stopTimerReadoutEl.textContent = 'End';
        return;
      }
      const remMs = Math.max(0, endMs - Date.now());
      setStopRingProgress(Math.max(0, Math.min(1, remMs / CONST.STOP_SLEEP_MAX_MS)));
      if (dom?.stopTimerReadoutEl) dom.stopTimerReadoutEl.textContent = `${Math.max(1, Math.ceil(remMs / 60000))}m`;
    }

    function cancelCenterHold() {
      timers.clear('centerHold');
      centerPointerId = -1;
      centerDragging = false;
      deps.getDom()?.centerBtnEl?.classList?.remove('dragging-bpm');
    }

    const clearFlyoutIdleTimer = () => timers.clear('flyoutIdle');
    function resetFlyoutIdleTimer() {
      clearFlyoutIdleTimer();
      const activePanel = deps.s.activePanel;
      if (activePanel === null || flyoutMouseHovered === activePanel) return;
      timers.set('flyoutIdle', () => {
        if (deps.s.activePanel !== null && flyoutMouseHovered !== deps.s.activePanel) deps.openPanel(null);
      }, CONST.FLYOUT_IDLE_MS);
    }

    function cancelFlyoutTimers() {
      timers.clear('hoverOpen');
      timers.clear('hoverClose');
      timers.clear('flyoutHold');
      releaseCap(flyoutBtnEl, flyoutPointerId);
      flyoutBtnEl?.classList?.remove('holding');
      flyoutPointerId = -1;
      flyoutBtnEl = null;
      flyoutHoldFired = false;
    }

    /** @param {any} target */
    function isInsideActiveFlyoutOrTrigger(target) {
      const p = deps.s.activePanel;
      if (p === null) return false;
      if (p === 'spatial') return Boolean(closestEl(target, '#jamMasterVolPop') || closestEl(target, '#jamSpatialBtn'));
      const wrapSel = p === 'drums' ? '#jamDrumsWrap' : p === 'bass' ? '#jamBassWrap' : p === 'ambient' ? '#jamAmbientWrap' : '#jamAccompWrap';
      const btnSel = p === 'drums' ? '#jamDrumsBtn' : p === 'bass' ? '#jamBassBtn' : p === 'ambient' ? '#jamAmbientBtn' : '#jamAccompBtn';
      return Boolean(closestEl(target, `${wrapSel} .jam-flyout`) || closestEl(target, btnSel));
    }

    /** @param {any} target */
    const isBgTarget = (target) => !closestEl(target, '.jam-xy-wrap, .jam-top-bar, .jam-side-col, .jam-panel, .jam-flyout, .jam-chord-popover, .jam-timeline-strip, .jam-hotkeys-modal, #jamExitSummary, #jamBottomBar, #jamExitBtn, #jamHotkeysBtn, button, input');

    /**
     * Detect rhythmic taps on the same spot of the X/Y pad to set BPM.
     * @param {number} x @param {number} y @param {number} [nowMs]
     */
    function recordPadTap(x, y, nowMs = performance.now()) {
      const sameSpot = padTapTimes.length > 0
        && (nowMs - padTapTimes[padTapTimes.length - 1]) <= CONST.PAD_TAP_RESET_MS
        && Math.hypot(x - padTapAnchorX, y - padTapAnchorY) <= CONST.PAD_TAP_MAX_DIST_PX;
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
          minBpm: CONST.BPM_MIN, maxBpm: CONST.BPM_MAX, resetMs: CONST.PAD_TAP_RESET_MS
        });
        if (typeof nextBpm === 'number') deps.applyPadTapBpm(nextBpm);
      }
    }

    /** @param {PointerEvent} e @param {boolean} preview @param {number} debounceMs */
    function updateXyFromPointer(e, preview, debounceMs = 0) {
      const canvas = deps.getDom()?.xyCanvasEl;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect?.() || { left: 0, top: 0, width: canvas.width || 320, height: canvas.height || 320 };
      const nx = clamp01((e.clientX - rect.left) / (rect.width > 0 ? rect.width : 320));
      const ny = clamp01(1 - (e.clientY - rect.top) / (rect.height > 0 ? rect.height : 320));
      deps.setXy(nx, ny, { activate: true, preview, debounceMs });
    }

    /** @param {{ forClose?: boolean, forBlur?: boolean }} [opts] */
    function cancelAll({ forClose = false, forBlur = false } = {}) {
      if (!forBlur) cancelCenterHold();
      cancelMasterVolState();
      cancelStopSleepPull();
      deps.cancelZenExitHold();
      bgHold.cancel();
      bgTwoFinger.reset();
      suppressNextStopClick = false;
      motifHold.cancel();
      randTimbreHold.cancel();
      cancelAmbVolHold();
      suppressNextAmbientClick = false;
      cancelFlyoutTimers();
      clearFlyoutIdleTimer();
      if (forClose || forBlur) {
        xyPointerId = -1;
        padDownSnap = null;
        padTwoFinger.reset();
        padTapTimes = [];
        lastBgTapMs = 0;
        flyoutMouseHovered = null;
        ignoreNextBgClick = false;
        suppressNextActionClick = false;
      }
      if (forClose) {
        motifHold.resetAll();
        randTimbreHold.resetAll();
        stripHold.resetAll();
        pendingStripCellIdx = -1;
      }
    }

    function bind() {
      const overlay = deps.getOverlay();
      const dom = deps.getDom();
      if (!overlay || !dom) return;

      overlay.addEventListener('pointerdown', (/** @type {PointerEvent} */ e) => {
        if (closestEl(e.target, '#jamMotifNextBtn') && !(e.pointerType === 'mouse' && e.button !== 0)) {
          motifHold.start(e);
        }
        if (closestEl(e.target, '[data-jam-timbre="random"]') && !(e.pointerType === 'mouse' && e.button !== 0)) {
          randTimbreHold.start(e);
        }
        const ambLayerBtn = closestEl(e.target, '[data-jam-ambient]');
        if (ambLayerBtn && !(e.pointerType === 'mouse' && e.button !== 0)) {
          const kind = ambLayerBtn.getAttribute('data-jam-ambient');
          if (kind === 'purr' || kind === 'noise' || kind === 'fire') {
            cancelAmbVolHold();
            ambVolPointerId = e.pointerId;
            ambVolPendingKind = kind;
            ambVolBtnEl = ambLayerBtn;
            ambVolStartY = ambVolLastY = typeof e.clientY === 'number' ? e.clientY : 0;
            ambVolDragged = false;
            suppressNextAmbientClick = false;
            try { ambLayerBtn.setPointerCapture?.(e.pointerId); } catch {}
            timers.set('ambVolHold', () => {
              if (ambVolPointerId !== e.pointerId || ambVolPendingKind !== kind) return;
              ambVolActiveKind = kind;
              suppressNextAmbientClick = true;
              clearFlyoutIdleTimer();
              ambLayerBtn.classList?.add('holding');
              if (!deps.getAmbientFlags()[kind]) deps.toggleAmbientLayer(kind);
              ambVolStartY = ambVolLastY;
              ambVolStartVol = deps.getAmbientLayerVolume(kind);
              syncAmbientVolUI(kind, ambVolStartVol, true);
            }, CONST.AMBIENT_VOL_HOLD_MS);
          }
        }
        if (deps.s.activePanel === null) {
          if (!deps.isZenMode() && deps.s.popoverCellIdx === -1 && !deps.s.hotkeysOpen && !(e.pointerType === 'mouse' && e.button !== 0) && isBgTarget(e.target)) {
            const now = performance.now();
            const px = typeof e.clientX === 'number' ? e.clientX : 0;
            const py = typeof e.clientY === 'number' ? e.clientY : 0;
            if (bgTwoFinger.isActive()) {
              if (e.pointerType === 'touch') bgTwoFinger.addExtra(e.pointerId, px, py);
            } else if (e.pointerType === 'touch' && bgHold.isActive() && e.pointerId !== bgHold.getPointerId() && (now - bgHoldDownMs) <= CONST.PAD_TWO_FINGER_WINDOW_MS) {
              const prevId = bgHold.getPointerId();
              const prevStart = bgHold.getStart();
              bgHold.cancel();
              bgTwoFinger.start(prevId, prevStart.x, prevStart.y, e.pointerId, px, py, now);
              ignoreNextBgClick = true;
            } else if (!bgHold.isActive()) {
              bgHoldDownMs = now;
              bgHold.start(e, { suppressClick: false });
            }
          }
          return;
        }
        if (isInsideActiveFlyoutOrTrigger(e.target)) { resetFlyoutIdleTimer(); return; }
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
          if (deps.s.activePanel !== null) resetFlyoutIdleTimer();
          return;
        }
        if (closestEl(e.target, '#jamHotkeysBtn')) { deps.toggleHotkeys(); return; }
        if (closestEl(e.target, '#jamHotkeysCloseBtn')) { deps.closeHotkeys(); return; }
        if (deps.s.hotkeysOpen && closestEl(e.target, '.jam-hotkeys-modal') && !closestEl(e.target, '.jam-hotkeys-card')) {
          deps.closeHotkeys();
          return;
        }
        if (closestEl(e.target, '.jam-hotkeys-card')) return;

        const keyBtn = closestEl(e.target, '[data-jam-key]');
        if (keyBtn) { deps.setKey(keyBtn.getAttribute('data-jam-key') || 'Am'); return; }
        const timbreBtn = closestEl(e.target, '[data-jam-timbre]');
        if (timbreBtn) {
          const tid = timbreBtn.getAttribute('data-jam-timbre') || '';
          if (tid === 'random' && randTimbreHold.consumeSuppressed()) return;
          deps.selectMelodyTimbre(tid);
          return;
        }
        if (closestEl(e.target, '#jamMotifNextBtn')) {
          if (motifHold.consumeSuppressed()) return;
          deps.nextMotif(true);
          return;
        }
        if (closestEl(e.target, '#jamDrumsBtn')) {
          if (suppressNextActionClick) { suppressNextActionClick = false; return; }
          deps.cycleDrumPresetWithOff();
          if (deps.s.activePanel !== null) resetFlyoutIdleTimer();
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
          if (deps.s.activePanel !== null) resetFlyoutIdleTimer();
          return;
        }
        if (closestEl(e.target, '#jamAccompBtn')) {
          if (suppressNextActionClick) { suppressNextActionClick = false; return; }
          deps.cycleAccompPreset({ announce: false });
          if (deps.s.activePanel !== null) resetFlyoutIdleTimer();
          return;
        }
        if (closestEl(e.target, '#jamAmbientBtn')) {
          if (suppressNextActionClick) { suppressNextActionClick = false; return; }
          deps.toggleAmbientAll();
          if (deps.s.activePanel !== null) resetFlyoutIdleTimer();
          return;
        }
        const ambBtn = closestEl(e.target, '[data-jam-ambient]');
        if (ambBtn) {
          if (suppressNextAmbientClick) { suppressNextAmbientClick = false; return; }
          const kind = ambBtn.getAttribute('data-jam-ambient');
          if (kind === 'purr' || kind === 'noise' || kind === 'fire') deps.toggleAmbientLayer(kind);
          if (deps.s.activePanel !== null) resetFlyoutIdleTimer();
          return;
        }
        const patBtn = closestEl(e.target, '[data-jam-pattern]');
        if (patBtn) { deps.setRhythmPattern(patBtn.getAttribute('data-jam-pattern') || 'straight'); if (deps.s.activePanel !== null) resetFlyoutIdleTimer(); return; }
        const bassPatBtn = closestEl(e.target, '[data-jam-bass-pattern]');
        if (bassPatBtn) { deps.setBassPattern(bassPatBtn.getAttribute('data-jam-bass-pattern') || 'groove'); if (deps.s.activePanel !== null) resetFlyoutIdleTimer(); return; }
        const accompPatBtn = closestEl(e.target, '[data-jam-accomp-pattern]');
        if (accompPatBtn) { deps.setAccompPattern(accompPatBtn.getAttribute('data-jam-accomp-pattern') || 'pad'); if (deps.s.activePanel !== null) resetFlyoutIdleTimer(); return; }
        if (closestEl(e.target, '#jamRateBtn')) { deps.setBeatsPerCell(deps.s.beatsPerCell === 4 ? 2 : 4); return; }

        const chip = closestEl(e.target, '.jam-chord-chip');
        if (chip && deps.s.popoverCellIdx >= 0) {
          const cid = chip.getAttribute('data-chord');
          if (cid) {
            const chord = deps.getJamAudio()?.getChordById?.(deps.s.keyId, cid);
            if (chord) deps.getEngine()?.playChordPreview?.(chord);
            deps.setGridCell(deps.s.popoverCellIdx, cid);
          }
          deps.closeChordPopover();
          return;
        }
        const stripCell = closestEl(e.target, '.jam-strip-cell');
        if (stripCell) {
          if (stripHold.consumeSuppressed()) return;
          const idx = Number(stripCell.getAttribute('data-cell'));
          if (deps.s.popoverCellIdx === idx) deps.closeChordPopover();
          else if (Number.isInteger(idx)) deps.openChordPopover(idx);
          return;
        }
        if (deps.s.popoverCellIdx !== -1 && !closestEl(e.target, '.jam-chord-popover')) {
          deps.closeChordPopover();
          return;
        }
        if (isBgTarget(e.target)) {
          if (ignoreNextBgClick) { ignoreNextBgClick = false; lastBgTapMs = 0; return; }
          if (deps.s.activePanel !== null) { lastBgTapMs = 0; deps.openPanel(null); return; }
          const now = performance.now();
          const x = typeof e.clientX === 'number' ? e.clientX : 0;
          const y = typeof e.clientY === 'number' ? e.clientY : 0;
          if (lastBgTapMs > 0 && (now - lastBgTapMs) <= CONST.BG_DOUBLE_TAP_MS && Math.hypot(x - lastBgTapX, y - lastBgTapY) <= CONST.BG_DOUBLE_TAP_MAX_DIST_PX) {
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
        const pop = dom.masterVolPopEl;
        if (!pop) return;
        const rect = pop.getBoundingClientRect?.() || { top: 0, height: 112 };
        const nextVol = clamp01(1 - ((typeof e.clientY === 'number' ? e.clientY : 0) - rect.top) / (rect.height > 0 ? rect.height : 112));
        deps.setMasterVolume(nextVol, { syncPlayer: true, persist });
      };

      dom.grooveToggleBtnEl?.addEventListener('pointerdown', (/** @type {PointerEvent} */ e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        cancelStopSleepPull();
        stopSleepPointerId = e.pointerId;
        stopSleepStartY = stopSleepLastY = typeof e.clientY === 'number' ? e.clientY : 0;
        stopSleepActive = false;
        stopSleepPreviewMins = 0;
        suppressNextStopClick = false;
        try { dom.grooveToggleBtnEl?.setPointerCapture?.(e.pointerId); } catch {}
        timers.set('stopSleepHold', () => {
          if (stopSleepPointerId !== e.pointerId) return;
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
        if (e.key === 'ArrowUp' || e.key === 'ArrowRight') { e.preventDefault(); deps.adjustMasterVolume(0.05); }
        else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') { e.preventDefault(); deps.adjustMasterVolume(-0.05); }
      });
      dom.spatialWrapEl?.addEventListener('wheel', (/** @type {WheelEvent} */ e) => {
        e.preventDefault();
        deps.adjustMasterVolume(e.deltaY < 0 ? 0.05 : -0.05);
        if (deps.s.activePanel !== 'spatial') peekMasterVolPop(1100);
      }, { passive: false });

      dom.xyCanvasEl?.addEventListener('pointerdown', (/** @type {PointerEvent} */ e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        e.preventDefault();
        const now = performance.now();
        const px = typeof e.clientX === 'number' ? e.clientX : 0;
        const py = typeof e.clientY === 'number' ? e.clientY : 0;
        if (deps.isZenMode()) { deps.handleZenPadPointerDown(e); return; }
        if (padTwoFinger.isActive()) {
          if (e.pointerType === 'touch') padTwoFinger.addExtra(e.pointerId, px, py);
          return;
        }
        if (e.pointerType === 'touch' && xyPointerId !== -1 && e.pointerId !== xyPointerId && (now - padDownMs) <= CONST.PAD_TWO_FINGER_WINDOW_MS) {
          const prevId = xyPointerId;
          releaseCap(dom.xyCanvasEl, prevId);
          xyPointerId = -1;
          padTapTimes = [];
          if (padDownSnap) { deps.restorePadDownSnap(padDownSnap); padDownSnap = null; }
          padTwoFinger.start(prevId, padPressStartX, padPressStartY, e.pointerId, px, py, now);
          return;
        }
        if (deps.s.activePanel !== null) deps.openPanel(null);
        deps.clearPadFloatAnimTimer();
        padDownMs = now;
        padDownSnap = deps.snapshotPadDown();
        padPressStartX = px;
        padPressStartY = py;
        recordPadTap(px, py, now);
        deps.ensurePadDrumsAutoStarted();
        xyPointerId = e.pointerId;
        try { dom.xyCanvasEl?.setPointerCapture?.(e.pointerId); } catch {}
        updateXyFromPointer(e, !padDownSnap.autoSoloActive, 0);
      });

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
        if (deps.hasActiveGroove() || deps.s.groovePaused) {
          timers.set('centerHold', () => {
            deps.restoreTempoState(centerTempoSnap);
            centerTempoSnap = null;
            deps.clearBpmFlash();
            deps.toggleGroove();
          }, CONST.CENTER_HOLD_MS);
        }
      });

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
          timers.clear('hoverClose');
          timers.set('hoverOpen', () => {
            if (deps.s.activePanel !== kind) deps.openPanel(kind);
          }, CONST.FLYOUT_HOVER_OPEN_MS);
        });
        wrap?.addEventListener('pointerleave', (/** @type {PointerEvent} */ e) => {
          if (e.pointerType !== 'mouse') return;
          if (kind === 'ambient' && ambVolActiveKind !== null) return;
          if (kind === 'spatial' && (masterVolBarPointerId !== -1 || masterVolHoldDragActive)) return;
          if (flyoutMouseHovered === kind) flyoutMouseHovered = null;
          timers.clear('hoverOpen');
          timers.set('hoverClose', () => {
            if (deps.s.activePanel === kind) deps.openPanel(null);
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
            masterVolHoldStartVal = deps.s.masterVolume;
            masterVolHoldDragActive = false;
            masterVolHoldDragged = false;
          }
          try { btn.setPointerCapture?.(e.pointerId); } catch {}
          timers.set('flyoutHold', () => {
            if (flyoutPointerId !== e.pointerId) return;
            flyoutHoldFired = true;
            suppressNextActionClick = true;
            btn.classList?.add('holding');
            if (kind === 'spatial') {
              masterVolHoldDragActive = true;
              masterVolHoldStartVal = deps.s.masterVolume;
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
        pendingStripCellIdx = idx;
        stripHold.start(e);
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
            timers.clear('stopSleepHold');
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
        if (bgTwoFinger.onMove(e)) return;
        if (bgHold.move(e)) return;
        if (padTwoFinger.onMove(e)) return;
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
            if (Math.hypot(dx, dy) > CONST.BPM_DRAG_THRESHOLD_PX) timers.clear('centerHold');
            if (Math.abs(dy) >= CONST.BPM_DRAG_THRESHOLD_PX && Math.abs(dy) >= Math.abs(dx)) {
              centerDragging = true;
              deps.restoreTempoState(centerTempoSnap);
              centerTempoSnap = null;
              centerDragOriginY = e.clientY;
              centerDragBaseBpm = deps.s.bpm;
              deps.s.bpmRevealed = true;
              dom.centerBtnEl?.classList?.add('dragging-bpm');
              deps.showBpmFlash(0);
              deps.syncTopControlsUI();
              deps.renderGridAndStrip();
            }
          }
          if (centerDragging) {
            const nextBpm = Math.max(CONST.BPM_MIN, Math.min(CONST.BPM_MAX, centerDragBaseBpm + Math.round((centerDragOriginY - e.clientY) / CONST.BPM_DRAG_PX_PER_STEP)));
            if (nextBpm !== deps.s.bpm) deps.setBpm(nextBpm);
          }
          return;
        }
        stripHold.move(e);
      });

      /** @param {PointerEvent | null} e */
      const endFlyoutHold = (e) => {
        if (flyoutPointerId === -1 || (e && e.pointerId !== flyoutPointerId)) return;
        const fired = flyoutHoldFired;
        cancelFlyoutTimers();
        if (fired) timers.set('actionSuppressClear', () => { suppressNextActionClick = false; }, 0);
      };

      /** @param {boolean} cancelled */
      const finishAmbVolHold = (cancelled) => {
        const activeKind = ambVolActiveKind;
        const didDrag = ambVolDragged;
        const finalVol = activeKind ? deps.getAmbientLayerVolume(activeKind) : 0;
        cancelAmbVolHold();
        if (activeKind && !cancelled && didDrag) setAmbientLayerVolume(activeKind, finalVol, true);
        if (activeKind) {
          suppressNextAmbientClick = true;
          timers.set('ambSuppressClear', () => { suppressNextAmbientClick = false; }, 0);
          if (deps.s.activePanel === 'ambient' && flyoutMouseHovered !== 'ambient') resetFlyoutIdleTimer();
        }
      };

      /** @param {boolean} cancelled */
      const finishStopSleepPull = (cancelled) => {
        const wasActive = stopSleepActive;
        const chosenMins = stopSleepPreviewMins;
        cancelStopSleepPull();
        if (wasActive) {
          suppressNextStopClick = true;
          timers.set('stopSuppressClear', () => { suppressNextStopClick = false; }, 0);
          if (!cancelled) {
            const ctx = deps.getCtx();
            if (chosenMins > 0) ctx.timers?.setSleepTimer?.(String(chosenMins));
            else if ((Number(ctx.state?.sleepEndMs) || 0) > 0 || ctx.state?.sleepEndOfTrack) ctx.timers?.clearSleepTimer?.({ silent: false });
          }
          syncSleepBarUI();
        }
      };

      window.addEventListener('pointerup', (/** @type {PointerEvent} */ e) => {
        if (stopSleepPointerId !== -1 && e.pointerId === stopSleepPointerId) { finishStopSleepPull(false); return; }
        if (masterVolBarPointerId !== -1 && e.pointerId === masterVolBarPointerId) {
          releaseCap(dom.masterVolPopEl, e.pointerId);
          const wasTouch = masterVolBarIsTouch;
          masterVolBarPointerId = -1;
          masterVolBarIsTouch = false;
          dom.masterVolPopEl?.classList?.remove('dragging');
          deps.setMasterVolume(deps.s.masterVolume, { syncPlayer: true, persist: true });
          if (wasTouch) deps.openPanel(null);
          else if (deps.s.activePanel === 'spatial' && flyoutMouseHovered !== 'spatial') resetFlyoutIdleTimer();
          return;
        }
        if (ambVolPointerId !== -1 && e.pointerId === ambVolPointerId) { finishAmbVolHold(false); return; }
        if (deps.handleZenPointerUp(e)) return;
        if (bgTwoFinger.finish(e, false)) return;
        bgHold.end(e.pointerId);
        if (padTwoFinger.finish(e, false)) return;
        if (xyPointerId !== -1 && e.pointerId === xyPointerId) {
          releaseCap(dom.xyCanvasEl, e.pointerId);
          xyPointerId = -1;
          padDownSnap = null;
          deps.flushPendingRender();
          deps.afterPadRelease();
        }
        motifHold.end(e.pointerId);
        randTimbreHold.end(e.pointerId);
        if (centerPointerId !== -1 && e.pointerId === centerPointerId) {
          if (centerDragging) {
            deps.clearTapTimes();
            deps.showBpmFlash(1000);
            deps.syncSequencerConfig({ debounceMs: 0 });
          }
          cancelCenterHold();
        }
        stripHold.end(e.pointerId);
        if (masterVolHoldDragActive && flyoutPointerId !== -1 && e.pointerId === flyoutPointerId) {
          const didDrag = masterVolHoldDragged;
          masterVolHoldDragActive = false;
          masterVolHoldDragged = false;
          if (didDrag) {
            deps.setMasterVolume(deps.s.masterVolume, { syncPlayer: true, persist: true });
            deps.openPanel(null);
          }
        }
        endFlyoutHold(e);
      });

      window.addEventListener('pointercancel', (/** @type {PointerEvent} */ e) => {
        if (stopSleepPointerId !== -1 && e.pointerId === stopSleepPointerId) { finishStopSleepPull(true); return; }
        if (masterVolBarPointerId !== -1 && e.pointerId === masterVolBarPointerId) {
          releaseCap(dom.masterVolPopEl, e.pointerId);
          masterVolBarPointerId = -1;
          masterVolBarIsTouch = false;
          dom.masterVolPopEl?.classList?.remove('dragging');
          return;
        }
        if (ambVolPointerId !== -1 && e.pointerId === ambVolPointerId) { finishAmbVolHold(true); return; }
        if (deps.handleZenPointerCancel(e)) return;
        if (bgTwoFinger.finish(e, true)) return;
        bgHold.end(e.pointerId);
        if (padTwoFinger.finish(e, true)) return;
        if (xyPointerId !== -1 && e.pointerId === xyPointerId) {
          releaseCap(dom.xyCanvasEl, e.pointerId);
          xyPointerId = -1;
          padDownSnap = null;
          padTapTimes = [];
        }
        motifHold.end(e.pointerId);
        randTimbreHold.end(e.pointerId);
        if (centerPointerId !== -1 && e.pointerId === centerPointerId) cancelCenterHold();
        stripHold.end(e.pointerId);
        if (flyoutPointerId !== -1 && e.pointerId === flyoutPointerId) {
          masterVolHoldDragActive = false;
          masterVolHoldDragged = false;
          endFlyoutHold(null);
        }
      });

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
      isMasterVolPeeking: () => timers.has('masterVolPeek'),
      isCenterDragging: () => centerDragging,
      isXyPointerDown: () => xyPointerId !== -1,
      resetFlyoutIdleTimer,
      clearFlyoutIdleTimer,
      cancelFlyoutTimers,
      cancelStripHold: () => stripHold.cancel(),
      cancelAmbVolHold,
      cancelCenterHold,
      cancelMotifHold: () => motifHold.cancel(),
      cancelRandTimbreHold: () => randTimbreHold.cancel(),
      cancelMasterVolState,
      cancelStopSleepPull,
      cancelBgHold: () => bgHold.cancel(),
      clearPadTapTimes: () => { padTapTimes = []; }
    };
  }

  ns.jamEvents = { createEventsController };
})();
