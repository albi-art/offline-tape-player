// @ts-check
(() => {
  'use strict';

  const ns = /** @type {any} */ (window).TapeBeta = /** @type {any} */ (window).TapeBeta || {};
  const { clamp } = ns.utils;

  const CASSETTE = {
    cxL: 96, cxR: 344, cy: 50,
    rMin: 14, rMax: 38,
    gxL: 52, gxR: 388, gy: 108, span: 336
  };
  const SPOOL_MAX_DURATION_MS = 5000;
  const SPOOL_BASE_DURATION_MS = 450;
  const SPOOL_WRAP_MIN_DURATION_MS = 700;
  const SPOOL_MIN_DELTA = 0.015;
  const SPOOL_DEG_PER_TAPE = 16200;
  const SPOOL_DASH_PER_TAPE = 1400;
  const WRAP_START_MIN = 0.55;
  const WRAP_END_MAX = 0.35;
  const WRAP_MIN_DROP = 0.4;
  const SWAP_FADE_OUT_MS = 300;

  /**
   * @param {Record<string, any>} el
   * @param {() => { seeking: boolean, curSpeed: number, minimalView?: boolean, uiHidden?: boolean }} getState
   */
  function createCassetteDeck(el, getState) {
    let cassetteProgress = 0;
    let reelAngleL = 0;
    let reelAngleR = 0;
    let tapeDashOffset = 0;
    let reelRadiusL = CASSETTE.rMax;
    let reelRadiusR = CASSETTE.rMin;
    /** @type {{ startMs: number, durationMs: number, fromP: number, targetP: number } | null} */
    let windAnim = null;
    /** @type {number | undefined} */
    let swapTimer;
    let swapTargetP = 0;
    /** @type {(() => void) | null} */
    let pendingSwapApply = null;
    /** @type {number | undefined} */
    let reelRafId;
    let lastReelFrameMs = 0;

    /** @param {boolean} [applyPending] */
    function cancelCassetteSwap(applyPending = false) {
      if (swapTimer !== undefined) {
        clearTimeout(swapTimer);
        swapTimer = undefined;
      }
      el.cassetteWindow?.classList?.remove('cassette-swapping');
      const fn = pendingSwapApply;
      pendingSwapApply = null;
      if (applyPending) applyTapeGeometry(swapTargetP);
      fn?.();
    }

    /**
     * @param {number} dist
     * @param {boolean} isWrap
     */
    function computeSpoolDurationMs(dist, isWrap) {
      const scaled = clamp(
        SPOOL_BASE_DURATION_MS + dist * (SPOOL_MAX_DURATION_MS - SPOOL_BASE_DURATION_MS),
        SPOOL_BASE_DURATION_MS,
        SPOOL_MAX_DURATION_MS
      );
      if (isWrap && Number.isFinite(el.audio.duration) && el.audio.duration > 0) {
        return clamp(el.audio.duration * 600, SPOOL_WRAP_MIN_DURATION_MS, scaled);
      }
      return scaled;
    }

    function applyReelTransforms() {
      el.reelHubL?.setAttribute('transform', `translate(${CASSETTE.cxL} ${CASSETTE.cy}) rotate(${reelAngleL.toFixed(2)})`);
      el.reelHubR?.setAttribute('transform', `translate(${CASSETTE.cxR} ${CASSETTE.cy}) rotate(${reelAngleR.toFixed(2)})`);
      if (el.tapeMotionLine) el.tapeMotionLine.style.strokeDashoffset = tapeDashOffset.toFixed(2);
    }

    /** @param {number} progress */
    function applyTapeGeometry(progress) {
      const p = clamp(progress, 0, 1);
      cassetteProgress = p;

      const rMinSq = CASSETTE.rMin * CASSETTE.rMin;
      const rDiffSq = CASSETTE.rMax * CASSETTE.rMax - rMinSq;
      reelRadiusL = Math.sqrt(rMinSq + rDiffSq * (1 - p));
      reelRadiusR = Math.sqrt(rMinSq + rDiffSq * p);

      const rLStr = reelRadiusL.toFixed(2);
      const rRStr = reelRadiusR.toFixed(2);
      el.reelPackL?.setAttribute('r', rLStr);
      el.reelPackR?.setAttribute('r', rRStr);

      // Exact outer tangent points from reels to guide rollers
      const dxL = CASSETTE.gxL - CASSETTE.cxL;
      const dyL = CASSETTE.gy - CASSETTE.cy;
      const distL = Math.hypot(dxL, dyL);
      const aL = Math.atan2(dyL, dxL) + Math.acos(clamp(reelRadiusL / distL, -1, 1));
      el.tapeStrandL?.setAttribute('x1', (CASSETTE.cxL + reelRadiusL * Math.cos(aL)).toFixed(2));
      el.tapeStrandL?.setAttribute('y1', (CASSETTE.cy + reelRadiusL * Math.sin(aL)).toFixed(2));

      const dxR = CASSETTE.gxR - CASSETTE.cxR;
      const dyR = CASSETTE.gy - CASSETTE.cy;
      const distR = Math.hypot(dxR, dyR);
      const aR = Math.atan2(dyR, dxR) - Math.acos(clamp(reelRadiusR / distR, -1, 1));
      el.tapeStrandR?.setAttribute('x1', (CASSETTE.cxR + reelRadiusR * Math.cos(aR)).toFixed(2));
      el.tapeStrandR?.setAttribute('y1', (CASSETTE.cy + reelRadiusR * Math.sin(aR)).toFixed(2));

      // Update interactive tape seek bar fill & playhead
      const playedW = CASSETTE.span * p;
      el.tapePlayed?.setAttribute('width', playedW.toFixed(2));
      el.tapePlayhead?.setAttribute('x', (CASSETTE.gxL + playedW - 1).toFixed(2));
    }

    /**
     * @param {number} progress
     * @param {{ animate?: boolean, animateWrap?: boolean, swap?: boolean, swapUpdate?: boolean, onSwap?: () => void }} [opts]
     */
    function renderCassetteTape(progress, opts) {
      const p = clamp(progress, 0, 1);
      const state = getState();
      const visible = !document.hidden && !state.minimalView && !state.uiHidden;
      const allowExplicit = Boolean(opts?.animate && !state.seeking && visible);
      const allowWrap = Boolean(opts?.animateWrap && !state.seeking && !el.audio.paused && visible);

      if (opts?.swap && !state.seeking && visible) {
        windAnim = null;
        swapTargetP = p;
        pendingSwapApply = opts.onSwap || null;
        if (swapTimer !== undefined) {
          clearTimeout(swapTimer);
          swapTimer = undefined;
        }
        el.cassetteWindow?.classList?.add('cassette-swapping');
        swapTimer = window.setTimeout(() => {
          swapTimer = undefined;
          applyTapeGeometry(swapTargetP);
          const fn = pendingSwapApply;
          pendingSwapApply = null;
          fn?.();
          el.cassetteWindow?.classList?.remove('cassette-swapping');
        }, SWAP_FADE_OUT_MS);
        return;
      }
      if (opts?.swap) opts.onSwap?.();
      if (opts?.swapUpdate && swapTimer !== undefined && !state.seeking && visible) {
        swapTargetP = p;
        return;
      }
      if (swapTimer !== undefined) {
        if (allowWrap) {
          swapTargetP = p;
          return;
        }
        cancelCassetteSwap(false);
      }

      if (windAnim) {
        if (allowExplicit) {
          const curDir = windAnim.targetP - windAnim.fromP;
          const nextDir = p - cassetteProgress;
          const t = windAnim.startMs < 0 ? 0 : clamp((performance.now() - windAnim.startMs) / windAnim.durationMs, 0, 1);
          if (Math.abs(p - windAnim.targetP) < 0.005) {
            windAnim.targetP = p;
            return;
          }
          if (t < 0.65 && curDir * nextDir > 0) {
            windAnim.targetP = p;
            windAnim.durationMs = Math.max(windAnim.durationMs, computeSpoolDurationMs(Math.abs(p - windAnim.fromP), false));
            return;
          }
          if (Math.abs(p - cassetteProgress) >= SPOOL_MIN_DELTA) {
            windAnim = { startMs: -1, durationMs: computeSpoolDurationMs(Math.abs(p - cassetteProgress), false), fromP: cassetteProgress, targetP: p };
            startReelLoop();
            return;
          }
          windAnim = null;
        } else if (allowWrap) {
          windAnim.targetP = p;
          return;
        } else {
          windAnim = null;
        }
      } else {
        if (allowExplicit && Math.abs(p - cassetteProgress) >= SPOOL_MIN_DELTA) {
          windAnim = { startMs: -1, durationMs: computeSpoolDurationMs(Math.abs(p - cassetteProgress), false), fromP: cassetteProgress, targetP: p };
          startReelLoop();
          return;
        }
        if (allowWrap && cassetteProgress >= WRAP_START_MIN && p <= WRAP_END_MAX && (cassetteProgress - p) >= WRAP_MIN_DROP) {
          windAnim = { startMs: -1, durationMs: computeSpoolDurationMs(Math.abs(p - cassetteProgress), true), fromP: cassetteProgress, targetP: p };
          startReelLoop();
          return;
        }
      }

      const deltaP = p - cassetteProgress;
      applyTapeGeometry(p);

      // Wind reels tactilely while user drags the tape seek bar
      if (state.seeking && Math.abs(deltaP) > 0.0001) {
        const scrubDeg = deltaP * 900;
        reelAngleL = (reelAngleL - scrubDeg * (CASSETTE.rMax / reelRadiusL)) % 360;
        reelAngleR = (reelAngleR - scrubDeg * (CASSETTE.rMax / reelRadiusR)) % 360;
        tapeDashOffset = (tapeDashOffset - deltaP * 280) % 140;
        applyReelTransforms();
      }
    }

    /** @param {boolean} [snap] */
    function stopReelLoop(snap = false) {
      if (snap && swapTimer !== undefined) cancelCassetteSwap(true);
      if (windAnim && !snap) return;
      if (windAnim) {
        const target = windAnim.targetP;
        windAnim = null;
        applyTapeGeometry(target);
      }
      if (reelRafId !== undefined) {
        cancelAnimationFrame(reelRafId);
        reelRafId = undefined;
      }
      lastReelFrameMs = 0;
    }

    function startReelLoop() {
      const initState = getState();
      if (reelRafId !== undefined || (el.audio.paused && !windAnim) || document.hidden || initState.minimalView || initState.uiHidden) return;
      lastReelFrameMs = performance.now();
      const step = (/** @type {number} */ now) => {
        const { seeking, curSpeed, minimalView, uiHidden } = getState();
        if (document.hidden || minimalView || uiHidden) {
          if (swapTimer !== undefined) cancelCassetteSwap(true);
          if (windAnim) {
            const target = windAnim.targetP;
            windAnim = null;
            applyTapeGeometry(target);
          }
          reelRafId = undefined;
          lastReelFrameMs = 0;
          return;
        }
        if (el.audio.paused && !windAnim) {
          reelRafId = undefined;
          lastReelFrameMs = 0;
          return;
        }
        const dt = Math.min(0.1, Math.max(0, (now - lastReelFrameMs) / 1000));
        lastReelFrameMs = now;
        if (seeking && windAnim) windAnim = null;
        if (!seeking && windAnim) {
          if (windAnim.startMs < 0) windAnim.startMs = now;
          const t = clamp((now - windAnim.startMs) / windAnim.durationMs, 0, 1);
          const eased = t * t * t * (t * (6 * t - 15) + 10);
          const nextP = windAnim.fromP + (windAnim.targetP - windAnim.fromP) * eased;
          const deltaP = nextP - cassetteProgress;
          applyTapeGeometry(nextP);
          const forwardBlend = el.audio.paused ? 0 : Math.pow(Math.cos(Math.PI * t), 4);
          const linearSpeed = 1350 * curSpeed * forwardBlend;
          const rewDeg = deltaP * SPOOL_DEG_PER_TAPE;
          reelAngleL = (reelAngleL - (linearSpeed / reelRadiusL) * dt - rewDeg * (CASSETTE.rMax / reelRadiusL)) % 360;
          reelAngleR = (reelAngleR - (linearSpeed / reelRadiusR) * dt - rewDeg * (CASSETTE.rMax / reelRadiusR)) % 360;
          tapeDashOffset = (tapeDashOffset - 22 * curSpeed * forwardBlend * dt - deltaP * SPOOL_DASH_PER_TAPE) % 120;
          applyReelTransforms();
          if (t >= 1) {
            windAnim = null;
            if (el.audio.paused) {
              reelRafId = undefined;
              lastReelFrameMs = 0;
              return;
            }
          }
        } else if (!seeking && !el.audio.paused) {
          const linearSpeed = 1350 * curSpeed;
          reelAngleL = (reelAngleL - (linearSpeed / reelRadiusL) * dt) % 360;
          reelAngleR = (reelAngleR - (linearSpeed / reelRadiusR) * dt) % 360;
          tapeDashOffset = (tapeDashOffset - 22 * curSpeed * dt) % 120;
          applyReelTransforms();
        }
        reelRafId = requestAnimationFrame(step);
      };
      reelRafId = requestAnimationFrame(step);
    }

    return { renderCassetteTape, startReelLoop, stopReelLoop, applyReelTransforms };
  }

  ns.cassette = { CASSETTE, createCassetteDeck };
})();
