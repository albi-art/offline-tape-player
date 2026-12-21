// @ts-check
(() => {
  'use strict';

  const ns = /** @type {any} */ (window).TapeBeta = /** @type {any} */ (window).TapeBeta || {};
  const { clamp } = ns.utils;

  const EQ_MAX_DB = 8;
  const EQ_LOW_FREQ = 150;
  const EQ_HIGH_FREQ = 3200;
  const EQ_DEADZONE = 0.12;
  const EQ_PREAMP_FACTOR = 0.7;

  /**
   * @param {any} ctx
   * @param {{
   *   ensureMainAudioGraph: () => boolean,
   *   getAudioCtx: () => AudioContext | null,
   *   hasMediaSource: () => boolean
   * }} audioDeps
   */
  function createEqController(ctx, { ensureMainAudioGraph, getAudioCtx, hasMediaSource }) {
    const { el, state: s } = ctx;

    /** @type {BiquadFilterNode | null} */
    let lowFilter = null;
    /** @type {BiquadFilterNode | null} */
    let highFilter = null;
    /** @type {GainNode | null} */
    let preampGain = null;
    /** @type {{ x: number, y: number } | null} */
    let lastNonZero = null;

    /**
     * @param {number} rawX
     * @param {number} rawY
     * @returns {{ x: number, y: number }}
     */
    function normalizeCoords(rawX, rawY) {
      const cx = clamp(Number.isFinite(Number(rawX)) ? Number(rawX) : 0, -1, 1);
      const cy = clamp(Number.isFinite(Number(rawY)) ? Number(rawY) : 0, -1, 1);
      if (Math.hypot(cx, cy) < EQ_DEADZONE) return { x: 0, y: 0 };
      return {
        x: Math.round(cx * 100) / 100,
        y: Math.round(cy * 100) / 100
      };
    }

    /**
     * @param {number} [x]
     * @param {number} [y]
     */
    function computeEqParams(x = Number(s.eqX) || 0, y = Number(s.eqY) || 0) {
      const bassDb = Math.round(clamp(y, -1, 1) * EQ_MAX_DB * 10) / 10;
      const trebleDb = Math.round(clamp(x, -1, 1) * EQ_MAX_DB * 10) / 10;
      const maxBoost = Math.max(0, bassDb, trebleDb);
      const preampDb = -maxBoost * EQ_PREAMP_FACTOR;
      const preampLinear = maxBoost > 0 ? Math.pow(10, preampDb / 20) : 1;
      return { bassDb, trebleDb, preampLinear };
    }

    /**
     * @param {AudioParam | undefined} param
     * @param {number} value
     * @param {AudioContext} ac
     * @param {boolean} immediate
     */
    function applyParam(param, value, ac, immediate) {
      if (!param) return;
      if (!immediate && typeof param.setTargetAtTime === 'function') {
        param.setTargetAtTime(value, ac.currentTime, 0.02);
      } else {
        param.value = value;
      }
    }

    /**
     * @param {AudioContext} ac
     * @param {AudioNode} inputNode
     * @returns {AudioNode}
     */
    function attach(ac, inputNode) {
      if (preampGain) return preampGain;
      if (typeof ac.createBiquadFilter !== 'function' || typeof ac.createGain !== 'function') {
        return inputNode;
      }
      const low = ac.createBiquadFilter();
      low.type = 'lowshelf';
      low.frequency.value = EQ_LOW_FREQ;

      const high = ac.createBiquadFilter();
      high.type = 'highshelf';
      high.frequency.value = EQ_HIGH_FREQ;

      const preamp = ac.createGain();
      preamp.gain.value = 1;

      inputNode.connect(low);
      low.connect(high);
      high.connect(preamp);

      lowFilter = low;
      highFilter = high;
      preampGain = preamp;
      return preamp;
    }

    /** @param {boolean} [immediate] */
    function applyEqParams(immediate = false) {
      const ac = getAudioCtx();
      if (!ac || !lowFilter || !highFilter || !preampGain) return;
      const { bassDb, trebleDb, preampLinear } = computeEqParams();
      applyParam(lowFilter.gain, bassDb, ac, immediate);
      applyParam(highFilter.gain, trebleDb, ac, immediate);
      applyParam(preampGain.gain, preampLinear, ac, immediate);
    }

    function isEqActive() {
      return Boolean((Number(s.eqX) || 0) !== 0 || (Number(s.eqY) || 0) !== 0);
    }

    /**
     * @param {number} [x]
     * @param {number} [y]
     */
    function formatEqLabel(x = Number(s.eqX) || 0, y = Number(s.eqY) || 0) {
      const bassDb = Math.round(clamp(y, -1, 1) * EQ_MAX_DB);
      const trebleDb = Math.round(clamp(x, -1, 1) * EQ_MAX_DB);
      if ((!x && !y) || (bassDb === 0 && trebleDb === 0)) return 'EQ: Flat';
      const fmt = (/** @type {number} */ n) => (n > 0 ? `+${n}` : String(n));
      return `EQ: Bass ${fmt(bassDb)} · Treble ${fmt(trebleDb)}`;
    }

    function updateEqUI() {
      const x = clamp(Number(s.eqX) || 0, -1, 1);
      const y = clamp(Number(s.eqY) || 0, -1, 1);
      const active = isEqActive();
      el.ambientWidgets?.classList.toggle('eq-active', active);
      if (el.eqPad) {
        const vx = x * Math.sqrt(1 - (y * y) / 2);
        const vy = y * Math.sqrt(1 - (x * x) / 2);
        el.eqPad.classList.toggle('eq-flat', !active);
        el.eqPad.style.setProperty('--eq-x', `${(50 + vx * 42).toFixed(1)}%`);
        el.eqPad.style.setProperty('--eq-y', `${(50 - vy * 42).toFixed(1)}%`);
        el.eqPad.setAttribute('aria-valuetext', formatEqLabel(x, y));
      }
    }

    /**
     * @param {number} rawX
     * @param {number} rawY
     * @param {boolean} [persist]
     */
    function setEq(rawX, rawY, persist = true) {
      const { x, y } = normalizeCoords(rawX, rawY);
      s.eqX = x;
      s.eqY = y;
      if (x !== 0 || y !== 0) lastNonZero = { x, y };
      if ((x !== 0 || y !== 0) && (persist || (el.audio && !el.audio.paused))) {
        if (ensureMainAudioGraph()) applyEqParams();
      } else if (hasMediaSource()) {
        applyEqParams();
      }
      updateEqUI();
      if (persist) ctx.library.savePrefs();
    }

    /** @param {boolean} [persist] */
    function resetEq(persist = true) {
      setEq(0, 0, persist);
    }

    function toggleEqBypass() {
      if (isEqActive()) {
        lastNonZero = { x: Number(s.eqX) || 0, y: Number(s.eqY) || 0 };
        setEq(0, 0, true);
        ctx.ui?.showToast?.('EQ: Flat', 1400);
      } else if (lastNonZero) {
        setEq(lastNonZero.x, lastNonZero.y, true);
        ctx.ui?.showToast?.(formatEqLabel(s.eqX, s.eqY), 1400);
      } else {
        ctx.ui?.showToast?.('EQ: Flat · Swipe clock for 2D EQ', 1800);
      }
    }

    return {
      attach,
      applyEqParams,
      isEqActive,
      formatEqLabel,
      updateEqUI,
      setEq,
      resetEq,
      toggleEqBypass
    };
  }

  ns.eq = {
    EQ_MAX_DB,
    EQ_LOW_FREQ,
    EQ_HIGH_FREQ,
    EQ_DEADZONE,
    EQ_PREAMP_FACTOR,
    createEqController
  };
})();
