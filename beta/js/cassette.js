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

  /**
   * @param {Record<string, any>} el
   * @param {() => { seeking: boolean, curSpeed: number, minimalView?: boolean }} getState
   */
  function createCassetteDeck(el, getState) {
    let cassetteProgress = 0;
    let reelAngleL = 0;
    let reelAngleR = 0;
    let tapeDashOffset = 0;
    let reelRadiusL = CASSETTE.rMax;
    let reelRadiusR = CASSETTE.rMin;
    /** @type {number | undefined} */
    let reelRafId;
    let lastReelFrameMs = 0;

    function applyReelTransforms() {
      el.reelHubL?.setAttribute('transform', `translate(${CASSETTE.cxL} ${CASSETTE.cy}) rotate(${reelAngleL.toFixed(2)})`);
      el.reelHubR?.setAttribute('transform', `translate(${CASSETTE.cxR} ${CASSETTE.cy}) rotate(${reelAngleR.toFixed(2)})`);
      if (el.tapeMotionLine) el.tapeMotionLine.style.strokeDashoffset = tapeDashOffset.toFixed(2);
    }

    /** @param {number} progress */
    function renderCassetteTape(progress) {
      const p = clamp(progress, 0, 1);
      const deltaP = p - cassetteProgress;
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

      // Wind reels tactilely while user drags the tape seek bar
      if (getState().seeking && Math.abs(deltaP) > 0.0001) {
        const scrubDeg = deltaP * 900;
        reelAngleL = (reelAngleL - scrubDeg * (CASSETTE.rMax / reelRadiusL)) % 360;
        reelAngleR = (reelAngleR - scrubDeg * (CASSETTE.rMax / reelRadiusR)) % 360;
        tapeDashOffset = (tapeDashOffset - deltaP * 280) % 140;
        applyReelTransforms();
      }
    }

    function stopReelLoop() {
      if (reelRafId !== undefined) {
        cancelAnimationFrame(reelRafId);
        reelRafId = undefined;
      }
      lastReelFrameMs = 0;
    }

    function startReelLoop() {
      if (reelRafId !== undefined || el.audio.paused || document.hidden || getState().minimalView) return;
      lastReelFrameMs = performance.now();
      const step = (/** @type {number} */ now) => {
        const { seeking, curSpeed, minimalView } = getState();
        if (el.audio.paused || document.hidden || minimalView) {
          reelRafId = undefined;
          lastReelFrameMs = 0;
          return;
        }
        const dt = Math.min(0.1, Math.max(0, (now - lastReelFrameMs) / 1000));
        lastReelFrameMs = now;
        if (!seeking) {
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
