// @ts-check
(() => {
  'use strict';

  const ns = /** @type {any} */ (window).TapeBeta || (/** @type {any} */ (window).TapeBeta = {});
  const { closestEl, isEditableEl, clamp, parseGrayLevel } = ns.utils;

  /**
   * Bind background & launcher pointer gestures: ambient sound hold/volume drag,
   * horizontal theme strip swipe, background tap clock/pulse, and touch/context guards.
   * @param {any} ctx
   * @param {{ onSuppressLauncherClick?: (untilMs: number) => void }} [opts]
   */
  function bindBgGestures(ctx, { onSuppressLauncherClick } = {}) {
    const { el, state: s, ui: { showToast } } = ctx;

    const isBgTarget = (/** @type {Event} */ e) =>
      el.launcher.classList.contains('hidden') && !el.qrPopup?.classList.contains('open')
      && !el.prefsPrompt?.classList.contains('open')
      && !el.obsPopup?.classList.contains('open')
      && !el.pastePrompt?.classList.contains('open')
      && !el.jamOverlay?.classList.contains('open')
      && !el.tapperOverlay?.classList.contains('open')
      && (e.target === document.body || e.target === document.documentElement);
    const isLauncherBgTarget = (/** @type {Event} */ e) =>
      !el.launcher.classList.contains('hidden')
      && !el.openBtn?.classList.contains('loading')
      && !el.qrPopup?.classList.contains('open')
      && !el.prefsPrompt?.classList.contains('open')
      && !el.obsPopup?.classList.contains('open')
      && !el.pastePrompt?.classList.contains('open')
      && !el.jamOverlay?.classList.contains('open')
      && !el.tapperOverlay?.classList.contains('open')
      && !document.body.classList.contains('launcher-meditation')
      && (e.target === el.launcher || e.target === el.openBtn || Boolean(closestEl(e.target, '#fullscreenOpenBtn')));

    const BG_COLOR_RESET_RATIO = 0.07;
    const BG_COLOR_GRAY_WIDTH = 0.14;
    const BG_COLOR_BLACK_START_RATIO = 0.93;
    const BG_COLOR_STRIP_FALLBACK_W = 204;
    const BG_LAMP_ENTER_PX = 22;
    const BG_LAMP_EXIT_PX = 10;
    const BG_LAMP_RIGHT_PAD_PX = 42;

    const getStripLayout = () => {
      const hasLast = typeof s.bgLastColorHue === 'number' && Number.isFinite(s.bgLastColorHue);
      const hasCustomImg = Boolean(s.bgCustomImageUrl);
      const hasFolderImg = Boolean(s.bgFolderImageUrl);
      const resetEnd = BG_COLOR_RESET_RATIO;
      const lastEnd = hasLast ? resetEnd + 0.035 : resetEnd;
      const customImgEnd = hasCustomImg ? lastEnd + 0.035 : lastEnd;
      const specStart = customImgEnd;
      const imgStart = hasFolderImg ? 0.93 : 1;
      const blackStart = hasFolderImg ? 0.895 : BG_COLOR_BLACK_START_RATIO;
      const grayStart = blackStart - BG_COLOR_GRAY_WIDTH;
      const specSpan = grayStart - specStart;
      return { hasLast, hasCustomImg, hasFolderImg, resetEnd, lastEnd, customImgEnd, specStart, imgStart, blackStart, grayStart, specSpan };
    };

    let bgDragId = -1;
    /** @type {number | undefined} */
    let bgHoldTimer;
    let bgStartX = 0;
    let bgStartY = 0;
    let bgStartVol = s.bgNoiseVol;
    /** @type {'idle' | 'vol' | 'color'} */
    let bgMode = 'idle';
    let bgColorStripLeft = 0;
    let bgColorStripWidth = BG_COLOR_STRIP_FALLBACK_W;
    /** @type {number | string | null} */
    let bgColorStartHue = null;
    /** @type {'color' | 'black' | 'custom' | 'folder' | 'lamp'} */
    let bgThemeModeStart = 'color';
    let bgLamping = false;
    /** @type {'purr' | 'noise' | 'fire'} */
    let bgKind = 'noise';
    const bgIsOn = () => bgKind === 'noise' ? s.bgNoiseOn : s.ambient[bgKind].on;
    const bgVolume = () => bgKind === 'noise' ? s.bgNoiseVol : s.ambient[bgKind].vol;
    const bgLabel = () => bgKind === 'noise' ? 'Noise' : bgKind === 'purr' ? 'Purr' : 'Fire';
    /** @param {boolean} on */
    const setBg = (on) => bgKind === 'noise' ? ctx.sound.setBgNoise(on) : ctx.sound.setAmbient(bgKind, on);
    /** @param {number} volume */
    const setBgVolume = (volume) => bgKind === 'noise'
      ? ctx.sound.setBgNoiseVolume(volume, false) : ctx.sound.setAmbientVolume(bgKind, volume, false);

    /** @param {number} clientX */
    const applyBgColorAtX = (clientX) => {
      const overscrollPx = clientX - (bgColorStripLeft + bgColorStripWidth);
      const wantLamp = bgLamping ? overscrollPx >= BG_LAMP_EXIT_PX : overscrollPx >= BG_LAMP_ENTER_PX;
      if (wantLamp) {
        if (!bgLamping) {
          try { navigator?.vibrate?.(12); } catch {}
        }
        bgLamping = true;
        ctx.ui?.setBgColor?.(bgColorStartHue, false);
        ctx.ui?.setBgMode?.('lamp', false);
        el.bgColorPop?.classList.add('lamping');
        el.bgColorPop?.classList.remove('resetting', 'blacking', 'graying', 'lasting', 'custom-imaging', 'imaging');
        return;
      }
      bgLamping = false;
      el.bgColorPop?.classList.remove('lamping');
      const ratio = clamp((clientX - bgColorStripLeft) / bgColorStripWidth, 0, 1);
      const { hasLast, hasCustomImg, hasFolderImg, resetEnd, lastEnd, customImgEnd, specStart, imgStart, blackStart, grayStart, specSpan } = getStripLayout();
      if (ratio <= resetEnd) {
        ctx.ui?.setBgMode?.('color', false);
        ctx.ui?.setBgColor?.(null, false);
        el.bgColorPop?.classList.add('resetting');
        el.bgColorPop?.classList.remove('blacking', 'graying', 'lasting', 'custom-imaging', 'imaging');
        if (el.bgColorThumb) el.bgColorThumb.style.left = `${(resetEnd * 50).toFixed(1)}%`;
      } else if (hasLast && ratio <= lastEnd) {
        ctx.ui?.setBgMode?.(bgThemeModeStart, false);
        ctx.ui?.setBgColor?.(s.bgLastColorHue, false);
        el.bgColorPop?.classList.add('lasting');
        el.bgColorPop?.classList.remove('resetting', 'blacking', 'graying', 'custom-imaging', 'imaging');
        if (el.bgColorThumb) el.bgColorThumb.style.left = `${(((resetEnd + lastEnd) / 2) * 100).toFixed(1)}%`;
      } else if (hasCustomImg && ratio <= customImgEnd) {
        ctx.ui?.setBgColor?.(bgColorStartHue, false);
        ctx.ui?.setBgMode?.('custom', false);
        el.bgColorPop?.classList.add('custom-imaging');
        el.bgColorPop?.classList.remove('resetting', 'blacking', 'graying', 'lasting', 'imaging');
        if (el.bgColorThumb) el.bgColorThumb.style.left = `${(((lastEnd + customImgEnd) / 2) * 100).toFixed(1)}%`;
      } else if (hasFolderImg && ratio >= imgStart) {
        ctx.ui?.setBgColor?.(bgColorStartHue, false);
        ctx.ui?.setBgMode?.('folder', false);
        el.bgColorPop?.classList.add('imaging');
        el.bgColorPop?.classList.remove('resetting', 'blacking', 'graying', 'lasting', 'custom-imaging');
        if (el.bgColorThumb) el.bgColorThumb.style.left = `${(((imgStart + 1) / 2) * 100).toFixed(1)}%`;
      } else if (ratio >= blackStart) {
        ctx.ui?.setBgColor?.(bgColorStartHue, false);
        ctx.ui?.setBgMode?.('black', false);
        el.bgColorPop?.classList.add('blacking');
        el.bgColorPop?.classList.remove('resetting', 'graying', 'lasting', 'custom-imaging', 'imaging');
        if (el.bgColorThumb) el.bgColorThumb.style.left = `${(((blackStart + imgStart) / 2) * 100).toFixed(1)}%`;
      } else if (ratio >= grayStart) {
        const grayLevel = clamp(Math.round(((ratio - grayStart) / (blackStart - grayStart)) * 100), 0, 100);
        ctx.ui?.setBgMode?.(bgThemeModeStart, false);
        ctx.ui?.setBgColor?.(grayLevel === 0 ? 'gray' : `gray:${grayLevel}`, false);
        el.bgColorPop?.classList.add('graying');
        el.bgColorPop?.classList.remove('resetting', 'blacking', 'lasting', 'custom-imaging', 'imaging');
        if (el.bgColorThumb) el.bgColorThumb.style.left = `${(ratio * 100).toFixed(1)}%`;
      } else {
        const hue = Math.round(((ratio - specStart) / specSpan) * 360) % 360;
        ctx.ui?.setBgMode?.(bgThemeModeStart, false);
        ctx.ui?.setBgColor?.(hue, false);
        el.bgColorPop?.classList.remove('resetting', 'blacking', 'graying', 'lasting', 'custom-imaging', 'imaging');
        if (el.bgColorThumb) el.bgColorThumb.style.left = `${(ratio * 100).toFixed(1)}%`;
      }
    };

    const TWO_FINGER_WINDOW_MS = 250;
    const TWO_FINGER_MAX_DURATION_MS = 450;
    const TWO_FINGER_MAX_MOVE_PX = 18;
    let rcPointerId = -1;
    let rcStartX = 0;
    let rcStartY = 0;
    let twoFingerActive = false;
    let twoFingerCancelled = false;
    let twoFingerStartMs = 0;
    /** @type {Map<number, { startX: number, startY: number }>} */
    const twoFingerPointers = new Map();
    let bgDownMs = 0;
    let bgWasOn = false;
    let bgHeld = false;
    let bgDragged = false;
    let bgFromLauncher = false;

    /** @param {boolean} cancelled */
    const finishBgGesture = (cancelled) => {
      if (bgDragId === -1) return;
      clearTimeout(bgHoldTimer);
      bgHoldTimer = undefined;
      const gestureMode = bgMode;
      const wasHeld = bgHeld;
      const wasDragged = bgDragged;
      const wasAlreadyOn = bgWasOn;
      const wasFromLauncher = bgFromLauncher;
      const downMs = bgDownMs;
      const pointerId = bgDragId;
      bgDragId = -1;
      bgMode = 'idle';
      bgHeld = false;
      bgDragged = false;
      bgFromLauncher = false;
      bgLamping = false;
      document.body.classList.remove('noise-dragging', 'color-dragging');
      el.bgColorPop?.classList.remove('open', 'resetting', 'blacking', 'graying', 'lasting', 'custom-imaging', 'imaging', 'lamping');
      try { if (document.body.hasPointerCapture(pointerId)) document.body.releasePointerCapture(pointerId); } catch {}
      if (gestureMode === 'color') {
        if (wasFromLauncher) onSuppressLauncherClick?.(performance.now() + 450);
        ctx.sound.resetPulseTaps();
        if (cancelled) {
          ctx.ui?.setBgMode?.(bgThemeModeStart, false);
          ctx.ui?.setBgColor?.(bgColorStartHue, false);
        } else {
          if (s.bgColorHue !== bgColorStartHue) ctx.ui?.setBgColor?.(s.bgColorHue, true);
          if (s.bgMode !== bgThemeModeStart) ctx.ui?.setBgMode?.(s.bgMode, true);
          if (s.bgMode === 'lamp' && bgThemeModeStart !== 'lamp') showToast('Background: Warm Lamp');
          else if (s.bgColorHue === null && s.bgMode === 'color' && (bgColorStartHue !== null || bgThemeModeStart !== 'color')) showToast('Background: Default');
        }
        return;
      }
      if (wasFromLauncher) return;
      if (cancelled) { ctx.sound.resetPulseTaps(); return; }
      if (wasDragged) {
        ctx.sound.resetPulseTaps();
        ctx.library.savePrefs();
      } else if (wasHeld) {
        ctx.sound.resetPulseTaps();
        if (wasAlreadyOn) setBg(false);
      } else if (el.plSheet.classList.contains('open') || el.infoSheet?.classList.contains('open') || el.hotkeysSheet?.classList.contains('open')) {
        ctx.sound.resetPulseTaps();
        ctx.setSheets(false, false, false, false);
      } else if (ctx.tapper?.isWidgetOpen?.()) {
        ctx.sound.resetPulseTaps();
        ctx.tapper.tap();
      } else {
        ctx.sound.handleBgTap(downMs || performance.now());
      }
    };

    document.addEventListener('pointerdown', (e) => {
      if (twoFingerActive) {
        if (e.pointerType === 'touch') {
          twoFingerCancelled = true;
          twoFingerPointers.set(e.pointerId, { startX: e.clientX, startY: e.clientY });
        }
        return;
      }
      if (e.pointerType !== 'touch' && (e.button === 2 || (e.button === 0 && e.ctrlKey && e.pointerType === 'mouse')) && isBgTarget(e)) {
        rcPointerId = e.pointerId;
        rcStartX = e.clientX;
        rcStartY = e.clientY;
        return;
      }
      if (e.pointerType === 'touch' && bgDragId !== -1 && e.pointerId !== bgDragId && !bgFromLauncher && bgMode === 'idle' && !bgHeld && isBgTarget(e)) {
        if ((performance.now() - bgDownMs) <= TWO_FINGER_WINDOW_MS) {
          clearTimeout(bgHoldTimer);
          bgHoldTimer = undefined;
          try { if (document.body.hasPointerCapture(bgDragId)) document.body.releasePointerCapture(bgDragId); } catch {}
          twoFingerPointers.clear();
          twoFingerPointers.set(bgDragId, { startX: bgStartX, startY: bgStartY });
          twoFingerPointers.set(e.pointerId, { startX: e.clientX, startY: e.clientY });
          bgDragId = -1;
          bgMode = 'idle';
          bgHeld = false;
          bgDragged = false;
          twoFingerActive = true;
          twoFingerCancelled = false;
          twoFingerStartMs = performance.now();
          return;
        }
      }
      const fromLauncher = isLauncherBgTarget(e);
      if (bgDragId !== -1 || (e.pointerType === 'mouse' && e.button !== 0) || (!fromLauncher && !isBgTarget(e))) return;
      bgDragId = e.pointerId;
      bgMode = 'idle';
      bgFromLauncher = fromLauncher;
      bgKind = e.clientX < window.innerWidth / 3 ? 'purr'
        : e.clientX < window.innerWidth * 2 / 3 ? 'noise' : 'fire';
      bgStartX = e.clientX;
      bgStartY = e.clientY;
      bgStartVol = bgVolume();
      bgColorStartHue = parseGrayLevel(s.bgColorHue) !== null || typeof s.bgColorHue === 'number' ? s.bgColorHue : null;
      bgThemeModeStart = (s.bgMode === 'black' || s.bgMode === 'custom' || s.bgMode === 'folder' || s.bgMode === 'lamp') ? s.bgMode : 'color';
      bgDownMs = performance.now();
      bgWasOn = bgIsOn();
      bgHeld = false;
      bgDragged = false;
      clearTimeout(bgHoldTimer);
      if (!fromLauncher) {
        try { document.body.setPointerCapture(e.pointerId); } catch {}
        bgHoldTimer = window.setTimeout(() => {
          if (bgDragId !== e.pointerId || bgMode !== 'idle') return;
          bgHeld = true;
          document.body.classList.add('noise-dragging');
          if (!bgIsOn()) {
            setBg(true);
          } else {
            showToast(`${bgLabel()}: ${Math.round(bgVolume() * 100)}%`);
          }
        }, 280);
      }
    });
    document.addEventListener('contextmenu', (e) => { if (isBgTarget(e)) e.preventDefault(); });
    document.addEventListener('webkitmouseforcewillbegin', (e) => {
      if (!isEditableEl(e.target instanceof Element ? e.target : null)) e.preventDefault();
    });

    window.addEventListener('pointermove', (e) => {
      if (twoFingerActive && twoFingerPointers.has(e.pointerId)) {
        const p = twoFingerPointers.get(e.pointerId);
        if (p && Math.hypot(e.clientX - p.startX, e.clientY - p.startY) >= TWO_FINGER_MAX_MOVE_PX) {
          twoFingerCancelled = true;
        }
        return;
      }
      if (bgDragId === -1 || e.pointerId !== bgDragId) return;
      const dx = e.clientX - bgStartX;
      const dy = bgStartY - e.clientY;
      if (bgMode === 'idle') {
        if (!bgHeld && Math.abs(dx) >= 10 && Math.abs(dx) > Math.abs(dy) * 1.25) {
          bgMode = 'color';
          clearTimeout(bgHoldTimer);
          bgHoldTimer = undefined;
          if (bgFromLauncher) {
            try { document.body.setPointerCapture(e.pointerId); } catch {}
          }
          document.body.classList.add('color-dragging');
          bgColorStripWidth = Math.min(el.bgColorPop?.offsetWidth || BG_COLOR_STRIP_FALLBACK_W, Math.max(120, window.innerWidth - 24));
          bgLamping = bgThemeModeStart === 'lamp';
          const { hasCustomImg, hasFolderImg, lastEnd, customImgEnd, specStart, imgStart, blackStart, grayStart, specSpan } = getStripLayout();
          const startGrayLevel = parseGrayLevel(bgColorStartHue);
          const startRatio = bgThemeModeStart === 'lamp'
            ? 1 + (BG_LAMP_ENTER_PX + 4) / bgColorStripWidth
            : (hasFolderImg && bgThemeModeStart === 'folder')
              ? (imgStart + 1) / 2
              : (hasCustomImg && bgThemeModeStart === 'custom')
                ? (lastEnd + customImgEnd) / 2
                : bgThemeModeStart === 'black'
                  ? (blackStart + imgStart) / 2
                  : startGrayLevel !== null
                    ? grayStart + (startGrayLevel / 100) * (blackStart - grayStart)
                    : typeof bgColorStartHue === 'number'
                      ? specStart + (bgColorStartHue / 360) * specSpan
                      : (dx < 0 ? grayStart - 0.05 : BG_COLOR_RESET_RATIO);
          bgColorStripLeft = clamp(bgStartX - startRatio * bgColorStripWidth, 12, Math.max(12, window.innerWidth - bgColorStripWidth - BG_LAMP_RIGHT_PAD_PX));
          const stripTop = clamp(bgStartY, 28, Math.max(28, window.innerHeight - 28));
          if (el.bgColorPop) {
            el.bgColorPop.style.left = `${Math.round(bgColorStripLeft)}px`;
            el.bgColorPop.style.top = `${Math.round(stripTop)}px`;
            el.bgColorPop.classList.add('open');
          }
          applyBgColorAtX(e.clientX);
          return;
        }
        if (bgFromLauncher || Math.abs(dy) < 8 || (!bgHeld && !bgWasOn)) return;
        bgMode = 'vol';
        bgDragged = true;
        bgHeld = true;
        clearTimeout(bgHoldTimer);
        bgHoldTimer = undefined;
        document.body.classList.add('noise-dragging');
        bgStartY = e.clientY;
        bgStartVol = bgVolume();
      }
      if (bgMode === 'color') {
        applyBgColorAtX(e.clientX);
        return;
      }
      const rangePx = Math.max(180, Math.min(300, window.innerHeight * 0.35));
      setBgVolume(bgStartVol + (bgStartY - e.clientY) / rangePx);
    });

    /** @param {PointerEvent} e @param {boolean} cancelled */
    const finishTwoFingerPointer = (e, cancelled) => {
      if (!twoFingerActive || !twoFingerPointers.has(e.pointerId)) return false;
      if (cancelled) twoFingerCancelled = true;
      twoFingerPointers.delete(e.pointerId);
      if (twoFingerPointers.size === 0) {
        const ok = !twoFingerCancelled && (performance.now() - twoFingerStartMs) <= TWO_FINGER_MAX_DURATION_MS;
        twoFingerActive = false;
        twoFingerCancelled = false;
        if (ok) {
          ctx.sound.resetPulseTaps();
          ctx.sound.toggleAllAmbient?.();
        }
      }
      return true;
    };

    window.addEventListener('pointerup', (e) => {
      if (finishTwoFingerPointer(e, false)) return;
      if (e.pointerId === rcPointerId) {
        rcPointerId = -1;
        if (Math.hypot(e.clientX - rcStartX, e.clientY - rcStartY) < 10) {
          ctx.sound.resetPulseTaps();
          ctx.sound.toggleAllAmbient?.();
        }
        return;
      }
      if (e.pointerId === bgDragId) finishBgGesture(false);
    });
    window.addEventListener('pointercancel', (e) => {
      if (finishTwoFingerPointer(e, true)) return;
      if (e.pointerId === rcPointerId) { rcPointerId = -1; return; }
      if (e.pointerId === bgDragId) finishBgGesture(true);
    });
    document.addEventListener('touchmove', (e) => {
      if ((bgDragId !== -1 && (!bgFromLauncher || bgMode === 'color')) || twoFingerActive) e.preventDefault();
    }, { passive: false });
  }

  ns.bgGestures = { bindBgGestures };
})();
