// @ts-check
(() => {
  'use strict';

  const ns = /** @type {any} */ (window).TapeBeta = /** @type {any} */ (window).TapeBeta || {};
  const { closestEl, isMobileDevice } = ns.utils;
  const jamAudio = ns.jamAudio;

  const LOOP_BARS = 4;
  const CENTER_HOLD_MS = 450;
  const BPM_MIN = 55;
  const BPM_MAX = 160;
  const BPM_DRAG_THRESHOLD_PX = 10;
  const BPM_DRAG_PX_PER_STEP = 6;
  const AUDIO_FADE_OUT_MS = 450;
  const AUDIO_FADE_IN_MS = 650;
  const BG_DOUBLE_TAP_MS = 360;
  const BG_DOUBLE_TAP_MAX_DIST_PX = 36;
  const STRIP_HOLD_MS = 380;
  const FLYOUT_HOVER_OPEN_MS = 140;
  const FLYOUT_HOVER_CLOSE_MS = 180;
  const FLYOUT_HOLD_MS = 280;
  const FLYOUT_IDLE_MS = 10000;
  const SOLO_HIT_FLASH_MS = 115;
  const BPM_FLASH_MS = 1400;
  const PAD_TAP_MAX_DIST_PX = 26;
  const PAD_TAP_DRAG_PX = 12;
  const PAD_TAP_RESET_MS = 2000;
  const PAD_TAP_MIN_TAPS = 3;

  /** @param {number} v */
  const clamp01 = (v) => Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0.5));

  const JAM_BALL_CLUSTERS = [
    { t0: 0.12, t1: 0.225, count: 10, spread: 0.017, rMin: 0.42, rMax: 0.68, aMin: 0.5, aMax: 1.0 },
    { t0: 0.305, t1: 0.365, count: 6, spread: 0.013, rMin: 0.36, rMax: 0.58, aMin: 0.45, aMax: 0.9 },
    { t0: 0.455, t1: 0.495, count: 4, spread: 0.01, rMin: 0.34, rMax: 0.5, aMin: 0.4, aMax: 0.8 },
    { t0: 0.585, t1: 0.61, count: 3, spread: 0.008, rMin: 0.32, rMax: 0.44, aMin: 0.38, aMax: 0.7 },
    { t0: 0.7, t1: 0.714, count: 2, spread: 0.006, rMin: 0.3, rMax: 0.4, aMin: 0.35, aMax: 0.6 },
    { t0: 0.81, t1: 0.818, count: 1, spread: 0.004, rMin: 0.32, rMax: 0.36, aMin: 0.45, aMax: 0.55 }
  ];

  /**
   * Generate deterministic organic dot clusters on a unit sphere along the 4 cardinal rays (matches EQ pad).
   * @returns {{ x: number, y: number, z: number, r: number, a: number }[]}
   */
  function buildJamBallDots() {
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
      for (const clu of JAM_BALL_CLUSTERS) {
        const span = clu.t1 - clu.t0;
        const step = clu.count > 1 ? 1 / (clu.count - 1) : 0;
        for (let i = 0; i < clu.count; i++) {
          const baseU = clu.count === 1 ? 0.5 : i * step;
          const jitter = clu.count === 1 ? (rand() - 0.5) * 0.4 : (rand() - 0.5) * step * 0.55;
          const u = clamp01(baseU + jitter);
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

  const JAM_BALL_DOTS = buildJamBallDots();

  /**
   * Generate a small deterministic organic cluster of micro-dots for the X/Y pad cursor.
   * @returns {{ ox: number, oy: number, r: number, a: number }[]}
   */
  function buildJamCursorDots() {
    let seed = 0x9e3779b9;
    const rand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    /** @type {{ ox: number, oy: number, r: number, a: number }[]} */
    const dots = [{ ox: 0, oy: 0, r: 0.54, a: 1.0 }];
    const rings = [
      { count: 4, dMin: 1.2, dMax: 1.75, rMin: 0.38, rMax: 0.52, aMin: 0.65, aMax: 0.92, offset: 0.2 },
      { count: 6, dMin: 2.2, dMax: 3.1, rMin: 0.26, rMax: 0.40, aMin: 0.34, aMax: 0.60, offset: 0.55 }
    ];
    for (const ring of rings) {
      const step = (Math.PI * 2) / ring.count;
      for (let i = 0; i < ring.count; i++) {
        const ang = ring.offset + i * step + (rand() - 0.5) * step * 0.45;
        const dist = ring.dMin + (ring.dMax - ring.dMin) * rand();
        dots.push({
          ox: Math.cos(ang) * dist,
          oy: Math.sin(ang) * dist,
          r: ring.rMin + (ring.rMax - ring.rMin) * rand(),
          a: ring.aMin + (ring.aMax - ring.aMin) * rand()
        });
      }
    }
    return dots;
  }

  const JAM_CURSOR_DOTS = buildJamCursorDots();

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
  function rotateSphereVec(sx, sy, sz, ax, ay, c, sn, omc) {
    const dot = ax * sx + ay * sy;
    return {
      x: sx * c + (ay * sz) * sn + ax * dot * omc,
      y: sy * c + (-ax * sz) * sn + ay * dot * omc,
      z: sz * c + (ax * sy - ay * sx) * sn
    };
  }

  function getAccentHiRgb() {
    if (typeof getComputedStyle === 'function' && typeof document !== 'undefined' && document.documentElement) {
      const raw = getComputedStyle(document.documentElement).getPropertyValue('--accent-hi-rgb')?.trim();
      if (raw) return raw;
    }
    return '212, 184, 166';
  }

  /** @type {Record<string, string>} */
  const JAM_ICONS = {
    // Melody instruments
    glucophone: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.6"/><path d="M12 5.4a6.6 6.6 0 0 1 2.2.4"/><path d="M12 18.6a6.6 6.6 0 0 1-2.2-.4"/><path d="M5.4 12a6.6 6.6 0 0 1 .4-2.2"/><path d="M18.6 12a6.6 6.6 0 0 1-.4 2.2"/></svg>',
    trumpet: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12h11l6-4v8l-6-4"/><path d="M3 10v4"/><line x1="8" y1="8.5" x2="8" y2="12"/><line x1="10.8" y1="8.5" x2="10.8" y2="12"/><line x1="13.6" y1="8.5" x2="13.6" y2="12"/></svg>',
    saxophone: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4h3l1 12a3.5 3.5 0 0 0 7 0v-3l2.5-1.5"/><circle cx="18.2" cy="11.2" r="2.3"/><line x1="9.6" y1="9" x2="11.6" y2="9"/><line x1="9.9" y1="12.5" x2="11.9" y2="12.5"/></svg>',
    flute: '<svg viewBox="0 0 24 24" aria-hidden="true"><line x1="3.5" y1="18.5" x2="20.5" y2="5.5"/><circle cx="9.2" cy="14.1" r="0.85" fill="currentColor" stroke="none"/><circle cx="12.5" cy="11.6" r="0.85" fill="currentColor" stroke="none"/><circle cx="15.8" cy="9.1" r="0.85" fill="currentColor" stroke="none"/></svg>',
    xylophone: '<svg viewBox="0 0 24 24" aria-hidden="true"><line x1="3" y1="9" x2="21" y2="9"/><line x1="3" y1="15" x2="21" y2="15"/><line x1="6" y1="4.5" x2="6" y2="19.5"/><line x1="10" y1="6" x2="10" y2="18"/><line x1="14" y1="7.5" x2="14" y2="16.5"/><line x1="18" y1="8.8" x2="18" y2="15.2"/></svg>',

    // Action bar
    drumsAction: '<svg viewBox="0 0 24 24" aria-hidden="true"><ellipse cx="12" cy="11" rx="7.5" ry="3.2"/><path d="M4.5 11v6.2c0 1.8 3.4 3.3 7.5 3.3s7.5-1.5 7.5-3.3V11"/><line x1="7" y1="4.5" x2="11" y2="9"/><line x1="17" y1="4.5" x2="13" y2="9"/></svg>',
    accompAction: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5.5" width="17" height="13" rx="2.5"/><line x1="9.2" y1="5.5" x2="9.2" y2="18.5"/><line x1="14.8" y1="5.5" x2="14.8" y2="18.5"/><rect x="7.5" y="5.5" width="3.4" height="6.8" rx="0.8" fill="currentColor" stroke="none"/><rect x="13.1" y="5.5" width="3.4" height="6.8" rx="0.8" fill="currentColor" stroke="none"/></svg>',
    stop: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7.5" y="7.5" width="9" height="9" rx="1.6" fill="currentColor" stroke="none"/></svg>',
    play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 6.2c0-.7.78-1.15 1.4-.8l9.2 5.8c.58.36.58 1.24 0 1.6l-9.2 5.8c-.62.35-1.4-.1-1.4-.8V6.2z" fill="currentColor" stroke="none"/></svg>',

    // Drum presets
    off: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8"/><line x1="6.4" y1="6.4" x2="17.6" y2="17.6"/></svg>',
    shaker: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8.5" y="5" width="7" height="14" rx="3.5" transform="rotate(30 12 12)"/><line x1="5" y1="7" x2="6.6" y2="8.2"/><line x1="17.4" y1="15.8" x2="19" y2="17"/></svg>',
    'kick-shaker': '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9.5" cy="13" r="5.5"/><circle cx="9.5" cy="13" r="1.4" fill="currentColor" stroke="none"/><rect x="16.5" y="5.5" width="4" height="8" rx="2" transform="rotate(18 18.5 9.5)"/></svg>',
    beat: '<svg viewBox="0 0 24 24" aria-hidden="true"><line x1="5" y1="18" x2="5" y2="10"/><line x1="9.7" y1="18" x2="9.7" y2="6"/><line x1="14.3" y1="18" x2="14.3" y2="12"/><line x1="19" y1="18" x2="19" y2="8"/></svg>',

    // Rhythm patterns (groove)
    straight: '<svg viewBox="0 0 24 24" aria-hidden="true"><line x1="3.5" y1="12" x2="20.5" y2="12" opacity="0.35"/><circle cx="5.5" cy="12" r="1.7" fill="currentColor" stroke="none"/><circle cx="9.8" cy="12" r="1.7" fill="currentColor" stroke="none"/><circle cx="14.2" cy="12" r="1.7" fill="currentColor" stroke="none"/><circle cx="18.5" cy="12" r="1.7" fill="currentColor" stroke="none"/></svg>',
    syncopated: '<svg viewBox="0 0 24 24" aria-hidden="true"><polyline points="3.5,14.5 7.5,14.5 10.5,8.5 14.5,14.5 17.5,9.5 20.5,14.5"/><circle cx="10.5" cy="8.5" r="1.5" fill="currentColor" stroke="none"/><circle cx="17.5" cy="9.5" r="1.5" fill="currentColor" stroke="none"/></svg>',
    triplet: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 10.5Q12 4.5 19 10.5"/><circle cx="6.5" cy="15.5" r="1.7" fill="currentColor" stroke="none"/><circle cx="12" cy="15.5" r="1.7" fill="currentColor" stroke="none"/><circle cx="17.5" cy="15.5" r="1.7" fill="currentColor" stroke="none"/></svg>',
    reggae: '<svg viewBox="0 0 24 24" aria-hidden="true"><line x1="3.5" y1="15.5" x2="20.5" y2="15.5" opacity="0.35"/><circle cx="5.5" cy="15.5" r="1.7"/><circle cx="10.5" cy="9.5" r="1.7" fill="currentColor" stroke="none"/><circle cx="14.5" cy="15.5" r="2.1" fill="currentColor" stroke="none"/><circle cx="18.5" cy="9.5" r="1.7" fill="currentColor" stroke="none"/></svg>',

    // Accompaniment timbres
    hammond: '<svg viewBox="0 0 24 24" aria-hidden="true"><line x1="6" y1="6" x2="6" y2="15"/><line x1="10" y1="6" x2="10" y2="18.5"/><line x1="14" y1="6" x2="14" y2="12"/><line x1="18" y1="6" x2="18" y2="16.5"/><circle cx="6" cy="15" r="1.4" fill="currentColor" stroke="none"/><circle cx="10" cy="18.5" r="1.4" fill="currentColor" stroke="none"/><circle cx="14" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="18" cy="16.5" r="1.4" fill="currentColor" stroke="none"/></svg>',
    choir: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12c2.5-3 5.5-3 8 0s5.5 3 8 0"/><path d="M4 7.5c2.5-3 5.5-3 8 0s5.5 3 8 0"/><path d="M4 16.5c2.5-3 5.5-3 8 0s5.5 3 8 0"/></svg>',
    bass: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 9a4.5 4.5 0 1 1 7.6 3.3C12.8 14 10.6 16.2 7 18"/><circle cx="18" cy="8.5" r="1" fill="currentColor" stroke="none"/><circle cx="18" cy="12.5" r="1" fill="currentColor" stroke="none"/></svg>',

    // Bass patterns
    drone: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5.2" cy="12" r="2.2" fill="currentColor" stroke="none"/><line x1="7.5" y1="12" x2="20" y2="12"/></svg>',
    groove: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 15.5h6l4.5-6.5 3.5 6.5" opacity="0.45"/><circle cx="5" cy="15.5" r="1.8" fill="currentColor" stroke="none"/><circle cx="11" cy="15.5" r="1.6" fill="currentColor" stroke="none"/><circle cx="15.5" cy="9" r="1.8" fill="currentColor" stroke="none"/></svg>',
    octave: '<svg viewBox="0 0 24 24" aria-hidden="true"><polyline points="5,16.5 9.8,7.5 14.5,16.5 19.2,7.5" opacity="0.45"/><circle cx="5" cy="16.5" r="1.7" fill="currentColor" stroke="none"/><circle cx="9.8" cy="7.5" r="1.7" fill="currentColor" stroke="none"/><circle cx="14.5" cy="16.5" r="1.7" fill="currentColor" stroke="none"/><circle cx="19.2" cy="7.5" r="1.7" fill="currentColor" stroke="none"/></svg>',

    // Accompaniment patterns
    pad: '<svg viewBox="0 0 24 24" aria-hidden="true"><line x1="4" y1="8" x2="20" y2="8"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="16" x2="20" y2="16"/></svg>',
    pulse: '<svg viewBox="0 0 24 24" aria-hidden="true"><line x1="5.5" y1="6.5" x2="5.5" y2="17.5"/><line x1="9.8" y1="8.8" x2="9.8" y2="15.2"/><line x1="14.2" y1="6.5" x2="14.2" y2="17.5"/><line x1="18.5" y1="8.8" x2="18.5" y2="15.2"/></svg>',
    arp: '<svg viewBox="0 0 24 24" aria-hidden="true"><polyline points="4.5,16.5 9.5,11.5 14.5,7.5 19.5,11.5" opacity="0.45"/><circle cx="4.5" cy="16.5" r="1.7" fill="currentColor" stroke="none"/><circle cx="9.5" cy="11.5" r="1.7" fill="currentColor" stroke="none"/><circle cx="14.5" cy="7.5" r="1.7" fill="currentColor" stroke="none"/><circle cx="19.5" cy="11.5" r="1.7" fill="currentColor" stroke="none"/></svg>',

    // Chord progression presets
    presetCircle: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="4.2"/></svg>',
    presetSquare: '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="4.2" y="4.2" width="7.6" height="7.6" rx="1.2"/></svg>',
    presetDiamond: '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="4.7" y="4.7" width="6.6" height="6.6" rx="0.8" transform="rotate(45 8 8)"/></svg>',
    presetOval: '<svg viewBox="0 0 16 16" aria-hidden="true"><ellipse cx="8" cy="8" rx="5.5" ry="3.5"/></svg>',
    scenesAction: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 17.5V7l10-2v10.5"/><circle cx="6.5" cy="17.5" r="2.5"/><circle cx="16.5" cy="15.5" r="2.5"/></svg>',
    compBattery: '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="2.2" y="4.5" width="10" height="7" rx="1.4"/><path d="M13.8 6.6v2.8M5.2 6.8v2.4M7.8 6.8v2.4"/></svg>',
    compStandby: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 13s-4.6-2.9-4.6-6.2a2.6 2.6 0 0 1 4.6-1.7 2.6 2.6 0 0 1 4.6 1.7C12.6 10.1 8 13 8 13z"/></svg>',
    compVinyl: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="5.5"/><circle cx="8" cy="8" r="1.7"/></svg>',
    compSun: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="2.8"/><path d="M8 2v1.6M8 12.4V14M2 8h1.6M12.4 8H14M3.8 3.8l1.1 1.1M11.1 11.1l1.1 1.1M12.2 3.8l-1.1 1.1M4.9 11.1l-1.1 1.1"/></svg>',
    compSunset: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 10.8h11"/><path d="M4.6 10.8a3.4 3.4 0 0 1 6.8 0"/><path d="M8 4.2v1.4M3.9 6.6l1 1M12.1 6.6l-1 1"/></svg>',
    compLofi: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10.8 11.8A4.6 4.6 0 0 1 6.2 3.4a4.6 4.6 0 1 0 4.6 8.4z"/></svg>',
    close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 5h4.5a1 1 0 0 1 1 1v14"/><line x1="3.5" y1="20" x2="6" y2="20"/><line x1="13" y1="20" x2="20.5" y2="20"/><path d="M13 4.4V20.6a.9.9 0 0 1-1.1.88L6 20V5.4a1.2 1.2 0 0 1 .92-1.17l4.9-1.1A1 1 0 0 1 13 4.4z"/><circle cx="10.4" cy="12.5" r="0.85" fill="currentColor" stroke="none"/></svg>',
    spatialOff: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="2.1"/><ellipse cx="12" cy="12" rx="9" ry="4.2" transform="rotate(-22 12 12)"/><path d="M12 3a9 9 0 0 1 0 18" stroke-dasharray="2.4 2.4" opacity="0.55"/></svg>',
    spatialSpeakers: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 5L6 9H3v6h3l5 4V5z"/><path d="M15.2 8.8a4.5 4.5 0 0 1 0 6.4"/><path d="M18.2 5.8a8.5 8.5 0 0 1 0 12.4"/></svg>',
    spatialHeadphones: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 13a8 8 0 0 1 16 0"/><rect x="3" y="13" width="4" height="7" rx="1.6"/><rect x="17" y="13" width="4" height="7" rx="1.6"/></svg>',
    ambient: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 14c2-3 4-3 6 0s4 3 6 0 3-2 4 0"/><path d="M4 9c2-3 4-3 6 0s4 3 6 0 3-2 4 0"/><path d="M7 18.5c1.5-1.5 3-1.5 4.5 0s3 1.5 4.5 0"/></svg>',
    ambientPurr: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 10.5L6.5 5l4 3h3l4-3L19 10.5a7 7 0 1 1-14 0z"/><circle cx="9.6" cy="13.2" r="0.9" fill="currentColor" stroke="none"/><circle cx="14.4" cy="13.2" r="0.9" fill="currentColor" stroke="none"/></svg>',
    ambientNoise: '<svg viewBox="0 0 24 24" aria-hidden="true"><line x1="5" y1="10" x2="5" y2="14"/><line x1="8.5" y1="7" x2="8.5" y2="17"/><line x1="12" y1="5" x2="12" y2="19"/><line x1="15.5" y1="8.5" x2="15.5" y2="15.5"/><line x1="19" y1="10.5" x2="19" y2="13.5"/></svg>',
    ambientFire: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5c1.8 3.2 5.5 5.4 5.5 9.8a5.5 5.5 0 0 1-11 0c0-2 1-3.8 2.2-5 .2 1.8 1.4 2.5 1.4 2.5.1-2.6.9-5.1 1.9-7.3z"/></svg>',
    keys: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="5" width="20" height="14" rx="2.5"/><path d="M6 9.5h.01M10 9.5h.01M14 9.5h.01M18 9.5h.01M6 12.5h.01M10 12.5h.01M14 12.5h.01M18 12.5h.01M8 15.5h8"/></svg>',
    touch: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="2.2"/><path d="M12 5.5a6.5 6.5 0 0 1 6.5 6.5"/><path d="M5.5 12A6.5 6.5 0 0 1 12 5.5"/><path d="M12 18.5a6.5 6.5 0 0 1-6.5-6.5"/><path d="M18.5 12a6.5 6.5 0 0 1-6.5 6.5"/><path d="M12 2v1.5M12 20.5V22M2 12h1.5M20.5 12H22"/></svg>',
    tempo: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.5 20L10.3 4.8a1.75 1.75 0 0 1 3.4 0L17.5 20H6.5z"/><line x1="12" y1="16.5" x2="17" y2="7.5"/><circle cx="15.1" cy="10.9" r="1.35" fill="currentColor" stroke="none"/></svg>'
  };

  /**
   * @param {any} ctx
   */
  function createJamController(ctx) {
    const { el, ui: { showToast, hideTooltip } } = ctx;

    const engine = jamAudio?.createJamAudioEngine
      ? jamAudio.createJamAudioEngine(() => ctx.sound?.getSharedAudioCtx?.() || null)
      : null;

    let openFlag = false;
    let hotkeysOpen = false;
    let openedFromMeditation = false;
    let wasMainPlaying = false;
    /** @type {number | undefined} */
    let mainFadeTimer;

    let keyId = 'Am';
    /** @type {string[]} */
    let melodyTimbres = ['glucophone'];
    /** @type {string[]} */
    let savedMelodyTimbres = ['glucophone'];
    let lastMelodyTimbre = 'glucophone';
    let soloWasActiveBeforeMute = false;
    let toolsUnlocked = true;
    /** @type {null | 'drums' | 'bass' | 'accomp' | 'scenes' | 'ambient'} */
    let activePanel = null;

    let drumPreset = 'off';
    let lastActiveDrumPreset = 'shaker';
    let rhythmPattern = 'straight';

    let accompEnabled = false;
    let accompDefaultSeeded = false;
    let accompTimbre = 'hammond';
    let accompPattern = 'pad';
    let bassEnabled = false;
    let bassPattern = 'groove';
    /** @type {2 | 4} */
    let beatsPerCell = 2;
    /** @type {Array<string | null>} */
    let grid = [null, null, null, null];
    let lastStripRenderKey = '';

    // X/Y Auto-Solo state (X: density 0..1, Y: melodic center 0..1)
    let xyX = 0.5;
    let xyY = 0.5;
    let autoSoloActive = false;
    let xyPointerId = -1;
    let soloHitActive = false;
    let cachedAccentRgb = '';
    /** @type {number | undefined} */
    let soloHitTimer;
    /** @type {number | undefined} */
    let bpmFlashTimer;

    let bpm = 60;
    let bpmRevealed = false;
    let tempoAutoStarted = false;
    let padDrumsAutoStarted = false;
    let masterVolume = 0.85;
    let spatialMode = 0;
    /** @type {number[]} */
    let tapTimes = [];
    /** @type {number[]} */
    let padTapTimes = [];
    let padTapAnchorX = 0;
    let padTapAnchorY = 0;
    let padPressStartX = 0;
    let padPressStartY = 0;

    let groovePaused = false;
    let savedDrumPreset = 'off';
    let savedBassEnabled = false;
    let savedAccompEnabled = false;
    let savedAutoSoloActive = false;

    let notesHidden = true;
    let currentBar = -1;
    let domReady = false;

    // Background double-tap Clean Mode state
    let lastBgTapMs = 0;
    let lastBgTapX = 0;
    let lastBgTapY = 0;

    // Center hold-to-stop/resume groove & vertical drag BPM state
    /** @type {number | undefined} */
    let centerHoldTimer;
    let centerPointerId = -1;
    let centerStartX = 0;
    let centerStartY = 0;
    let centerDragging = false;
    let centerDragOriginY = 0;
    let centerDragBaseBpm = 60;
    /** @type {ReturnType<typeof snapshotTempoState> | null} */
    let centerTempoSnap = null;

    // Space hold-to-stop/resume groove state
    /** @type {number | undefined} */
    let spaceHoldTimer;
    /** @type {ReturnType<typeof snapshotTempoState> | null} */
    let spaceTempoSnap = null;

    // Flyout hover (desktop), long-tap toggle (touch), and inactivity auto-hide state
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
    /** @type {null | 'drums' | 'bass' | 'accomp' | 'scenes' | 'ambient'} */
    let flyoutMouseHovered = null;
    let ignoreNextBgClick = false;
    let ignoreNextStripOpen = false;
    let suppressNextActionClick = false;

    // Loop strip long-press chord replacement popover state
    let popoverCellIdx = -1;
    /** @type {number | undefined} */
    let stripHoldTimer;
    let stripHoldPointerId = -1;
    let stripHoldStartX = 0;
    let stripHoldStartY = 0;
    let suppressNextStripClick = false;

    // Cached DOM refs
    /** @type {HTMLCanvasElement | null} */
    let xyCanvasEl = null;
    /** @type {HTMLElement | null} */
    let centerBtnEl = null;
    /** @type {HTMLElement | null} */
    let rateBtnEl = null;
    /** @type {HTMLElement | null} */
    let bpmFlashEl = null;
    /** @type {HTMLElement | null} */
    let unlockBarEl = null;
    /** @type {HTMLElement | null} */
    let drumsBtnEl = null;
    /** @type {HTMLElement | null} */
    let grooveToggleBtnEl = null;
    /** @type {HTMLElement | null} */
    let bassBtnEl = null;
    /** @type {HTMLElement | null} */
    let accompBtnEl = null;
    /** @type {HTMLElement | null} */
    let scenesBtnEl = null;
    /** @type {HTMLElement | null} */
    let timelineStripEl = null;
    /** @type {HTMLElement | null} */
    let drumsWrapEl = null;
    /** @type {HTMLElement | null} */
    let bassWrapEl = null;
    /** @type {HTMLElement | null} */
    let accompWrapEl = null;
    /** @type {HTMLElement | null} */
    let scenesWrapEl = null;
    /** @type {HTMLElement | null} */
    let drumsPanelEl = null;
    /** @type {HTMLElement | null} */
    let bassPanelEl = null;
    /** @type {HTMLElement | null} */
    let accompPanelEl = null;
    /** @type {HTMLElement | null} */
    let scenesPanelEl = null;
    /** @type {HTMLElement | null} */
    let ambientWrapEl = null;
    /** @type {HTMLElement | null} */
    let ambientBtnEl = null;
    /** @type {HTMLElement | null} */
    let ambientPanelEl = null;
    /** @type {HTMLElement | null} */
    let volRailEl = null;
    /** @type {HTMLElement | null} */
    let volSliderEl = null;
    /** @type {HTMLElement | null} */
    let volFillEl = null;
    let volPointerId = -1;
    /** @type {HTMLElement | null} */
    let spatialBtnEl = null;
    /** @type {HTMLElement | null} */
    let chordPopoverEl = null;

    function getPrimaryMelodyTimbre() {
      return melodyTimbres[0] || '';
    }

    function hasActiveAutoSolo() {
      return Boolean(autoSoloActive && melodyTimbres.length > 0);
    }

    function hasActiveGroove() {
      if (hasActiveAutoSolo() || drumPreset !== 'off' || bassEnabled) return true;
      return Boolean(accompEnabled && grid.some(Boolean));
    }

    function buildMarkup() {
      const keysHtml = (jamAudio?.JAM_KEYS || [])
        .map((/** @type {any} */ k) => `<button type="button" class="jam-pill jam-key-pill" data-jam-key="${k.id}" aria-pressed="false" aria-label="${k.label}" data-tip="${k.label}"></button>`)
        .join('');

      const timbresHtml = (jamAudio?.MELODY_TIMBRES || [])
        .map((/** @type {any} */ t) => `<button type="button" class="jam-pill jam-icon-pill" data-jam-timbre="${t.id}" aria-label="${t.label}" data-tip="${t.label}">${JAM_ICONS[t.id] || ''}</button>`)
        .join('');

      const rhythmHtml = (jamAudio?.RHYTHM_PATTERNS || [])
        .map((/** @type {any} */ r) => `<button type="button" class="jam-pill jam-icon-pill" data-jam-pattern="${r.id}" aria-label="${r.label}" data-tip="${r.label}">${JAM_ICONS[r.id] || ''}</button>`)
        .join('');

      const bassPatternsHtml = (jamAudio?.BASS_PATTERN_MODES || [])
        .map((/** @type {any} */ b) => `<button type="button" class="jam-pill jam-icon-pill" data-jam-bass-pattern="${b.id}" aria-label="${b.label}" data-tip="${b.label}">${JAM_ICONS[b.id] || ''}</button>`)
        .join('');

      const accompPatternsHtml = (jamAudio?.ACCOMP_PATTERNS || [])
        .map((/** @type {any} */ a) => `<button type="button" class="jam-pill jam-icon-pill" data-jam-accomp-pattern="${a.id}" aria-label="${a.label}" data-tip="${a.label}">${JAM_ICONS[a.id] || ''}</button>`)
        .join('');

      const chordsHtml = (jamAudio?.getTransposedChords?.(keyId) || [])
        .map((/** @type {any} */ c) => `
          <button type="button" class="jam-chord-chip" data-chord="${c.id}" data-quality="${c.quality}" style="--chord-color:${c.color};--chord-bg:${c.bg};--chord-border:${c.border};">
            <span class="jam-chord-label">${c.name}</span>
          </button>`)
        .join('');

      /** @type {Record<string, string>} */
      const PRESET_ICONS = {
        circle: JAM_ICONS.presetCircle,
        square: JAM_ICONS.presetSquare,
        diamond: JAM_ICONS.presetDiamond,
        oval: JAM_ICONS.presetOval
      };
      const presetsHtml = (jamAudio?.CHORD_PRESETS || [])
        .map((/** @type {any} */ p) => `<button type="button" class="jam-preset-btn" data-jam-preset="${p.id}" aria-label="${p.label}" data-tip="${p.label}">${PRESET_ICONS[p.id] || ''}</button>`)
        .join('');

      /** @type {Record<string, string>} */
      const COMP_ICONS = {
        battery: JAM_ICONS.compBattery,
        standby: JAM_ICONS.compStandby,
        vinyl: JAM_ICONS.compVinyl,
        sun: JAM_ICONS.compSun,
        sunset: JAM_ICONS.compSunset,
        lofi: JAM_ICONS.compLofi
      };
      const compsHtml = (jamAudio?.JAM_COMPOSITIONS || [])
        .map((/** @type {any} */ c) => `<button type="button" class="jam-preset-btn" data-jam-comp="${c.id}" aria-pressed="false" aria-label="${c.label}" data-tip="${c.label}">${COMP_ICONS[c.id] || ''}</button>`)
        .join('');

      return `
        <div class="jam-stage-row">
          <div class="jam-orbit-stage">
            <div class="jam-xy-wrap">
              <canvas class="jam-xy-canvas" id="jamXyCanvas" width="320" height="320" role="application" aria-label="Auto-Solo X/Y Pad · Y Pitch · X Density"></canvas>
              <span class="jam-bpm-flash" id="jamBpmFlash" aria-hidden="true">${bpm}</span>
              <svg class="jam-timeline-strip" id="jamTimelineStrip" viewBox="0 0 200 200" aria-hidden="true"></svg>
              <div class="jam-chord-popover" id="jamChordPopover" role="dialog" aria-label="Replace Chord">${chordsHtml}</div>
            </div>
            <div class="jam-top-bar">
              <div class="jam-key-row" id="jamKeyRow" role="group" aria-label="Key">${keysHtml}</div>
              <button type="button" class="jam-bpm-btn" id="jamCenter" aria-label="Tempo ${bpm} BPM · Drag ↕ · Hold: Stop/Resume" data-tip="Tempo ${bpm} BPM · Drag ↕ · Hold: Stop/Resume">${JAM_ICONS.tempo}</button>
              <button type="button" class="jam-rate-btn" id="jamRateBtn" aria-label="Chord length: ½ bar (2 beats)" data-tip="Chord length: ½ bar (2 beats)" aria-hidden="true" aria-pressed="false">½</button>
            </div>
            <div class="jam-side-col jam-unlock-col unlocked" id="jamUnlockBar">
              <button type="button" class="jam-action-btn jam-groove-toggle" id="jamGrooveToggleBtn" aria-label="Stop or Resume Groove" data-tip="Stop Groove">${JAM_ICONS.stop}</button>
              <div class="jam-action-wrap" id="jamScenesWrap" data-jam-flyout-wrap="scenes">
                <button type="button" class="jam-action-btn" id="jamScenesBtn" aria-expanded="false" aria-label="Compositions" data-tip="Compositions">${JAM_ICONS.scenesAction}</button>
                <div class="jam-panel jam-flyout" id="jamScenesPanel" role="region" aria-label="Compositions">
                  <div class="jam-pill-group">${compsHtml}</div>
                </div>
              </div>
              <div class="jam-action-wrap" id="jamDrumsWrap" data-jam-flyout-wrap="drums">
                <button type="button" class="jam-action-btn" id="jamDrumsBtn" aria-expanded="false" aria-label="Drums · Hold: Groove" data-tip="Drums · Hold: Groove">${JAM_ICONS.drumsAction}</button>
                <div class="jam-panel jam-flyout" id="jamDrumsPanel" role="region" aria-label="Groove">
                  <div class="jam-pill-group">${rhythmHtml}</div>
                </div>
              </div>
              <div class="jam-action-wrap" id="jamBassWrap" data-jam-flyout-wrap="bass">
                <button type="button" class="jam-action-btn" id="jamBassBtn" aria-expanded="false" aria-pressed="false" aria-label="Bass (S) · Hold: Pattern" data-tip="Bass (S) · Hold: Pattern">${JAM_ICONS.bass}</button>
                <div class="jam-panel jam-flyout" id="jamBassPanel" role="region" aria-label="Bass Pattern">
                  <div class="jam-pill-group">${bassPatternsHtml}</div>
                </div>
              </div>
              <div class="jam-action-wrap" id="jamAccompWrap" data-jam-flyout-wrap="accomp">
                <button type="button" class="jam-action-btn" id="jamAccompBtn" aria-expanded="false" aria-label="Accompaniment · Hold: Presets" data-tip="Accompaniment · Hold: Presets">${JAM_ICONS.accompAction}</button>
                <div class="jam-panel jam-flyout" id="jamAccompPanel" role="region" aria-label="Chord Presets">
                  <div class="jam-pill-group">${accompPatternsHtml}</div>
                  <span class="jam-timbre-sep" aria-hidden="true"></span>
                  <div class="jam-pill-group">${presetsHtml}</div>
                </div>
              </div>
            </div>
            <div class="jam-side-col" id="jamTimbreRow" role="group" aria-label="Instrument">${timbresHtml}</div>
          </div>
        </div>
        <button type="button" class="jam-exit-btn" id="jamExitBtn" aria-label="Exit Jam Mode (Esc)" data-tip="Exit Jam Mode (Esc)">${JAM_ICONS.close}</button>
        <div class="jam-bottom-bar" id="jamBottomBar" role="group" aria-label="Output Controls">
          <div class="jam-action-wrap jam-ambient-wrap" id="jamAmbientWrap" data-jam-flyout-wrap="ambient">
            <button type="button" class="jam-spatial-btn jam-ambient-btn" id="jamAmbientBtn" aria-expanded="false" aria-pressed="false" aria-label="Ambient · Hold: Layers" data-tip="Ambient · Hold: Layers">${JAM_ICONS.ambient}</button>
            <div class="jam-panel jam-flyout jam-flyout-up" id="jamAmbientPanel" role="region" aria-label="Ambient Sounds">
              <div class="jam-pill-group">
                <button type="button" class="jam-pill jam-icon-pill" data-jam-ambient="purr" aria-pressed="false" aria-label="Purr" data-tip="Purr">${JAM_ICONS.ambientPurr}</button>
                <button type="button" class="jam-pill jam-icon-pill" data-jam-ambient="noise" aria-pressed="false" aria-label="White Noise" data-tip="White Noise">${JAM_ICONS.ambientNoise}</button>
                <button type="button" class="jam-pill jam-icon-pill" data-jam-ambient="fire" aria-pressed="false" aria-label="Fire" data-tip="Fire">${JAM_ICONS.ambientFire}</button>
              </div>
            </div>
          </div>
          <div class="jam-vol-rail" id="jamVolRail">
            <div class="jam-vol-strip" id="jamVolSlider" role="slider" tabindex="0" aria-label="Jam Volume" data-tip="Drag or Scroll Volume" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(masterVolume * 100)}">
              <div class="jam-vol-fill" id="jamVolFill" style="width:${Math.round(masterVolume * 100)}%"></div>
            </div>
          </div>
          <button type="button" class="jam-spatial-btn" id="jamSpatialBtn" aria-label="Spatial: Off" data-tip="Spatial: Off" aria-pressed="false">${JAM_ICONS.spatialOff}</button>
        </div>
        <button type="button" class="jam-hotkeys-btn" id="jamHotkeysBtn" aria-label="Jam Hotkeys (. or /)" data-tip="Jam Hotkeys (. or /)" aria-expanded="false">
          <span class="info-ico" id="jamHotkeysKeysIco">${JAM_ICONS.keys}</span>
          <span class="info-ico" id="jamHotkeysTouchIco" hidden>${JAM_ICONS.touch}</span>
        </button>
        <div class="jam-hotkeys-modal" id="jamHotkeysModal" role="dialog" aria-modal="true" aria-label="Jam Hotkeys" aria-hidden="true">
          <div class="jam-hotkeys-card">
            <div class="sheet-modal-header">
              <span class="sheet-modal-title" id="jamHotkeysTitle">Jam Hotkeys</span>
              <button type="button" class="qr-close-btn" id="jamHotkeysCloseBtn" aria-label="Close">×</button>
            </div>
            <div class="hotkeys-body">
              <div class="hotkeys-grid" id="jamHotkeysGrid"></div>
            </div>
          </div>
        </div>
      `;
    }

    /**
     * Draw circular 3D dotted trackball-sphere X/Y Auto-Solo pad strictly on demand (event-driven, flat fills only).
     */
    function drawXyCanvas() {
      const canvas = xyCanvasEl;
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
      const dx = xyX * 2 - 1;
      const dy = xyY * 2 - 1;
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
      const soloOn = hasActiveAutoSolo();
      const accentRgb = cachedAccentRgb || (cachedAccentRgb = getAccentHiRgb());

      g.clearRect(0, 0, w, h);

      // Forward-facing dotted sphere clusters clipped to the circular aperture
      const canClip = typeof g.save === 'function' && typeof g.clip === 'function' && typeof g.restore === 'function';
      if (canClip) {
        g.save();
        g.beginPath();
        g.arc(cx, cy, Math.max(0, apertureR - 1), 0, Math.PI * 2);
        g.clip();
      }
      const baseAlpha = soloHitActive ? 0.46 : soloOn ? 0.32 : 0.22;
      const radiusBoost = soloHitActive ? 1.12 : 1;
      const dotRadiusScale = dotScale * radiusBoost;
      const maxDotDist = Math.max(0, apertureR - 1);
      const maxDotDistSq = maxDotDist * maxDotDist;
      for (let i = 0; i < JAM_BALL_DOTS.length; i++) {
        const p = JAM_BALL_DOTS[i];
        const v = rotated ? rotateSphereVec(p.x, p.y, p.z, ax, ay, c, sn, omc) : p;
        if (v.z <= 0) continue;
        const dotX = cx + v.x * ballR;
        const dotY = cy - v.y * ballR;
        const vx = dotX - cx;
        const vy = dotY - cy;
        if (vx * vx + vy * vy > maxDotDistSq) continue;
        g.fillStyle = `rgba(${accentRgb}, ${(p.a * baseAlpha).toFixed(3)})`;
        g.beginPath();
        g.arc(dotX, dotY, p.r * dotRadiusScale, 0, Math.PI * 2);
        g.fill();
      }
      if (canClip) g.restore();

      // Subtle axis hints (hidden in Clean Mode)
      if (!notesHidden) {
        g.fillStyle = `rgba(${accentRgb}, 0.34)`;
        g.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
        g.fillText('↑', cx - 3, cy - apertureR + 18);
        g.fillText('→', cx + apertureR - 18, cy + 4);
      }

      // Position cluster clamped inside circular aperture
      const maxPosR = Math.max(0, apertureR - 14);
      const clampedMag = Math.min(1, mag);
      const px = rotated ? cx + (dx / mag) * clampedMag * maxPosR : cx;
      const py = rotated ? cy - (dy / mag) * clampedMag * maxPosR : cy;

      // Organic micro-dot cluster at active position
      const cursorAlpha = soloHitActive ? 0.62 : soloOn ? 0.40 : 0.22;
      const cursorSpread = dotScale * (soloHitActive ? 1.14 : 1);
      const cursorR = dotScale * (soloHitActive ? 1.12 : 1);
      for (let i = 0; i < JAM_CURSOR_DOTS.length; i++) {
        const d = JAM_CURSOR_DOTS[i];
        g.fillStyle = `rgba(${accentRgb}, ${(d.a * cursorAlpha).toFixed(3)})`;
        g.beginPath();
        g.arc(px + d.ox * cursorSpread, py + d.oy * cursorSpread, d.r * cursorR, 0, Math.PI * 2);
        g.fill();
      }
    }

    function clearSoloHitTimer() {
      if (soloHitTimer !== undefined) {
        clearTimeout(soloHitTimer);
        soloHitTimer = undefined;
      }
    }

    function handleSoloNote() {
      if (!openFlag) return;
      clearSoloHitTimer();
      soloHitActive = true;
      drawXyCanvas();
      soloHitTimer = window.setTimeout(() => {
        soloHitTimer = undefined;
        soloHitActive = false;
        if (openFlag) drawXyCanvas();
      }, SOLO_HIT_FLASH_MS);
    }

    function syncSequencerConfig() {
      engine?.setConfig?.({
        bpm,
        keyId,
        masterVolume,
        spatialMode,
        melodyTimbre: getPrimaryMelodyTimbre(),
        melodyTimbres: [...melodyTimbres],
        drumPreset,
        rhythmPattern,
        accompEnabled,
        accompTimbre,
        accompPattern,
        bassEnabled,
        bassPattern,
        autoSoloEnabled: hasActiveAutoSolo(),
        autoSoloX: xyX,
        autoSoloY: xyY,
        beatsPerCell,
        loopBars: LOOP_BARS,
        grid,
        onStep: handleSeqStep,
        onSoloNote: handleSoloNote
      });
      if (openFlag) engine?.syncRunning?.();
      else engine?.stopAll?.();
    }

    /** @param {{ barIdx: number, cellIdx?: number, stepIdx: number, beatIdx: number, isDownbeat: boolean, isCellStart?: boolean }} info */
    function handleSeqStep(info) {
      if (!openFlag) return;
      if (info.isCellStart || info.isDownbeat) {
        currentBar = info.cellIdx ?? info.barIdx;
        syncPlayingBarUI();
      }
    }

    function syncPlayingBarUI() {
      const cells = el.jamOverlay?.querySelectorAll?.('.jam-strip-cell') || [];
      for (const cell of cells) {
        const idx = Number(cell.getAttribute('data-cell'));
        cell.classList.toggle('playing', currentBar >= 0 && idx === (currentBar % LOOP_BARS));
      }
    }

    /**
     * @param {HTMLElement | null} btn
     * @param {string} iconKey
     */
    function setBtnIcon(btn, iconKey) {
      if (!btn || btn.getAttribute('data-icon') === iconKey) return;
      btn.setAttribute('data-icon', iconKey);
      btn.innerHTML = JAM_ICONS[iconKey] || '';
    }

    function syncTopControlsUI() {
      const overlay = el.jamOverlay;
      if (!overlay) return;
      overlay.classList.toggle('notes-hidden', notesHidden);
      overlay.classList.toggle('has-panel', toolsUnlocked && activePanel !== null);

      const keyBtns = overlay.querySelectorAll?.('[data-jam-key]') || [];
      for (const btn of keyBtns) {
        const active = btn.getAttribute('data-jam-key') === keyId;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', String(active));
      }

      const timbreBtns = overlay.querySelectorAll?.('[data-jam-timbre]') || [];
      for (const btn of timbreBtns) {
        const active = melodyTimbres.includes(btn.getAttribute('data-jam-timbre') || '');
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', String(active));
      }

      const patBtns = overlay.querySelectorAll?.('[data-jam-pattern]') || [];
      for (const btn of patBtns) {
        const active = btn.getAttribute('data-jam-pattern') === rhythmPattern;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', String(active));
      }

      const bassPatBtns = overlay.querySelectorAll?.('[data-jam-bass-pattern]') || [];
      for (const btn of bassPatBtns) {
        const active = btn.getAttribute('data-jam-bass-pattern') === bassPattern;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', String(active));
      }

      const accompPatBtns = overlay.querySelectorAll?.('[data-jam-accomp-pattern]') || [];
      for (const btn of accompPatBtns) {
        const active = btn.getAttribute('data-jam-accomp-pattern') === accompPattern;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', String(active));
      }

      if (rateBtnEl) {
        const showRate = Boolean(toolsUnlocked && grid.some(Boolean));
        const fullBar = beatsPerCell === 4;
        const rateTip = fullBar ? 'Chord length: 1 bar (4 beats)' : 'Chord length: ½ bar (2 beats)';
        rateBtnEl.textContent = fullBar ? '1' : '½';
        rateBtnEl.classList.toggle('visible', showRate);
        rateBtnEl.setAttribute('aria-hidden', String(!showRate));
        rateBtnEl.setAttribute('aria-pressed', String(fullBar));
        rateBtnEl.setAttribute('aria-label', rateTip);
        rateBtnEl.setAttribute('data-tip', rateTip);
      }

      const presetBtns = overlay.querySelectorAll?.('[data-jam-preset]') || [];
      const presetsList = jamAudio?.CHORD_PRESETS || [];
      for (const btn of presetBtns) {
        const pid = btn.getAttribute('data-jam-preset');
        const preset = presetsList.find((/** @type {any} */ p) => p.id === pid);
        const matches = Boolean(preset && preset.chords.length === LOOP_BARS && preset.chords.every((/** @type {string} */ cid, /** @type {number} */ i) => grid[i] === cid));
        btn.classList.toggle('active', matches);
        btn.setAttribute('aria-pressed', String(matches));
      }

      if (centerBtnEl) {
        const bpmTip = `Tempo ${bpm} BPM · Drag ↕ · Hold: Stop/Resume`;
        centerBtnEl.setAttribute('aria-label', bpmTip);
        centerBtnEl.setAttribute('data-tip', bpmTip);
      }
      if (bpmFlashEl) {
        bpmFlashEl.textContent = String(bpm);
      }
      syncVolStripUI();
      if (spatialBtnEl) {
        const spMeta = (jamAudio?.SPATIAL_MODES || []).find((/** @type {any} */ m) => m.id === spatialMode)
          || { id: 0, label: 'Spatial: Off' };
        const spIcon = spatialMode === 1 ? 'spatialSpeakers' : spatialMode === 2 ? 'spatialHeadphones' : 'spatialOff';
        spatialBtnEl.classList.toggle('active', spatialMode > 0);
        spatialBtnEl.setAttribute('aria-pressed', String(spatialMode > 0));
        spatialBtnEl.setAttribute('aria-label', spMeta.label);
        spatialBtnEl.setAttribute('data-tip', spMeta.label);
        setBtnIcon(spatialBtnEl, spIcon);
      }

      const grooveActive = hasActiveGroove();
      if (unlockBarEl) unlockBarEl.classList.toggle('unlocked', toolsUnlocked);
      if (grooveToggleBtnEl) {
        const showToggle = grooveActive || groovePaused;
        grooveToggleBtnEl.classList.toggle('visible', showToggle);
        grooveToggleBtnEl.classList.toggle('paused', !grooveActive && groovePaused);
        setBtnIcon(grooveToggleBtnEl, grooveActive ? 'stop' : 'play');
        const tip = grooveActive ? 'Stop Groove (Hold Space / Enter)' : 'Resume Groove (Hold Space / Enter)';
        grooveToggleBtnEl.setAttribute('data-tip', tip);
        grooveToggleBtnEl.setAttribute('aria-label', tip);
      }
      if (drumsBtnEl) {
        const drumOn = drumPreset !== 'off';
        const drumMeta = (jamAudio?.DRUM_PRESETS || []).find((/** @type {any} */ d) => d.id === drumPreset);
        const drumTip = drumOn ? `Drums: ${drumMeta ? drumMeta.label : drumPreset} · Hold: Groove` : 'Drums · Hold: Groove';
        drumsBtnEl.classList.toggle('active', drumOn);
        setBtnIcon(drumsBtnEl, drumOn && JAM_ICONS[drumPreset] ? drumPreset : 'drumsAction');
        drumsBtnEl.setAttribute('data-tip', drumTip);
        drumsBtnEl.setAttribute('aria-label', drumTip);
        drumsBtnEl.setAttribute('aria-expanded', String(activePanel === 'drums'));
      }
      if (bassBtnEl) {
        const bassMeta = (jamAudio?.BASS_PATTERN_MODES || []).find((/** @type {any} */ b) => b.id === bassPattern);
        const bassTip = bassEnabled ? `Bass: ${bassMeta ? bassMeta.label : bassPattern} · Hold: Pattern` : 'Bass (S) · Hold: Pattern';
        bassBtnEl.classList.toggle('active', bassEnabled);
        bassBtnEl.setAttribute('aria-pressed', String(bassEnabled));
        bassBtnEl.setAttribute('data-tip', bassTip);
        bassBtnEl.setAttribute('aria-label', bassTip);
        bassBtnEl.setAttribute('aria-expanded', String(activePanel === 'bass'));
      }
      if (accompBtnEl) {
        const accompOn = accompEnabled && grid.some(Boolean);
        const accompMeta = (jamAudio?.ACCOMP_TIMBRES || []).find((/** @type {any} */ a) => a.id === accompTimbre);
        const accompTip = accompEnabled ? `Accomp: ${accompMeta ? accompMeta.label : accompTimbre} · Hold: Presets` : 'Accompaniment · Hold: Presets';
        accompBtnEl.classList.toggle('active', accompOn);
        setBtnIcon(accompBtnEl, accompEnabled && JAM_ICONS[accompTimbre] ? accompTimbre : 'accompAction');
        accompBtnEl.setAttribute('data-tip', accompTip);
        accompBtnEl.setAttribute('aria-label', accompTip);
        accompBtnEl.setAttribute('aria-expanded', String(activePanel === 'accomp'));
      }
      const matchedComp = accompEnabled ? jamAudio?.findMatchingComposition?.(grid, LOOP_BARS) : null;
      const compBtns = overlay.querySelectorAll?.('[data-jam-comp]') || [];
      for (const btn of compBtns) {
        const active = Boolean(matchedComp && btn.getAttribute('data-jam-comp') === matchedComp.id);
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', String(active));
      }

      if (scenesBtnEl) {
        const sceneTip = matchedComp ? `Composition: ${matchedComp.name}` : 'Compositions';
        scenesBtnEl.classList.toggle('active', Boolean(matchedComp));
        scenesBtnEl.setAttribute('data-tip', sceneTip);
        scenesBtnEl.setAttribute('aria-label', sceneTip);
        scenesBtnEl.setAttribute('aria-expanded', String(activePanel === 'scenes'));
      }
      const amb = getAmbientFlags();
      const ambBtns = overlay.querySelectorAll?.('[data-jam-ambient]') || [];
      for (const btn of ambBtns) {
        const kind = btn.getAttribute('data-jam-ambient');
        const active = kind === 'purr' ? amb.purr : kind === 'noise' ? amb.noise : kind === 'fire' ? amb.fire : false;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', String(active));
      }
      if (ambientBtnEl) {
        const names = [];
        if (amb.purr) names.push('Purr');
        if (amb.noise) names.push('Noise');
        if (amb.fire) names.push('Fire');
        const ambIcon = names.length === 1
          ? (amb.purr ? 'ambientPurr' : amb.noise ? 'ambientNoise' : 'ambientFire')
          : 'ambient';
        const ambTip = names.length ? `Ambient: ${names.join(' + ')} · Hold: Layers` : 'Ambient · Hold: Layers';
        ambientBtnEl.classList.toggle('active', amb.any);
        ambientBtnEl.setAttribute('aria-pressed', String(amb.any));
        ambientBtnEl.setAttribute('aria-expanded', String(activePanel === 'ambient'));
        ambientBtnEl.setAttribute('aria-label', ambTip);
        ambientBtnEl.setAttribute('data-tip', ambTip);
        setBtnIcon(ambientBtnEl, ambIcon);
      }

      const drumsOpen = toolsUnlocked && activePanel === 'drums';
      const bassOpen = toolsUnlocked && activePanel === 'bass';
      const accompOpen = toolsUnlocked && activePanel === 'accomp';
      const scenesOpen = toolsUnlocked && activePanel === 'scenes';
      const ambientOpen = toolsUnlocked && activePanel === 'ambient';
      if (drumsPanelEl) drumsPanelEl.classList.toggle('open', drumsOpen);
      if (bassPanelEl) bassPanelEl.classList.toggle('open', bassOpen);
      if (accompPanelEl) accompPanelEl.classList.toggle('open', accompOpen);
      if (scenesPanelEl) scenesPanelEl.classList.toggle('open', scenesOpen);
      if (ambientPanelEl) ambientPanelEl.classList.toggle('open', ambientOpen);
      if (drumsWrapEl) drumsWrapEl.classList.toggle('flyout-open', drumsOpen);
      if (bassWrapEl) bassWrapEl.classList.toggle('flyout-open', bassOpen);
      if (accompWrapEl) accompWrapEl.classList.toggle('flyout-open', accompOpen);
      if (scenesWrapEl) scenesWrapEl.classList.toggle('flyout-open', scenesOpen);
      if (ambientWrapEl) ambientWrapEl.classList.toggle('flyout-open', ambientOpen);
    }

    function syncChordLabels() {
      const overlay = el.jamOverlay;
      if (!overlay) return;
      const chords = jamAudio?.getTransposedChords?.(keyId) || [];
      for (const c of chords) {
        const chip = overlay.querySelector?.(`.jam-chord-chip[data-chord="${c.id}"]`);
        if (!chip) continue;
        chip.classList.toggle('selected', popoverCellIdx >= 0 && grid[popoverCellIdx] === c.id);
        const lbl = chip.querySelector?.('.jam-chord-label');
        if (lbl) lbl.textContent = c.name;
      }
    }

    function renderGridAndStrip() {
      if (!timelineStripEl) return;
      const hasChords = grid.some(Boolean);
      const showStrip = toolsUnlocked && hasChords;
      const renderKey = `${showStrip}|${keyId}|${popoverCellIdx}|${grid.join(',')}`;
      const wasOpen = timelineStripEl.classList.contains('open');
      timelineStripEl.setAttribute('aria-hidden', String(!showStrip));
      if (!showStrip) {
        timelineStripEl.classList.remove('open');
        if (!wasOpen && lastStripRenderKey !== renderKey) timelineStripEl.innerHTML = '';
        lastStripRenderKey = renderKey;
        return;
      }
      if (renderKey === lastStripRenderKey && wasOpen) {
        syncPlayingBarUI();
        return;
      }
      lastStripRenderKey = renderKey;
      const arcR = 131;
      const labelR = 131;
      const startDeg = 212;
      const stepDeg = 16;
      const padDeg = 3.2;
      const pt = (/** @type {number} */ deg, /** @type {number} */ r) => {
        const rad = ((deg - 90) * Math.PI) / 180;
        return [100 + r * Math.cos(rad), 100 + r * Math.sin(rad)];
      };
      let html = '';
      for (let i = 0; i < LOOP_BARS; i++) {
        const chord = jamAudio?.getChordById?.(keyId, grid[i]);
        const style = chord
          ? ` style="--chord-color:${chord.color};--chord-bg:${chord.bg};--chord-border:${chord.border};"`
          : '';
        const playing = currentBar >= 0 && i === (currentBar % LOOP_BARS);
        const editing = i === popoverCellIdx;
        const a1 = startDeg - i * stepDeg - padDeg;
        const a2 = startDeg - (i + 1) * stepDeg + padDeg;
        const [x1, y1] = pt(a1, arcR);
        const [x2, y2] = pt(a2, arcR);
        const [lx, ly] = pt((a1 + a2) / 2, labelR);
        const segD = `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${arcR} ${arcR} 0 0 0 ${x2.toFixed(2)} ${y2.toFixed(2)}`;
        html += `<g class="jam-strip-cell${chord ? ' filled' : ''}${playing ? ' playing' : ''}${editing ? ' editing' : ''}" data-cell="${i}" data-quality="${chord ? chord.quality : ''}"${style} role="button" tabindex="0" aria-label="Bar ${i + 1}${chord ? ': ' + chord.name : ''}">
          <path class="jam-strip-hit" d="${segD}"/>
          <path class="jam-strip-seg" d="${segD}"/>
          <text class="jam-cell-label" x="${lx.toFixed(2)}" y="${ly.toFixed(2)}" text-anchor="middle" dominant-baseline="central">${chord ? chord.name : ''}</text>
        </g>`;
      }
      timelineStripEl.innerHTML = html;
      if (!wasOpen) timelineStripEl.classList.add('open');
    }

    function snapshotTempoState() {
      return {
        tapTimes: tapTimes.slice(),
        bpm,
        bpmRevealed,
        tempoAutoStarted,
        drumPreset,
        activePanel
      };
    }

    /** @param {ReturnType<typeof snapshotTempoState> | null} snap */
    function restoreTempoState(snap) {
      if (!snap) return;
      tapTimes = snap.tapTimes;
      bpm = snap.bpm;
      bpmRevealed = snap.bpmRevealed;
      tempoAutoStarted = snap.tempoAutoStarted;
      drumPreset = snap.drumPreset;
      activePanel = snap.activePanel;
    }

    function cancelCenterHold() {
      if (centerHoldTimer !== undefined) {
        clearTimeout(centerHoldTimer);
        centerHoldTimer = undefined;
      }
      centerPointerId = -1;
      centerDragging = false;
      centerBtnEl?.classList?.remove('dragging-bpm');
    }

    function cancelStripHold() {
      if (stripHoldTimer !== undefined) {
        clearTimeout(stripHoldTimer);
        stripHoldTimer = undefined;
      }
      stripHoldPointerId = -1;
    }

    /** @param {number} cellIdx */
    function openChordPopover(cellIdx) {
      if (!Number.isInteger(cellIdx) || cellIdx < 0 || cellIdx >= LOOP_BARS) return;
      popoverCellIdx = cellIdx;
      chordPopoverEl?.classList?.add('open');
      syncChordLabels();
      renderGridAndStrip();
    }

    function closeChordPopover() {
      if (popoverCellIdx === -1 && !chordPopoverEl?.classList?.contains('open')) return;
      popoverCellIdx = -1;
      chordPopoverEl?.classList?.remove('open');
      syncChordLabels();
      renderGridAndStrip();
    }

    /**
     * Set X (density) and Y (melodic pitch center) in [0..1].
     * @param {number} nextX
     * @param {number} nextY
     * @param {{ activate?: boolean, preview?: boolean }} [opts]
     */
    function setXy(nextX, nextY, { activate = true, preview = false } = {}) {
      xyX = clamp01(nextX);
      xyY = clamp01(nextY);
      if (activate) {
        if (melodyTimbres.length === 0) {
          melodyTimbres = [lastMelodyTimbre || 'glucophone'];
          savedMelodyTimbres = [...melodyTimbres];
        }
        autoSoloActive = true;
        soloWasActiveBeforeMute = false;
        groovePaused = false;
      }
      if (preview && jamAudio && melodyTimbres.length > 0) {
        const scale = jamAudio.getScaleNotes?.(keyId) || [];
        if (scale.length > 0) {
          const primary = getPrimaryMelodyTimbre();
          const idx = Math.max(0, Math.min(scale.length - 1, Math.round(xyY * (scale.length - 1))));
          if (jamAudio.isSustainTimbre?.(primary)) {
            engine?.playMelodyNote?.(scale[idx].midi, primary, undefined, 0.72, 1.25, { legato: true });
          } else {
            engine?.playMelodyNote?.(scale[idx].midi, primary, undefined, 0.72);
          }
          handleSoloNote();
        }
      }
      syncTopControlsUI();
      syncSequencerConfig();
      drawXyCanvas();
    }

    /**
     * Nudge X/Y coordinates via keyboard arrow keys.
     * @param {number} dx
     * @param {number} dy
     */
    function nudgeXy(dx, dy) {
      setXy(xyX + dx, xyY + dy, { activate: true, preview: false });
    }

    function stopAutoSolo() {
      autoSoloActive = false;
      clearSoloHitTimer();
      soloHitActive = false;
      syncTopControlsUI();
      syncSequencerConfig();
      drawXyCanvas();
    }

    function readPlayerVolume() {
      if (ctx.state?.isMuted) return 0;
      const cur = Number(ctx.state?.curVolume);
      return Number.isFinite(cur) ? Math.round(clamp01(cur) * 100) / 100 : masterVolume;
    }

    function syncVolStripUI() {
      const pct = Math.round(masterVolume * 100);
      if (volFillEl?.style) volFillEl.style.width = `${pct}%`;
      if (volSliderEl) {
        volSliderEl.setAttribute('aria-valuenow', String(pct));
        volSliderEl.classList?.toggle('spatial-on', spatialMode === 1);
        volSliderEl.classList?.toggle('spatial-hrtf', spatialMode === 2);
      }
    }

    /** @param {number} vol */
    function syncVolumeFromPlayer(vol) {
      const clamped = Math.round(clamp01(Number.isFinite(Number(vol)) ? Number(vol) : 0.85) * 100) / 100;
      masterVolume = clamped;
      syncVolStripUI();
      engine?.setMasterVolume?.(masterVolume);
    }

    /**
     * @param {number} nextVol
     * @param {{ syncPlayer?: boolean, persist?: boolean }} [opts]
     */
    function setMasterVolume(nextVol, { syncPlayer = true, persist = false } = {}) {
      const clamped = Math.round(clamp01(Number.isFinite(Number(nextVol)) ? Number(nextVol) : 0.85) * 100) / 100;
      masterVolume = clamped;
      syncVolStripUI();
      engine?.setMasterVolume?.(masterVolume);
      if (!syncPlayer) return;
      if (mainFadeTimer === undefined && (!el.audio || el.audio.paused) && typeof ctx.player?.setVolume === 'function') {
        ctx.player.setVolume(masterVolume, persist);
      } else if (ctx.state) {
        ctx.state.curVolume = masterVolume;
        ctx.state.isMuted = false;
        const pct = Math.round(masterVolume * 100);
        if (el.volFill?.style) el.volFill.style.height = `${pct}%`;
        el.volStrip?.setAttribute?.('aria-valuenow', String(pct));
        if (persist) ctx.library?.savePrefs?.();
      }
    }

    /** @param {number} delta */
    function adjustMasterVolume(delta) {
      setMasterVolume(masterVolume + (Number(delta) || 0), { syncPlayer: true, persist: true });
      showToast?.(`Volume: ${Math.round(masterVolume * 100)}%`, 900);
    }

    /** @param {number} mode */
    function setSpatialMode(mode) {
      spatialMode = mode === 1 || mode === 2 ? mode : 0;
      engine?.setSpatialMode?.(spatialMode);
      syncTopControlsUI();
    }

    function cycleSpatialMode() {
      const next = (spatialMode + 1) % 3;
      setSpatialMode(next);
      const label = (jamAudio?.SPATIAL_MODES || []).find((/** @type {any} */ m) => m.id === next)?.label || 'Spatial: Off';
      showToast?.(label, 1200);
    }

    function clearBpmFlash() {
      if (bpmFlashTimer !== undefined) {
        clearTimeout(bpmFlashTimer);
        bpmFlashTimer = undefined;
      }
      bpmFlashEl?.classList?.remove('show');
    }

    /** @param {number} [durationMs] */
    function showBpmFlash(durationMs = BPM_FLASH_MS) {
      if (bpmFlashTimer !== undefined) {
        clearTimeout(bpmFlashTimer);
        bpmFlashTimer = undefined;
      }
      if (!bpmFlashEl) return;
      bpmFlashEl.textContent = String(bpm);
      bpmFlashEl.classList?.add('show');
      if (durationMs > 0) {
        bpmFlashTimer = window.setTimeout(() => {
          bpmFlashTimer = undefined;
          bpmFlashEl?.classList?.remove('show');
        }, durationMs);
      }
    }

    /** @param {number} nextBpm */
    function setBpm(nextBpm) {
      if (typeof nextBpm !== 'number' || !Number.isFinite(nextBpm)) return;
      bpm = Math.max(BPM_MIN, Math.min(BPM_MAX, Math.round(nextBpm)));
      bpmRevealed = true;
      showBpmFlash(centerDragging ? 0 : BPM_FLASH_MS);
      syncTopControlsUI();
      syncSequencerConfig();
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
        (nowMs - padTapTimes[padTapTimes.length - 1]) <= PAD_TAP_RESET_MS &&
        Math.hypot(x - padTapAnchorX, y - padTapAnchorY) <= PAD_TAP_MAX_DIST_PX;
      if (!sameSpot) {
        padTapAnchorX = x;
        padTapAnchorY = y;
        padTapTimes = [nowMs];
        return;
      }
      padTapTimes.push(nowMs);
      if (padTapTimes.length > 8) padTapTimes = padTapTimes.slice(-8);
      if (padTapTimes.length >= PAD_TAP_MIN_TAPS) {
        const nextBpm = jamAudio?.computeTapTempoBpm?.(padTapTimes, {
          minBpm: BPM_MIN,
          maxBpm: BPM_MAX,
          resetMs: PAD_TAP_RESET_MS
        });
        if (typeof nextBpm === 'number') {
          bpm = nextBpm;
          bpmRevealed = true;
          showBpmFlash(BPM_FLASH_MS);
        }
      }
    }

    /** @param {number} [nowMs] */
    function tapCenter(nowMs = performance.now()) {
      padTapTimes = [];
      tapTimes.push(nowMs);
      if (tapTimes.length > 8) tapTimes = tapTimes.slice(-8);
      const nextBpm = jamAudio?.computeTapTempoBpm?.(tapTimes);
      if (typeof nextBpm === 'number') {
        bpm = nextBpm;
        bpmRevealed = true;
        if (!tempoAutoStarted) {
          tempoAutoStarted = true;
          if (drumPreset === 'off' && !groovePaused) drumPreset = 'shaker';
        }
        syncTopControlsUI();
        renderGridAndStrip();
        syncSequencerConfig();
      }
      showBpmFlash(BPM_FLASH_MS);
      engine?.playTapPulse?.();
    }

    function cancelSpaceHold() {
      if (spaceHoldTimer !== undefined) {
        clearTimeout(spaceHoldTimer);
        spaceHoldTimer = undefined;
      }
    }

    function pressSpaceTempo() {
      cancelSpaceHold();
      spaceTempoSnap = snapshotTempoState();
      tapCenter(performance.now());
      if (hasActiveGroove() || groovePaused) {
        spaceHoldTimer = window.setTimeout(() => {
          spaceHoldTimer = undefined;
          restoreTempoState(spaceTempoSnap);
          spaceTempoSnap = null;
          toggleGroove();
        }, CENTER_HOLD_MS);
      }
    }

    function releaseSpaceTempo() {
      cancelSpaceHold();
    }

    function toggleGroove() {
      if (hasActiveGroove()) {
        savedDrumPreset = drumPreset;
        savedBassEnabled = bassEnabled;
        savedAccompEnabled = accompEnabled;
        savedAutoSoloActive = hasActiveAutoSolo();
        drumPreset = 'off';
        bassEnabled = false;
        accompEnabled = false;
        autoSoloActive = false;
        soloWasActiveBeforeMute = false;
        clearSoloHitTimer();
        soloHitActive = false;
        groovePaused = true;
        currentBar = -1;
        syncPlayingBarUI();
        syncTopControlsUI();
        syncSequencerConfig();
        drawXyCanvas();
      } else if (groovePaused) {
        drumPreset = savedDrumPreset;
        bassEnabled = savedBassEnabled;
        accompEnabled = savedAccompEnabled;
        autoSoloActive = savedAutoSoloActive;
        soloWasActiveBeforeMute = false;
        groovePaused = false;
        syncTopControlsUI();
        syncSequencerConfig();
        drawXyCanvas();
      }
    }

    /** @param {boolean} on */
    function setBassEnabled(on) {
      bassEnabled = Boolean(on);
      if (bassEnabled) groovePaused = false;
      else if (!hasActiveGroove()) groovePaused = false;
      syncTopControlsUI();
      syncSequencerConfig();
    }

    /** @param {boolean} [announce] */
    function toggleBass(announce = false) {
      setBassEnabled(!bassEnabled);
      if (announce) showToast?.(bassEnabled ? 'Bass: ON' : 'Bass: OFF', 1200);
    }

    /** @param {string} nextKeyId */
    function setKey(nextKeyId) {
      const valid = jamAudio?.JAM_KEYS?.some((/** @type {any} */ k) => k.id === nextKeyId);
      if (!valid) return;
      keyId = nextKeyId;
      syncTopControlsUI();
      syncChordLabels();
      renderGridAndStrip();
      syncSequencerConfig();
      drawXyCanvas();
    }

    /** @param {string} nextTimbre */
    function setMelodyTimbre(nextTimbre) {
      if (!nextTimbre) {
        melodyTimbres = [];
        soloWasActiveBeforeMute = autoSoloActive;
        autoSoloActive = false;
        clearSoloHitTimer();
        soloHitActive = false;
        if (!hasActiveGroove()) groovePaused = false;
        syncTopControlsUI();
        syncSequencerConfig();
        drawXyCanvas();
        return;
      }
      const valid = jamAudio?.MELODY_TIMBRES?.some((/** @type {any} */ t) => t.id === nextTimbre);
      if (!valid) return;
      melodyTimbres = [nextTimbre];
      savedMelodyTimbres = [...melodyTimbres];
      lastMelodyTimbre = nextTimbre;
      if (soloWasActiveBeforeMute) {
        autoSoloActive = true;
        soloWasActiveBeforeMute = false;
        groovePaused = false;
      }
      syncTopControlsUI();
      syncSequencerConfig();
      drawXyCanvas();
    }

    /** @param {string[]} nextList */
    function setMelodyTimbres(nextList) {
      const validIds = new Set((jamAudio?.MELODY_TIMBRES || []).map((/** @type {any} */ t) => t.id));
      const picked = new Set((Array.isArray(nextList) ? nextList : []).filter((id) => validIds.has(id)));
      const ordered = (jamAudio?.MELODY_TIMBRES || []).map((/** @type {any} */ t) => t.id).filter((/** @type {string} */ id) => picked.has(id));
      melodyTimbres = ordered;
      if (ordered.length === 0) {
        soloWasActiveBeforeMute = autoSoloActive;
        autoSoloActive = false;
        clearSoloHitTimer();
        soloHitActive = false;
        if (!hasActiveGroove()) groovePaused = false;
      } else {
        savedMelodyTimbres = [...ordered];
        lastMelodyTimbre = ordered[ordered.length - 1];
        if (soloWasActiveBeforeMute) {
          autoSoloActive = true;
          soloWasActiveBeforeMute = false;
          groovePaused = false;
        }
      }
      syncTopControlsUI();
      syncSequencerConfig();
      drawXyCanvas();
    }

    function toggleMelodyTimbres() {
      if (melodyTimbres.length > 0) {
        savedMelodyTimbres = [...melodyTimbres];
        setMelodyTimbres([]);
        showToast?.('Solo: Off', 1200);
      } else {
        const restore = savedMelodyTimbres.length > 0
          ? [...savedMelodyTimbres]
          : [lastMelodyTimbre || 'glucophone'];
        setMelodyTimbres(restore);
        const list = jamAudio?.MELODY_TIMBRES || [];
        const labels = restore.map((id) => list.find((/** @type {any} */ t) => t.id === id)?.label || id);
        showToast?.(labels.join(' + '), 1200);
      }
    }

    /** @param {string} timbreId */
    function toggleMelodyTimbre(timbreId) {
      const valid = jamAudio?.MELODY_TIMBRES?.some((/** @type {any} */ t) => t.id === timbreId);
      if (!valid) return;
      if (melodyTimbres.includes(timbreId)) {
        const next = melodyTimbres.filter((id) => id !== timbreId);
        setMelodyTimbres(next);
      } else {
        setMelodyTimbres([...melodyTimbres, timbreId]);
      }
    }

    /** @param {string} nextPreset */
    function setDrumPreset(nextPreset) {
      const valid = jamAudio?.DRUM_PRESETS?.some((/** @type {any} */ d) => d.id === nextPreset);
      if (!valid) return;
      drumPreset = nextPreset;
      if (nextPreset !== 'off') {
        lastActiveDrumPreset = nextPreset;
        groovePaused = false;
      } else if (!hasActiveGroove()) {
        groovePaused = false;
      }
      syncTopControlsUI();
      renderGridAndStrip();
      syncSequencerConfig();
    }

    /** @param {string} nextPattern */
    function setRhythmPattern(nextPattern) {
      const valid = jamAudio?.RHYTHM_PATTERNS?.some((/** @type {any} */ r) => r.id === nextPattern);
      if (!valid) return;
      rhythmPattern = nextPattern;
      syncTopControlsUI();
      syncSequencerConfig();
    }

    /** @param {string} nextPattern */
    function setBassPattern(nextPattern) {
      const valid = jamAudio?.BASS_PATTERN_MODES?.some((/** @type {any} */ b) => b.id === nextPattern);
      if (!valid) return;
      bassPattern = nextPattern;
      bassEnabled = true;
      groovePaused = false;
      syncTopControlsUI();
      syncSequencerConfig();
    }

    /** @param {string} nextPattern */
    function setAccompPattern(nextPattern) {
      const valid = jamAudio?.ACCOMP_PATTERNS?.some((/** @type {any} */ a) => a.id === nextPattern);
      if (!valid) return;
      accompPattern = nextPattern;
      seedDefaultAccompIfNeeded();
      accompEnabled = true;
      groovePaused = false;
      syncTopControlsUI();
      renderGridAndStrip();
      syncSequencerConfig();
    }

    function seedDefaultAccompIfNeeded() {
      if (accompDefaultSeeded) return false;
      accompDefaultSeeded = true;
      if (!grid.some(Boolean)) {
        const def = jamAudio?.CHORD_PRESETS?.[0]?.chords || ['i', 'VI', 'III', 'VII'];
        grid = def.slice(0, LOOP_BARS);
      }
      return true;
    }

    /** @param {string} presetId */
    function applyChordPreset(presetId) {
      const preset = (jamAudio?.CHORD_PRESETS || []).find((/** @type {any} */ p) => p.id === presetId);
      if (!preset || !Array.isArray(preset.chords)) return;
      grid = preset.chords.slice(0, LOOP_BARS);
      while (grid.length < LOOP_BARS) grid.push(null);
      accompDefaultSeeded = true;
      accompEnabled = true;
      groovePaused = false;
      cancelStripHold();
      closeChordPopover();
      syncTopControlsUI();
      renderGridAndStrip();
      syncSequencerConfig();
    }

    /** @param {string} compId */
    function applyComposition(compId) {
      const comp = (jamAudio?.JAM_COMPOSITIONS || []).find((/** @type {any} */ c) => c.id === compId);
      if (!comp) return;
      if (comp.keyId && jamAudio?.JAM_KEYS?.some((/** @type {any} */ k) => k.id === comp.keyId)) {
        keyId = comp.keyId;
      }
      if (typeof comp.bpm === 'number' && Number.isFinite(comp.bpm)) {
        bpm = Math.max(BPM_MIN, Math.min(BPM_MAX, Math.round(comp.bpm)));
        bpmRevealed = true;
        showBpmFlash(BPM_FLASH_MS);
      }
      beatsPerCell = comp.beatsPerCell === 4 ? 4 : 2;
      grid = comp.chords.slice(0, LOOP_BARS);
      while (grid.length < LOOP_BARS) grid.push(null);
      accompDefaultSeeded = true;
      accompEnabled = Boolean(comp.accompEnabled);
      if (comp.accompTimbre) accompTimbre = comp.accompTimbre;
      if (comp.accompPattern) accompPattern = comp.accompPattern;
      drumPreset = comp.drumPreset || 'off';
      if (drumPreset !== 'off') lastActiveDrumPreset = drumPreset;
      if (comp.rhythmPattern) rhythmPattern = comp.rhythmPattern;
      bassEnabled = Boolean(comp.bassEnabled);
      if (comp.bassPattern) bassPattern = comp.bassPattern;
      const validIds = new Set((jamAudio?.MELODY_TIMBRES || []).map((/** @type {any} */ t) => t.id));
      const picked = (Array.isArray(comp.melodyTimbres) ? comp.melodyTimbres : []).filter((id) => validIds.has(id));
      if (picked.length > 0) {
        melodyTimbres = picked;
        savedMelodyTimbres = [...picked];
        lastMelodyTimbre = picked[picked.length - 1];
      }
      xyX = clamp01(comp.xyX);
      xyY = clamp01(comp.xyY);
      autoSoloActive = true;
      soloWasActiveBeforeMute = false;
      groovePaused = false;
      padTapTimes = [];
      cancelStripHold();
      closeChordPopover();
      syncTopControlsUI();
      syncChordLabels();
      renderGridAndStrip();
      syncSequencerConfig();
      drawXyCanvas();
      showToast?.(comp.name, 1400);
      if (activePanel !== null) resetFlyoutIdleTimer();
    }

    /** @param {string} nextTimbre */
    function setAccompTimbre(nextTimbre) {
      const valid = jamAudio?.ACCOMP_TIMBRES?.some((/** @type {any} */ a) => a.id === nextTimbre);
      if (!valid) return;
      accompTimbre = nextTimbre;
      seedDefaultAccompIfNeeded();
      accompEnabled = true;
      groovePaused = false;
      syncTopControlsUI();
      renderGridAndStrip();
      syncSequencerConfig();
    }

    /** @param {boolean} on */
    function setAccompEnabled(on) {
      accompEnabled = Boolean(on);
      if (accompEnabled) {
        seedDefaultAccompIfNeeded();
        groovePaused = false;
      } else if (!hasActiveGroove()) {
        groovePaused = false;
      }
      syncTopControlsUI();
      renderGridAndStrip();
      syncSequencerConfig();
    }

    /** @param {2 | 4} beats */
    function setBeatsPerCell(beats) {
      beatsPerCell = beats === 4 ? 4 : 2;
      syncTopControlsUI();
      syncSequencerConfig();
    }

    /**
     * @param {number} idx
     * @param {string | null} chordId
     */
    function setGridCell(idx, chordId) {
      if (!Number.isInteger(idx) || idx < 0 || idx >= LOOP_BARS) return;
      if (chordId !== null && !jamAudio?.getChordById?.(keyId, chordId)) return;
      if (chordId !== null) accompDefaultSeeded = true;
      grid[idx] = chordId;
      syncTopControlsUI();
      renderGridAndStrip();
      syncSequencerConfig();
    }

    /**
     * @param {number} fromIdx
     * @param {number} toIdx
     */
    function swapGridCells(fromIdx, toIdx) {
      if (!Number.isInteger(fromIdx) || !Number.isInteger(toIdx)) return;
      if (fromIdx < 0 || fromIdx >= LOOP_BARS || toIdx < 0 || toIdx >= LOOP_BARS) return;
      if (fromIdx === toIdx) return;
      const tmp = grid[fromIdx];
      grid[fromIdx] = grid[toIdx];
      grid[toIdx] = tmp;
      syncTopControlsUI();
      renderGridAndStrip();
      syncSequencerConfig();
    }

    /** @param {boolean} [force] */
    function toggleNotesHidden(force) {
      notesHidden = force === undefined ? !notesHidden : Boolean(force);
      if (notesHidden) hideTooltip?.();
      syncTopControlsUI();
      drawXyCanvas();
    }

    function getAmbientFlags() {
      const st = ctx.state;
      const purr = Boolean(st?.ambient?.purr?.on);
      const noise = Boolean(st?.bgNoiseOn);
      const fire = Boolean(st?.ambient?.fire?.on);
      return { purr, noise, fire, any: purr || noise || fire };
    }

    function toggleAmbientAll() {
      ctx.sound?.toggleAllAmbient?.({ fadeMs: 600 });
      syncTopControlsUI();
    }

    /** @param {'purr' | 'noise' | 'fire'} kind */
    function toggleAmbientLayer(kind) {
      const flags = getAmbientFlags();
      if (kind === 'noise') ctx.sound?.setBgNoise?.(!flags.noise);
      else if (kind === 'purr') ctx.sound?.setAmbient?.('purr', !flags.purr);
      else if (kind === 'fire') ctx.sound?.setAmbient?.('fire', !flags.fire);
      syncTopControlsUI();
    }

    /** @param {null | 'drums' | 'bass' | 'accomp' | 'scenes' | 'ambient'} panel */
    function openPanel(panel) {
      cancelStripHold();
      closeChordPopover();
      activePanel = activePanel === panel ? null : panel;
      if (activePanel !== null) resetFlyoutIdleTimer();
      else clearFlyoutIdleTimer();
      syncTopControlsUI();
      renderGridAndStrip();
    }

    function cycleKey() {
      const keys = jamAudio?.JAM_KEYS || [];
      if (!keys.length) return;
      const idx = keys.findIndex((/** @type {any} */ k) => k.id === keyId);
      const next = keys[(idx + 1) % keys.length];
      setKey(next.id);
      showToast?.(`Key: ${next.label}`, 1200);
    }

    function cycleMelodyTimbre() {
      const list = jamAudio?.MELODY_TIMBRES || [];
      if (!list.length) return;
      const cur = getPrimaryMelodyTimbre() || lastMelodyTimbre;
      const idx = list.findIndex((/** @type {any} */ t) => t.id === cur);
      const next = list[(idx + 1) % list.length];
      setMelodyTimbre(next.id);
      showToast?.(next.label, 1200);
    }

    function cycleDrumPreset() {
      const list = (jamAudio?.DRUM_PRESETS || []).filter((/** @type {any} */ d) => d.id !== 'off');
      if (!list.length) return;
      const idx = list.findIndex((/** @type {any} */ d) => d.id === drumPreset);
      const next = idx === -1 ? list[0] : list[(idx + 1) % list.length];
      setDrumPreset(next.id);
      showToast?.(`Drums: ${next.label}`, 1200);
    }

    function cycleDrumPresetWithOff() {
      const list = jamAudio?.DRUM_PRESETS || [];
      if (!list.length) return;
      const idx = list.findIndex((/** @type {any} */ d) => d.id === drumPreset);
      const next = list[(idx + 1) % list.length];
      setDrumPreset(next.id);
    }

    function disableDrums() {
      setDrumPreset('off');
      showToast?.('Drums: Off', 1200);
    }

    function toggleDrums() {
      if (drumPreset !== 'off') {
        disableDrums();
      } else {
        const target = lastActiveDrumPreset || 'shaker';
        const meta = (jamAudio?.DRUM_PRESETS || []).find((/** @type {any} */ d) => d.id === target);
        setDrumPreset(target);
        showToast?.(`Drums: ${meta ? meta.label : target}`, 1200);
      }
    }

    function cycleRhythmPattern() {
      const list = jamAudio?.RHYTHM_PATTERNS || [];
      if (!list.length) return;
      const idx = list.findIndex((/** @type {any} */ r) => r.id === rhythmPattern);
      const next = list[(idx + 1) % list.length];
      setRhythmPattern(next.id);
      showToast?.(`Groove: ${next.label}`, 1200);
    }

    function cycleAccompTimbre() {
      const list = jamAudio?.ACCOMP_TIMBRES || [];
      if (!list.length) return;
      if (!accompEnabled) {
        const cur = list.find((/** @type {any} */ a) => a.id === accompTimbre) || list[0];
        setAccompTimbre(cur.id);
        showToast?.(`Accompaniment: ${cur.label}`, 1200);
        return;
      }
      const idx = list.findIndex((/** @type {any} */ a) => a.id === accompTimbre);
      const next = idx === -1 ? list[0] : list[(idx + 1) % list.length];
      setAccompTimbre(next.id);
      showToast?.(`Accompaniment: ${next.label}`, 1200);
    }

    function cycleAccompTimbreWithOff() {
      if (!accompEnabled) {
        setAccompTimbre('hammond');
      } else if (accompTimbre === 'hammond') {
        setAccompTimbre('choir');
      } else {
        setAccompEnabled(false);
      }
    }

    function disableAccomp() {
      setAccompEnabled(false);
      showToast?.('Accompaniment: Off', 1200);
    }

    function toggleAccomp() {
      if (accompEnabled) {
        disableAccomp();
      } else {
        const meta = (jamAudio?.ACCOMP_TIMBRES || []).find((/** @type {any} */ a) => a.id === accompTimbre);
        setAccompEnabled(true);
        showToast?.(`Accompaniment: ${meta ? meta.label : accompTimbre}`, 1200);
      }
    }

    function clearFlyoutIdleTimer() {
      if (flyoutIdleTimer !== undefined) {
        clearTimeout(flyoutIdleTimer);
        flyoutIdleTimer = undefined;
      }
    }

    function resetFlyoutIdleTimer() {
      clearFlyoutIdleTimer();
      if (activePanel === null || flyoutMouseHovered === activePanel) return;
      flyoutIdleTimer = window.setTimeout(() => {
        flyoutIdleTimer = undefined;
        if (activePanel !== null && flyoutMouseHovered !== activePanel) openPanel(null);
      }, FLYOUT_IDLE_MS);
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
      if (activePanel === null) return false;
      if (closestEl(target, '.jam-flyout')) return true;
      const triggerSel = activePanel === 'drums'
        ? '#jamDrumsBtn'
        : activePanel === 'bass'
          ? '#jamBassBtn'
          : activePanel === 'scenes'
            ? '#jamScenesBtn'
            : activePanel === 'ambient'
              ? '#jamAmbientBtn'
              : '#jamAccompBtn';
      return Boolean(closestEl(target, triggerSel));
    }

    /** @param {any} target */
    function isBgTarget(target) {
      return !closestEl(target, '.jam-xy-wrap, .jam-top-bar, .jam-side-col, .jam-panel, .jam-flyout, .jam-chord-popover, .jam-timeline-strip, .jam-hotkeys-modal, #jamBottomBar, #jamExitBtn, #jamHotkeysBtn, button, input');
    }

    function renderJamHotkeys() {
      const mobile = Boolean(isMobileDevice ? isMobileDevice() : window.matchMedia?.('(pointer: coarse)')?.matches);
      const keysIco = el.jamOverlay?.querySelector('#jamHotkeysKeysIco');
      const touchIco = el.jamOverlay?.querySelector('#jamHotkeysTouchIco');
      const btn = el.jamOverlay?.querySelector('#jamHotkeysBtn');
      const titleEl = el.jamOverlay?.querySelector('#jamHotkeysTitle');
      const modal = el.jamOverlay?.querySelector('#jamHotkeysModal');
      const gridEl = el.jamOverlay?.querySelector('#jamHotkeysGrid');
      if (keysIco) keysIco.hidden = mobile;
      if (touchIco) touchIco.hidden = !mobile;
      const label = mobile ? 'Jam Gestures' : 'Jam Hotkeys (. or /)';
      const title = mobile ? 'Jam Gestures' : 'Jam Hotkeys';
      btn?.setAttribute('aria-label', label);
      btn?.setAttribute('data-tip', label);
      if (titleEl) titleEl.textContent = title;
      modal?.setAttribute('aria-label', title);
      if (!gridEl) return;

      const sections = mobile
        ? [
            { title: 'X/Y Pad & Tempo', keys: [
              ['Drag Y ↕', 'Pitch center'],
              ['Drag X ↔', 'Note density'],
              ['Release', 'Keep auto-solo'],
              ['Tap BPM', 'Tap tempo'],
              ['3× tap spot', 'Tap tempo'],
              ['Drag BPM ↕', 'Fine-tune BPM'],
              ['Hold BPM', 'Play / Stop']
            ]},
            { title: 'Rhythm & Controls', keys: [
              ['Right icons', 'Multi-select / mute'],
              ['Left icons', 'Drums · Bass · Acc'],
              ['Note icon', 'Compositions'],
              ['Hold left', 'Groove / presets'],
              ['Hold chord', 'Replace chord'],
              ['2× tap bg', 'Clean Mode'],
              ['Bottom-left', 'Exit Jam'],
              ['Bottom-right', 'Jam Gestures']
            ]}
          ]
        : [
            { title: 'Auto-Solo & Tempo', keys: [
              ['↑ / ↓', 'Pitch center'],
              ['← / →', 'Note density'],
              ['Space', 'Tap · hold: play'],
              ['P / Enter', 'Play / Pause'],
              ['I', 'Instrument'],
              ['Shift+I', 'Solo on/off'],
              ['Click icon', 'Layer / mute solo'],
              ['K', 'Key A / C / E']
            ]},
            { title: 'Rhythm & Backing', keys: [
              ['D', 'Cycle drums'],
              ['Shift+D', 'Drums on/off'],
              ['G', 'Groove pattern'],
              ['S', 'Bass on/off'],
              ['A', 'Accompaniment'],
              ['Shift+A', 'Accomp on/off']
            ]},
            { title: 'View & Mouse', keys: [
              ['N', 'Clean Mode'],
              ['Shift+S', 'Spatial mode'],
              ['Alt+↑ / ↓', 'Jam volume'],
              ['. / /', 'Jam hotkeys'],
              ['Esc', 'Close / Exit'],
              ['Shift+J', 'Exit Jam'],
              ['Drag pad', 'Pitch ↕ · Density ↔'],
              ['3× tap pad', 'Tap tempo'],
              ['Drag BPM', 'Fine-tune BPM ↕'],
              ['Hover left', 'Groove / presets'],
              ['Note icon', 'Compositions'],
              ['Hold chord', 'Replace chord'],
              ['RMB / 2× bg', 'Clean Mode']
            ]}
          ];

      let html = '';
      for (const section of sections) {
        html += `<div class="hotkeys-section"><div class="hotkeys-section-title">${section.title}</div><div class="hotkeys-items">`;
        for (const [key, desc] of section.keys) {
          html += `<div class="hotkeys-item"><span class="hotkeys-key">${key}</span><span class="hotkeys-desc">${desc}</span></div>`;
        }
        html += '</div></div>';
      }
      gridEl.innerHTML = html;
    }

    /** @param {boolean} next */
    function setHotkeysOpen(next) {
      hotkeysOpen = Boolean(next);
      if (hotkeysOpen) {
        openPanel(null);
        closeChordPopover();
        renderJamHotkeys();
      }
      const modal = el.jamOverlay?.querySelector('#jamHotkeysModal');
      const btn = el.jamOverlay?.querySelector('#jamHotkeysBtn');
      modal?.classList.toggle('open', hotkeysOpen);
      modal?.setAttribute('aria-hidden', String(!hotkeysOpen));
      btn?.classList.toggle('open', hotkeysOpen);
      btn?.setAttribute('aria-expanded', String(hotkeysOpen));
    }

    function toggleHotkeys() {
      setHotkeysOpen(!hotkeysOpen);
    }

    function closeHotkeys() {
      if (!hotkeysOpen) return;
      setHotkeysOpen(false);
    }

    /** @param {PointerEvent} e */
    function updateXyFromPointer(e, preview) {
      const canvas = xyCanvasEl;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect?.() || { left: 0, top: 0, width: canvas.width || 320, height: canvas.height || 320 };
      const w = rect.width > 0 ? rect.width : 320;
      const h = rect.height > 0 ? rect.height : 320;
      const nx = clamp01((e.clientX - rect.left) / w);
      const ny = clamp01(1 - (e.clientY - rect.top) / h);
      setXy(nx, ny, { activate: true, preview });
    }

    function bindDomEvents() {
      const overlay = el.jamOverlay;
      if (!overlay) return;

      overlay.addEventListener('pointerdown', (/** @type {PointerEvent} */ e) => {
        if (activePanel === null) return;
        if (isInsideActiveFlyoutOrTrigger(e.target)) {
          resetFlyoutIdleTimer();
          return;
        }
        if (isBgTarget(e.target)) ignoreNextBgClick = true;
        if (activePanel === 'accomp' && closestEl(e.target, '.jam-strip-cell')) ignoreNextStripOpen = true;
        openPanel(null);
      });

      overlay.addEventListener('contextmenu', (/** @type {Event} */ e) => {
        e.preventDefault();
        if (isBgTarget(e.target)) toggleNotesHidden();
      });

      overlay.addEventListener('click', (/** @type {MouseEvent} */ e) => {
        if (!isBgTarget(e.target)) lastBgTapMs = 0;

        if (closestEl(e.target, '#jamExitBtn')) { close(); return; }
        if (closestEl(e.target, '#jamSpatialBtn')) { cycleSpatialMode(); return; }
        if (closestEl(e.target, '#jamHotkeysBtn')) { toggleHotkeys(); return; }
        if (closestEl(e.target, '#jamHotkeysCloseBtn')) { closeHotkeys(); return; }
        if (hotkeysOpen && closestEl(e.target, '.jam-hotkeys-modal') && !closestEl(e.target, '.jam-hotkeys-card')) {
          closeHotkeys();
          return;
        }
        if (closestEl(e.target, '.jam-hotkeys-card')) return;

        const keyBtn = closestEl(e.target, '[data-jam-key]');
        if (keyBtn) { setKey(keyBtn.getAttribute('data-jam-key') || 'Am'); return; }

        const timbreBtn = closestEl(e.target, '[data-jam-timbre]');
        if (timbreBtn) { toggleMelodyTimbre(timbreBtn.getAttribute('data-jam-timbre') || ''); return; }

        if (closestEl(e.target, '#jamDrumsBtn')) {
          if (suppressNextActionClick) { suppressNextActionClick = false; return; }
          cycleDrumPresetWithOff();
          if (activePanel !== null) resetFlyoutIdleTimer();
          return;
        }
        if (closestEl(e.target, '#jamGrooveToggleBtn')) { toggleGroove(); return; }
        if (closestEl(e.target, '#jamBassBtn')) {
          if (suppressNextActionClick) { suppressNextActionClick = false; return; }
          toggleBass(false);
          if (activePanel !== null) resetFlyoutIdleTimer();
          return;
        }
        if (closestEl(e.target, '#jamAccompBtn')) {
          if (suppressNextActionClick) { suppressNextActionClick = false; return; }
          cycleAccompTimbreWithOff();
          if (activePanel !== null) resetFlyoutIdleTimer();
          return;
        }
        if (closestEl(e.target, '#jamScenesBtn')) {
          openPanel('scenes');
          return;
        }
        if (closestEl(e.target, '#jamAmbientBtn')) {
          if (suppressNextActionClick) { suppressNextActionClick = false; return; }
          toggleAmbientAll();
          if (activePanel !== null) resetFlyoutIdleTimer();
          return;
        }

        const ambBtn = closestEl(e.target, '[data-jam-ambient]');
        if (ambBtn) {
          const kind = ambBtn.getAttribute('data-jam-ambient');
          if (kind === 'purr' || kind === 'noise' || kind === 'fire') toggleAmbientLayer(kind);
          if (activePanel !== null) resetFlyoutIdleTimer();
          return;
        }

        const compBtn = closestEl(e.target, '[data-jam-comp]');
        if (compBtn) { applyComposition(compBtn.getAttribute('data-jam-comp') || ''); return; }

        const patBtn = closestEl(e.target, '[data-jam-pattern]');
        if (patBtn) { setRhythmPattern(patBtn.getAttribute('data-jam-pattern') || 'straight'); if (activePanel !== null) resetFlyoutIdleTimer(); return; }

        const bassPatBtn = closestEl(e.target, '[data-jam-bass-pattern]');
        if (bassPatBtn) { setBassPattern(bassPatBtn.getAttribute('data-jam-bass-pattern') || 'groove'); if (activePanel !== null) resetFlyoutIdleTimer(); return; }

        const accompPatBtn = closestEl(e.target, '[data-jam-accomp-pattern]');
        if (accompPatBtn) { setAccompPattern(accompPatBtn.getAttribute('data-jam-accomp-pattern') || 'pad'); if (activePanel !== null) resetFlyoutIdleTimer(); return; }

        if (closestEl(e.target, '#jamRateBtn')) { setBeatsPerCell(beatsPerCell === 4 ? 2 : 4); return; }

        const presetBtn = closestEl(e.target, '[data-jam-preset]');
        if (presetBtn) { applyChordPreset(presetBtn.getAttribute('data-jam-preset') || ''); if (activePanel !== null) resetFlyoutIdleTimer(); return; }

        const chip = closestEl(e.target, '.jam-chord-chip');
        if (chip && popoverCellIdx >= 0) {
          const cid = chip.getAttribute('data-chord');
          if (cid) {
            const chord = jamAudio?.getChordById?.(keyId, cid);
            if (chord) engine?.playChordPreview?.(chord, accompTimbre);
            setGridCell(popoverCellIdx, cid);
          }
          closeChordPopover();
          return;
        }

        const stripCell = closestEl(e.target, '.jam-strip-cell');
        if (stripCell) {
          if (ignoreNextStripOpen) { ignoreNextStripOpen = false; return; }
          if (suppressNextStripClick) { suppressNextStripClick = false; return; }
          if (popoverCellIdx !== -1) { closeChordPopover(); return; }
          openPanel('accomp');
          return;
        }

        if (popoverCellIdx !== -1 && !closestEl(e.target, '.jam-chord-popover')) {
          closeChordPopover();
          return;
        }

        if (isBgTarget(e.target)) {
          if (ignoreNextBgClick) {
            ignoreNextBgClick = false;
            lastBgTapMs = 0;
            return;
          }
          if (activePanel !== null) {
            lastBgTapMs = 0;
            openPanel(null);
            return;
          }
          const now = performance.now();
          const x = typeof e.clientX === 'number' ? e.clientX : 0;
          const y = typeof e.clientY === 'number' ? e.clientY : 0;
          if (
            lastBgTapMs > 0 &&
            (now - lastBgTapMs) <= BG_DOUBLE_TAP_MS &&
            Math.hypot(x - lastBgTapX, y - lastBgTapY) <= BG_DOUBLE_TAP_MAX_DIST_PX
          ) {
            lastBgTapMs = 0;
            toggleNotesHidden();
          } else {
            lastBgTapMs = now;
            lastBgTapX = x;
            lastBgTapY = y;
          }
        }
      });

      /**
       * @param {PointerEvent} e
       * @param {boolean} persist
       */
      const updateVolFromPointer = (e, persist) => {
        if (!volSliderEl) return;
        const rect = volSliderEl.getBoundingClientRect?.() || { left: 0, width: 210 };
        const w = rect.width > 0 ? rect.width : 210;
        setMasterVolume(clamp01((e.clientX - rect.left) / w), { syncPlayer: true, persist });
      };

      volRailEl?.addEventListener('pointerdown', (/** @type {PointerEvent} */ e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        e.preventDefault();
        volPointerId = e.pointerId;
        try { volRailEl?.setPointerCapture?.(e.pointerId); } catch {}
        volSliderEl?.classList?.add('dragging');
        updateVolFromPointer(e, false);
      });
      volRailEl?.addEventListener('wheel', (/** @type {WheelEvent} */ e) => {
        e.preventDefault();
        adjustMasterVolume(e.deltaY < 0 ? 0.05 : -0.05);
      }, { passive: false });
      volSliderEl?.addEventListener('keydown', (/** @type {KeyboardEvent} */ e) => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
          e.preventDefault();
          adjustMasterVolume(0.05);
        } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
          e.preventDefault();
          adjustMasterVolume(-0.05);
        }
      });

      // X/Y Auto-Solo touchbar
      xyCanvasEl?.addEventListener('pointerdown', (/** @type {PointerEvent} */ e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        e.preventDefault();
        if (activePanel !== null) openPanel(null);
        const wasActive = autoSoloActive;
        const px = typeof e.clientX === 'number' ? e.clientX : 0;
        const py = typeof e.clientY === 'number' ? e.clientY : 0;
        padPressStartX = px;
        padPressStartY = py;
        recordPadTap(px, py, performance.now());
        if (!padDrumsAutoStarted) {
          padDrumsAutoStarted = true;
          if (drumPreset === 'off' && !groovePaused) {
            drumPreset = 'shaker';
            lastActiveDrumPreset = 'shaker';
            tempoAutoStarted = true;
          }
        }
        xyPointerId = e.pointerId;
        try { xyCanvasEl?.setPointerCapture?.(e.pointerId); } catch {}
        updateXyFromPointer(e, !wasActive);
      });

      // BPM button: tap tempo, drag ↕ fine-tune BPM, hold stop/resume
      centerBtnEl?.addEventListener('pointerdown', (/** @type {PointerEvent} */ e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        e.preventDefault();
        cancelCenterHold();
        centerTempoSnap = snapshotTempoState();
        tapCenter(performance.now());
        centerPointerId = e.pointerId;
        centerStartX = e.clientX;
        centerStartY = e.clientY;
        centerDragging = false;
        if (hasActiveGroove() || groovePaused) {
          centerHoldTimer = window.setTimeout(() => {
            centerHoldTimer = undefined;
            restoreTempoState(centerTempoSnap);
            centerTempoSnap = null;
            clearBpmFlash();
            toggleGroove();
          }, CENTER_HOLD_MS);
        }
      });

      // Desktop hover flyouts & touch long-tap toggle
      /** @type {Array<[HTMLElement | null, HTMLElement | null, 'drums' | 'bass' | 'accomp' | 'scenes' | 'ambient']>} */
      const flyoutPairs = [
        [drumsWrapEl, drumsBtnEl, 'drums'],
        [bassWrapEl, bassBtnEl, 'bass'],
        [accompWrapEl, accompBtnEl, 'accomp'],
        [scenesWrapEl, scenesBtnEl, 'scenes'],
        [ambientWrapEl, ambientBtnEl, 'ambient']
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
            if (activePanel !== kind) openPanel(kind);
          }, FLYOUT_HOVER_OPEN_MS);
        });
        wrap?.addEventListener('pointerleave', (/** @type {PointerEvent} */ e) => {
          if (e.pointerType !== 'mouse') return;
          if (flyoutMouseHovered === kind) flyoutMouseHovered = null;
          if (hoverOpenTimer !== undefined) { clearTimeout(hoverOpenTimer); hoverOpenTimer = undefined; }
          if (hoverCloseTimer !== undefined) clearTimeout(hoverCloseTimer);
          hoverCloseTimer = window.setTimeout(() => {
            hoverCloseTimer = undefined;
            if (activePanel === kind) openPanel(null);
          }, FLYOUT_HOVER_CLOSE_MS);
        });
        btn?.addEventListener('pointerdown', (/** @type {PointerEvent} */ e) => {
          if (e.pointerType === 'mouse' && e.button !== 0) return;
          cancelFlyoutTimers();
          flyoutPointerId = e.pointerId;
          flyoutBtnEl = btn;
          flyoutHoldFired = false;
          suppressNextActionClick = false;
          try { btn.setPointerCapture?.(e.pointerId); } catch {}
          flyoutHoldTimer = window.setTimeout(() => {
            if (flyoutPointerId !== e.pointerId) return;
            flyoutHoldTimer = undefined;
            flyoutHoldFired = true;
            suppressNextActionClick = true;
            btn.classList?.add('holding');
            openPanel(kind);
          }, FLYOUT_HOLD_MS);
        });
        btn?.addEventListener('contextmenu', (/** @type {Event} */ e) => e.preventDefault());
      }

      timelineStripEl?.addEventListener('pointerdown', (/** @type {PointerEvent} */ e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        const cell = closestEl(e.target, '.jam-strip-cell');
        if (!cell) return;
        const idx = Number(cell.getAttribute('data-cell'));
        if (!Number.isInteger(idx) || idx < 0 || idx >= LOOP_BARS) return;
        cancelStripHold();
        stripHoldPointerId = e.pointerId;
        stripHoldStartX = e.clientX;
        stripHoldStartY = e.clientY;
        stripHoldTimer = window.setTimeout(() => {
          stripHoldTimer = undefined;
          stripHoldPointerId = -1;
          suppressNextStripClick = true;
          window.setTimeout(() => { suppressNextStripClick = false; }, 500);
          openChordPopover(idx);
        }, STRIP_HOLD_MS);
      });

      window.addEventListener('pointermove', (/** @type {PointerEvent} */ e) => {
        if (volPointerId !== -1 && e.pointerId === volPointerId) {
          updateVolFromPointer(e, false);
          return;
        }
        if (xyPointerId !== -1 && e.pointerId === xyPointerId) {
          if (padTapTimes.length > 0 && Math.hypot((e.clientX || 0) - padPressStartX, (e.clientY || 0) - padPressStartY) > PAD_TAP_DRAG_PX) {
            padTapTimes = [];
          }
          updateXyFromPointer(e, false);
          return;
        }
        if (centerPointerId !== -1 && e.pointerId === centerPointerId) {
          const dx = e.clientX - centerStartX;
          const dy = e.clientY - centerStartY;
          if (!centerDragging) {
            if (Math.hypot(dx, dy) > BPM_DRAG_THRESHOLD_PX && centerHoldTimer !== undefined) {
              clearTimeout(centerHoldTimer);
              centerHoldTimer = undefined;
            }
            if (Math.abs(dy) >= BPM_DRAG_THRESHOLD_PX && Math.abs(dy) >= Math.abs(dx)) {
              centerDragging = true;
              restoreTempoState(centerTempoSnap);
              centerTempoSnap = null;
              centerDragOriginY = e.clientY;
              centerDragBaseBpm = bpm;
              bpmRevealed = true;
              centerBtnEl?.classList?.add('dragging-bpm');
              showBpmFlash(0);
              syncTopControlsUI();
              renderGridAndStrip();
              syncSequencerConfig();
            }
          }
          if (centerDragging) {
            const delta = Math.round((centerDragOriginY - e.clientY) / BPM_DRAG_PX_PER_STEP);
            const nextBpm = Math.max(BPM_MIN, Math.min(BPM_MAX, centerDragBaseBpm + delta));
            if (nextBpm !== bpm) setBpm(nextBpm);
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

      const onWindowPointerUp = (/** @type {PointerEvent} */ e) => {
        if (volPointerId !== -1 && e.pointerId === volPointerId) {
          try { if (volRailEl?.hasPointerCapture?.(e.pointerId)) volRailEl.releasePointerCapture(e.pointerId); } catch {}
          volPointerId = -1;
          volSliderEl?.classList?.remove('dragging');
          setMasterVolume(masterVolume, { syncPlayer: true, persist: true });
        }
        if (xyPointerId !== -1 && e.pointerId === xyPointerId) {
          try { if (xyCanvasEl?.hasPointerCapture?.(e.pointerId)) xyCanvasEl.releasePointerCapture(e.pointerId); } catch {}
          xyPointerId = -1;
          // Auto-solo keeps running with last (xyX, xyY) after releasing finger/pointer
        }
        if (centerPointerId !== -1 && e.pointerId === centerPointerId) {
          if (centerDragging) {
            tapTimes = [];
            showBpmFlash(1000);
          }
          cancelCenterHold();
        }
        if (stripHoldPointerId !== -1 && e.pointerId === stripHoldPointerId) {
          cancelStripHold();
        }
        endFlyoutHold(e);
      };
      const onWindowPointerCancel = (/** @type {PointerEvent} */ e) => {
        if (volPointerId !== -1 && e.pointerId === volPointerId) {
          try { if (volRailEl?.hasPointerCapture?.(e.pointerId)) volRailEl.releasePointerCapture(e.pointerId); } catch {}
          volPointerId = -1;
          volSliderEl?.classList?.remove('dragging');
        }
        if (xyPointerId !== -1 && e.pointerId === xyPointerId) {
          try { if (xyCanvasEl?.hasPointerCapture?.(e.pointerId)) xyCanvasEl.releasePointerCapture(e.pointerId); } catch {}
          xyPointerId = -1;
          padTapTimes = [];
        }
        if (centerPointerId !== -1 && e.pointerId === centerPointerId) cancelCenterHold();
        if (stripHoldPointerId !== -1 && e.pointerId === stripHoldPointerId) cancelStripHold();
        if (flyoutPointerId !== -1 && e.pointerId === flyoutPointerId) endFlyoutHold(null);
      };
      window.addEventListener('pointerup', onWindowPointerUp);
      window.addEventListener('pointercancel', onWindowPointerCancel);
      window.addEventListener('blur', () => {
        volPointerId = -1;
        volSliderEl?.classList?.remove('dragging');
        xyPointerId = -1;
        padTapTimes = [];
        lastBgTapMs = 0;
        clearFlyoutIdleTimer();
        flyoutMouseHovered = null;
        ignoreNextBgClick = false;
        ignoreNextStripOpen = false;
        cancelFlyoutTimers();
        suppressNextActionClick = false;
        cancelSpaceHold();
        clearBpmFlash();
      });
    }

    function init() {
      const overlay = el.jamOverlay;
      if (!overlay || domReady) return;
      domReady = true;
      overlay.innerHTML = buildMarkup();

      xyCanvasEl = /** @type {HTMLCanvasElement | null} */ (overlay.querySelector?.('#jamXyCanvas') || null);
      centerBtnEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamCenter') || null);
      rateBtnEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamRateBtn') || null);
      bpmFlashEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamBpmFlash') || null);
      unlockBarEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamUnlockBar') || null);
      drumsBtnEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamDrumsBtn') || null);
      grooveToggleBtnEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamGrooveToggleBtn') || null);
      bassBtnEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamBassBtn') || null);
      accompBtnEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamAccompBtn') || null);
      scenesBtnEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamScenesBtn') || null);
      timelineStripEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamTimelineStrip') || null);
      drumsWrapEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamDrumsWrap') || null);
      bassWrapEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamBassWrap') || null);
      accompWrapEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamAccompWrap') || null);
      scenesWrapEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamScenesWrap') || null);
      drumsPanelEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamDrumsPanel') || null);
      bassPanelEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamBassPanel') || null);
      accompPanelEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamAccompPanel') || null);
      scenesPanelEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamScenesPanel') || null);
      ambientWrapEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamAmbientWrap') || null);
      ambientBtnEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamAmbientBtn') || null);
      ambientPanelEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamAmbientPanel') || null);
      volRailEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamVolRail') || null);
      volSliderEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamVolSlider') || null);
      volFillEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamVolFill') || null);
      spatialBtnEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamSpatialBtn') || null);
      chordPopoverEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamChordPopover') || null);

      bindDomEvents();
      syncTopControlsUI();
      syncChordLabels();
      renderGridAndStrip();
      drawXyCanvas();
      syncSequencerConfig();
    }

    function cancelMainFade() {
      if (mainFadeTimer !== undefined) {
        clearTimeout(mainFadeTimer);
        mainFadeTimer = undefined;
      }
      ctx.sound?.cancelAudioDuck?.();
    }

    /** @param {{ fromMeditation?: boolean }} [opts] */
    function open(opts = {}) {
      if (!el.jamOverlay) return;
      if (!domReady) init();
      if (openFlag) return;
      openFlag = true;
      cancelMainFade();
      cachedAccentRgb = getAccentHiRgb();
      masterVolume = readPlayerVolume();
      openedFromMeditation = Boolean(opts.fromMeditation || ctx.clock?.getState?.().breathOn);
      wasMainPlaying = Boolean(el.audio && el.audio.src && !el.audio.paused);
      const startVol = typeof el.audio?.volume === 'number' ? el.audio.volume : 1;
      if (openedFromMeditation) {
        ctx.clock?.setClockBreath?.(false, false);
      }
      if (wasMainPlaying) {
        if (typeof ctx.sound?.rampAudioVolume === 'function') {
          ctx.sound.rampAudioVolume(startVol, 0, AUDIO_FADE_OUT_MS);
          mainFadeTimer = window.setTimeout(() => {
            mainFadeTimer = undefined;
            if (!openFlag) return;
            ctx.sound?.markLocalMainPause?.();
            try { el.audio.pause(); } catch {}
          }, AUDIO_FADE_OUT_MS + 15);
        } else {
          try { el.audio.pause(); } catch {}
        }
      }
      hideTooltip?.();
      el.jamOverlay.classList.add('open');
      el.jamOverlay.setAttribute('aria-hidden', 'false');
      document.body.classList?.add('jam-open');
      syncTopControlsUI();
      syncChordLabels();
      renderGridAndStrip();
      renderJamHotkeys();
      drawXyCanvas();
      syncSequencerConfig();
    }

    function close() {
      if (!openFlag) return;
      openFlag = false;
      closeHotkeys();
      cancelMainFade();
      cancelCenterHold();
      cancelSpaceHold();
      clearFlyoutIdleTimer();
      clearSoloHitTimer();
      clearBpmFlash();
      soloHitActive = false;
      autoSoloActive = false;
      soloWasActiveBeforeMute = false;
      volPointerId = -1;
      volSliderEl?.classList?.remove('dragging');
      xyPointerId = -1;
      padTapTimes = [];
      flyoutMouseHovered = null;
      ignoreNextBgClick = false;
      ignoreNextStripOpen = false;
      cancelFlyoutTimers();
      suppressNextActionClick = false;
      cancelStripHold();
      lastBgTapMs = 0;
      closeChordPopover();
      engine?.stopAll?.();
      currentBar = -1;
      syncPlayingBarUI();
      drawXyCanvas();
      el.jamOverlay?.classList.remove('open');
      el.jamOverlay?.setAttribute('aria-hidden', 'true');
      document.body.classList?.remove('jam-open');
      const restoreMeditation = openedFromMeditation;
      const resumeMain = wasMainPlaying;
      openedFromMeditation = false;
      wasMainPlaying = false;
      if (restoreMeditation) {
        ctx.clock?.setClockBreath?.(true, false);
      }
      if (resumeMain && el.audio?.src) {
        ctx.sound?.cancelAudioDuck?.();
        const targetVol = typeof ctx.player?.getTargetAudioVolume === 'function'
          ? ctx.player.getTargetAudioVolume()
          : (typeof ctx.state?.curVolume === 'number' ? ctx.state.curVolume : 1);
        const fadeIn = () => {
          if (typeof ctx.sound?.rampAudioVolume === 'function') {
            ctx.sound.rampAudioVolume(0, targetVol, AUDIO_FADE_IN_MS);
          } else {
            el.audio.volume = targetVol;
          }
        };
        if (el.audio.paused) {
          if (ctx.state?.radioOn) ctx.modes?.syncRadioLivePos?.();
          el.audio.volume = 0;
          try {
            const p = el.audio.play();
            if (p && typeof p.then === 'function') {
              p.then(fadeIn).catch(() => { el.audio.volume = targetVol; });
            } else {
              fadeIn();
            }
          } catch {
            el.audio.volume = targetVol;
          }
        } else if (typeof ctx.sound?.rampAudioVolume === 'function') {
          ctx.sound.rampAudioVolume(el.audio.volume, targetVol, AUDIO_FADE_IN_MS);
        } else {
          el.audio.volume = targetVol;
        }
      }
    }

    /** @param {{ fromMeditation?: boolean }} [opts] */
    function toggle(opts = {}) {
      if (openFlag) close();
      else open(opts);
    }

    function getState() {
      return {
        open: openFlag,
        hotkeysOpen,
        keyId,
        melodyTimbre: getPrimaryMelodyTimbre(),
        melodyTimbres: [...melodyTimbres],
        toolsUnlocked,
        activePanel,
        drumPreset,
        rhythmPattern,
        accompEnabled,
        accompTimbre,
        accompPattern,
        bassEnabled,
        bassPattern,
        autoSoloActive: hasActiveAutoSolo(),
        xyX,
        xyY,
        beatsPerCell,
        loopBars: LOOP_BARS,
        grid: [...grid],
        popoverCellIdx,
        bpm,
        bpmRevealed,
        masterVolume,
        spatialMode,
        groovePaused,
        hasActiveGroove: hasActiveGroove(),
        notesHidden,
        currentBar
      };
    }

    return {
      init,
      open,
      close,
      toggle,
      isOpen: () => openFlag,
      isHotkeysOpen: () => hotkeysOpen,
      toggleHotkeys,
      closeHotkeys,
      setXy,
      nudgeXy,
      stopAutoSolo,
      tapCenter,
      pressSpaceTempo,
      releaseSpaceTempo,
      setBpm,
      setMasterVolume,
      syncVolumeFromPlayer,
      adjustMasterVolume,
      setSpatialMode,
      cycleSpatialMode,
      toggleAmbientAll,
      toggleAmbientLayer,
      toggleGroove,
      setKey,
      setMelodyTimbre,
      setMelodyTimbres,
      toggleMelodyTimbre,
      toggleMelodyTimbres,
      setDrumPreset,
      setRhythmPattern,
      setBassPattern,
      setAccompTimbre,
      setAccompPattern,
      setAccompEnabled,
      setBeatsPerCell,
      setBassEnabled,
      toggleBass,
      setGridCell,
      swapGridCells,
      applyChordPreset,
      applyComposition,
      openChordPopover,
      closeChordPopover,
      toggleNotesHidden,
      openPanel,
      cycleKey,
      cycleMelodyTimbre,
      cycleDrumPreset,
      cycleDrumPresetWithOff,
      disableDrums,
      toggleDrums,
      cycleRhythmPattern,
      cycleAccompTimbre,
      cycleAccompTimbreWithOff,
      disableAccomp,
      toggleAccomp,
      getState
    };
  }

  ns.jam = { createJamController };
})();
