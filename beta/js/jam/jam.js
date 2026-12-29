// @ts-check
(() => {
  'use strict';

  const ns = /** @type {any} */ (window).TapeBeta = /** @type {any} */ (window).TapeBeta || {};
  const { closestEl, isMobileDevice } = ns.utils;
  const jamAudio = ns.jamAudio;

  const LOOP_BARS = 4;
  const CENTER_HOLD_MS = 450;
  const MOTIF_HOLD_MS = 350;
  const BPM_MIN = 40;
  const BPM_MAX = 160;
  const BPM_DRAG_THRESHOLD_PX = 10;
  const BPM_DRAG_PX_PER_STEP = 6;
  const AUDIO_FADE_OUT_MS = 450;
  const AUDIO_FADE_IN_MS = 650;
  const BG_DOUBLE_TAP_MS = 360;
  const BG_DOUBLE_TAP_MAX_DIST_PX = 36;
  const BG_HOLD_MS = 450;
  const BG_HOLD_MAX_MOVE_PX = 14;
  const STRIP_HOLD_MS = 380;
  const FLYOUT_HOVER_OPEN_MS = 140;
  const FLYOUT_HOVER_CLOSE_MS = 180;
  const FLYOUT_HOLD_MS = 280;
  const FLYOUT_IDLE_MS = 10000;
  const AMBIENT_VOL_HOLD_MS = 280;
  const AMBIENT_VOL_DRAG_PX = 112;
  const MASTER_VOL_HOLD_MS = 280;
  const MASTER_VOL_DRAG_PX = 112;
  const STOP_SLEEP_HOLD_MS = 240;
  const STOP_CORD_MAX_PX = 140;
  const STOP_SLEEP_MAX_MINS = 45;
  const STOP_SLEEP_MAX_MS = STOP_SLEEP_MAX_MINS * 60 * 1000;
  const STOP_SLEEP_STEPS = [0, 5, 10, 15, 20, 30, 45];
  const STOP_RING_CIRCUMFERENCE = 2 * Math.PI * 29.5;
  const SOLO_HIT_FLASH_MS = 165;
  const BPM_FLASH_MS = 1400;
  const PAD_TAP_MAX_DIST_PX = 26;
  const PAD_TAP_DRAG_PX = 12;
  const PAD_TAP_RESET_MS = 2000;
  const PAD_TAP_MIN_TAPS = 3;
  const PAD_TWO_FINGER_WINDOW_MS = 250;
  const PAD_TWO_FINGER_MAX_DURATION_MS = 450;
  const PAD_TWO_FINGER_MAX_MOVE_PX = 18;
  const PAD_FLOAT_STEP_DIST = 0.09;
  const PAD_FLOAT_BG_STEP_DIST = 0.14;
  const PAD_FLOAT_BG_MIN_MS = 12000;
  const PAD_FLOAT_BG_MAX_MS = 24000;
  const PAD_FLOAT_MAX_RADIUS = 0.36;
  const PAD_FLOAT_ANIM_MS = 60;
  const ZEN_EXIT_HOLD_MS = 1650;
  const ZEN_HOLD_SHOW_DELAY_MS = 120;
  const ZEN_HOLD_MOVE_CANCEL_PX = 18;
  const PAD_RENDER_DEBOUNCE_MS = 120;
  const MOTIF_ROTATE_MS = 5 * 60 * 1000;
  const SESSION_ANCHOR_MS = 45 * 60 * 1000;
  const SESSION_SAND_COUNT = 45;
  const SESSION_FLASH_MS = 3500;
  const CLOCK_PEEK_MS = 3500;
  const EXIT_SUMMARY_MS = 1800;
  const EXIT_FADE_OUT_MS = 700;
  const EXIT_AUDIO_FADE_SEC = 1.2;

  /** @param {number} v */
  const clamp01 = (v) => Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0.5));

  const JAM_BALL_RINGS = [
    { t: 0.14, count: 14, jitterT: 0.012, rMin: 0.40, rMax: 0.62, aMin: 0.52, aMax: 0.96 },
    { t: 0.25, count: 22, jitterT: 0.014, rMin: 0.36, rMax: 0.56, aMin: 0.46, aMax: 0.88 },
    { t: 0.36, count: 28, jitterT: 0.014, rMin: 0.32, rMax: 0.50, aMin: 0.38, aMax: 0.78 },
    { t: 0.48, count: 34, jitterT: 0.013, rMin: 0.30, rMax: 0.46, aMin: 0.34, aMax: 0.68 },
    { t: 0.62, count: 38, jitterT: 0.012, rMin: 0.28, rMax: 0.42, aMin: 0.30, aMax: 0.60 },
    { t: 0.77, count: 42, jitterT: 0.011, rMin: 0.26, rMax: 0.38, aMin: 0.26, aMax: 0.52 }
  ];

  /**
   * Generate deterministic concentric latitude rings of organic dots on a unit sphere (Zen ripple look).
   * @returns {{ x: number, y: number, z: number, r: number, a: number }[]}
   */
  function buildJamBallDots() {
    let seed = 0x5f3759df;
    const rand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    /** @type {{ x: number, y: number, z: number, r: number, a: number }[]} */
    const dots = [];
    for (let rIdx = 0; rIdx < JAM_BALL_RINGS.length; rIdx++) {
      const ring = JAM_BALL_RINGS[rIdx];
      const step = (Math.PI * 2) / ring.count;
      const phase = rIdx * 0.41;
      for (let i = 0; i < ring.count; i++) {
        const phi = phase + i * step + (rand() - 0.5) * step * 0.42;
        const t = Math.max(0.04, ring.t + (rand() - 0.5) * 2 * ring.jitterT);
        const st = Math.sin(t);
        const ct = Math.cos(t);
        dots.push({
          x: st * Math.cos(phi),
          y: st * Math.sin(phi),
          z: ct,
          r: ring.rMin + (ring.rMax - ring.rMin) * rand(),
          a: ring.aMin + (ring.aMax - ring.aMin) * rand()
        });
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
   * Generate 45 deterministic organic sand-grain positions clockwise from 12 o'clock around the pad rim.
   * @returns {{ cx: number, cy: number, r: number, a: number }[]}
   */
  function buildJamSandGrains() {
    let seed = 0x2c1b3c6d;
    const rand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    /** @type {{ cx: number, cy: number, r: number, a: number }[]} */
    const grains = [];
    const step = (Math.PI * 2) / SESSION_SAND_COUNT;
    for (let i = 0; i < SESSION_SAND_COUNT; i++) {
      const ang = -Math.PI / 2 + i * step + (rand() - 0.5) * 0.026;
      const rad = 102.5 + (rand() - 0.5) * 1.7;
      grains.push({
        cx: 100 + Math.cos(ang) * rad,
        cy: 100 + Math.sin(ang) * rad,
        r: 0.72 + rand() * 0.46,
        a: 0.12 + rand() * 0.06
      });
    }
    return grains;
  }

  const JAM_SAND_GRAINS = buildJamSandGrains();

  function getAccentHiRgb() {
    if (typeof getComputedStyle === 'function' && typeof document !== 'undefined' && document.documentElement) {
      const raw = getComputedStyle(document.documentElement).getPropertyValue('--accent-hi-rgb')?.trim();
      if (raw) return raw;
    }
    return '212, 184, 166';
  }

  /** @type {Record<string, string>} */
  const JAM_ICONS = {
    // Strictly two percussion solo instruments
    glucophone: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.6"/><path d="M12 5.4a6.6 6.6 0 0 1 2.2.4"/><path d="M12 18.6a6.6 6.6 0 0 1-2.2-.4"/><path d="M5.4 12a6.6 6.6 0 0 1 .4-2.2"/><path d="M18.6 12a6.6 6.6 0 0 1-.4 2.2"/></svg>',
    xylophone: '<svg viewBox="0 0 24 24" aria-hidden="true"><line x1="3" y1="9" x2="21" y2="9"/><line x1="3" y1="15" x2="21" y2="15"/><line x1="6" y1="4.5" x2="6" y2="19.5"/><line x1="10" y1="6" x2="10" y2="18"/><line x1="14" y1="7.5" x2="14" y2="16.5"/><line x1="18" y1="8.8" x2="18" y2="15.2"/></svg>',

    // Action bar
    drumsAction: '<svg viewBox="0 0 24 24" aria-hidden="true"><ellipse cx="12" cy="11" rx="7.5" ry="3.2"/><path d="M4.5 11v6.2c0 1.8 3.4 3.3 7.5 3.3s7.5-1.5 7.5-3.3V11"/><line x1="7" y1="4.5" x2="11" y2="9"/><line x1="17" y1="4.5" x2="13" y2="9"/></svg>',
    accompAction: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5.5" width="17" height="13" rx="2.5"/><line x1="9.2" y1="5.5" x2="9.2" y2="18.5"/><line x1="14.8" y1="5.5" x2="14.8" y2="18.5"/><rect x="7.5" y="5.5" width="3.4" height="6.8" rx="0.8" fill="currentColor" stroke="none"/><rect x="13.1" y="5.5" width="3.4" height="6.8" rx="0.8" fill="currentColor" stroke="none"/></svg>',
    hammond: '<svg viewBox="0 0 24 24" aria-hidden="true"><line x1="6" y1="6" x2="6" y2="15"/><line x1="10" y1="6" x2="10" y2="18.5"/><line x1="14" y1="6" x2="14" y2="12"/><line x1="18" y1="6" x2="18" y2="16.5"/><circle cx="6" cy="15" r="1.4" fill="currentColor" stroke="none"/><circle cx="10" cy="18.5" r="1.4" fill="currentColor" stroke="none"/><circle cx="14" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="18" cy="16.5" r="1.4" fill="currentColor" stroke="none"/></svg>',
    pad: '<svg viewBox="0 0 24 24" aria-hidden="true"><line x1="4" y1="8" x2="20" y2="8"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="16" x2="20" y2="16"/></svg>',
    pulse: '<svg viewBox="0 0 24 24" aria-hidden="true"><line x1="5.5" y1="6.5" x2="5.5" y2="17.5"/><line x1="9.8" y1="8.8" x2="9.8" y2="15.2"/><line x1="14.2" y1="6.5" x2="14.2" y2="17.5"/><line x1="18.5" y1="8.8" x2="18.5" y2="15.2"/></svg>',
    arp: '<svg viewBox="0 0 24 24" aria-hidden="true"><polyline points="4.5,16.5 9.5,11.5 14.5,13.5 19.5,7.5"/><circle cx="4.5" cy="16.5" r="1.4" fill="currentColor" stroke="none"/><circle cx="9.5" cy="11.5" r="1.4" fill="currentColor" stroke="none"/><circle cx="14.5" cy="13.5" r="1.4" fill="currentColor" stroke="none"/><circle cx="19.5" cy="7.5" r="1.4" fill="currentColor" stroke="none"/></svg>',
    presetCircle: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="7"/></svg>',
    presetSquare: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="1.6"/></svg>',
    presetDiamond: '<svg viewBox="0 0 24 24" aria-hidden="true"><polygon points="12,4.5 19.5,12 12,19.5 4.5,12"/></svg>',
    presetOval: '<svg viewBox="0 0 24 24" aria-hidden="true"><ellipse cx="12" cy="12" rx="8.2" ry="5.4"/></svg>',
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

    // Bass & patterns
    bass: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 9a4.5 4.5 0 1 1 7.6 3.3C12.8 14 10.6 16.2 7 18"/><circle cx="18" cy="8.5" r="1" fill="currentColor" stroke="none"/><circle cx="18" cy="12.5" r="1" fill="currentColor" stroke="none"/></svg>',
    drone: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5.2" cy="12" r="2.2" fill="currentColor" stroke="none"/><line x1="7.5" y1="12" x2="20" y2="12"/></svg>',
    groove: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 15.5h6l4.5-6.5 3.5 6.5" opacity="0.45"/><circle cx="5" cy="15.5" r="1.8" fill="currentColor" stroke="none"/><circle cx="11" cy="15.5" r="1.6" fill="currentColor" stroke="none"/><circle cx="15.5" cy="9" r="1.8" fill="currentColor" stroke="none"/></svg>',
    octave: '<svg viewBox="0 0 24 24" aria-hidden="true"><polyline points="5,16.5 9.8,7.5 14.5,16.5 19.2,7.5" opacity="0.45"/><circle cx="5" cy="16.5" r="1.7" fill="currentColor" stroke="none"/><circle cx="9.8" cy="7.5" r="1.7" fill="currentColor" stroke="none"/><circle cx="14.5" cy="16.5" r="1.7" fill="currentColor" stroke="none"/><circle cx="19.2" cy="7.5" r="1.7" fill="currentColor" stroke="none"/></svg>',

    // Bottom / utility
    close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 5h4.5a1 1 0 0 1 1 1v14"/><line x1="3.5" y1="20" x2="6" y2="20"/><line x1="13" y1="20" x2="20.5" y2="20"/><path d="M13 4.4V20.6a.9.9 0 0 1-1.1.88L6 20V5.4a1.2 1.2 0 0 1 .92-1.17l4.9-1.1A1 1 0 0 1 13 4.4z"/><circle cx="10.4" cy="12.5" r="0.85" fill="currentColor" stroke="none"/></svg>',
    spatialOff: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="2.1"/><ellipse cx="12" cy="12" rx="9" ry="4.2" transform="rotate(-22 12 12)"/><path d="M12 3a9 9 0 0 1 0 18" stroke-dasharray="2.4 2.4" opacity="0.55"/></svg>',
    spatialSpeakers: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 5L6 9H3v6h3l5 4V5z"/><path d="M15.2 8.8a4.5 4.5 0 0 1 0 6.4"/><path d="M18.2 5.8a8.5 8.5 0 0 1 0 12.4"/></svg>',
    spatialHeadphones: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 13a8 8 0 0 1 16 0"/><rect x="3" y="13" width="4" height="7" rx="1.6"/><rect x="17" y="13" width="4" height="7" rx="1.6"/></svg>',
    ambient: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 14c2-3 4-3 6 0s4 3 6 0 3-2 4 0"/><path d="M4 9c2-3 4-3 6 0s4 3 6 0 3-2 4 0"/><path d="M7 18.5c1.5-1.5 3-1.5 4.5 0s3 1.5 4.5 0"/></svg>',
    ambientPurr: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 10.5L6.5 5l4 3h3l4-3L19 10.5a7 7 0 1 1-14 0z"/><circle cx="9.6" cy="13.2" r="0.9" fill="currentColor" stroke="none"/><circle cx="14.4" cy="13.2" r="0.9" fill="currentColor" stroke="none"/></svg>',
    ambientNoise: '<svg viewBox="0 0 24 24" aria-hidden="true"><line x1="5" y1="10" x2="5" y2="14"/><line x1="8.5" y1="7" x2="8.5" y2="17"/><line x1="12" y1="5" x2="12" y2="19"/><line x1="15.5" y1="8.5" x2="15.5" y2="15.5"/><line x1="19" y1="10.5" x2="19" y2="13.5"/></svg>',
    ambientFire: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5c1.8 3.2 5.5 5.4 5.5 9.8a5.5 5.5 0 0 1-11 0c0-2 1-3.8 2.2-5 .2 1.8 1.4 2.5 1.4 2.5.1-2.6.9-5.1 1.9-7.3z"/></svg>',
    zen: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.2"/><circle cx="12" cy="12" r="1.9" fill="currentColor" stroke="none"/></svg>',
    keys: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="5" width="20" height="14" rx="2.5"/><path d="M6 9.5h.01M10 9.5h.01M14 9.5h.01M18 9.5h.01M6 12.5h.01M10 12.5h.01M14 12.5h.01M18 12.5h.01M8 15.5h8"/></svg>',
    touch: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9.1 8.8a3 3 0 0 1 5.83 1c0 2-2.93 2.7-2.93 4.4"/><circle cx="12" cy="18" r="0.95" fill="currentColor" stroke="none"/></svg>',
    random: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3" ry="3"/><circle cx="8.5" cy="8.5" r="1.2" fill="currentColor" stroke="none"/><circle cx="15.5" cy="8.5" r="1.2" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="8.5" cy="15.5" r="1.2" fill="currentColor" stroke="none"/><circle cx="15.5" cy="15.5" r="1.2" fill="currentColor" stroke="none"/></svg>',
    nextMotif: '<svg viewBox="0 0 24 24" aria-hidden="true"><polygon points="6,6 15,12 6,18"/><line x1="18" y1="6" x2="18" y2="18"/></svg>',
    shuffle: '<svg viewBox="0 0 24 24" aria-hidden="true"><polyline points="16 3 21 3 21 8"/><line x1="4" y1="20" x2="21" y2="3"/><polyline points="21 16 21 21 16 21"/><line x1="15" y1="15" x2="21" y2="21"/><line x1="4" y1="4" x2="9" y2="9"/></svg>',
    tempo: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.5 20L10.3 4.8a1.75 1.75 0 0 1 3.4 0L17.5 20H6.5z"/><g class="jam-tempo-arm"><line x1="12" y1="16.5" x2="12" y2="6.2"/><circle cx="12" cy="10.2" r="1.35" fill="currentColor" stroke="none"/></g></svg>'
  };

  /**
   * @param {any} ctx
   */
  function createJamController(ctx) {
    const { el, ui: { showToast, hideTooltip } } = ctx;

    const engine = jamAudio?.createJamAudioEngine
      ? jamAudio.createJamAudioEngine(() => ctx.sound?.getSharedAudioCtx?.() || null)
      : null;
    engine?.setPendingChangeListener?.(() => {
      syncTopControlsUI();
      renderGridAndStrip();
    });

    let openFlag = false;
    let tabHidden = false;
    const isTabHidden = () => Boolean(tabHidden || document?.hidden);
    let hotkeysOpen = false;
    let wasMainPlaying = false;
    /** @type {number | undefined} */
    let mainFadeTimer;
    /** @type {number | undefined} */
    let renderDebounceTimer;
    /** @type {number | undefined} */
    let motifRotateTimer;
    /** @type {number | undefined} */
    let barUiTimer;
    /** @type {number | undefined} */
    let soloFlashTimer;
    /** @type {number | undefined} */
    let diceAnimTimer;
    const isJamMobile = () => Boolean(isMobileDevice ? isMobileDevice() : window.matchMedia?.('(pointer: coarse)')?.matches);

    let keyId = 'Am';
    // Radio-logic solo: strictly one active instrument ('glucophone' | 'xylophone') or '' (off)
    let melodyTimbre = 'glucophone';
    let lastMelodyTimbre = 'glucophone';
    /** @type {any} */
    let randomTimbre = null;
    /** @type {any} */
    let soloMotif = null;
    let curatedMotifIdx = 0;
    /** @type {'curated' | 'random'} */
    let motifMode = 'curated';
    let motifCreatedAtMs = 0;
    let toolsUnlocked = true;
    /** @type {null | 'drums' | 'bass' | 'accomp' | 'ambient' | 'spatial'} */
    let activePanel = null;

    let drumPreset = 'off';
    let lastActiveDrumPreset = 'shaker';
    let rhythmPattern = 'straight';

    // 1-click cyclic geometric chord presets: -1 (off) -> 0 (circle) -> 1 (square) -> 2 (diamond) -> 3 (oval) -> -1
    let accompPresetIdx = -1;
    let accompEnabled = false;
    let accompPattern = 'pad';
    let bassEnabled = false;
    let bassPattern = 'groove';
    /** @type {2 | 4} */
    let beatsPerCell = 2;
    /** @type {Array<string | null>} */
    let grid = [null, null, null, null];
    let lastStripRenderKey = '';

    // X/Y pad acts as a gentle corrector for the active solo motif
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
    let padDownMs = 0;
    /** @type {{ xyX: number, xyY: number, autoSoloActive: boolean, drumPreset: string, padDrumsAutoStarted: boolean } | null} */
    let padDownSnap = null;
    let padTwoFingerActive = false;
    let padTwoFingerCancelled = false;
    let padTwoFingerStartMs = 0;
    /** @type {Map<number, { startX: number, startY: number }>} */
    const padTwoFingerPointers = new Map();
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
    /** @type {HTMLElement | null} */
    let zenBtnEl = null;
    let sessionStartMs = 0;
    let lastSessionMilestone = 0;
    /** @type {number | undefined} */
    let sessionAnchorTimer;
    /** @type {number | undefined} */
    let sandRingTimer;
    /** @type {number | undefined} */
    let sandCompleteTimer;
    let sandCycleComplete = false;
    let sandGrainsLit = 0;
    /** @type {Date | null} */
    let clockPeekDate = null;
    /** @type {number | undefined} */
    let clockPeekTimer;
    /** @type {number | undefined} */
    let exitSummaryTimer;
    /** @type {number | undefined} */
    let exitCleanTimer;

    let groovePaused = false;
    let savedDrumPreset = 'off';
    let savedBassEnabled = false;
    let savedAccompEnabled = false;
    let savedAccompPresetIdx = -1;
    let savedAutoSoloActive = false;
    let notesHidden = true;
    let currentBar = -1;
    let domReady = false;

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
    /** @type {number | undefined} */
    let spaceHoldTimer;
    /** @type {any} */
    let centerTempoSnap = null;
    /** @type {any} */
    let spaceTempoSnap = null;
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
    let xyWrapEl = null;
    /** @type {HTMLElement | null} */
    let centerBtnEl = null;
    /** @type {HTMLElement | null} */
    let rateBtnEl = null;
    /** @type {HTMLElement | null} */
    let bpmFlashEl = null;
    /** @type {SVGSVGElement | null} */
    let sandRingEl = null;
    /** @type {Element[]} */
    let sandGrainEls = [];
    /** @type {HTMLElement | null} */
    let unlockBarEl = null;
    /** @type {HTMLElement | null} */
    let drumsBtnEl = null;
    /** @type {HTMLElement | null} */
    let grooveToggleWrapEl = null;
    /** @type {HTMLElement | null} */
    let grooveToggleBtnEl = null;
    /** @type {HTMLElement | null} */
    let stopRingFillEl = null;
    /** @type {HTMLElement | null} */
    let stopTimerReadoutEl = null;
    /** @type {HTMLElement | null} */
    let stopCordEl = null;
    /** @type {HTMLElement | null} */
    let stopCordLineEl = null;
    /** @type {HTMLElement | null} */
    let stopCordValEl = null;
    /** @type {number | undefined} */
    let stopSleepHoldTimer;
    let stopSleepPointerId = -1;
    let stopSleepStartY = 0;
    let stopSleepLastY = 0;
    let stopSleepActive = false;
    let stopSleepPreviewMins = 0;
    let suppressNextStopClick = false;
    /** @type {HTMLElement | null} */
    let bassBtnEl = null;
    /** @type {HTMLElement | null} */
    let accompBtnEl = null;
    /** @type {HTMLElement | null} */
    let timelineStripEl = null;
    /** @type {HTMLElement | null} */
    let drumsWrapEl = null;
    /** @type {HTMLElement | null} */
    let bassWrapEl = null;
    /** @type {HTMLElement | null} */
    let accompWrapEl = null;
    /** @type {HTMLElement | null} */
    let drumsPanelEl = null;
    /** @type {HTMLElement | null} */
    let bassPanelEl = null;
    /** @type {HTMLElement | null} */
    let accompPanelEl = null;
    /** @type {HTMLElement | null} */
    let ambientWrapEl = null;
    /** @type {HTMLElement | null} */
    let ambientBtnEl = null;
    /** @type {HTMLElement | null} */
    let ambientPanelEl = null;
    /** @type {HTMLElement | null} */
    let spatialWrapEl = null;
    /** @type {HTMLElement | null} */
    let masterVolPopEl = null;
    /** @type {HTMLElement | null} */
    let volFillEl = null;
    /** @type {number | undefined} */
    let masterVolPeekTimer;
    let masterVolBarPointerId = -1;
    let masterVolBarIsTouch = false;
    let masterVolHoldDragActive = false;
    let masterVolHoldStartY = 0;
    let masterVolHoldStartVal = 0.85;
    let masterVolHoldDragged = false;
    /** @type {HTMLElement | null} */
    let spatialBtnEl = null;
    /** @type {HTMLElement | null} */
    let chordPopoverEl = null;
    /** @type {HTMLElement | null} */
    let motifNextBtnEl = null;
    /** @type {HTMLElement | null} */
    let exitSummaryEl = null;
    /** @type {HTMLElement | null} */
    let exitSummaryTimeEl = null;

    function hasActiveAutoSolo() {
      return Boolean(autoSoloActive && melodyTimbre);
    }

    function hasActiveGroove() {
      if (hasActiveAutoSolo() || drumPreset !== 'off' || bassEnabled) return true;
      return Boolean(accompEnabled && grid.some(Boolean));
    }

    function isPlaying() {
      return Boolean(openFlag && hasActiveGroove() && !groovePaused);
    }

    function getAmbientFlags() {
      const st = ctx.state;
      const purr = Boolean(st?.ambient?.purr?.on);
      const noise = Boolean(st?.bgNoiseOn);
      const fire = Boolean(st?.ambient?.fire?.on);
      return { purr, noise, fire, any: purr || noise || fire };
    }

    /** @param {'purr' | 'noise' | 'fire'} kind */
    function getAmbientLayerVolume(kind) {
      const raw = kind === 'noise' ? ctx.state?.bgNoiseVol : ctx.state?.ambient?.[kind]?.vol;
      const num = Number(raw);
      return Number.isFinite(num) ? Math.max(0.05, Math.min(1, num)) : 0.35;
    }

    /**
     * @param {'purr' | 'noise' | 'fire'} kind
     * @param {number} vol
     * @param {boolean} isOpen
     */
    function syncAmbientVolUI(kind, vol, isOpen) {
      const pop = el.jamOverlay?.querySelector?.(`[data-jam-ambient-vol="${kind}"]`);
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
        syncAmbientVolUI(ambVolActiveKind, getAmbientLayerVolume(ambVolActiveKind), false);
      }
      ambVolPointerId = -1;
      ambVolPendingKind = null;
      ambVolActiveKind = null;
      ambVolBtnEl = null;
      ambVolDragged = false;
    }

    function clearMotifRotateTimer() {
      if (motifRotateTimer !== undefined) {
        clearTimeout(motifRotateTimer);
        motifRotateTimer = undefined;
      }
    }

    function scheduleMotifRotate() {
      clearMotifRotateTimer();
      if (!openFlag || !hasActiveAutoSolo()) return;
      motifRotateTimer = window.setTimeout(() => {
        motifRotateTimer = undefined;
        if (openFlag && hasActiveAutoSolo()) {
          nextMotif(true);
        }
      }, MOTIF_ROTATE_MS);
    }

    function ensureMotifMatchesGrid() {
      const stepsPerBar = jamAudio?.getStepsPerBar?.(rhythmPattern) || 16;
      const barsInLoop = beatsPerCell === 4 ? LOOP_BARS : Math.max(2, Math.round(LOOP_BARS / 2));
      const expectedTotal = barsInLoop * stepsPerBar;
      if (
        !soloMotif ||
        soloMotif.stepsPerBar !== stepsPerBar ||
        soloMotif.totalSteps !== expectedTotal ||
        soloMotif.rhythmPattern !== rhythmPattern
      ) {
        if (motifMode === 'curated' && typeof jamAudio?.buildCuratedMotif === 'function') {
          soloMotif = jamAudio.buildCuratedMotif(curatedMotifIdx, {
            stepsPerBar,
            loopBars: LOOP_BARS,
            beatsPerCell,
            rhythmPattern
          });
        } else {
          soloMotif = jamAudio?.generateSoloMotif?.({
            stepsPerBar,
            loopBars: LOOP_BARS,
            beatsPerCell,
            rhythmPattern
          }) || null;
        }
        motifCreatedAtMs = Date.now();
      }
    }

    /** @param {boolean} [announce] */
    function nextCuratedMotif(announce = false) {
      const lib = jamAudio?.SOLO_MOTIF_LIBRARY || [];
      if (lib.length > 0 && soloMotif?.curated) {
        curatedMotifIdx = (curatedMotifIdx + 1) % lib.length;
      }
      motifMode = 'curated';
      const stepsPerBar = jamAudio?.getStepsPerBar?.(rhythmPattern) || 16;
      soloMotif = typeof jamAudio?.buildCuratedMotif === 'function'
        ? jamAudio.buildCuratedMotif(curatedMotifIdx, {
            stepsPerBar,
            loopBars: LOOP_BARS,
            beatsPerCell,
            rhythmPattern
          })
        : (jamAudio?.generateSoloMotif?.({ stepsPerBar, loopBars: LOOP_BARS, beatsPerCell, rhythmPattern }) || null);
      motifCreatedAtMs = Date.now();
      scheduleMotifRotate();
      syncTopControlsUI();
      syncSequencerConfig();
      if (!isTabHidden()) drawXyCanvas();
      if (announce) showToast?.(soloMotif?.name || 'Next motif', 1100);
    }

    /** @param {boolean} [announce] */
    function randomizeMotif(announce = false) {
      motifMode = 'random';
      if (!melodyTimbre) melodyTimbre = lastMelodyTimbre || 'glucophone';
      lastMelodyTimbre = melodyTimbre;
      autoSoloActive = true;
      groovePaused = false;
      const stepsPerBar = jamAudio?.getStepsPerBar?.(rhythmPattern) || 16;
      soloMotif = jamAudio?.generateSoloMotif?.({
        stepsPerBar,
        loopBars: LOOP_BARS,
        beatsPerCell,
        rhythmPattern
      }) || null;
      motifCreatedAtMs = Date.now();
      scheduleMotifRotate();
      syncTopControlsUI();
      syncSequencerConfig();
      if (!isTabHidden()) drawXyCanvas();
      if (announce) showToast?.('Random motif', 1000);
    }

    /** @param {boolean} [announce] */
    function regenerateMotif(announce = false) {
      nextCuratedMotif(announce);
    }

    /** @param {boolean} [announce] */
    function nextMotif(announce = true) {
      if (!hasActiveAutoSolo()) {
        if (!melodyTimbre) melodyTimbre = lastMelodyTimbre || 'glucophone';
        lastMelodyTimbre = melodyTimbre;
        autoSoloActive = true;
        groovePaused = false;
      }
      if (motifMode === 'random') randomizeMotif(announce);
      else nextCuratedMotif(announce);
    }

    /** @param {boolean} [announce] */
    function toggleRandomMotifMode(announce = true) {
      if (!hasActiveAutoSolo()) {
        if (!melodyTimbre) melodyTimbre = lastMelodyTimbre || 'glucophone';
        lastMelodyTimbre = melodyTimbre;
        autoSoloActive = true;
        groovePaused = false;
      }
      if (motifMode === 'random') {
        motifMode = 'curated';
        const stepsPerBar = jamAudio?.getStepsPerBar?.(rhythmPattern) || 16;
        soloMotif = typeof jamAudio?.buildCuratedMotif === 'function'
          ? jamAudio.buildCuratedMotif(curatedMotifIdx, { stepsPerBar, loopBars: LOOP_BARS, beatsPerCell, rhythmPattern })
          : soloMotif;
        motifCreatedAtMs = Date.now();
        scheduleMotifRotate();
        syncTopControlsUI();
        syncSequencerConfig();
        drawXyCanvas();
        if (announce) showToast?.(`Presets · ${soloMotif?.name || ''}`.trim(), 1200);
      } else {
        randomizeMotif(false);
        if (announce) showToast?.('Melody: Random', 1200);
      }
    }

    /** @param {boolean} [announce] */
    function rerollRandomTimbre(announce = true) {
      setMelodyTimbre('random', { reroll: true, announce });
    }

    function clearRenderDebounce() {
      if (renderDebounceTimer !== undefined) {
        clearTimeout(renderDebounceTimer);
        renderDebounceTimer = undefined;
      }
    }

    function clearBarUiTimer() {
      if (barUiTimer !== undefined) {
        clearTimeout(barUiTimer);
        barUiTimer = undefined;
      }
    }

    function clearSoloFlashTimer() {
      if (soloFlashTimer !== undefined) {
        clearTimeout(soloFlashTimer);
        soloFlashTimer = undefined;
      }
    }

    function scheduleSoloFlashTick() {
      clearSoloFlashTimer();
      if (!openFlag || !isPlaying() || !hasActiveAutoSolo() || isTabHidden()) return;
      const phase = engine?.getPlaybackPhase?.();
      if (!phase || !phase.playing || !(phase.loopDurSec > 0)) {
        soloFlashTimer = window.setTimeout(scheduleSoloFlashTick, 180);
        return;
      }
      const events = jamAudio?.resolveMotifEvents?.(soloMotif, { keyId, x: xyX, y: xyY, zenMode, zenSeed }) || [];
      const totalSteps = Math.max(1, soloMotif?.totalSteps || 32);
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
        if (!openFlag || !isPlaying() || !hasActiveAutoSolo() || isTabHidden()) return;
        flashPadHit();
        scheduleSoloFlashTick();
      }, delayMs);
    }

    function scheduleBarUiTick() {
      clearBarUiTimer();
      if (!openFlag || !isPlaying() || isTabHidden()) return;
      const phase = engine?.getPlaybackPhase?.();
      const barDurSec = (60 / Math.max(40, bpm)) * 4;
      const cellDurSec = beatsPerCell === 4 ? barDurSec : barDurSec / 2;
      if (!phase || !phase.playing || !(phase.loopDurSec > 0)) {
        barUiTimer = window.setTimeout(scheduleBarUiTick, 220);
        return;
      }
      const elapsed = Math.max(0, phase.currentTime - phase.loopStartTime);
      const posInLoop = elapsed % phase.loopDurSec;
      const nextIdx = Math.floor(posInLoop / cellDurSec) % LOOP_BARS;
      if (nextIdx !== currentBar) {
        currentBar = nextIdx;
        syncPlayingBarUI();
      }
      const remSec = cellDurSec - (posInLoop % cellDurSec);
      const delayMs = Math.max(80, Math.min(4000, Math.round(remSec * 1000) + 20));
      barUiTimer = window.setTimeout(scheduleBarUiTick, delayMs);
    }

    function buildMarkup() {
      const keysHtml = (jamAudio?.JAM_KEYS || [])
        .map((/** @type {any} */ k) => `<button type="button" class="jam-pill jam-key-pill" data-jam-key="${k.id}" aria-pressed="false" aria-label="${k.label}" data-tip="${k.label}"></button>`)
        .join('');

      const timbresHtml = (jamAudio?.MELODY_TIMBRES || [])
        .map((/** @type {any} */ t) => {
          const tip = t.id === 'random' ? 'Random Timbre · Hold: Reroll' : t.label;
          return `<button type="button" class="jam-pill jam-icon-pill" data-jam-timbre="${t.id}" aria-label="${tip}" data-tip="${tip}">${JAM_ICONS[t.id] || ''}</button>`;
        })
        .join('');

      const rhythmHtml = (jamAudio?.RHYTHM_PATTERNS || [])
        .map((/** @type {any} */ r) => `<button type="button" class="jam-pill jam-icon-pill" data-jam-pattern="${r.id}" aria-label="${r.label}" data-tip="${r.label}">${JAM_ICONS[r.id] || ''}</button>`)
        .join('');

      const bassPatternsHtml = (jamAudio?.BASS_PATTERN_MODES || [])
        .map((/** @type {any} */ b) => `<button type="button" class="jam-pill jam-icon-pill" data-jam-bass-pattern="${b.id}" aria-label="${b.label}" data-tip="${b.label}">${JAM_ICONS[b.id] || ''}</button>`)
        .join('');

      const accompPatternsHtml = (jamAudio?.ACCOMP_PATTERNS || [])
        .map((/** @type {any} */ p) => `<button type="button" class="jam-pill jam-icon-pill" data-jam-accomp-pattern="${p.id}" aria-label="${p.label}" data-tip="${p.label}">${JAM_ICONS[p.id] || ''}</button>`)
        .join('');

      const chordsHtml = (jamAudio?.getTransposedChords?.(keyId) || [])
        .map((/** @type {any} */ c) => `
          <button type="button" class="jam-chord-chip" data-chord="${c.id}" data-quality="${c.quality}" style="--chord-color:${c.color};--chord-bg:${c.bg};--chord-border:${c.border};">
            <span class="jam-chord-label">${c.name}</span>
          </button>`)
        .join('');

      const sandGrainsHtml = JAM_SAND_GRAINS
        .map((g, i) => `<circle class="jam-sand-grain" data-grain="${i}" cx="${g.cx.toFixed(2)}" cy="${g.cy.toFixed(2)}" r="${g.r.toFixed(2)}" style="--grain-a:${g.a.toFixed(3)}"/>`)
        .join('');

      return `
        <div class="jam-zen-backdrop" id="jamZenBackdrop" aria-hidden="true"></div>
        <div class="jam-stage-row">
          <div class="jam-orbit-stage">
            <div class="jam-xy-wrap" id="jamXyWrap">
              <canvas class="jam-xy-canvas" id="jamXyCanvas" width="320" height="320" role="application" aria-label="Solo Motif X/Y Pad · Y Register · X Density"></canvas>
              <span class="jam-bpm-flash" id="jamBpmFlash" aria-hidden="true">${bpm}</span>
              <svg class="jam-sand-ring" id="jamSandRing" viewBox="0 0 200 200" aria-hidden="true">${sandGrainsHtml}</svg>
              <svg class="jam-zen-exit-ring" id="jamZenExitRing" viewBox="0 0 200 200" aria-hidden="true">
                <circle class="jam-zen-exit-track" cx="100" cy="100" r="98"/>
                <circle class="jam-zen-exit-fill" id="jamZenExitFill" cx="100" cy="100" r="98"/>
              </svg>
              <svg class="jam-timeline-strip" id="jamTimelineStrip" viewBox="0 0 200 200" aria-hidden="true"></svg>
              <div class="jam-chord-popover" id="jamChordPopover" role="dialog" aria-label="Replace Chord">${chordsHtml}</div>
            </div>
            <div class="jam-top-bar">
              <div class="jam-key-row" id="jamKeyRow" role="group" aria-label="Key">${keysHtml}</div>
              <button type="button" class="jam-bpm-btn" id="jamCenter" aria-label="Tempo ${bpm} BPM · Drag ↕ · Hold: Stop/Resume" data-tip="Tempo ${bpm} BPM · Drag ↕ · Hold: Stop/Resume">${JAM_ICONS.tempo}</button>
              <button type="button" class="jam-rate-btn" id="jamRateBtn" aria-label="Chord length: ½ bar (2 beats)" data-tip="Chord length: ½ bar (2 beats)" aria-hidden="true" aria-pressed="false">½</button>
            </div>
            <div class="jam-side-col jam-unlock-col unlocked" id="jamUnlockBar">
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
                <button type="button" class="jam-action-btn" id="jamAccompBtn" aria-expanded="false" aria-pressed="false" aria-label="Accomp: Off (Pad) · Hold: Style" data-tip="Accomp: Off (Pad) · Hold: Style">${JAM_ICONS.accompAction}</button>
                <div class="jam-panel jam-flyout" id="jamAccompPanel" role="region" aria-label="Accompaniment Style">
                  <div class="jam-pill-group">${accompPatternsHtml}</div>
                </div>
              </div>
              <div class="jam-action-wrap jam-stop-wrap" id="jamGrooveToggleWrap">
                <svg class="jam-stop-ring" id="jamStopRing" viewBox="0 0 64 64" aria-hidden="true">
                  <circle class="jam-stop-ring-track" cx="32" cy="32" r="29.5"/>
                  <circle class="jam-stop-ring-fill" id="jamStopRingFill" cx="32" cy="32" r="29.5"/>
                </svg>
                <button type="button" class="jam-action-btn jam-groove-toggle" id="jamGrooveToggleBtn" aria-label="Stop Groove · Hold & Pull ↓: Sleep Timer" data-tip="Stop Groove · Hold & Pull ↓: Sleep Timer">${JAM_ICONS.stop}</button>
                <span class="jam-stop-timer-readout" id="jamStopTimerReadout" aria-hidden="true"></span>
                <div class="jam-stop-cord" id="jamStopCord" aria-hidden="true">
                  <div class="jam-stop-cord-line" id="jamStopCordLine"></div>
                  <div class="jam-stop-cord-knob" id="jamStopCordKnob">
                    <span class="jam-stop-cord-val" id="jamStopCordVal">Off</span>
                  </div>
                </div>
              </div>
            </div>
            <div class="jam-side-col" id="jamTimbreRow" role="group" aria-label="Instrument">${timbresHtml}<button type="button" class="jam-pill jam-icon-pill jam-motif-next-btn" id="jamMotifNextBtn" aria-label="Next Motif · Hold: Random" data-tip="Next Motif · Hold: Random" aria-pressed="false">${JAM_ICONS.nextMotif}</button></div>
          </div>
        </div>
        <button type="button" class="jam-exit-btn" id="jamExitBtn" aria-label="Exit Jam Mode (Esc)" data-tip="Exit Jam Mode (Esc)">${JAM_ICONS.close}</button>
        <div class="jam-bottom-bar" id="jamBottomBar" role="group" aria-label="Output Controls">
          <div class="jam-action-wrap jam-ambient-wrap" id="jamAmbientWrap" data-jam-flyout-wrap="ambient">
            <button type="button" class="jam-spatial-btn jam-ambient-btn" id="jamAmbientBtn" aria-expanded="false" aria-pressed="false" aria-label="Ambient · Hold: Layers" data-tip="Ambient · Hold: Layers">${JAM_ICONS.ambient}</button>
            <div class="jam-panel jam-flyout jam-flyout-up" id="jamAmbientPanel" role="region" aria-label="Ambient Sounds">
              <div class="jam-pill-group">
                <div class="jam-amb-layer-wrap" data-jam-ambient-wrap="purr">
                  <div class="jam-amb-vol-pop" data-jam-ambient-vol="purr" aria-hidden="true"><div class="jam-amb-vol-fill"></div></div>
                  <button type="button" class="jam-pill jam-icon-pill" data-jam-ambient="purr" aria-pressed="false" aria-label="Purr · Hold: Volume" data-tip="Purr · Hold: Volume">${JAM_ICONS.ambientPurr}</button>
                </div>
                <div class="jam-amb-layer-wrap" data-jam-ambient-wrap="noise">
                  <div class="jam-amb-vol-pop" data-jam-ambient-vol="noise" aria-hidden="true"><div class="jam-amb-vol-fill"></div></div>
                  <button type="button" class="jam-pill jam-icon-pill" data-jam-ambient="noise" aria-pressed="false" aria-label="White Noise · Hold: Volume" data-tip="White Noise · Hold: Volume">${JAM_ICONS.ambientNoise}</button>
                </div>
                <div class="jam-amb-layer-wrap" data-jam-ambient-wrap="fire">
                  <div class="jam-amb-vol-pop" data-jam-ambient-vol="fire" aria-hidden="true"><div class="jam-amb-vol-fill"></div></div>
                  <button type="button" class="jam-pill jam-icon-pill" data-jam-ambient="fire" aria-pressed="false" aria-label="Fire · Hold: Volume" data-tip="Fire · Hold: Volume">${JAM_ICONS.ambientFire}</button>
                </div>
              </div>
            </div>
          </div>
          <button type="button" class="jam-spatial-btn jam-zen-btn" id="jamZenBtn" aria-label="Дзен-режим" data-tip="Zen Mode" aria-pressed="false">${JAM_ICONS.zen}</button>
          <div class="jam-action-wrap jam-spatial-wrap" id="jamSpatialWrap" data-jam-flyout-wrap="spatial">
            <div class="jam-panel jam-master-vol-pop" id="jamMasterVolPop" role="slider" tabindex="0" aria-label="Jam Volume" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(masterVolume * 100)}" aria-hidden="true">
              <div class="jam-master-vol-track">
                <div class="jam-amb-vol-fill" id="jamVolFill" style="height:${Math.round(masterVolume * 100)}%"></div>
              </div>
            </div>
            <button type="button" class="jam-spatial-btn" id="jamSpatialBtn" aria-expanded="false" aria-label="Spatial: Off · Volume" data-tip="Spatial: Off · Volume" aria-pressed="false">${JAM_ICONS.spatialOff}</button>
          </div>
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
        <div class="jam-exit-summary" id="jamExitSummary" aria-hidden="true">
          <span class="jam-exit-summary-time" id="jamExitSummaryTime">1m</span>
        </div>
      `;
    }

    /**
     * Draw circular 3D dotted trackball-sphere X/Y pad strictly on demand (event-driven, flat fills only).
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
      const drawX = padFloatActive && xyPointerId === -1 ? visX : xyX;
      const drawY = padFloatActive && xyPointerId === -1 ? visY : xyY;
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
      const soloOn = hasActiveAutoSolo();
      const accentRgb = cachedAccentRgb || (cachedAccentRgb = getAccentHiRgb());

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

      if (!notesHidden) {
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
      if (padFloatActive && soloOn) {
        g.strokeStyle = `rgba(${accentRgb}, 0.33)`;
        g.lineWidth = 1;
        g.beginPath();
        g.arc(px, py, 3.9 * dotScale, 0, Math.PI * 2);
        g.stroke();
      }
    }

    function clearSoloHitTimer() {
      if (soloHitTimer !== undefined) {
        clearTimeout(soloHitTimer);
        soloHitTimer = undefined;
      }
    }

    /** @param {boolean} active */
    function setSoloHit(active) {
      soloHitActive = Boolean(active);
      xyCanvasEl?.classList?.toggle('solo-hit', soloHitActive);
      xyWrapEl?.classList?.toggle('solo-hit', soloHitActive);
    }

    function flashPadHit() {
      if (!openFlag) return;
      clearSoloHitTimer();
      setSoloHit(true);
      soloHitTimer = window.setTimeout(() => {
        soloHitTimer = undefined;
        setSoloHit(false);
      }, SOLO_HIT_FLASH_MS);
    }

    /** @param {{ debounceMs?: number }} [opts] */
    function syncSequencerConfig(opts = {}) {
      if (hasActiveAutoSolo()) ensureMotifMatchesGrid();
      engine?.setConfig?.({
        bpm,
        keyId,
        masterVolume,
        spatialMode,
        melodyTimbre: hasActiveAutoSolo() ? melodyTimbre : '',
        drumPreset,
        rhythmPattern,
        accompEnabled,
        accompPattern,
        bassEnabled,
        bassPattern,
        autoSoloEnabled: hasActiveAutoSolo(),
        autoSoloX: xyX,
        autoSoloY: xyY,
        soloMotif,
        randomTimbre,
        zenMode,
        zenSeed,
        beatsPerCell,
        loopBars: LOOP_BARS,
        grid
      });
      clearRenderDebounce();
      if (!openFlag || !hasActiveGroove() || groovePaused) {
        currentBar = -1;
        clearBarUiTimer();
        clearSoloFlashTimer();
        clearPadFloatTimer();
        engine?.stopAll?.();
        syncPlayingBarUI();
        ctx.sound?.syncJamKeepalive?.(false);
        return;
      }
      ctx.sound?.syncJamKeepalive?.(true);
      const waitMs = Number(opts.debounceMs) || 0;
      if (waitMs > 0) {
        renderDebounceTimer = window.setTimeout(() => {
          renderDebounceTimer = undefined;
          if (openFlag && isPlaying()) {
            engine?.syncRunning?.();
            scheduleBarUiTick();
            scheduleSoloFlashTick();
            if (padFloatActive && padFloatTimer === undefined) schedulePadFloatTick();
          }
        }, waitMs);
      } else {
        engine?.syncRunning?.();
        scheduleBarUiTick();
        scheduleSoloFlashTick();
        if (padFloatActive && padFloatTimer === undefined) schedulePadFloatTick();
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

      const beatDur = `${(60 / Math.max(40, bpm)).toFixed(3)}s`;
      overlay.style?.setProperty?.('--jam-beat-dur', beatDur);
      const pending = engine?.getPendingState?.() || {
        active: Boolean(engine?.isAccompPending?.()),
        accomp: Boolean(engine?.isAccompPending?.()),
        key: false,
        keyId: null
      };
      const audibleKey = pending.key ? (engine?.getActiveKeyId?.() || keyId) : keyId;

      const keyBtns = overlay.querySelectorAll?.('[data-jam-key]') || [];
      for (const btn of keyBtns) {
        const btnKey = btn.getAttribute('data-jam-key');
        const active = btnKey === audibleKey;
        const waiting = Boolean(pending.key && btnKey === pending.keyId);
        btn.classList.toggle('active', active);
        btn.classList.toggle('waiting', waiting);
        btn.setAttribute('aria-pressed', String(btnKey === keyId));
      }

      const timbreBtns = overlay.querySelectorAll?.('[data-jam-timbre]') || [];
      for (const btn of timbreBtns) {
        const tid = btn.getAttribute('data-jam-timbre') || '';
        const active = Boolean(autoSoloActive && melodyTimbre === tid);
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', String(active));
      }
      if (motifNextBtnEl) {
        const randActive = Boolean(hasActiveAutoSolo() && motifMode === 'random');
        setBtnIcon(motifNextBtnEl, randActive ? 'shuffle' : 'nextMotif');
        const nextTip = randActive
          ? 'Random Melody · Click: Next · Hold: Presets'
          : (soloMotif?.name ? `Motif: ${soloMotif.name} · Hold: Random` : 'Next Motif · Hold: Random');
        motifNextBtnEl.classList.toggle('active', randActive);
        motifNextBtnEl.setAttribute('aria-pressed', String(randActive));
        motifNextBtnEl.setAttribute('aria-label', nextTip);
        motifNextBtnEl.setAttribute('data-tip', nextTip);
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
        const showRate = Boolean(toolsUnlocked && accompEnabled && grid.some(Boolean));
        const fullBar = beatsPerCell === 4;
        const rateTip = fullBar ? 'Chord length: 1 bar (4 beats)' : 'Chord length: ½ bar (2 beats)';
        rateBtnEl.textContent = fullBar ? '1' : '½';
        rateBtnEl.classList.toggle('visible', showRate);
        rateBtnEl.setAttribute('aria-hidden', String(!showRate));
        rateBtnEl.setAttribute('aria-pressed', String(fullBar));
        rateBtnEl.setAttribute('aria-label', rateTip);
        rateBtnEl.setAttribute('data-tip', rateTip);
      }

      if (centerBtnEl) {
        const bpmTip = `Tempo ${bpm} BPM · Drag ↕ · Hold: Stop/Resume`;
        const swingOn = Boolean(openFlag && !groovePaused && (drumPreset !== 'off' || bassEnabled));
        centerBtnEl.classList.toggle('swinging', swingOn);
        centerBtnEl.style?.setProperty?.('--jam-beat-dur', `${(60 / Math.max(40, bpm)).toFixed(3)}s`);
        centerBtnEl.setAttribute('aria-label', bpmTip);
        centerBtnEl.setAttribute('data-tip', bpmTip);
      }
      if (bpmFlashEl) bpmFlashEl.textContent = String(bpm);
      syncVolStripUI();

      if (spatialBtnEl) {
        const spMeta = (jamAudio?.SPATIAL_MODES || []).find((/** @type {any} */ m) => m.id === spatialMode)
          || { id: 0, label: 'Spatial: Off' };
        const spIcon = spatialMode === 1 ? 'spatialSpeakers' : spatialMode === 2 ? 'spatialHeadphones' : 'spatialOff';
        const spTip = `${spMeta.label} · Volume`;
        spatialBtnEl.classList.toggle('active', spatialMode > 0);
        spatialBtnEl.setAttribute('aria-pressed', String(spatialMode > 0));
        spatialBtnEl.setAttribute('aria-expanded', String(activePanel === 'spatial'));
        spatialBtnEl.setAttribute('aria-label', spTip);
        spatialBtnEl.setAttribute('data-tip', spTip);
        setBtnIcon(spatialBtnEl, spIcon);
      }

      const grooveActive = hasActiveGroove();
      const sleepActive = Boolean((Number(ctx.state?.sleepEndMs) || 0) > 0 || ctx.state?.sleepEndOfTrack);
      const showStopToggle = grooveActive || groovePaused || sleepActive;
      if (unlockBarEl) unlockBarEl.classList.toggle('unlocked', toolsUnlocked);
      if (grooveToggleWrapEl) grooveToggleWrapEl.classList.toggle('visible', showStopToggle);
      if (grooveToggleBtnEl) {
        grooveToggleBtnEl.classList.toggle('visible', showStopToggle);
        grooveToggleBtnEl.classList.toggle('paused', !grooveActive && groovePaused);
        setBtnIcon(grooveToggleBtnEl, grooveActive ? 'stop' : 'play');
        const tip = grooveActive ? 'Stop Groove · Hold & Pull ↓: Sleep Timer' : 'Resume Groove · Hold & Pull ↓: Sleep Timer';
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
        const presets = jamAudio?.CHORD_PRESETS || jamAudio?.ACCOMP_PRESETS || [];
        const activePreset = accompEnabled && accompPresetIdx >= 0 ? presets[accompPresetIdx] : null;
        const accompOn = Boolean(accompEnabled && grid.some(Boolean));
        const patMeta = (jamAudio?.ACCOMP_PATTERNS || []).find((/** @type {any} */ p) => p.id === accompPattern);
        const patLabel = patMeta ? patMeta.label : accompPattern;
        /** @type {Record<string, string>} */
        const presetIconMap = {
          circle: 'presetCircle',
          square: 'presetSquare',
          diamond: 'presetDiamond',
          oval: 'presetOval'
        };
        const accompIcon = accompOn
          ? ((activePreset && presetIconMap[activePreset.id]) || 'hammond')
          : 'accompAction';
        const accompTip = activePreset
          ? `Accomp: ${activePreset.label} (${patLabel}) · Hold: Style`
          : accompOn
            ? `Accomp: Custom (${patLabel}) · Hold: Style`
            : `Accomp: Off (${patLabel}) · Hold: Style`;
        const accompWaiting = Boolean(accompOn && pending.accomp);
        accompBtnEl.classList.toggle('active', Boolean(accompOn && !accompWaiting));
        accompBtnEl.classList.toggle('waiting', accompWaiting);
        accompBtnEl.setAttribute('aria-pressed', String(accompOn));
        accompBtnEl.setAttribute('aria-expanded', String(activePanel === 'accomp'));
        setBtnIcon(accompBtnEl, accompIcon);
        accompBtnEl.setAttribute('data-tip', accompTip);
        accompBtnEl.setAttribute('aria-label', accompTip);
      }

      if (timelineStripEl) {
        const stripWaiting = Boolean(accompEnabled && grid.some(Boolean) && (pending.accomp || pending.key));
        timelineStripEl.classList.toggle('waiting', stripWaiting);
      }

      const amb = getAmbientFlags();
      const ambBtns = overlay.querySelectorAll?.('[data-jam-ambient]') || [];
      for (const btn of ambBtns) {
        const kind = btn.getAttribute('data-jam-ambient');
        const active = kind === 'purr' ? amb.purr : kind === 'noise' ? amb.noise : kind === 'fire' ? amb.fire : false;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', String(active));
        if (kind === 'purr' || kind === 'noise' || kind === 'fire') {
          syncAmbientVolUI(kind, getAmbientLayerVolume(kind), ambVolActiveKind === kind);
        }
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
      const ambientOpen = toolsUnlocked && activePanel === 'ambient';
      const spatialOpen = toolsUnlocked && activePanel === 'spatial';
      if (drumsPanelEl) drumsPanelEl.classList.toggle('open', drumsOpen);
      if (bassPanelEl) bassPanelEl.classList.toggle('open', bassOpen);
      if (accompPanelEl) accompPanelEl.classList.toggle('open', accompOpen);
      if (ambientPanelEl) ambientPanelEl.classList.toggle('open', ambientOpen);
      if (masterVolPopEl) {
        const volPopVisible = spatialOpen || masterVolPeekTimer !== undefined;
        masterVolPopEl.classList.toggle('open', volPopVisible);
        masterVolPopEl.setAttribute('aria-hidden', String(!volPopVisible));
      }
      if (drumsWrapEl) drumsWrapEl.classList.toggle('flyout-open', drumsOpen);
      if (bassWrapEl) bassWrapEl.classList.toggle('flyout-open', bassOpen);
      if (accompWrapEl) accompWrapEl.classList.toggle('flyout-open', accompOpen);
      if (ambientWrapEl) ambientWrapEl.classList.toggle('flyout-open', ambientOpen);
      if (spatialWrapEl) spatialWrapEl.classList.toggle('flyout-open', spatialOpen);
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
      const hasChords = accompEnabled && grid.some(Boolean);
      const showStrip = toolsUnlocked && hasChords;
      const pending = engine?.getPendingState?.() || { active: false, accomp: Boolean(engine?.isAccompPending?.()), key: false, keyId: null };
      const renderKey = `${showStrip}|${keyId}|${popoverCellIdx}|${grid.join(',')}`;
      const wasOpen = timelineStripEl.classList.contains('open');
      timelineStripEl.setAttribute('aria-hidden', String(!showStrip));
      timelineStripEl.classList.toggle('waiting', Boolean(showStrip && (pending.accomp || pending.key)));
      if (!showStrip) {
        timelineStripEl.classList.remove('open');
        timelineStripEl.classList.remove('waiting');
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

    function triggerDiceRollAnim() {
      const btn = el.jamOverlay?.querySelector?.('[data-jam-timbre="random"]');
      if (!btn) return;
      if (diceAnimTimer !== undefined) {
        clearTimeout(diceAnimTimer);
        diceAnimTimer = undefined;
      }
      btn.classList?.remove('dice-rolling');
      try { void btn.offsetWidth; } catch {}
      btn.classList?.add('dice-rolling');
      diceAnimTimer = window.setTimeout(() => {
        diceAnimTimer = undefined;
        btn.classList?.remove('dice-rolling');
      }, 460);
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
     * Adjust X (motif density / sparseness) and Y (register shift in key) as a gentle motif corrector.
     * @param {number} nextX
     * @param {number} nextY
     * @param {{ activate?: boolean, preview?: boolean, debounceMs?: number }} [opts]
     */
    function setXy(nextX, nextY, { activate = true, preview = false, debounceMs = 0 } = {}) {
      xyX = clamp01(nextX);
      xyY = clamp01(nextY);
      visX = xyX;
      visY = xyY;
      if (activate) {
        if (!melodyTimbre) melodyTimbre = lastMelodyTimbre || 'glucophone';
        lastMelodyTimbre = melodyTimbre;
        autoSoloActive = true;
        groovePaused = false;
        ensureMotifMatchesGrid();
        scheduleMotifRotate();
      }
      if (preview && jamAudio && melodyTimbre) {
        const scale = jamAudio.getScaleNotes?.(keyId) || [];
        if (scale.length > 0) {
          const idx = Math.max(0, Math.min(scale.length - 1, Math.round(xyY * (scale.length - 1))));
          engine?.playMelodyNote?.(scale[idx].midi, melodyTimbre, undefined, 0.72, randomTimbre);
          flashPadHit();
        }
      }
      syncTopControlsUI();
      syncSequencerConfig({ debounceMs });
      drawXyCanvas();
    }

    /**
     * Nudge X/Y coordinates via keyboard arrow keys.
     * @param {number} dx
     * @param {number} dy
     */
    function nudgeXy(dx, dy) {
      setXy(xyX + dx, xyY + dy, { activate: true, preview: false, debounceMs: 0 });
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
    function computePadFloatTarget(fromX, fromY, stepDist = PAD_FLOAT_STEP_DIST) {
      padFloatStepCount += 1;
      padFloatAngle += Math.sin(padFloatStepCount * 1.6180339) * 0.34;
      let nx = fromX + Math.cos(padFloatAngle) * stepDist;
      let ny = fromY + Math.sin(padFloatAngle) * stepDist;
      if (Math.hypot(nx - 0.5, ny - 0.5) > PAD_FLOAT_MAX_RADIUS) {
        padFloatAngle = Math.atan2(0.5 - fromY, 0.5 - fromX) + (padFloatStepCount % 2 === 0 ? 0.55 : -0.55);
        nx = Math.max(0.14, Math.min(0.86, fromX + Math.cos(padFloatAngle) * stepDist));
        ny = Math.max(0.14, Math.min(0.86, fromY + Math.sin(padFloatAngle) * stepDist));
      }
      return { x: clamp01(nx), y: clamp01(ny) };
    }

    function getPadFloatBarMs() {
      const barDurSec = (60 / Math.max(40, bpm)) * 4;
      return Math.max(2400, Math.min(8000, Math.round(barDurSec * 1000)));
    }

    /** @param {boolean} hidden */
    function getPadFloatStepMs(hidden) {
      const barMs = getPadFloatBarMs();
      if (!hidden) return zenMode ? Math.min(14000, barMs * 2) : barMs;
      return Math.max(PAD_FLOAT_BG_MIN_MS, Math.min(PAD_FLOAT_BG_MAX_MS, barMs * 3));
    }

    function schedulePadFloatAnimTick() {
      clearPadFloatAnimTimer();
      if (!openFlag || !padFloatActive || !isPlaying() || !hasActiveAutoSolo() || isTabHidden() || xyPointerId !== -1) return;
      padFloatAnimTimer = window.setTimeout(() => {
        padFloatAnimTimer = undefined;
        if (!openFlag || !padFloatActive || !isPlaying() || !hasActiveAutoSolo() || isTabHidden() || xyPointerId !== -1) return;
        const t = clamp01((performance.now() - padFloatSegStartMs) / Math.max(1, padFloatSegDurMs));
        visX = padFloatFromX + (padFloatToX - padFloatFromX) * t;
        visY = padFloatFromY + (padFloatToY - padFloatFromY) * t;
        drawXyCanvas();
        if (t < 1) schedulePadFloatAnimTick();
      }, PAD_FLOAT_ANIM_MS);
    }

    function startPadFloatSegment() {
      const hidden = isTabHidden();
      padFloatFromX = xyX;
      padFloatFromY = xyY;
      visX = xyX;
      visY = xyY;
      const target = computePadFloatTarget(xyX, xyY, hidden ? PAD_FLOAT_BG_STEP_DIST : PAD_FLOAT_STEP_DIST);
      padFloatToX = target.x;
      padFloatToY = target.y;
      padFloatSegStartMs = performance.now();
      padFloatSegDurMs = getPadFloatStepMs(hidden);
      if (!hidden) schedulePadFloatAnimTick();
    }

    function schedulePadFloatTick() {
      clearPadFloatTimer();
      if (!openFlag || !padFloatActive || !isPlaying() || !hasActiveAutoSolo()) return;
      startPadFloatSegment();
      padFloatTimer = window.setTimeout(() => {
        padFloatTimer = undefined;
        if (!openFlag || !padFloatActive || !isPlaying() || !hasActiveAutoSolo()) return;
        xyX = padFloatToX;
        xyY = padFloatToY;
        visX = xyX;
        visY = xyY;
        if (zenMode) zenSeed += 1;
        syncSequencerConfig({ debounceMs: 0 });
        if (!isTabHidden()) drawXyCanvas();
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
        if (!hasActiveAutoSolo()) {
          if (!melodyTimbre) melodyTimbre = lastMelodyTimbre || 'glucophone';
          lastMelodyTimbre = melodyTimbre;
          autoSoloActive = true;
          groovePaused = false;
          ensureMotifMatchesGrid();
          scheduleMotifRotate();
        }
        syncTopControlsUI();
        syncSequencerConfig();
        drawXyCanvas();
        schedulePadFloatTick();
      } else {
        const moved = visX !== xyX || visY !== xyY;
        clearPadFloatTimer();
        if (moved) {
          xyX = clamp01(visX);
          xyY = clamp01(visY);
          syncSequencerConfig({ debounceMs: 0 });
        }
        drawXyCanvas();
      }
      if (announce) showToast?.(padFloatActive ? 'Pad Float: ON' : 'Pad Float: OFF', 1100);
    }

    /** @param {boolean} [announce] */
    function togglePadFloat(announce = false) {
      setPadFloat(!padFloatActive, announce);
    }

    function requestZenWakeLock() {
      try {
        const wl = navigator?.wakeLock;
        if (typeof wl?.request !== 'function' || zenWakeLock) return;
        const p = wl.request('screen');
        if (p && typeof p.then === 'function') {
          p.then((/** @type {any} */ sentinel) => {
            if (!zenMode || !openFlag) {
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

    function releaseZenWakeLock() {
      const sentinel = zenWakeLock;
      zenWakeLock = null;
      try {
        if (sentinel && typeof sentinel.release === 'function') {
          const p = sentinel.release();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        }
      } catch {}
    }

    function cancelZenExitHold() {
      if (zenHoldShowTimer !== undefined) {
        clearTimeout(zenHoldShowTimer);
        zenHoldShowTimer = undefined;
      }
      if (zenHoldCompleteTimer !== undefined) {
        clearTimeout(zenHoldCompleteTimer);
        zenHoldCompleteTimer = undefined;
      }
      xyWrapEl?.classList?.remove('zen-holding');
      try {
        if (zenHoldPointerId !== -1 && xyCanvasEl?.hasPointerCapture?.(zenHoldPointerId)) {
          xyCanvasEl.releasePointerCapture(zenHoldPointerId);
        }
      } catch {}
      zenHoldPointerId = -1;
      zenHoldDragging = false;
    }

    function enterZenMode() {
      if (!openFlag || zenMode) return;
      openPanel(null);
      closeChordPopover();
      closeHotkeys();
      hideTooltip?.();
      zenPrevState = {
        bpm,
        drumPreset,
        bassEnabled,
        bassPattern,
        accompEnabled,
        accompPattern,
        autoSoloActive,
        melodyTimbre,
        padFloatActive,
        xyX,
        xyY,
        beatsPerCell
      };
      zenMode = true;
      zenSeed += 1;
      if (!hasActiveAutoSolo()) {
        if (!melodyTimbre) melodyTimbre = lastMelodyTimbre || 'glucophone';
        lastMelodyTimbre = melodyTimbre;
        autoSoloActive = true;
      }
      groovePaused = false;
      padFloatActive = true;
      bpm = Math.max(BPM_MIN, Math.min(bpm, 46));
      beatsPerCell = 4;
      if (drumPreset === 'beat' || drumPreset === 'kick-shaker') drumPreset = 'off';
      if (accompEnabled) accompPattern = 'pad';
      if (bassEnabled) bassPattern = 'drone';
      xyX = Math.min(xyX, 0.52);
      visX = xyX;
      visY = xyY;
      ensureMotifMatchesGrid();
      scheduleMotifRotate();
      el.jamOverlay?.classList?.add('zen-mode');
      zenBtnEl?.classList?.add('active');
      zenBtnEl?.setAttribute?.('aria-pressed', 'true');
      requestZenWakeLock();
      syncTopControlsUI();
      renderGridAndStrip();
      syncSequencerConfig({ debounceMs: 0 });
      drawXyCanvas();
      schedulePadFloatTick();
    }

    /** @param {boolean} [announce] */
    function exitZenMode(announce = false) {
      if (!zenMode) return;
      cancelZenExitHold();
      releaseZenWakeLock();
      zenMode = false;
      el.jamOverlay?.classList?.remove('zen-mode');
      zenBtnEl?.classList?.remove('active');
      zenBtnEl?.setAttribute?.('aria-pressed', 'false');
      if (zenPrevState) {
        const prev = zenPrevState;
        zenPrevState = null;
        bpm = prev.bpm;
        drumPreset = prev.drumPreset;
        bassEnabled = prev.bassEnabled;
        bassPattern = prev.bassPattern;
        accompEnabled = prev.accompEnabled;
        accompPattern = prev.accompPattern;
        autoSoloActive = prev.autoSoloActive;
        melodyTimbre = prev.melodyTimbre;
        if (melodyTimbre) lastMelodyTimbre = melodyTimbre;
        padFloatActive = prev.padFloatActive;
        beatsPerCell = prev.beatsPerCell;
        xyX = prev.xyX;
        xyY = prev.xyY;
        visX = xyX;
        visY = xyY;
        ensureMotifMatchesGrid();
      }
      if (!padFloatActive) clearPadFloatTimer();
      else schedulePadFloatTick();
      syncTopControlsUI();
      renderGridAndStrip();
      syncSequencerConfig({ debounceMs: 0 });
      drawXyCanvas();
      if (announce) showToast?.('Zen Mode: OFF', 1100);
    }

    function toggleZenMode() {
      if (zenMode) exitZenMode(true);
      else enterZenMode();
    }

    function stopAutoSolo() {
      autoSoloActive = false;
      padFloatActive = false;
      clearPadFloatTimer();
      clearMotifRotateTimer();
      clearSoloFlashTimer();
      clearSoloHitTimer();
      setSoloHit(false);
      syncTopControlsUI();
      syncSequencerConfig();
      drawXyCanvas();
    }

    function readPlayerVolume() {
      if (ctx.state?.isMuted) return 0;
      const cur = Number(ctx.state?.curVolume);
      return Number.isFinite(cur) ? Math.round(clamp01(cur) * 100) / 100 : masterVolume;
    }

    /** @param {boolean} isOpen */
    function setMasterVolPopOpen(isOpen) {
      if (!masterVolPopEl) return;
      masterVolPopEl.classList.toggle('open', Boolean(isOpen));
      masterVolPopEl.setAttribute('aria-hidden', String(!isOpen));
    }

    /** @param {number} [ms] */
    function peekMasterVolPop(ms = 1100) {
      if (!masterVolPopEl) return;
      if (masterVolPeekTimer !== undefined) clearTimeout(masterVolPeekTimer);
      setMasterVolPopOpen(true);
      masterVolPeekTimer = window.setTimeout(() => {
        masterVolPeekTimer = undefined;
        if (activePanel !== 'spatial' && masterVolBarPointerId === -1 && !masterVolHoldDragActive) {
          setMasterVolPopOpen(false);
        }
      }, ms);
    }

    function cancelMasterVolState() {
      if (masterVolPeekTimer !== undefined) {
        clearTimeout(masterVolPeekTimer);
        masterVolPeekTimer = undefined;
      }
      if (masterVolPopEl) {
        try { if (masterVolBarPointerId !== -1 && masterVolPopEl.hasPointerCapture?.(masterVolBarPointerId)) masterVolPopEl.releasePointerCapture(masterVolBarPointerId); } catch {}
        masterVolPopEl.classList?.remove('dragging');
      }
      masterVolBarPointerId = -1;
      masterVolBarIsTouch = false;
      masterVolHoldDragActive = false;
      masterVolHoldDragged = false;
      setMasterVolPopOpen(activePanel === 'spatial');
    }

    function syncVolStripUI() {
      const pct = Math.round(masterVolume * 100);
      if (volFillEl?.style) volFillEl.style.height = `${pct}%`;
      if (masterVolPopEl) {
        masterVolPopEl.setAttribute('aria-valuenow', String(pct));
        masterVolPopEl.classList?.toggle('spatial-on', spatialMode === 1);
        masterVolPopEl.classList?.toggle('spatial-hrtf', spatialMode === 2);
      }
    }

    /** @param {number} frac */
    function setStopRingProgress(frac) {
      if (!stopRingFillEl?.style) return;
      const p = Math.max(0, Math.min(1, Number.isFinite(frac) ? frac : 0));
      stopRingFillEl.style.strokeDashoffset = (STOP_RING_CIRCUMFERENCE * (1 - p)).toFixed(2);
    }

    /** @param {number} dy */
    function stopSleepMinsForPull(dy) {
      if (dy < 14) return 0;
      const ratio = Math.max(0, Math.min(1, (dy - 14) / Math.max(1, STOP_CORD_MAX_PX - 14)));
      const idx = 1 + Math.round(ratio * (STOP_SLEEP_STEPS.length - 2));
      return STOP_SLEEP_STEPS[Math.max(1, Math.min(STOP_SLEEP_STEPS.length - 1, idx))];
    }

    /** @param {number} dy */
    function updateStopCordPreview(dy) {
      const clamped = Math.max(8, Math.min(STOP_CORD_MAX_PX, dy));
      if (stopCordLineEl?.style) stopCordLineEl.style.height = `${Math.round(clamped)}px`;
      const mins = stopSleepMinsForPull(dy);
      stopSleepPreviewMins = mins;
      if (stopCordValEl) stopCordValEl.textContent = mins > 0 ? `${mins}m` : 'Off';
      setStopRingProgress(mins / STOP_SLEEP_MAX_MINS);
    }

    function cancelStopSleepPull() {
      if (stopSleepHoldTimer !== undefined) {
        clearTimeout(stopSleepHoldTimer);
        stopSleepHoldTimer = undefined;
      }
      if (grooveToggleBtnEl) {
        try { if (stopSleepPointerId !== -1 && grooveToggleBtnEl.hasPointerCapture?.(stopSleepPointerId)) grooveToggleBtnEl.releasePointerCapture(stopSleepPointerId); } catch {}
        grooveToggleBtnEl.classList?.remove('holding');
      }
      grooveToggleWrapEl?.classList?.remove('pulling');
      if (stopCordLineEl?.style) stopCordLineEl.style.height = '0px';
      stopSleepPointerId = -1;
      stopSleepActive = false;
    }

    function syncSleepBarUI() {
      if (stopSleepActive) return;
      const st = ctx.state;
      const endMs = Number(st?.sleepEndMs) || 0;
      const endOfTrack = Boolean(st?.sleepEndOfTrack);
      const active = endMs > 0 || endOfTrack;
      const showStopToggle = hasActiveGroove() || groovePaused || active;
      if (grooveToggleWrapEl) {
        grooveToggleWrapEl.classList?.toggle('visible', showStopToggle);
        grooveToggleWrapEl.classList?.toggle('sleep-active', active);
      }
      if (grooveToggleBtnEl) grooveToggleBtnEl.classList?.toggle('visible', showStopToggle);
      if (!active) {
        setStopRingProgress(0);
        if (stopTimerReadoutEl) stopTimerReadoutEl.textContent = '';
        return;
      }
      if (endOfTrack) {
        const dur = Number(ctx.player?.getTrackDuration?.(st?.curIdx)) || 0;
        const ct = Number(el.audio?.currentTime) || 0;
        const frac = dur > 0 ? Math.max(0, Math.min(1, (dur - ct) / dur)) : 1;
        setStopRingProgress(frac);
        if (stopTimerReadoutEl) stopTimerReadoutEl.textContent = 'End';
        return;
      }
      const remMs = Math.max(0, endMs - Date.now());
      const frac = Math.max(0, Math.min(1, remMs / STOP_SLEEP_MAX_MS));
      const remMin = Math.max(1, Math.ceil(remMs / 60000));
      setStopRingProgress(frac);
      if (stopTimerReadoutEl) stopTimerReadoutEl.textContent = `${remMin}m`;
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

    /** @param {number} totalMins */
    function formatSessionMinutes(totalMins) {
      if (totalMins >= 60) {
        const h = Math.floor(totalMins / 60);
        const m = totalMins % 60;
        return m > 0 ? `${h}h${m < 10 ? '0' : ''}${m}` : `${h}h`;
      }
      return `${totalMins}m`;
    }

    /** @param {number} elapsedSec */
    function formatExitSessionDuration(elapsedSec) {
      const totalMins = Math.max(1, Math.round(Math.max(0, elapsedSec) / 60));
      const h = Math.floor(totalMins / 60);
      const m = totalMins % 60;
      if (h > 0) return m > 0 ? `${h}h${m}m` : `${h}h`;
      return `${totalMins}m`;
    }

    function clearExitTimers() {
      if (exitSummaryTimer !== undefined) {
        clearTimeout(exitSummaryTimer);
        exitSummaryTimer = undefined;
      }
      if (exitCleanTimer !== undefined) {
        clearTimeout(exitCleanTimer);
        exitCleanTimer = undefined;
      }
    }

    function clearSessionAnchorTimer() {
      if (sessionAnchorTimer !== undefined) {
        clearTimeout(sessionAnchorTimer);
        sessionAnchorTimer = undefined;
      }
    }

    /**
     * @param {string} text
     * @param {number} [durationMs]
     */
    function showSessionFlash(text, durationMs = SESSION_FLASH_MS) {
      if (bpmFlashTimer !== undefined) {
        clearTimeout(bpmFlashTimer);
        bpmFlashTimer = undefined;
      }
      if (!bpmFlashEl) return;
      bpmFlashEl.textContent = text;
      bpmFlashEl.classList?.add('session-flash');
      bpmFlashEl.classList?.add('show');
      if (durationMs > 0) {
        bpmFlashTimer = window.setTimeout(() => {
          bpmFlashTimer = undefined;
          bpmFlashEl?.classList?.remove('show');
          bpmFlashEl?.classList?.remove('session-flash');
        }, durationMs);
      }
    }

    function clearSandRingTimers() {
      if (sandRingTimer !== undefined) {
        clearTimeout(sandRingTimer);
        sandRingTimer = undefined;
      }
      if (sandCompleteTimer !== undefined) {
        clearTimeout(sandCompleteTimer);
        sandCompleteTimer = undefined;
      }
    }

    /**
     * @param {number} count
     * @param {boolean} complete
     */
    function applySandRingCount(count, complete) {
      const n = Math.max(0, Math.min(SESSION_SAND_COUNT, count));
      sandGrainsLit = n;
      sandRingEl?.classList?.toggle('complete', Boolean(complete));
      for (let i = 0; i < sandGrainEls.length; i++) {
        sandGrainEls[i]?.classList?.toggle('lit', i < n);
      }
    }

    function triggerSandCycleComplete() {
      if (sandCompleteTimer !== undefined) {
        clearTimeout(sandCompleteTimer);
        sandCompleteTimer = undefined;
      }
      sandCycleComplete = true;
      applySandRingCount(SESSION_SAND_COUNT, true);
      sandCompleteTimer = window.setTimeout(() => {
        sandCompleteTimer = undefined;
        sandCycleComplete = false;
        syncSandRingUI();
      }, SESSION_FLASH_MS);
    }

    function syncSandRingUI() {
      if (sandRingTimer !== undefined) {
        clearTimeout(sandRingTimer);
        sandRingTimer = undefined;
      }
      if (!openFlag || isTabHidden() || !(sessionStartMs > 0)) {
        if (!openFlag) applySandRingCount(0, false);
        return;
      }
      const elapsedMs = Math.max(0, Date.now() - sessionStartMs);
      if (!sandCycleComplete) {
        const minsInCycle = Math.floor(elapsedMs / 60000) % SESSION_SAND_COUNT;
        applySandRingCount(minsInCycle, false);
      }
      const delayMs = Math.max(500, 60000 - (elapsedMs % 60000) + 40);
      sandRingTimer = window.setTimeout(() => {
        sandRingTimer = undefined;
        syncSandRingUI();
      }, delayMs);
    }

    function scheduleSessionAnchor() {
      clearSessionAnchorTimer();
      if (!openFlag || isTabHidden() || !(sessionStartMs > 0)) return;
      const elapsedMs = Math.max(0, Date.now() - sessionStartMs);
      const milestone = Math.floor(elapsedMs / SESSION_ANCHOR_MS);
      if (milestone > lastSessionMilestone) {
        lastSessionMilestone = milestone;
        triggerSandCycleComplete();
        showSessionFlash(formatSessionMinutes(milestone * 45), SESSION_FLASH_MS);
        showClockPeek(new Date(), SESSION_FLASH_MS);
      }
      const nextAtMs = (lastSessionMilestone + 1) * SESSION_ANCHOR_MS;
      const delayMs = Math.max(1000, nextAtMs - elapsedMs + 50);
      sessionAnchorTimer = window.setTimeout(() => {
        sessionAnchorTimer = undefined;
        scheduleSessionAnchor();
      }, delayMs);
    }

    /** @param {boolean} [redraw] */
    function clearClockPeek(redraw = true) {
      if (clockPeekTimer !== undefined) {
        clearTimeout(clockPeekTimer);
        clockPeekTimer = undefined;
      }
      const wasActive = clockPeekDate !== null;
      clockPeekDate = null;
      if (redraw && wasActive && openFlag) drawXyCanvas();
    }

    /**
     * Show minimalist dot-clock around the pad rim for a brief duration.
     * @param {Date} [date]
     * @param {number} [durationMs]
     */
    function showClockPeek(date = new Date(), durationMs = CLOCK_PEEK_MS) {
      if (!openFlag || isTabHidden()) return;
      if (clockPeekTimer !== undefined) {
        clearTimeout(clockPeekTimer);
        clockPeekTimer = undefined;
      }
      clockPeekDate = date instanceof Date ? new Date(date.getTime()) : new Date();
      drawXyCanvas();
      const waitMs = Math.max(500, Number(durationMs) || CLOCK_PEEK_MS);
      clockPeekTimer = window.setTimeout(() => {
        clockPeekTimer = undefined;
        clockPeekDate = null;
        if (openFlag) drawXyCanvas();
      }, waitMs);
    }

    /**
     * Triggered by half-hour Chime to display the dot-clock on the Jam pad.
     * @param {Date} [displayDate]
     * @param {number} [durationMs]
     */
    function onChime(displayDate, durationMs = 7000) {
      showClockPeek(displayDate instanceof Date ? displayDate : new Date(), durationMs);
    }

    /** @param {number} [fadeMs] */
    function duckForChime(fadeMs = 1400) {
      engine?.setDuckGain?.(0, fadeMs);
    }

    /** @param {number} [fadeMs] */
    function restoreFromChime(fadeMs = 1500) {
      engine?.setDuckGain?.(1, fadeMs);
    }

    function clearBpmFlash() {
      if (bpmFlashTimer !== undefined) {
        clearTimeout(bpmFlashTimer);
        bpmFlashTimer = undefined;
      }
      bpmFlashEl?.classList?.remove('show');
      bpmFlashEl?.classList?.remove('session-flash');
    }

    /** @param {number} [durationMs] */
    function showBpmFlash(durationMs = BPM_FLASH_MS) {
      if (bpmFlashTimer !== undefined) {
        clearTimeout(bpmFlashTimer);
        bpmFlashTimer = undefined;
      }
      if (!bpmFlashEl) return;
      bpmFlashEl.classList?.remove('session-flash');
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
      syncSequencerConfig({ debounceMs: centerDragging ? PAD_RENDER_DEBOUNCE_MS : 0 });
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
        savedAccompPresetIdx = accompPresetIdx;
        savedAutoSoloActive = hasActiveAutoSolo();
        drumPreset = 'off';
        bassEnabled = false;
        accompEnabled = false;
        autoSoloActive = false;
        padFloatActive = false;
        clearPadFloatTimer();
        clearMotifRotateTimer();
        clearSoloHitTimer();
        setSoloHit(false);
        groovePaused = true;
        currentBar = -1;
        syncPlayingBarUI();
        syncTopControlsUI();
        renderGridAndStrip();
        syncSequencerConfig();
        drawXyCanvas();
      } else if (groovePaused) {
        drumPreset = savedDrumPreset;
        bassEnabled = savedBassEnabled;
        accompEnabled = savedAccompEnabled;
        accompPresetIdx = savedAccompPresetIdx;
        autoSoloActive = savedAutoSoloActive;
        groovePaused = false;
        if (hasActiveAutoSolo()) scheduleMotifRotate();
        syncTopControlsUI();
        renderGridAndStrip();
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
      syncSequencerConfig();
      syncTopControlsUI();
      syncChordLabels();
      renderGridAndStrip();
      drawXyCanvas();
    }

    /**
     * Radio-logic solo selector:
     * - empty string turns solo off;
     * - picking the other instrument switches to it (keeping/creating motif);
     * - picking the already active instrument regenerates a fresh motif!
     * @param {string} nextTimbre
     * @param {{ regenerateIfActive?: boolean, announce?: boolean }} [opts]
     */
    function setMelodyTimbre(nextTimbre, opts = {}) {
      if (!nextTimbre) {
        melodyTimbre = '';
        autoSoloActive = false;
        padFloatActive = false;
        clearPadFloatTimer();
        clearMotifRotateTimer();
        clearSoloHitTimer();
        setSoloHit(false);
        if (!hasActiveGroove()) groovePaused = false;
        syncTopControlsUI();
        syncSequencerConfig();
        drawXyCanvas();
        if (opts.announce) showToast?.('Solo: Off', 1000);
        return;
      }
      const valid = jamAudio?.MELODY_TIMBRES?.some((/** @type {any} */ t) => t.id === nextTimbre);
      if (!valid) return;
      const alreadyActive = autoSoloActive && melodyTimbre === nextTimbre;
      if (alreadyActive && opts.regenerateIfActive) {
        regenerateMotif(true);
        return;
      }
      if (nextTimbre === 'random' && typeof jamAudio?.generateRandomTimbre === 'function' && (!randomTimbre || opts.reroll)) {
        randomTimbre = jamAudio.generateRandomTimbre();
        triggerDiceRollAnim();
      }
      melodyTimbre = nextTimbre;
      lastMelodyTimbre = nextTimbre;
      autoSoloActive = true;
      groovePaused = false;
      ensureMotifMatchesGrid();
      scheduleMotifRotate();
      syncTopControlsUI();
      syncSequencerConfig();
      drawXyCanvas();
      if (opts.announce) {
        const label = nextTimbre === 'random' && randomTimbre?.name
          ? randomTimbre.name
          : ((jamAudio?.MELODY_TIMBRES || []).find((/** @type {any} */ t) => t.id === nextTimbre)?.label || nextTimbre);
        showToast?.(label, 1000);
      }
    }

    function toggleMelodyTimbres() {
      if (autoSoloActive && melodyTimbre) {
        setMelodyTimbre('', { announce: true });
      } else {
        setMelodyTimbre(lastMelodyTimbre || 'glucophone', { announce: true });
      }
    }

    /** @param {string} timbreId */
    function selectMelodyTimbre(timbreId) {
      if (autoSoloActive && melodyTimbre === timbreId) {
        setMelodyTimbre('');
      } else {
        setMelodyTimbre(timbreId, { announce: timbreId === 'random' });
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
      if (hasActiveAutoSolo()) ensureMotifMatchesGrid();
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
      const valid = jamAudio?.ACCOMP_PATTERNS?.some((/** @type {any} */ p) => p.id === nextPattern);
      if (!valid) return;
      accompPattern = nextPattern;
      const presets = jamAudio?.CHORD_PRESETS || jamAudio?.ACCOMP_PRESETS || [];
      if (!accompEnabled || !grid.some(Boolean)) {
        if (presets[0]) {
          accompPresetIdx = 0;
          grid = presets[0].chords.slice(0, LOOP_BARS);
          while (grid.length < LOOP_BARS) grid.push(null);
        }
        accompEnabled = true;
        groovePaused = false;
      }
      syncTopControlsUI();
      renderGridAndStrip();
      syncSequencerConfig();
    }

    /**
     * 1-click cyclic geometric chord preset: off -> circle -> square -> diamond -> oval -> off.
     * Preserves the selected Hammond playing style (accompPattern).
     * @param {{ announce?: boolean }} [opts]
     */
    function cycleAccompPreset(opts = {}) {
      const presets = jamAudio?.CHORD_PRESETS || jamAudio?.ACCOMP_PRESETS || [];
      if (!presets.length) {
        setAccompEnabled(!accompEnabled);
        return;
      }
      if (!accompEnabled || accompPresetIdx < 0) {
        accompPresetIdx = 0;
      } else if (accompPresetIdx + 1 < presets.length) {
        accompPresetIdx += 1;
      } else {
        accompPresetIdx = -1;
      }
      if (accompPresetIdx >= 0) {
        const preset = presets[accompPresetIdx];
        accompEnabled = true;
        grid = preset.chords.slice(0, LOOP_BARS);
        while (grid.length < LOOP_BARS) grid.push(null);
        groovePaused = false;
        if (opts.announce) showToast?.(preset.label, 1200);
      } else {
        accompEnabled = false;
        if (!hasActiveGroove()) groovePaused = false;
        if (opts.announce) showToast?.('Accompaniment: Off', 1000);
      }
      cancelStripHold();
      closeChordPopover();
      syncTopControlsUI();
      renderGridAndStrip();
      syncSequencerConfig();
    }

    /** @param {boolean} on */
    function setAccompEnabled(on) {
      if (on) {
        const presets = jamAudio?.CHORD_PRESETS || jamAudio?.ACCOMP_PRESETS || [];
        if (!grid.some(Boolean) && presets[0]) {
          accompPresetIdx = 0;
          grid = presets[0].chords.slice(0, LOOP_BARS);
          while (grid.length < LOOP_BARS) grid.push(null);
        }
        accompEnabled = true;
        groovePaused = false;
      } else {
        accompEnabled = false;
        accompPresetIdx = -1;
        if (!hasActiveGroove()) groovePaused = false;
      }
      syncTopControlsUI();
      renderGridAndStrip();
      syncSequencerConfig();
    }

    /** @param {2 | 4} beats */
    function setBeatsPerCell(beats) {
      beatsPerCell = beats === 4 ? 4 : 2;
      if (hasActiveAutoSolo()) ensureMotifMatchesGrid();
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
      grid[idx] = chordId;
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

    function toggleAmbientAll() {
      ctx.sound?.toggleAllAmbient?.({ fadeMs: 600 });
      syncTopControlsUI();
    }

    function cancelBgHold() {
      if (bgHoldTimer !== undefined) {
        clearTimeout(bgHoldTimer);
        bgHoldTimer = undefined;
      }
      bgHoldPointerId = -1;
    }

    function toggleChime() {
      if (!ctx.state) return;
      ctx.state.chimeOn = !ctx.state.chimeOn;
      ctx.sound?.onChimeChange?.(ctx.state.chimeOn);
      ctx.library?.savePrefs?.();
      ctx.timers?.updateSleepBarUI?.();
      if (ctx.state.chimeOn) {
        showToast?.('Chime: ON');
        ctx.sound?.triggerHalfHourChime?.(true);
      } else {
        ctx.sound?.clearSheetChime?.();
        ctx.sound?.cancelAudioDuck?.();
        clearClockPeek(true);
        showToast?.('Chime: OFF');
      }
    }

    /** @param {'purr' | 'noise' | 'fire'} kind */
    function toggleAmbientLayer(kind) {
      const flags = getAmbientFlags();
      if (kind === 'noise') ctx.sound?.setBgNoise?.(!flags.noise);
      else if (kind === 'purr') ctx.sound?.setAmbient?.('purr', !flags.purr);
      else if (kind === 'fire') ctx.sound?.setAmbient?.('fire', !flags.fire);
      syncTopControlsUI();
    }

    /** @param {null | 'drums' | 'bass' | 'accomp' | 'ambient' | 'spatial'} panel */
    function openPanel(panel) {
      cancelStripHold();
      closeChordPopover();
      if (panel === null || panel !== 'ambient') cancelAmbVolHold();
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
      const idx = list.findIndex((/** @type {any} */ t) => t.id === melodyTimbre);
      const next = list[(idx + 1) % list.length];
      setMelodyTimbre(next.id, { announce: true });
    }

    function cycleDrumPreset() {
      const list = (jamAudio?.DRUM_PRESETS || []).filter((/** @type {any} */ d) => d.id !== 'off');
      if (!list.length) return;
      if (drumPreset === 'off') {
        setDrumPreset(list[0].id);
        showToast?.(`Drums: ${list[0].label}`, 1200);
        return;
      }
      const idx = list.findIndex((/** @type {any} */ d) => d.id === drumPreset);
      const next = list[(idx + 1) % list.length];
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

    function disableAccomp() {
      setAccompEnabled(false);
      showToast?.('Accompaniment: Off', 1200);
    }

    function toggleAccomp() {
      if (accompEnabled) disableAccomp();
      else cycleAccompPreset({ announce: true });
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

    function renderJamHotkeys() {
      const mobile = isJamMobile();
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
              ['Drag Y ↕', 'Motif register'],
              ['Drag X ↔', 'Motif density'],
              ['2-finger pad', 'Pad Float on/off'],
              ['Release', 'Keep shaping'],
              ['Tap BPM', 'Tap tempo'],
              ['3× tap spot', 'Tap tempo'],
              ['Drag BPM ↕', 'Fine-tune BPM'],
              ['Hold BPM', 'Play / Stop']
            ]},
            { title: 'Rhythm & Controls', keys: [
              ['Next icon', 'Next motif / random'],
              ['Hold next', 'Presets ⟷ Random'],
              ['Tap solo', 'On / switch / off'],
              ['Hold dice', 'Reroll timbre'],
              ['Drums / Bass', 'Toggle · hold: pattern'],
              ['Accomp', 'Off → ○ → □ → ◇ → ⬭'],
              ['Hold left', 'Groove / Bass / Style'],
              ['Ambient', 'Toggle · hold: layers/vol'],
              ['Hold Stop ↓', 'Pull sleep timer'],
              ['Spatial', 'Tap · hold: volume'],
              ['Tap chord', 'Replace chord'],
              ['Tap bg', 'Peek clock'],
              ['Hold bg', 'Chime on/off'],
              ['2-finger / 2× bg', 'Clean Mode'],
              ['Zen / Hold pad', 'Zen Mode on/off'],
              ['Bottom-left', 'Exit Jam'],
              ['Bottom-right', 'Jam Gestures']
            ]}
          ]
        : [
            { title: 'Solo Motif & Tempo', keys: [
              ['↑ / ↓', 'Motif register'],
              ['← / →', 'Motif density'],
              ['Space', 'Tap · hold: play'],
              ['P / Enter', 'Play / Pause'],
              ['I', 'Switch instrument'],
              ['Shift+I', 'Solo on/off'],
              ['M', 'Next motif / random'],
              ['R', 'Random melody on/off'],
              ['Shift+R', 'Random timbre / reroll'],
              ['Click solo', 'On / switch / off'],
              ['Next icon', 'Next motif / random'],
              ['Hold next', 'Presets ⟷ Random'],
              ['Dice / Hold', 'Random / reroll'],
              ['K', 'Key A / C / E']
            ]},
            { title: 'Rhythm & Backing', keys: [
              ['D', 'Cycle drums'],
              ['Shift+D', 'Drums on/off'],
              ['G', 'Groove pattern'],
              ['S', 'Bass on/off'],
              ['A', 'Accomp preset cycle'],
              ['Shift+A', 'Accomp off']
            ]},
            { title: 'View & Mouse', keys: [
              ['N', 'Clean Mode'],
              ['Shift+N', 'Ambient on/off'],
              ['Shift+S', 'Spatial mode'],
              ['Spatial', 'Click · hover: volume'],
              ['Hold Stop ↓', 'Pull sleep timer'],
              ['Alt+↑ / ↓', 'Jam volume'],
              ['. / /', 'Jam hotkeys'],
              ['Esc', 'Close / Exit'],
              ['Shift+J', 'Exit Jam'],
              ['Drag pad', 'Register ↕ · Density ↔'],
              ['RMB pad / F', 'Pad Float on/off'],
              ['3× tap pad', 'Tap tempo'],
              ['Drag BPM', 'Fine-tune BPM ↕'],
              ['Hover left', 'Groove / Bass / Style'],
              ['Tap chord', 'Replace chord'],
              ['Tap bg', 'Peek clock'],
              ['Shift+T / Hold bg', 'Chime on/off'],
              ['RMB / 2× bg', 'Clean Mode'],
              ['Zen / Hold pad', 'Zen Mode on/off']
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

    function toggleHotkeys() { setHotkeysOpen(!hotkeysOpen); }
    function closeHotkeys() { if (hotkeysOpen) setHotkeysOpen(false); }

    /**
     * @param {PointerEvent} e
     * @param {boolean} preview
     * @param {number} debounceMs
     */
    function updateXyFromPointer(e, preview, debounceMs = 0) {
      const canvas = xyCanvasEl;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect?.() || { left: 0, top: 0, width: canvas.width || 320, height: canvas.height || 320 };
      const w = rect.width > 0 ? rect.width : 320;
      const h = rect.height > 0 ? rect.height : 320;
      const nx = clamp01((e.clientX - rect.left) / w);
      const ny = clamp01(1 - (e.clientY - rect.top) / h);
      setXy(nx, ny, { activate: true, preview, debounceMs });
    }

    function bindDomEvents() {
      const overlay = el.jamOverlay;
      if (!overlay) return;

      overlay.addEventListener('pointerdown', (/** @type {PointerEvent} */ e) => {
        const motifBtn = closestEl(e.target, '#jamMotifNextBtn');
        if (motifBtn && !(e.pointerType === 'mouse' && e.button !== 0)) {
          cancelMotifHold();
          motifHoldPointerId = e.pointerId;
          suppressNextMotifClick = false;
          motifHoldTimer = window.setTimeout(() => {
            motifHoldTimer = undefined;
            suppressNextMotifClick = true;
            toggleRandomMotifMode(true);
          }, MOTIF_HOLD_MS);
        }
        const randTimbreBtn = closestEl(e.target, '[data-jam-timbre="random"]');
        if (randTimbreBtn && !(e.pointerType === 'mouse' && e.button !== 0)) {
          cancelRandTimbreHold();
          randTimbreHoldPointerId = e.pointerId;
          suppressNextRandTimbreClick = false;
          randTimbreHoldTimer = window.setTimeout(() => {
            randTimbreHoldTimer = undefined;
            suppressNextRandTimbreClick = true;
            setMelodyTimbre('random', { reroll: true, announce: true });
          }, MOTIF_HOLD_MS);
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
              const flags = getAmbientFlags();
              if (!flags[kind]) toggleAmbientLayer(kind);
              ambVolStartY = ambVolLastY;
              ambVolStartVol = getAmbientLayerVolume(kind);
              syncAmbientVolUI(kind, ambVolStartVol, true);
            }, AMBIENT_VOL_HOLD_MS);
          }
        }
        if (activePanel === null) {
          if (
            !zenMode &&
            popoverCellIdx === -1 &&
            !hotkeysOpen &&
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
            } else if (e.pointerType === 'touch' && bgHoldPointerId !== -1 && e.pointerId !== bgHoldPointerId && (now - bgHoldDownMs) <= PAD_TWO_FINGER_WINDOW_MS) {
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
                if (!openFlag || zenMode || bgHoldPointerId !== e.pointerId) return;
                bgHoldPointerId = -1;
                ignoreNextBgClick = true;
                lastBgTapMs = 0;
                toggleChime();
              }, BG_HOLD_MS);
            }
          }
          return;
        }
        if (isInsideActiveFlyoutOrTrigger(e.target)) {
          resetFlyoutIdleTimer();
          return;
        }
        if (isBgTarget(e.target)) ignoreNextBgClick = true;
        openPanel(null);
      });

      overlay.addEventListener('contextmenu', (/** @type {Event} */ e) => {
        e.preventDefault();
        if (zenMode) return;
        if (closestEl(e.target, '#jamXyCanvas')) {
          if (!isJamMobile()) togglePadFloat(true);
          return;
        }
        if (isBgTarget(e.target) && !isJamMobile()) toggleNotesHidden();
      });

      overlay.addEventListener('click', (/** @type {MouseEvent} */ e) => {
        if (zenMode) return;
        if (!isBgTarget(e.target)) lastBgTapMs = 0;

        if (closestEl(e.target, '#jamExitBtn')) { requestExit(); return; }
        if (closestEl(e.target, '#jamExitSummary')) { close({ smooth: true }); return; }
        if (closestEl(e.target, '#jamZenBtn')) { toggleZenMode(); return; }
        if (closestEl(e.target, '#jamSpatialBtn')) {
          if (suppressNextActionClick) { suppressNextActionClick = false; return; }
          cycleSpatialMode();
          if (activePanel !== null) resetFlyoutIdleTimer();
          return;
        }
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
        if (timbreBtn) {
          const tid = timbreBtn.getAttribute('data-jam-timbre') || '';
          if (tid === 'random' && suppressNextRandTimbreClick) { suppressNextRandTimbreClick = false; return; }
          selectMelodyTimbre(tid);
          return;
        }
        if (closestEl(e.target, '#jamMotifNextBtn')) {
          if (suppressNextMotifClick) { suppressNextMotifClick = false; return; }
          nextMotif(true);
          return;
        }

        if (closestEl(e.target, '#jamDrumsBtn')) {
          if (suppressNextActionClick) { suppressNextActionClick = false; return; }
          cycleDrumPresetWithOff();
          if (activePanel !== null) resetFlyoutIdleTimer();
          return;
        }
        if (closestEl(e.target, '#jamGrooveToggleBtn')) {
          if (suppressNextStopClick) { suppressNextStopClick = false; return; }
          const wasActive = hasActiveGroove();
          toggleGroove();
          if (wasActive && ((Number(ctx.state?.sleepEndMs) || 0) > 0 || ctx.state?.sleepEndOfTrack)) {
            ctx.timers?.clearSleepTimer?.({ silent: false });
          }
          syncSleepBarUI();
          return;
        }
        if (closestEl(e.target, '#jamBassBtn')) {
          if (suppressNextActionClick) { suppressNextActionClick = false; return; }
          toggleBass(false);
          if (activePanel !== null) resetFlyoutIdleTimer();
          return;
        }
        if (closestEl(e.target, '#jamAccompBtn')) {
          if (suppressNextActionClick) { suppressNextActionClick = false; return; }
          cycleAccompPreset({ announce: false });
          if (activePanel !== null) resetFlyoutIdleTimer();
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
          if (suppressNextAmbientClick) { suppressNextAmbientClick = false; return; }
          const kind = ambBtn.getAttribute('data-jam-ambient');
          if (kind === 'purr' || kind === 'noise' || kind === 'fire') toggleAmbientLayer(kind);
          if (activePanel !== null) resetFlyoutIdleTimer();
          return;
        }

        const patBtn = closestEl(e.target, '[data-jam-pattern]');
        if (patBtn) { setRhythmPattern(patBtn.getAttribute('data-jam-pattern') || 'straight'); if (activePanel !== null) resetFlyoutIdleTimer(); return; }

        const bassPatBtn = closestEl(e.target, '[data-jam-bass-pattern]');
        if (bassPatBtn) { setBassPattern(bassPatBtn.getAttribute('data-jam-bass-pattern') || 'groove'); if (activePanel !== null) resetFlyoutIdleTimer(); return; }

        const accompPatBtn = closestEl(e.target, '[data-jam-accomp-pattern]');
        if (accompPatBtn) { setAccompPattern(accompPatBtn.getAttribute('data-jam-accomp-pattern') || 'pad'); if (activePanel !== null) resetFlyoutIdleTimer(); return; }

        if (closestEl(e.target, '#jamRateBtn')) { setBeatsPerCell(beatsPerCell === 4 ? 2 : 4); return; }

        const chip = closestEl(e.target, '.jam-chord-chip');
        if (chip && popoverCellIdx >= 0) {
          const cid = chip.getAttribute('data-chord');
          if (cid) {
            const chord = jamAudio?.getChordById?.(keyId, cid);
            if (chord) engine?.playChordPreview?.(chord);
            setGridCell(popoverCellIdx, cid);
          }
          closeChordPopover();
          return;
        }

        const stripCell = closestEl(e.target, '.jam-strip-cell');
        if (stripCell) {
          if (suppressNextStripClick) { suppressNextStripClick = false; return; }
          const idx = Number(stripCell.getAttribute('data-cell'));
          if (popoverCellIdx === idx) closeChordPopover();
          else if (Number.isInteger(idx)) openChordPopover(idx);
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
            clearClockPeek(false);
            clearBpmFlash();
            toggleNotesHidden();
          } else {
            lastBgTapMs = now;
            lastBgTapX = x;
            lastBgTapY = y;
            showClockPeek(new Date(), CLOCK_PEEK_MS);
            if (sessionStartMs > 0) {
              const elapsedSec = Math.max(0, Math.round((Date.now() - sessionStartMs) / 1000));
              showSessionFlash(formatExitSessionDuration(elapsedSec), CLOCK_PEEK_MS);
            }
          }
        }
      });

      /** @param {PointerEvent} e @param {boolean} persist */
      const updateMasterVolFromBarPointer = (e, persist) => {
        if (!masterVolPopEl) return;
        const rect = masterVolPopEl.getBoundingClientRect?.() || { top: 0, height: 112 };
        const h = rect.height > 0 ? rect.height : 112;
        const nextVol = clamp01(1 - ((typeof e.clientY === 'number' ? e.clientY : 0) - rect.top) / h);
        setMasterVolume(nextVol, { syncPlayer: true, persist });
      };

      grooveToggleBtnEl?.addEventListener('pointerdown', (/** @type {PointerEvent} */ e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        cancelStopSleepPull();
        stopSleepPointerId = e.pointerId;
        stopSleepStartY = typeof e.clientY === 'number' ? e.clientY : 0;
        stopSleepLastY = stopSleepStartY;
        stopSleepActive = false;
        stopSleepPreviewMins = 0;
        suppressNextStopClick = false;
        try { grooveToggleBtnEl?.setPointerCapture?.(e.pointerId); } catch {}
        stopSleepHoldTimer = window.setTimeout(() => {
          if (stopSleepPointerId !== e.pointerId) return;
          stopSleepHoldTimer = undefined;
          stopSleepActive = true;
          suppressNextStopClick = true;
          grooveToggleWrapEl?.classList?.add('pulling');
          grooveToggleBtnEl?.classList?.add('holding');
          updateStopCordPreview(Math.max(0, stopSleepLastY - stopSleepStartY));
        }, STOP_SLEEP_HOLD_MS);
      });
      grooveToggleBtnEl?.addEventListener('contextmenu', (/** @type {Event} */ e) => e.preventDefault());

      masterVolPopEl?.addEventListener('pointerdown', (/** @type {PointerEvent} */ e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        clearFlyoutIdleTimer();
        masterVolBarPointerId = e.pointerId;
        masterVolBarIsTouch = e.pointerType !== 'mouse';
        masterVolPopEl?.classList?.add('dragging');
        try { masterVolPopEl?.setPointerCapture?.(e.pointerId); } catch {}
        updateMasterVolFromBarPointer(e, false);
      });
      masterVolPopEl?.addEventListener('keydown', (/** @type {KeyboardEvent} */ e) => {
        if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
          e.preventDefault();
          adjustMasterVolume(0.05);
        } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
          e.preventDefault();
          adjustMasterVolume(-0.05);
        }
      });
      spatialWrapEl?.addEventListener('wheel', (/** @type {WheelEvent} */ e) => {
        e.preventDefault();
        adjustMasterVolume(e.deltaY < 0 ? 0.05 : -0.05);
        if (activePanel !== 'spatial') peekMasterVolPop(1100);
      }, { passive: false });

      // X/Y pad: gentle motif corrector (Y register shift, X sparseness); two-finger tap toggles Pad Float
      xyCanvasEl?.addEventListener('pointerdown', (/** @type {PointerEvent} */ e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        e.preventDefault();
        const now = performance.now();
        const px = typeof e.clientX === 'number' ? e.clientX : 0;
        const py = typeof e.clientY === 'number' ? e.clientY : 0;
        if (zenMode) {
          if (zenHoldPointerId !== -1) return;
          cancelZenExitHold();
          zenHoldPointerId = e.pointerId;
          zenHoldStartX = px;
          zenHoldStartY = py;
          zenHoldDragging = false;
          try { xyCanvasEl?.setPointerCapture?.(e.pointerId); } catch {}
          zenHoldShowTimer = window.setTimeout(() => {
            zenHoldShowTimer = undefined;
            if (zenMode && zenHoldPointerId === e.pointerId && !zenHoldDragging) {
              xyWrapEl?.classList?.add('zen-holding');
            }
          }, ZEN_HOLD_SHOW_DELAY_MS);
          zenHoldCompleteTimer = window.setTimeout(() => {
            zenHoldCompleteTimer = undefined;
            if (zenMode && zenHoldPointerId === e.pointerId && !zenHoldDragging) {
              cancelZenExitHold();
              exitZenMode(true);
            }
          }, ZEN_EXIT_HOLD_MS);
          return;
        }
        if (padTwoFingerActive) {
          if (e.pointerType === 'touch') {
            padTwoFingerCancelled = true;
            padTwoFingerPointers.set(e.pointerId, { startX: px, startY: py });
          }
          return;
        }
        if (e.pointerType === 'touch' && xyPointerId !== -1 && e.pointerId !== xyPointerId && (now - padDownMs) <= PAD_TWO_FINGER_WINDOW_MS) {
          const prevId = xyPointerId;
          try { if (xyCanvasEl?.hasPointerCapture?.(prevId)) xyCanvasEl.releasePointerCapture(prevId); } catch {}
          xyPointerId = -1;
          padTapTimes = [];
          if (padDownSnap) {
            xyX = padDownSnap.xyX;
            xyY = padDownSnap.xyY;
            visX = xyX;
            visY = xyY;
            autoSoloActive = padDownSnap.autoSoloActive;
            drumPreset = padDownSnap.drumPreset;
            padDrumsAutoStarted = padDownSnap.padDrumsAutoStarted;
            padDownSnap = null;
            syncTopControlsUI();
            syncSequencerConfig();
            drawXyCanvas();
          }
          padTwoFingerPointers.clear();
          padTwoFingerPointers.set(prevId, { startX: padPressStartX, startY: padPressStartY });
          padTwoFingerPointers.set(e.pointerId, { startX: px, startY: py });
          padTwoFingerActive = true;
          padTwoFingerCancelled = false;
          padTwoFingerStartMs = now;
          return;
        }
        if (activePanel !== null) openPanel(null);
        clearPadFloatAnimTimer();
        padDownMs = now;
        padDownSnap = { xyX, xyY, autoSoloActive, drumPreset, padDrumsAutoStarted };
        const wasActive = autoSoloActive;
        padPressStartX = px;
        padPressStartY = py;
        recordPadTap(px, py, now);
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
        updateXyFromPointer(e, !wasActive, 0);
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

      // Desktop hover flyouts & touch long-tap toggle (drums, bass, accomp style, ambient & spatial volume)
      /** @type {Array<[HTMLElement | null, HTMLElement | null, 'drums' | 'bass' | 'accomp' | 'ambient' | 'spatial']>} */
      const flyoutPairs = [
        [drumsWrapEl, drumsBtnEl, 'drums'],
        [bassWrapEl, bassBtnEl, 'bass'],
        [accompWrapEl, accompBtnEl, 'accomp'],
        [ambientWrapEl, ambientBtnEl, 'ambient'],
        [spatialWrapEl, spatialBtnEl, 'spatial']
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
          if (kind === 'ambient' && ambVolActiveKind !== null) return;
          if (kind === 'spatial' && (masterVolBarPointerId !== -1 || masterVolHoldDragActive)) return;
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
          if (kind === 'spatial') {
            masterVolHoldStartY = typeof e.clientY === 'number' ? e.clientY : 0;
            masterVolHoldStartVal = masterVolume;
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
              masterVolHoldStartVal = masterVolume;
            }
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
        if (ambVolPointerId !== -1 && e.pointerId === ambVolPointerId) {
          ambVolLastY = typeof e.clientY === 'number' ? e.clientY : ambVolLastY;
          if (ambVolActiveKind) {
            const nextVol = Math.round(Math.max(0.05, Math.min(1, ambVolStartVol + (ambVolStartY - ambVolLastY) / AMBIENT_VOL_DRAG_PX)) * 100) / 100;
            if (!ambVolDragged || Math.abs(nextVol - getAmbientLayerVolume(ambVolActiveKind)) >= 0.005) {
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
            grooveToggleWrapEl?.classList?.add('pulling');
            grooveToggleBtnEl?.classList?.add('holding');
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
            setMasterVolume(clamp01(masterVolHoldStartVal + dy / MASTER_VOL_DRAG_PX), { syncPlayer: true, persist: false });
          }
          return;
        }
        if (zenHoldPointerId !== -1 && e.pointerId === zenHoldPointerId) {
          const px = typeof e.clientX === 'number' ? e.clientX : zenHoldStartX;
          const py = typeof e.clientY === 'number' ? e.clientY : zenHoldStartY;
          if (!zenHoldDragging && Math.hypot(px - zenHoldStartX, py - zenHoldStartY) > ZEN_HOLD_MOVE_CANCEL_PX) {
            if (zenHoldShowTimer !== undefined) { clearTimeout(zenHoldShowTimer); zenHoldShowTimer = undefined; }
            if (zenHoldCompleteTimer !== undefined) { clearTimeout(zenHoldCompleteTimer); zenHoldCompleteTimer = undefined; }
            xyWrapEl?.classList?.remove('zen-holding');
            zenHoldDragging = true;
            clearPadFloatAnimTimer();
          }
          if (zenHoldDragging) {
            const rect = xyCanvasEl?.getBoundingClientRect?.() || { left: 0, top: 0, width: 320, height: 320 };
            const w = rect.width > 0 ? rect.width : 320;
            const h = rect.height > 0 ? rect.height : 320;
            xyX = Math.max(0.14, Math.min(0.86, clamp01((px - rect.left) / w)));
            xyY = Math.max(0.14, Math.min(0.86, clamp01(1 - (py - rect.top) / h)));
            visX = xyX;
            visY = xyY;
            syncSequencerConfig({ debounceMs: PAD_RENDER_DEBOUNCE_MS });
            drawXyCanvas();
          }
          return;
        }
        if (bgTwoFingerActive && bgTwoFingerPointers.has(e.pointerId)) {
          const p = bgTwoFingerPointers.get(e.pointerId);
          if (p && Math.hypot((e.clientX || 0) - p.startX, (e.clientY || 0) - p.startY) > PAD_TWO_FINGER_MAX_MOVE_PX) {
            bgTwoFingerCancelled = true;
          }
          return;
        }
        if (bgHoldPointerId !== -1 && e.pointerId === bgHoldPointerId) {
          if (Math.hypot((e.clientX || 0) - bgHoldStartX, (e.clientY || 0) - bgHoldStartY) > BG_HOLD_MAX_MOVE_PX) {
            cancelBgHold();
          }
          return;
        }
        if (padTwoFingerActive && padTwoFingerPointers.has(e.pointerId)) {
          const p = padTwoFingerPointers.get(e.pointerId);
          if (p && Math.hypot((e.clientX || 0) - p.startX, (e.clientY || 0) - p.startY) > PAD_TWO_FINGER_MAX_MOVE_PX) {
            padTwoFingerCancelled = true;
          }
          return;
        }
        if (xyPointerId !== -1 && e.pointerId === xyPointerId) {
          if (padTapTimes.length > 0 && Math.hypot((e.clientX || 0) - padPressStartX, (e.clientY || 0) - padPressStartY) > PAD_TAP_DRAG_PX) {
            padTapTimes = [];
          }
          updateXyFromPointer(e, false, PAD_RENDER_DEBOUNCE_MS);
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

      /** @param {PointerEvent} e @param {boolean} cancelled */
      const finishBgTwoFingerPointer = (e, cancelled) => {
        if (!bgTwoFingerActive || !bgTwoFingerPointers.has(e.pointerId)) return false;
        if (cancelled) bgTwoFingerCancelled = true;
        bgTwoFingerPointers.delete(e.pointerId);
        if (bgTwoFingerPointers.size === 0) {
          const ok = !bgTwoFingerCancelled && (performance.now() - bgTwoFingerStartMs) <= PAD_TWO_FINGER_MAX_DURATION_MS;
          bgTwoFingerActive = false;
          bgTwoFingerCancelled = false;
          if (ok && !zenMode) {
            lastBgTapMs = 0;
            clearClockPeek(false);
            clearBpmFlash();
            toggleNotesHidden();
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
          const ok = !padTwoFingerCancelled && (performance.now() - padTwoFingerStartMs) <= PAD_TWO_FINGER_MAX_DURATION_MS;
          padTwoFingerActive = false;
          padTwoFingerCancelled = false;
          if (ok) togglePadFloat(true);
        }
        return true;
      };

      /** @param {boolean} cancelled */
      const finishAmbVolHold = (cancelled) => {
        const activeKind = ambVolActiveKind;
        const didDrag = ambVolDragged;
        const finalVol = activeKind ? getAmbientLayerVolume(activeKind) : 0;
        cancelAmbVolHold();
        if (activeKind && !cancelled && didDrag) {
          setAmbientLayerVolume(activeKind, finalVol, true);
        }
        if (activeKind) {
          suppressNextAmbientClick = true;
          window.setTimeout(() => { suppressNextAmbientClick = false; }, 0);
          if (activePanel === 'ambient' && flyoutMouseHovered !== 'ambient') resetFlyoutIdleTimer();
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
          try { if (masterVolPopEl?.hasPointerCapture?.(e.pointerId)) masterVolPopEl.releasePointerCapture(e.pointerId); } catch {}
          const wasTouch = masterVolBarIsTouch;
          masterVolBarPointerId = -1;
          masterVolBarIsTouch = false;
          masterVolPopEl?.classList?.remove('dragging');
          setMasterVolume(masterVolume, { syncPlayer: true, persist: true });
          if (wasTouch) openPanel(null);
          else if (activePanel === 'spatial' && flyoutMouseHovered !== 'spatial') resetFlyoutIdleTimer();
          return;
        }
        if (ambVolPointerId !== -1 && e.pointerId === ambVolPointerId) {
          finishAmbVolHold(false);
          return;
        }
        if (zenHoldPointerId !== -1 && e.pointerId === zenHoldPointerId) {
          const wasDragging = zenHoldDragging;
          cancelZenExitHold();
          if (wasDragging) {
            syncSequencerConfig({ debounceMs: 0 });
            if (padFloatActive) schedulePadFloatTick();
          }
          return;
        }
        if (finishBgTwoFingerPointer(e, false)) return;
        if (bgHoldPointerId !== -1 && e.pointerId === bgHoldPointerId) {
          cancelBgHold();
        }
        if (finishPadTwoFingerPointer(e, false)) return;
        if (xyPointerId !== -1 && e.pointerId === xyPointerId) {
          try { if (xyCanvasEl?.hasPointerCapture?.(e.pointerId)) xyCanvasEl.releasePointerCapture(e.pointerId); } catch {}
          xyPointerId = -1;
          padDownSnap = null;
          // Flush any debounced render immediately on release so the final motif shaping plays cleanly
          if (renderDebounceTimer !== undefined) syncSequencerConfig({ debounceMs: 0 });
          if (padFloatActive) schedulePadFloatTick();
        }
        if (motifHoldPointerId !== -1 && e.pointerId === motifHoldPointerId) {
          cancelMotifHold();
        }
        if (randTimbreHoldPointerId !== -1 && e.pointerId === randTimbreHoldPointerId) {
          cancelRandTimbreHold();
        }
        if (centerPointerId !== -1 && e.pointerId === centerPointerId) {
          if (centerDragging) {
            tapTimes = [];
            showBpmFlash(1000);
            syncSequencerConfig({ debounceMs: 0 });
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
            setMasterVolume(masterVolume, { syncPlayer: true, persist: true });
            openPanel(null);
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
          try { if (masterVolPopEl?.hasPointerCapture?.(e.pointerId)) masterVolPopEl.releasePointerCapture(e.pointerId); } catch {}
          masterVolBarPointerId = -1;
          masterVolBarIsTouch = false;
          masterVolPopEl?.classList?.remove('dragging');
          return;
        }
        if (ambVolPointerId !== -1 && e.pointerId === ambVolPointerId) {
          finishAmbVolHold(true);
          return;
        }
        if (zenHoldPointerId !== -1 && e.pointerId === zenHoldPointerId) {
          cancelZenExitHold();
          return;
        }
        if (finishBgTwoFingerPointer(e, true)) return;
        if (bgHoldPointerId !== -1 && e.pointerId === bgHoldPointerId) {
          cancelBgHold();
        }
        if (finishPadTwoFingerPointer(e, true)) return;
        if (xyPointerId !== -1 && e.pointerId === xyPointerId) {
          try { if (xyCanvasEl?.hasPointerCapture?.(e.pointerId)) xyCanvasEl.releasePointerCapture(e.pointerId); } catch {}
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
        cancelMasterVolState();
        cancelStopSleepPull();
        cancelZenExitHold();
        cancelBgHold();
        bgTwoFingerActive = false;
        bgTwoFingerCancelled = false;
        bgTwoFingerPointers.clear();
        suppressNextStopClick = false;
        xyPointerId = -1;
        padDownSnap = null;
        padTwoFingerActive = false;
        padTwoFingerCancelled = false;
        padTwoFingerPointers.clear();
        padTapTimes = [];
        lastBgTapMs = 0;
        clearFlyoutIdleTimer();
        flyoutMouseHovered = null;
        ignoreNextBgClick = false;
        cancelFlyoutTimers();
        cancelAmbVolHold();
        cancelMotifHold();
        cancelRandTimbreHold();
        suppressNextActionClick = false;
        suppressNextAmbientClick = false;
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
      xyWrapEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamXyWrap') || null);
      centerBtnEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamCenter') || null);
      rateBtnEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamRateBtn') || null);
      bpmFlashEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamBpmFlash') || null);
      sandRingEl = /** @type {SVGSVGElement | null} */ (overlay.querySelector?.('#jamSandRing') || null);
      sandGrainEls = Array.from(sandRingEl?.querySelectorAll?.('.jam-sand-grain') || []);
      unlockBarEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamUnlockBar') || null);
      drumsBtnEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamDrumsBtn') || null);
      grooveToggleWrapEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamGrooveToggleWrap') || null);
      grooveToggleBtnEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamGrooveToggleBtn') || null);
      stopRingFillEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamStopRingFill') || null);
      stopTimerReadoutEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamStopTimerReadout') || null);
      stopCordEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamStopCord') || null);
      stopCordLineEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamStopCordLine') || null);
      stopCordValEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamStopCordVal') || null);
      bassBtnEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamBassBtn') || null);
      accompBtnEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamAccompBtn') || null);
      timelineStripEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamTimelineStrip') || null);
      drumsWrapEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamDrumsWrap') || null);
      bassWrapEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamBassWrap') || null);
      accompWrapEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamAccompWrap') || null);
      drumsPanelEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamDrumsPanel') || null);
      bassPanelEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamBassPanel') || null);
      accompPanelEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamAccompPanel') || null);
      ambientWrapEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamAmbientWrap') || null);
      ambientBtnEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamAmbientBtn') || null);
      zenBtnEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamZenBtn') || null);
      ambientPanelEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamAmbientPanel') || null);
      spatialWrapEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamSpatialWrap') || null);
      masterVolPopEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamMasterVolPop') || null);
      volFillEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamVolFill') || null);
      spatialBtnEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamSpatialBtn') || null);
      chordPopoverEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamChordPopover') || null);
      motifNextBtnEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamMotifNextBtn') || null);
      exitSummaryEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamExitSummary') || null);
      exitSummaryTimeEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamExitSummaryTime') || null);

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

    function open() {
      if (!el.jamOverlay) return;
      if (!domReady) init();
      if (openFlag) return;
      openFlag = true;
      tabHidden = Boolean(document?.hidden);
      clearExitTimers();
      el.jamOverlay.classList.remove('exiting-slow');
      exitSummaryEl?.classList?.remove('open');
      exitSummaryEl?.setAttribute?.('aria-hidden', 'true');
      cancelMainFade();
      cachedAccentRgb = getAccentHiRgb();
      masterVolume = readPlayerVolume();
      engine?.setDuckGain?.(1, 30);
      const hadMeditation = Boolean(ctx.clock?.getState?.().breathOn);
      wasMainPlaying = Boolean(el.audio && el.audio.src && !el.audio.paused);

      const startVol = typeof el.audio?.volume === 'number' ? el.audio.volume : 1;
      if (hadMeditation) ctx.clock?.setClockBreath?.(false, false);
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
      sessionStartMs = Date.now();
      lastSessionMilestone = 0;
      sandCycleComplete = false;
      clearSandRingTimers();
      clearClockPeek(false);
      scheduleSessionAnchor();
      syncSandRingUI();
      if (hasActiveAutoSolo()) scheduleMotifRotate();
      ctx.sound?.stashUnstartedAmbient?.();
      syncTopControlsUI();
      syncSleepBarUI();
      syncChordLabels();
      renderGridAndStrip();
      renderJamHotkeys();
      drawXyCanvas();
      syncSequencerConfig();
    }

    /** @param {number} [fadeMs] */
    function sleepFadeOut(fadeMs = 0) {
      if (!openFlag || !isPlaying()) return;
      savedDrumPreset = drumPreset;
      savedBassEnabled = bassEnabled;
      savedAccompEnabled = accompEnabled;
      savedAccompPresetIdx = accompPresetIdx;
      savedAutoSoloActive = hasActiveAutoSolo();
      drumPreset = 'off';
      bassEnabled = false;
      accompEnabled = false;
      autoSoloActive = false;
      padFloatActive = false;
      groovePaused = true;
      wasMainPlaying = false;
      clearRenderDebounce();
      clearMotifRotateTimer();
      clearBarUiTimer();
      clearSoloFlashTimer();
      clearPadFloatTimer();
      clearSoloHitTimer();
      setSoloHit(false);
      engine?.stopAll?.({ fadeSec: Math.max(0, Number(fadeMs) || 0) / 1000 });
      ctx.sound?.syncJamKeepalive?.(false);
      currentBar = -1;
      syncPlayingBarUI();
      syncTopControlsUI();
      syncSleepBarUI();
      renderGridAndStrip();
      drawXyCanvas();
    }

    function requestExit() {
      if (!openFlag) return;
      if (exitSummaryTimer !== undefined) {
        close({ smooth: true });
        return;
      }
      const elapsedSec = sessionStartMs > 0 ? Math.max(0, Math.round((Date.now() - sessionStartMs) / 1000)) : 0;
      closeHotkeys();
      openPanel(null);
      closeChordPopover();
      cancelCenterHold();
      cancelSpaceHold();
      cancelMotifHold();
      cancelRandTimbreHold();
      cancelAmbVolHold();
      cancelMasterVolState();
      cancelStopSleepPull();
      cancelZenExitHold();
      cancelBgHold();
      bgTwoFingerActive = false;
      bgTwoFingerCancelled = false;
      bgTwoFingerPointers.clear();
      releaseZenWakeLock();
      zenMode = false;
      zenPrevState = null;
      el.jamOverlay?.classList?.remove('zen-mode');
      zenBtnEl?.classList?.remove('active');
      zenBtnEl?.setAttribute?.('aria-pressed', 'false');
      suppressNextAmbientClick = false;
      suppressNextStopClick = false;
      cancelFlyoutTimers();
      clearFlyoutIdleTimer();
      clearRenderDebounce();
      clearMotifRotateTimer();
      clearBarUiTimer();
      clearSoloFlashTimer();
      clearPadFloatTimer();
      clearSessionAnchorTimer();
      clearSandRingTimers();
      sandCycleComplete = false;
      clearClockPeek(false);
      clearBpmFlash();
      hideTooltip?.();
      centerBtnEl?.classList?.remove('swinging');
      engine?.stopAll?.({ fadeSec: EXIT_AUDIO_FADE_SEC });
      ctx.sound?.syncJamKeepalive?.(false);
      if (exitSummaryTimeEl) exitSummaryTimeEl.textContent = formatExitSessionDuration(elapsedSec);
      exitSummaryEl?.classList?.add('open');
      exitSummaryEl?.setAttribute?.('aria-hidden', 'false');
      exitSummaryTimer = window.setTimeout(() => {
        exitSummaryTimer = undefined;
        close({ smooth: true });
      }, EXIT_SUMMARY_MS);
    }

    /** @param {{ smooth?: boolean }} [opts] */
    function close(opts = {}) {
      if (!openFlag) return;
      openFlag = false;
      tabHidden = false;
      clearExitTimers();
      sessionStartMs = 0;
      lastSessionMilestone = 0;
      closeHotkeys();
      cancelMainFade();
      cancelCenterHold();
      cancelSpaceHold();
      cancelMotifHold();
      cancelRandTimbreHold();
      cancelAmbVolHold();
      suppressNextAmbientClick = false;
      clearRenderDebounce();
      clearMotifRotateTimer();
      clearBarUiTimer();
      clearSoloFlashTimer();
      clearPadFloatTimer();
      clearSessionAnchorTimer();
      clearSandRingTimers();
      sandCycleComplete = false;
      applySandRingCount(0, false);
      clearClockPeek(false);
      if (diceAnimTimer !== undefined) {
        clearTimeout(diceAnimTimer);
        diceAnimTimer = undefined;
      }
      clearFlyoutIdleTimer();
      clearSoloHitTimer();
      clearBpmFlash();
      centerBtnEl?.classList?.remove('swinging');
      setSoloHit(false);
      autoSoloActive = false;
      padFloatActive = false;
      cancelMasterVolState();
      cancelStopSleepPull();
      cancelZenExitHold();
      cancelBgHold();
      bgTwoFingerActive = false;
      bgTwoFingerCancelled = false;
      bgTwoFingerPointers.clear();
      releaseZenWakeLock();
      zenMode = false;
      zenPrevState = null;
      el.jamOverlay?.classList?.remove('zen-mode');
      zenBtnEl?.classList?.remove('active');
      zenBtnEl?.setAttribute?.('aria-pressed', 'false');
      suppressNextStopClick = false;
      xyPointerId = -1;
      padDownSnap = null;
      padTwoFingerActive = false;
      padTwoFingerCancelled = false;
      padTwoFingerPointers.clear();
      padTapTimes = [];
      flyoutMouseHovered = null;
      ignoreNextBgClick = false;
      cancelFlyoutTimers();
      suppressNextActionClick = false;
      suppressNextMotifClick = false;
      suppressNextRandTimbreClick = false;
      cancelStripHold();
      lastBgTapMs = 0;
      closeChordPopover();
      engine?.stopAll?.();
      engine?.setDuckGain?.(1, 30);
      ctx.sound?.syncJamKeepalive?.(false);
      ctx.sound?.restoreUnstartedAmbientPrefs?.();
      currentBar = -1;
      syncPlayingBarUI();
      drawXyCanvas();
      if (opts?.smooth) {
        el.jamOverlay?.classList?.add('exiting-slow');
        el.jamOverlay?.classList?.remove('open');
        exitCleanTimer = window.setTimeout(() => {
          exitCleanTimer = undefined;
          if (openFlag) return;
          el.jamOverlay?.classList?.remove('exiting-slow');
          exitSummaryEl?.classList?.remove('open');
          exitSummaryEl?.setAttribute?.('aria-hidden', 'true');
        }, EXIT_FADE_OUT_MS + 50);
      } else {
        el.jamOverlay?.classList?.remove('exiting-slow');
        exitSummaryEl?.classList?.remove('open');
        exitSummaryEl?.setAttribute?.('aria-hidden', 'true');
        el.jamOverlay?.classList.remove('open');
      }
      el.jamOverlay?.setAttribute('aria-hidden', 'true');
      document.body.classList?.remove('jam-open');
      const resumeMain = wasMainPlaying;
      wasMainPlaying = false;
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

    /**
     * Keep OfflineAudioContext-baked loop playing seamlessly in the background.
     * Pause only the lightweight visual cell-highlight timer while hidden, and
     * rotate the solo motif on return if the 5-minute window elapsed.
     * @param {boolean} hidden
     */
    function onVisibilityChange(hidden) {
      if (!openFlag) return;
      tabHidden = Boolean(hidden);
      if (tabHidden) {
        clearBarUiTimer();
        clearSoloFlashTimer();
        clearPadFloatAnimTimer();
        clearSoloHitTimer();
        clearSessionAnchorTimer();
        clearSandRingTimers();
        sandCycleComplete = false;
        clearClockPeek(false);
        setSoloHit(false);
        if (padFloatActive && isPlaying() && hasActiveAutoSolo()) {
          schedulePadFloatTick();
        }
      } else {
        visX = xyX;
        visY = xyY;
        scheduleSessionAnchor();
        syncSandRingUI();
        syncSleepBarUI();
        if (zenMode) requestZenWakeLock();
        if (hasActiveAutoSolo() && Date.now() - motifCreatedAtMs >= MOTIF_ROTATE_MS) {
          nextMotif(false);
        } else {
          drawXyCanvas();
          scheduleBarUiTick();
          scheduleSoloFlashTick();
          schedulePadFloatTick();
        }
      }
    }

    function toggle() {
      if (openFlag) close();
      else open();
    }

    function getState() {
      return {
        open: openFlag,
        hotkeysOpen,
        keyId,
        melodyTimbre,
        toolsUnlocked,
        activePanel,
        drumPreset,
        rhythmPattern,
        accompEnabled,
        accompPresetIdx,
        accompPattern,
        bassEnabled,
        bassPattern,
        autoSoloActive: hasActiveAutoSolo(),
        soloMotif,
        randomTimbre,
        motifMode,
        curatedMotifIdx,
        motifCreatedAtMs,
        xyX,
        xyY,
        padFloatActive,
        zenMode,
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
        clockPeekActive: Boolean(clockPeekDate),
        sandGrainsLit,
        currentBar
      };
    }

    return {
      init,
      open,
      requestExit,
      close,
      toggle,
      isOpen: () => openFlag,
      isPlaying,
      isHotkeysOpen: () => hotkeysOpen,
      toggleHotkeys,
      closeHotkeys,
      setXy,
      nudgeXy,
      setPadFloat,
      togglePadFloat,
      enterZenMode,
      exitZenMode,
      toggleZenMode,
      isZenMode: () => zenMode,
      stopAutoSolo,
      regenerateMotif,
      nextCuratedMotif,
      nextMotif,
      toggleRandomMotifMode,
      rerollRandomTimbre,
      randomizeMotif,
      tapCenter,
      pressSpaceTempo,
      releaseSpaceTempo,
      setBpm,
      setMasterVolume,
      syncVolumeFromPlayer,
      syncSleepBarUI,
      adjustMasterVolume,
      setSpatialMode,
      cycleSpatialMode,
      toggleAmbientAll,
      toggleAmbientLayer,
      toggleChime,
      onVisibilityChange,
      showClockPeek,
      onChime,
      duckForChime,
      restoreFromChime,
      sleepFadeOut,
      toggleGroove,
      setKey,
      setMelodyTimbre,
      selectMelodyTimbre,
      toggleMelodyTimbres,
      setDrumPreset,
      setRhythmPattern,
      setBassPattern,
      setAccompPattern,
      cycleAccompPreset,
      setAccompEnabled,
      setBeatsPerCell,
      setBassEnabled,
      toggleBass,
      setGridCell,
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
      cycleAccompTimbre: () => cycleAccompPreset({ announce: true }),
      cycleAccompTimbreWithOff: () => cycleAccompPreset({ announce: false }),
      disableAccomp,
      toggleAccomp,
      getState
    };
  }

  ns.jam = { createJamController };
})();
