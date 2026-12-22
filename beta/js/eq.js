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
  const APERTURE_R = 46;
  const BALL_R = 108;
  const BALL_CLUSTERS = [
    { t0: 0.12, t1: 0.225, count: 10, spread: 0.017, rMin: 0.42, rMax: 0.68, aMin: 0.5, aMax: 1.0 },
    { t0: 0.305, t1: 0.365, count: 6, spread: 0.013, rMin: 0.36, rMax: 0.58, aMin: 0.45, aMax: 0.9 },
    { t0: 0.455, t1: 0.495, count: 4, spread: 0.01, rMin: 0.34, rMax: 0.5, aMin: 0.4, aMax: 0.8 },
    { t0: 0.585, t1: 0.61, count: 3, spread: 0.008, rMin: 0.32, rMax: 0.44, aMin: 0.38, aMax: 0.7 },
    { t0: 0.7, t1: 0.714, count: 2, spread: 0.006, rMin: 0.3, rMax: 0.4, aMin: 0.35, aMax: 0.6 },
    { t0: 0.81, t1: 0.818, count: 1, spread: 0.004, rMin: 0.32, rMax: 0.36, aMin: 0.45, aMax: 0.55 }
  ];

  /**
   * Generate deterministic organic clusters of tiny dots on the unit sphere along the 4 cardinal rays.
   * @returns {{ x: number, y: number, z: number, r: number, a: number }[]}
   */
  function buildBallDots() {
    let seed = 0x5f3759df;
    const rand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    /** @type {readonly [number, number, number, number][]} */
    const rays = [
      [0, 1, 1, 0],
      [0, -1, 1, 0],
      [1, 0, 0, 1],
      [-1, 0, 0, 1]
    ];
    /** @type {{ x: number, y: number, z: number, r: number, a: number }[]} */
    const dots = [];
    for (const [dirX, dirY, perpX, perpY] of rays) {
      for (const clu of BALL_CLUSTERS) {
        const span = clu.t1 - clu.t0;
        const step = clu.count > 1 ? 1 / (clu.count - 1) : 0;
        for (let i = 0; i < clu.count; i++) {
          const baseU = clu.count === 1 ? 0.5 : i * step;
          const jitter = clu.count === 1 ? (rand() - 0.5) * 0.4 : (rand() - 0.5) * step * 0.55;
          const u = clamp(baseU + jitter, 0, 1);
          const t = clu.t0 + u * span;
          const env = 0.35 + 0.65 * Math.sin(u * Math.PI);
          const side = i % 2 === 0 ? 1 : -1;
          const lat = side * (0.15 + 0.85 * rand()) * clu.spread * env;
          const st = Math.sin(t);
          const ct = Math.cos(t);
          const sl = Math.sin(lat);
          const cl = Math.cos(lat);
          dots.push({
            x: cl * st * dirX + sl * perpX,
            y: cl * st * dirY + sl * perpY,
            z: cl * ct,
            r: clu.rMin + (clu.rMax - clu.rMin) * rand(),
            a: clu.aMin + (clu.aMax - clu.aMin) * rand()
          });
        }
      }
    }
    return dots;
  }

  const BALL_DOTS = buildBallDots();

  /**
   * Rotate vector (sx, sy, sz) around unit axis (ax, ay, 0) by angle with cos=c, sin=sn.
   * @param {number} sx
   * @param {number} sy
   * @param {number} sz
   * @param {number} ax
   * @param {number} ay
   * @param {number} c
   * @param {number} sn
   * @param {number} omc
   */
  function rotateVec(sx, sy, sz, ax, ay, c, sn, omc) {
    const dot = ax * sx + ay * sy;
    return {
      x: sx * c + (ay * sz) * sn + ax * dot * omc,
      y: sy * c + (-ax * sz) * sn + ay * dot * omc,
      z: sz * c + (ax * sy - ay * sx) * sn
    };
  }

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
    /** @type {SVGCircleElement[] | null} */
    let ballNodes = null;

    function ensureBallNodes() {
      if (ballNodes) return ballNodes;
      const svg = el.eqPadSvg;
      if (!svg || typeof document === 'undefined' || typeof document.createElementNS !== 'function') return null;
      const nsUri = 'http://www.w3.org/2000/svg';

      const defs = document.createElementNS(nsUri, 'defs');
      const clip = document.createElementNS(nsUri, 'clipPath');
      clip.setAttribute('id', 'eqBallClip');
      const clipCircle = document.createElementNS(nsUri, 'circle');
      clipCircle.setAttribute('cx', '60');
      clipCircle.setAttribute('cy', '60');
      clipCircle.setAttribute('r', String(APERTURE_R));
      clip.appendChild(clipCircle);
      defs.appendChild(clip);

      const group = document.createElementNS(nsUri, 'g');
      group.setAttribute('class', 'eq-ball-dots');
      group.setAttribute('clip-path', 'url(#eqBallClip)');
      /** @type {SVGCircleElement[]} */
      const circles = [];
      for (const p of BALL_DOTS) {
        const c = /** @type {SVGCircleElement} */ (document.createElementNS(nsUri, 'circle'));
        c.setAttribute('r', p.r.toFixed(2));
        c.setAttribute('fill-opacity', p.a.toFixed(2));
        group.appendChild(c);
        circles.push(c);
      }

      svg.append(defs, group);
      ballNodes = circles;
      return ballNodes;
    }

    /**
     * Rotate and project the recessed oversized trackball dot clusters inside the circular clock aperture.
     * @param {number} x
     * @param {number} y
     */
    function renderBall(x, y) {
      const nodes = ensureBallNodes();
      if (!nodes) return;
      const mag = Math.hypot(x, y);
      const rotated = mag > 0.0001;
      let ax = 0;
      let ay = 0;
      let c = 1;
      let sn = 0;
      let omc = 0;
      if (rotated) {
        const theta = Math.min(0.42, mag * 0.32);
        ax = -y / mag;
        ay = x / mag;
        c = Math.cos(theta);
        sn = Math.sin(theta);
        omc = 1 - c;
      }
      for (let i = 0; i < BALL_DOTS.length; i++) {
        const p = BALL_DOTS[i];
        const v = rotated ? rotateVec(p.x, p.y, p.z, ax, ay, c, sn, omc) : p;
        nodes[i].setAttribute('cx', (60 + v.x * BALL_R).toFixed(2));
        nodes[i].setAttribute('cy', (60 - v.y * BALL_R).toFixed(2));
      }
    }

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
      renderBall(x, y);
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
