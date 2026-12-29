// @ts-check
(() => {
  'use strict';

  const ns = /** @type {any} */ (window).TapeBeta = /** @type {any} */ (window).TapeBeta || {};
  const { CONST, clamp01 } = ns.jamView;

  /** @param {any} deps */
  function createZenController(deps) {
    let zenMode = false;
    let zenSeed = 1;
    /** @type {any} */
    let zenPrevState = null;
    /** @type {any} */
    let zenWakeLock = null;
    /** @type {number | undefined} */
    let zenHoldShowTimer;
    /** @type {number | undefined} */
    let zenHoldCompleteTimer;
    let zenHoldPointerId = -1;
    let zenHoldStartX = 0;
    let zenHoldStartY = 0;
    let zenHoldDragging = false;

    function requestWakeLock() {
      try {
        const wl = navigator?.wakeLock;
        if (typeof wl?.request !== 'function' || zenWakeLock) return;
        const p = wl.request('screen');
        if (p && typeof p.then === 'function') {
          p.then((/** @type {any} */ sentinel) => {
            if (!zenMode || !deps.isOpen()) {
              try { sentinel?.release?.(); } catch {}
              return;
            }
            zenWakeLock = sentinel;
            sentinel?.addEventListener?.('release', () => {
              if (zenWakeLock === sentinel) zenWakeLock = null;
            });
          }).catch(() => {});
        }
      } catch {}
    }

    function releaseWakeLock() {
      const sentinel = zenWakeLock;
      zenWakeLock = null;
      try {
        if (sentinel && typeof sentinel.release === 'function') {
          const p = sentinel.release();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        }
      } catch {}
    }

    function cancelHold() {
      if (zenHoldShowTimer !== undefined) {
        clearTimeout(zenHoldShowTimer);
        zenHoldShowTimer = undefined;
      }
      if (zenHoldCompleteTimer !== undefined) {
        clearTimeout(zenHoldCompleteTimer);
        zenHoldCompleteTimer = undefined;
      }
      const dom = deps.getDom();
      dom?.xyWrapEl?.classList?.remove('zen-holding');
      try {
        if (zenHoldPointerId !== -1 && dom?.xyCanvasEl?.hasPointerCapture?.(zenHoldPointerId)) {
          dom.xyCanvasEl.releasePointerCapture(zenHoldPointerId);
        }
      } catch {}
      zenHoldPointerId = -1;
      zenHoldDragging = false;
    }

    function enter() {
      if (!deps.isOpen() || zenMode) return;
      deps.openPanel(null);
      deps.closeChordPopover();
      deps.closeHotkeys();
      deps.hideTooltip?.();
      zenPrevState = deps.snapshotZenState();
      zenMode = true;
      zenSeed += 1;
      deps.applyZenEnter();
      const overlay = deps.getOverlay();
      const zenBtnEl = deps.getDom()?.zenBtnEl;
      overlay?.classList?.add('zen-mode');
      zenBtnEl?.classList?.add('active');
      zenBtnEl?.setAttribute?.('aria-pressed', 'true');
      requestWakeLock();
    }

    /** @param {boolean} [announce] */
    function exit(announce = false) {
      if (!zenMode) return;
      cancelHold();
      releaseWakeLock();
      zenMode = false;
      const overlay = deps.getOverlay();
      const zenBtnEl = deps.getDom()?.zenBtnEl;
      overlay?.classList?.remove('zen-mode');
      zenBtnEl?.classList?.remove('active');
      zenBtnEl?.setAttribute?.('aria-pressed', 'false');
      const prev = zenPrevState;
      zenPrevState = null;
      deps.applyZenExit(prev);
      if (announce) deps.showToast?.('Zen Mode: OFF', 1100);
    }

    function toggle() {
      if (zenMode) exit(true);
      else enter();
    }

    function forceReset() {
      cancelHold();
      releaseWakeLock();
      zenMode = false;
      zenPrevState = null;
      const overlay = deps.getOverlay();
      const zenBtnEl = deps.getDom()?.zenBtnEl;
      overlay?.classList?.remove('zen-mode');
      zenBtnEl?.classList?.remove('active');
      zenBtnEl?.setAttribute?.('aria-pressed', 'false');
    }

    /** @param {PointerEvent} e */
    function handlePadPointerDown(e) {
      if (zenHoldPointerId !== -1) return;
      cancelHold();
      const dom = deps.getDom();
      const px = typeof e.clientX === 'number' ? e.clientX : 0;
      const py = typeof e.clientY === 'number' ? e.clientY : 0;
      zenHoldPointerId = e.pointerId;
      zenHoldStartX = px;
      zenHoldStartY = py;
      zenHoldDragging = false;
      try { dom?.xyCanvasEl?.setPointerCapture?.(e.pointerId); } catch {}
      zenHoldShowTimer = window.setTimeout(() => {
        zenHoldShowTimer = undefined;
        if (zenMode && zenHoldPointerId === e.pointerId && !zenHoldDragging) {
          dom?.xyWrapEl?.classList?.add('zen-holding');
        }
      }, CONST.ZEN_HOLD_SHOW_DELAY_MS);
      zenHoldCompleteTimer = window.setTimeout(() => {
        zenHoldCompleteTimer = undefined;
        if (zenMode && zenHoldPointerId === e.pointerId && !zenHoldDragging) {
          cancelHold();
          exit(true);
        }
      }, CONST.ZEN_EXIT_HOLD_MS);
    }

    /** @param {PointerEvent} e @returns {boolean} */
    function handleWindowPointerMove(e) {
      if (zenHoldPointerId === -1 || e.pointerId !== zenHoldPointerId) return false;
      const dom = deps.getDom();
      const px = typeof e.clientX === 'number' ? e.clientX : zenHoldStartX;
      const py = typeof e.clientY === 'number' ? e.clientY : zenHoldStartY;
      if (!zenHoldDragging && Math.hypot(px - zenHoldStartX, py - zenHoldStartY) > CONST.ZEN_HOLD_MOVE_CANCEL_PX) {
        if (zenHoldShowTimer !== undefined) { clearTimeout(zenHoldShowTimer); zenHoldShowTimer = undefined; }
        if (zenHoldCompleteTimer !== undefined) { clearTimeout(zenHoldCompleteTimer); zenHoldCompleteTimer = undefined; }
        dom?.xyWrapEl?.classList?.remove('zen-holding');
        zenHoldDragging = true;
        deps.clearPadFloatAnimTimer();
      }
      if (zenHoldDragging) {
        const rect = dom?.xyCanvasEl?.getBoundingClientRect?.() || { left: 0, top: 0, width: 320, height: 320 };
        const w = rect.width > 0 ? rect.width : 320;
        const h = rect.height > 0 ? rect.height : 320;
        const nx = Math.max(0.14, Math.min(0.86, clamp01((px - rect.left) / w)));
        const ny = Math.max(0.14, Math.min(0.86, clamp01(1 - (py - rect.top) / h)));
        deps.setZenDragXy(nx, ny);
      }
      return true;
    }

    /** @param {PointerEvent} e @returns {boolean} */
    function handleWindowPointerUp(e) {
      if (zenHoldPointerId === -1 || e.pointerId !== zenHoldPointerId) return false;
      const wasDragging = zenHoldDragging;
      cancelHold();
      if (wasDragging) deps.onZenDragEnd();
      return true;
    }

    /** @param {PointerEvent} e @returns {boolean} */
    function handleWindowPointerCancel(e) {
      if (zenHoldPointerId === -1 || e.pointerId !== zenHoldPointerId) return false;
      cancelHold();
      return true;
    }

    return {
      isActive: () => zenMode,
      getSeed: () => zenSeed,
      bumpSeed: () => { zenSeed += 1; },
      enter,
      exit,
      toggle,
      forceReset,
      requestWakeLock,
      releaseWakeLock,
      cancelHold,
      handlePadPointerDown,
      handleWindowPointerMove,
      handleWindowPointerUp,
      handleWindowPointerCancel
    };
  }

  ns.jamZen = { createZenController };
})();
