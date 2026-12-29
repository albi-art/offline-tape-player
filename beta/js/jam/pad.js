// @ts-check
(() => {
  'use strict';

  const ns = /** @type {any} */ (window).TapeBeta = /** @type {any} */ (window).TapeBeta || {};
  const { CONST, clamp01, getAccentHiRgb, JAM_BALL_DOTS, JAM_CURSOR_DOTS } = ns.jamView;

  /**
   * Draw circular 3D dotted trackball-sphere X/Y pad strictly on demand (event-driven, flat fills only).
   * @param {HTMLCanvasElement | null} canvas
   * @param {{
   *   xyX: number,
   *   xyY: number,
   *   visX: number,
   *   visY: number,
   *   padFloatActive: boolean,
   *   xyPointerDown: boolean,
   *   soloOn: boolean,
   *   accentRgb: string,
   *   clockPeekDate: Date | null,
   *   notesHidden: boolean
   * }} drawState
   */
  function drawXyCanvas(canvas, drawState) {
    if (!canvas || typeof canvas.getContext !== 'function') return;
    const g = canvas.getContext('2d');
    if (!g) return;
    const w = canvas.width || 320;
    const h = canvas.height || 320;
    const cx = w / 2;
    const cy = h / 2;
    const apertureR = Math.min(w, h) * 0.48;
    const ballR = apertureR * (108 / 46);
    const dotScale = apertureR / 46;
    const drawX = drawState.padFloatActive && !drawState.xyPointerDown ? drawState.visX : drawState.xyX;
    const drawY = drawState.padFloatActive && !drawState.xyPointerDown ? drawState.visY : drawState.xyY;
    const dx = drawX * 2 - 1;
    const dy = drawY * 2 - 1;
    const mag = Math.hypot(dx, dy);
    const rotated = mag > 0.0001;
    let ax = 0;
    let ay = 0;
    let c = 1;
    let sn = 0;
    let omc = 0;
    if (rotated) {
      const theta = Math.min(0.46, mag * 0.34);
      ax = -dy / mag;
      ay = dx / mag;
      c = Math.cos(theta);
      sn = Math.sin(theta);
      omc = 1 - c;
    }
    const soloOn = Boolean(drawState.soloOn);
    const accentRgb = drawState.accentRgb || getAccentHiRgb();

    g.clearRect(0, 0, w, h);

    const canClip = typeof g.save === 'function' && typeof g.clip === 'function' && typeof g.restore === 'function';
    if (canClip) {
      g.save();
      g.beginPath();
      g.arc(cx, cy, Math.max(0, apertureR - 1), 0, Math.PI * 2);
      g.clip();
    }
    const baseAlpha = soloOn ? 0.44 : 0.30;
    const dotRadiusScale = dotScale;
    const maxDotDist = Math.max(0, apertureR - 1);
    const maxDotDistSq = maxDotDist * maxDotDist;
    for (let i = 0; i < JAM_BALL_DOTS.length; i++) {
      const p = JAM_BALL_DOTS[i];
      let rx = p.x;
      let ry = p.y;
      let rz = p.z;
      if (rotated) {
        const dot = ax * p.x + ay * p.y;
        rx = p.x * c + ay * p.z * sn + ax * dot * omc;
        ry = p.y * c - ax * p.z * sn + ay * dot * omc;
        rz = p.z * c + (ax * p.y - ay * p.x) * sn;
      }
      if (rz <= 0) continue;
      const dotX = cx + rx * ballR;
      const dotY = cy - ry * ballR;
      const vx = dotX - cx;
      const vy = dotY - cy;
      if (vx * vx + vy * vy > maxDotDistSq) continue;
      g.fillStyle = `rgba(${accentRgb}, ${(p.a * baseAlpha).toFixed(3)})`;
      g.beginPath();
      g.arc(dotX, dotY, p.r * dotRadiusScale, 0, Math.PI * 2);
      g.fill();
    }
    if (canClip) g.restore();

    // Event-driven clock ticks on the circular rim (shown on bg tap, chime, and 45m anchor)
    const clockPeekDate = drawState.clockPeekDate;
    if (clockPeekDate && typeof g.moveTo === 'function' && typeof g.lineTo === 'function') {
      const rOut = Math.max(0, apertureR - 2);
      g.lineCap = 'round';
      for (let i = 0; i < 12; i++) {
        const ang = (i / 12) * Math.PI * 2 - Math.PI / 2;
        const cardinal = i % 3 === 0;
        const rIn = Math.max(0, rOut - (cardinal ? 8 : 4.5));
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        g.strokeStyle = `rgba(${accentRgb}, ${cardinal ? 0.27 : 0.16})`;
        g.lineWidth = cardinal ? 1.4 : 1;
        g.beginPath();
        g.moveTo(cx + ca * rIn, cy + sa * rIn);
        g.lineTo(cx + ca * rOut, cy + sa * rOut);
        g.stroke();
      }
      const ch = clockPeekDate.getHours();
      const cm = clockPeekDate.getMinutes();
      const hourRad = (((ch % 12) + cm / 60) / 12) * Math.PI * 2 - Math.PI / 2;
      const hCa = Math.cos(hourRad);
      const hSa = Math.sin(hourRad);
      const hOut = Math.max(0, rOut - 2);
      const hIn = Math.max(0, rOut - 15);
      g.strokeStyle = `rgba(${accentRgb}, 0.64)`;
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(cx + hCa * hIn, cy + hSa * hIn);
      g.lineTo(cx + hCa * hOut, cy + hSa * hOut);
      g.stroke();
      const minRad = (cm / 60) * Math.PI * 2 - Math.PI / 2;
      const mCa = Math.cos(minRad);
      const mSa = Math.sin(minRad);
      const mOut = Math.max(0, rOut - 1);
      const mIn = Math.max(0, rOut - 22);
      g.strokeStyle = `rgba(${accentRgb}, 0.46)`;
      g.lineWidth = 1.6;
      g.beginPath();
      g.moveTo(cx + mCa * mIn, cy + mSa * mIn);
      g.lineTo(cx + mCa * mOut, cy + mSa * mOut);
      g.stroke();
    }

    if (!drawState.notesHidden) {
      if (canClip) {
        g.save();
        g.beginPath();
        g.arc(cx, cy, Math.max(0, apertureR - 1), 0, Math.PI * 2);
        g.clip();
      }
      g.fillStyle = `rgba(${accentRgb}, 0.08)`;
      g.font = '100 108px ui-monospace, SFMono-Regular, Menlo, monospace';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('↑', cx, cy - apertureR * 0.5);
      g.fillText('→', cx + apertureR * 0.5, cy);
      if (canClip) g.restore();
    }

    const maxPosR = Math.max(0, apertureR - 14);
    const clampedMag = Math.min(1, mag);
    const px = rotated ? cx + (dx / mag) * clampedMag * maxPosR : cx;
    const py = rotated ? cy - (dy / mag) * clampedMag * maxPosR : cy;

    const cursorAlpha = soloOn ? 0.56 : 0.30;
    const cursorSpread = dotScale;
    const cursorR = dotScale;
    for (let i = 0; i < JAM_CURSOR_DOTS.length; i++) {
      const d = JAM_CURSOR_DOTS[i];
      g.fillStyle = `rgba(${accentRgb}, ${(d.a * cursorAlpha).toFixed(3)})`;
      g.beginPath();
      g.arc(px + d.ox * cursorSpread, py + d.oy * cursorSpread, d.r * cursorR, 0, Math.PI * 2);
      g.fill();
    }
    if (drawState.padFloatActive && soloOn) {
      g.strokeStyle = `rgba(${accentRgb}, 0.33)`;
      g.lineWidth = 1;
      g.beginPath();
      g.arc(px, py, 3.9 * dotScale, 0, Math.PI * 2);
      g.stroke();
    }
  }

  /** @param {any} deps */
  function createPadController(deps) {
    let padFloatActive = false;
    let padFloatAngle = 0.65;
    let padFloatStepCount = 0;
    let visX = 0.5;
    let visY = 0.5;
    let padFloatFromX = 0.5;
    let padFloatFromY = 0.5;
    let padFloatToX = 0.5;
    let padFloatToY = 0.5;
    let padFloatSegStartMs = 0;
    let padFloatSegDurMs = 4000;
    /** @type {number | undefined} */
    let padFloatTimer;
    /** @type {number | undefined} */
    let padFloatAnimTimer;
    let soloHitActive = false;
    /** @type {number | undefined} */
    let soloHitTimer;
    /** @type {number | undefined} */
    let soloFlashTimer;

    function clearSoloHitTimer() {
      if (soloHitTimer !== undefined) {
        clearTimeout(soloHitTimer);
        soloHitTimer = undefined;
      }
    }

    /** @param {boolean} active */
    function setSoloHit(active) {
      soloHitActive = Boolean(active);
      const dom = deps.getDom();
      dom?.xyCanvasEl?.classList?.toggle('solo-hit', soloHitActive);
      dom?.xyWrapEl?.classList?.toggle('solo-hit', soloHitActive);
    }

    function flashPadHit() {
      if (!deps.isOpen()) return;
      clearSoloHitTimer();
      setSoloHit(true);
      soloHitTimer = window.setTimeout(() => {
        soloHitTimer = undefined;
        setSoloHit(false);
      }, CONST.SOLO_HIT_FLASH_MS);
    }

    function clearSoloFlashTimer() {
      if (soloFlashTimer !== undefined) {
        clearTimeout(soloFlashTimer);
        soloFlashTimer = undefined;
      }
    }

    function scheduleSoloFlashTick() {
      clearSoloFlashTimer();
      if (!deps.isOpen() || !deps.isPlaying() || !deps.hasActiveAutoSolo() || deps.isTabHidden()) return;
      const engine = deps.getEngine();
      const phase = engine?.getPlaybackPhase?.();
      if (!phase || !phase.playing || !(phase.loopDurSec > 0)) {
        soloFlashTimer = window.setTimeout(scheduleSoloFlashTick, 180);
        return;
      }
      const st = deps.getState();
      const jamAudio = deps.getJamAudio();
      const events = jamAudio?.resolveMotifEvents?.(st.soloMotif, {
        keyId: st.keyId,
        x: st.xyX,
        y: st.xyY,
        zenMode: st.zenMode,
        zenSeed: st.zenSeed
      }) || [];
      const totalSteps = Math.max(1, st.soloMotif?.totalSteps || 32);
      if (!events.length) return;
      const stepDurSec = phase.loopDurSec / totalSteps;
      const posInLoop = ((phase.currentTime - phase.loopStartTime) % phase.loopDurSec + phase.loopDurSec) % phase.loopDurSec;
      let nextDeltaSec = Infinity;
      for (const ev of events) {
        const evTime = (ev.step % totalSteps) * stepDurSec;
        let dt = evTime - posInLoop;
        if (dt <= 0.02) dt += phase.loopDurSec;
        if (dt < nextDeltaSec) nextDeltaSec = dt;
      }
      if (!Number.isFinite(nextDeltaSec)) return;
      const delayMs = Math.max(25, Math.min(4000, Math.round(nextDeltaSec * 1000)));
      soloFlashTimer = window.setTimeout(() => {
        soloFlashTimer = undefined;
        if (!deps.isOpen() || !deps.isPlaying() || !deps.hasActiveAutoSolo() || deps.isTabHidden()) return;
        flashPadHit();
        scheduleSoloFlashTick();
      }, delayMs);
    }

    function clearPadFloatAnimTimer() {
      if (padFloatAnimTimer !== undefined) {
        clearTimeout(padFloatAnimTimer);
        padFloatAnimTimer = undefined;
      }
    }

    function clearPadFloatTimer() {
      if (padFloatTimer !== undefined) {
        clearTimeout(padFloatTimer);
        padFloatTimer = undefined;
      }
      clearPadFloatAnimTimer();
    }

    /**
     * @param {number} fromX
     * @param {number} fromY
     * @param {number} [stepDist]
     */
    function computePadFloatTarget(fromX, fromY, stepDist = CONST.PAD_FLOAT_STEP_DIST) {
      padFloatStepCount += 1;
      padFloatAngle += Math.sin(padFloatStepCount * 1.6180339) * 0.34;
      let nx = fromX + Math.cos(padFloatAngle) * stepDist;
      let ny = fromY + Math.sin(padFloatAngle) * stepDist;
      if (Math.hypot(nx - 0.5, ny - 0.5) > CONST.PAD_FLOAT_MAX_RADIUS) {
        padFloatAngle = Math.atan2(0.5 - fromY, 0.5 - fromX) + (padFloatStepCount % 2 === 0 ? 0.55 : -0.55);
        nx = Math.max(0.14, Math.min(0.86, fromX + Math.cos(padFloatAngle) * stepDist));
        ny = Math.max(0.14, Math.min(0.86, fromY + Math.sin(padFloatAngle) * stepDist));
      }
      return { x: clamp01(nx), y: clamp01(ny) };
    }

    function getPadFloatBarMs() {
      const bpm = deps.getState().bpm;
      const barDurSec = (60 / Math.max(40, bpm)) * 4;
      return Math.max(2400, Math.min(8000, Math.round(barDurSec * 1000)));
    }

    /** @param {boolean} hidden */
    function getPadFloatStepMs(hidden) {
      const barMs = getPadFloatBarMs();
      if (!hidden) return deps.getState().zenMode ? Math.min(14000, barMs * 2) : barMs;
      return Math.max(CONST.PAD_FLOAT_BG_MIN_MS, Math.min(CONST.PAD_FLOAT_BG_MAX_MS, barMs * 3));
    }

    function schedulePadFloatAnimTick() {
      clearPadFloatAnimTimer();
      if (!deps.isOpen() || !padFloatActive || !deps.isPlaying() || !deps.hasActiveAutoSolo() || deps.isTabHidden() || deps.isXyPointerDown()) return;
      padFloatAnimTimer = window.setTimeout(() => {
        padFloatAnimTimer = undefined;
        if (!deps.isOpen() || !padFloatActive || !deps.isPlaying() || !deps.hasActiveAutoSolo() || deps.isTabHidden() || deps.isXyPointerDown()) return;
        const t = clamp01((performance.now() - padFloatSegStartMs) / Math.max(1, padFloatSegDurMs));
        visX = padFloatFromX + (padFloatToX - padFloatFromX) * t;
        visY = padFloatFromY + (padFloatToY - padFloatFromY) * t;
        deps.drawXyCanvas();
        if (t < 1) schedulePadFloatAnimTick();
      }, CONST.PAD_FLOAT_ANIM_MS);
    }

    function startPadFloatSegment() {
      const hidden = deps.isTabHidden();
      const st = deps.getState();
      padFloatFromX = st.xyX;
      padFloatFromY = st.xyY;
      visX = st.xyX;
      visY = st.xyY;
      const target = computePadFloatTarget(st.xyX, st.xyY, hidden ? CONST.PAD_FLOAT_BG_STEP_DIST : CONST.PAD_FLOAT_STEP_DIST);
      padFloatToX = target.x;
      padFloatToY = target.y;
      padFloatSegStartMs = performance.now();
      padFloatSegDurMs = getPadFloatStepMs(hidden);
      if (!hidden) schedulePadFloatAnimTick();
    }

    function schedulePadFloatTick() {
      clearPadFloatTimer();
      if (!deps.isOpen() || !padFloatActive || !deps.isPlaying() || !deps.hasActiveAutoSolo()) return;
      startPadFloatSegment();
      padFloatTimer = window.setTimeout(() => {
        padFloatTimer = undefined;
        if (!deps.isOpen() || !padFloatActive || !deps.isPlaying() || !deps.hasActiveAutoSolo()) return;
        visX = padFloatToX;
        visY = padFloatToY;
        deps.commitFloatXy(padFloatToX, padFloatToY);
        if (deps.getState().zenMode) deps.bumpZenSeed();
        deps.syncSequencerConfig({ debounceMs: 0 });
        if (!deps.isTabHidden()) deps.drawXyCanvas();
        if (padFloatActive && padFloatTimer === undefined) schedulePadFloatTick();
      }, padFloatSegDurMs);
    }

    /**
     * @param {boolean} next
     * @param {boolean} [announce]
     */
    function setPadFloat(next, announce = false) {
      padFloatActive = Boolean(next);
      if (padFloatActive) {
        if (!deps.hasActiveAutoSolo()) {
          deps.ensureSoloOnForFloat();
        }
        deps.syncTopControlsUI();
        deps.syncSequencerConfig();
        deps.drawXyCanvas();
        schedulePadFloatTick();
      } else {
        const st = deps.getState();
        const moved = visX !== st.xyX || visY !== st.xyY;
        clearPadFloatTimer();
        if (moved) {
          deps.commitFloatXy(clamp01(visX), clamp01(visY));
          deps.syncSequencerConfig({ debounceMs: 0 });
        }
        deps.drawXyCanvas();
      }
      if (announce) deps.showToast?.(padFloatActive ? 'Pad Float: ON' : 'Pad Float: OFF', 1100);
    }

    /** @param {boolean} [announce] */
    function togglePadFloat(announce = false) {
      setPadFloat(!padFloatActive, announce);
    }

    return {
      getVisXy: () => ({ visX, visY }),
      /** @param {number} x @param {number} y */
      syncVisToXy: (x, y) => { visX = x; visY = y; },
      isFloatActive: () => padFloatActive,
      /** @param {boolean} next */
      setFloatFlag: (next) => { padFloatActive = Boolean(next); },
      setPadFloat,
      togglePadFloat,
      schedulePadFloatTick,
      clearPadFloatTimer,
      clearPadFloatAnimTimer,
      hasPadFloatTimer: () => padFloatTimer !== undefined,
      setSoloHit,
      flashPadHit,
      clearSoloHitTimer,
      scheduleSoloFlashTick,
      clearSoloFlashTimer
    };
  }

  ns.jamPad = { drawXyCanvas, createPadController };
})();
