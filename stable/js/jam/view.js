// @ts-check
(() => {
  'use strict';

  const ns = /** @type {any} */ (window).TapeBeta = /** @type {any} */ (window).TapeBeta || {};

  const CONST = {
    LOOP_BARS: 4,
    CENTER_HOLD_MS: 450,
    MOTIF_HOLD_MS: 350,
    BPM_MIN: 40,
    BPM_MAX: 160,
    BPM_DRAG_THRESHOLD_PX: 10,
    BPM_DRAG_PX_PER_STEP: 6,
    AUDIO_FADE_OUT_MS: 450,
    AUDIO_FADE_IN_MS: 650,
    BG_DOUBLE_TAP_MS: 360,
    BG_DOUBLE_TAP_MAX_DIST_PX: 36,
    BG_HOLD_MS: 450,
    BG_HOLD_MAX_MOVE_PX: 14,
    STRIP_HOLD_MS: 380,
    FLYOUT_HOVER_OPEN_MS: 140,
    FLYOUT_HOVER_CLOSE_MS: 180,
    FLYOUT_HOLD_MS: 280,
    FLYOUT_IDLE_MS: 10000,
    AMBIENT_VOL_HOLD_MS: 280,
    AMBIENT_VOL_DRAG_PX: 112,
    MASTER_VOL_HOLD_MS: 280,
    MASTER_VOL_DRAG_PX: 112,
    STOP_SLEEP_HOLD_MS: 240,
    STOP_CORD_MAX_PX: 140,
    STOP_SLEEP_MAX_MINS: 45,
    STOP_SLEEP_MAX_MS: 45 * 60 * 1000,
    STOP_SLEEP_STEPS: [0, 5, 10, 15, 20, 30, 45],
    STOP_RING_CIRCUMFERENCE: 2 * Math.PI * 29.5,
    SOLO_HIT_FLASH_MS: 165,
    BPM_FLASH_MS: 1400,
    PAD_TAP_MAX_DIST_PX: 26,
    PAD_TAP_DRAG_PX: 12,
    PAD_TAP_RESET_MS: 2000,
    PAD_TAP_MIN_TAPS: 3,
    PAD_TWO_FINGER_WINDOW_MS: 250,
    PAD_TWO_FINGER_MAX_DURATION_MS: 450,
    PAD_TWO_FINGER_MAX_MOVE_PX: 18,
    PAD_FLOAT_STEP_DIST: 0.09,
    PAD_FLOAT_BG_STEP_DIST: 0.14,
    PAD_FLOAT_BG_MIN_MS: 12000,
    PAD_FLOAT_BG_MAX_MS: 24000,
    PAD_FLOAT_MAX_RADIUS: 0.36,
    PAD_FLOAT_ANIM_MS: 60,
    ZEN_EXIT_HOLD_MS: 1650,
    ZEN_HOLD_SHOW_DELAY_MS: 120,
    ZEN_HOLD_MOVE_CANCEL_PX: 18,
    PAD_RENDER_DEBOUNCE_MS: 120,
    MOTIF_ROTATE_MS: 5 * 60 * 1000,
    MOTIF_DOT_FLASH_MS: 1600,
    SESSION_ANCHOR_MS: 45 * 60 * 1000,
    SESSION_SAND_COUNT: 45,
    SESSION_FLASH_MS: 3500,
    CLOCK_PEEK_MS: 3500,
    EXIT_SUMMARY_MS: 1800,
    EXIT_FADE_OUT_MS: 700,
    EXIT_AUDIO_FADE_SEC: 1.2
  };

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
    const step = (Math.PI * 2) / CONST.SESSION_SAND_COUNT;
    for (let i = 0; i < CONST.SESSION_SAND_COUNT; i++) {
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
   * @param {HTMLElement | null} btn
   * @param {string} iconKey
   */
  function setBtnIcon(btn, iconKey) {
    if (!btn || btn.getAttribute('data-icon') === iconKey) return;
    btn.setAttribute('data-icon', iconKey);
    btn.innerHTML = JAM_ICONS[iconKey] || '';
  }

  /**
   * @param {{ jamAudio: any, keyId: string, bpm: number, masterVolume: number }} opts
   */
  function buildMarkup({ jamAudio, keyId, bpm, masterVolume }) {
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
            <div class="jam-side-col" id="jamTimbreRow" role="group" aria-label="Instrument">${timbresHtml}<div class="jam-action-wrap jam-motif-next-wrap" id="jamMotifNextWrap"><svg class="jam-motif-ring" id="jamMotifRing" viewBox="0 0 64 64" aria-hidden="true"><circle class="jam-motif-dot" id="jamMotifDot" cx="32" cy="1" r="1.75"/></svg><button type="button" class="jam-pill jam-icon-pill jam-motif-next-btn" id="jamMotifNextBtn" aria-label="Next Motif · Hold: Random" data-tip="Next Motif · Hold: Random" aria-pressed="false">${JAM_ICONS.nextMotif}</button></div></div>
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
          <button type="button" class="jam-spatial-btn jam-zen-btn" id="jamZenBtn" aria-label="Zen Mode (Z)" data-tip="Zen Mode (Z)" aria-pressed="false">${JAM_ICONS.zen}</button>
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

  /** @param {any} overlay */
  function queryDomRefs(overlay) {
    const sandRingEl = /** @type {SVGSVGElement | null} */ (overlay.querySelector?.('#jamSandRing') || null);
    const motifRingEl = /** @type {SVGSVGElement | null} */ (overlay.querySelector?.('#jamMotifRing') || null);
    return {
      xyCanvasEl: /** @type {HTMLCanvasElement | null} */ (overlay.querySelector?.('#jamXyCanvas') || null),
      xyWrapEl: /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamXyWrap') || null),
      centerBtnEl: /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamCenter') || null),
      rateBtnEl: /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamRateBtn') || null),
      bpmFlashEl: /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamBpmFlash') || null),
      sandRingEl,
      sandGrainEls: Array.from(sandRingEl?.querySelectorAll?.('.jam-sand-grain') || []),
      unlockBarEl: /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamUnlockBar') || null),
      drumsBtnEl: /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamDrumsBtn') || null),
      grooveToggleWrapEl: /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamGrooveToggleWrap') || null),
      grooveToggleBtnEl: /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamGrooveToggleBtn') || null),
      stopRingFillEl: /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamStopRingFill') || null),
      stopTimerReadoutEl: /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamStopTimerReadout') || null),
      stopCordEl: /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamStopCord') || null),
      stopCordLineEl: /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamStopCordLine') || null),
      stopCordValEl: /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamStopCordVal') || null),
      bassBtnEl: /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamBassBtn') || null),
      accompBtnEl: /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamAccompBtn') || null),
      timelineStripEl: /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamTimelineStrip') || null),
      drumsWrapEl: /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamDrumsWrap') || null),
      bassWrapEl: /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamBassWrap') || null),
      accompWrapEl: /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamAccompWrap') || null),
      drumsPanelEl: /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamDrumsPanel') || null),
      bassPanelEl: /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamBassPanel') || null),
      accompPanelEl: /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamAccompPanel') || null),
      ambientWrapEl: /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamAmbientWrap') || null),
      ambientBtnEl: /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamAmbientBtn') || null),
      zenBtnEl: /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamZenBtn') || null),
      ambientPanelEl: /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamAmbientPanel') || null),
      spatialWrapEl: /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamSpatialWrap') || null),
      masterVolPopEl: /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamMasterVolPop') || null),
      volFillEl: /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamVolFill') || null),
      spatialBtnEl: /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamSpatialBtn') || null),
      chordPopoverEl: /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamChordPopover') || null),
      motifNextBtnEl: /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamMotifNextBtn') || null),
      motifRingEl,
      motifDotEl: /** @type {Element | null} */ (overlay.querySelector?.('#jamMotifDot') || null),
      exitSummaryEl: /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamExitSummary') || null),
      exitSummaryTimeEl: /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamExitSummaryTime') || null),
      randTimbreBtnEl: /** @type {HTMLElement | null} */ (overlay.querySelector?.('[data-jam-timbre="random"]') || null),
      hotkeysModalEl: /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamHotkeysModal') || null),
      hotkeysBtnEl: /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamHotkeysBtn') || null),
      hotkeysKeysIcoEl: /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamHotkeysKeysIco') || null),
      hotkeysTouchIcoEl: /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamHotkeysTouchIco') || null),
      hotkeysTitleEl: /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamHotkeysTitle') || null),
      hotkeysGridEl: /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamHotkeysGrid') || null),
      keyBtns: Array.from(overlay.querySelectorAll?.('[data-jam-key]') || []),
      timbreBtns: Array.from(overlay.querySelectorAll?.('[data-jam-timbre]') || []),
      patBtns: Array.from(overlay.querySelectorAll?.('[data-jam-pattern]') || []),
      bassPatBtns: Array.from(overlay.querySelectorAll?.('[data-jam-bass-pattern]') || []),
      accompPatBtns: Array.from(overlay.querySelectorAll?.('[data-jam-accomp-pattern]') || []),
      ambBtns: Array.from(overlay.querySelectorAll?.('[data-jam-ambient]') || [])
    };
  }

  /**
   * @param {any} overlay
   * @param {number} currentBar
   */
  function syncPlayingBarUI(overlay, currentBar) {
    const cells = overlay?.querySelectorAll?.('.jam-strip-cell') || [];
    for (const cell of cells) {
      const idx = Number(cell.getAttribute('data-cell'));
      cell.classList.toggle('playing', currentBar >= 0 && idx === (currentBar % CONST.LOOP_BARS));
    }
  }

  /**
   * @param {any} overlay
   * @param {any} jamAudio
   * @param {string} keyId
   * @param {Array<string | null>} grid
   * @param {number} popoverCellIdx
   */
  function syncChordLabels(overlay, jamAudio, keyId, grid, popoverCellIdx) {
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

  /**
   * @param {any} overlay
   * @param {any} dom
   * @param {{ jamAudio: any, engine: any, toolsUnlocked: boolean, accompEnabled: boolean, grid: Array<string | null>, keyId: string, popoverCellIdx: number, currentBar: number, renderCache: { lastRenderKey: string } }} opts
   */
  function renderGridAndStrip(overlay, dom, opts) {
    const timelineStripEl = dom?.timelineStripEl;
    if (!timelineStripEl) return;
    const { jamAudio, engine, toolsUnlocked, accompEnabled, grid, keyId, popoverCellIdx, currentBar, renderCache } = opts;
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
      if (!wasOpen && renderCache.lastRenderKey !== renderKey) timelineStripEl.innerHTML = '';
      renderCache.lastRenderKey = renderKey;
      return;
    }
    if (renderKey === renderCache.lastRenderKey && wasOpen) {
      syncPlayingBarUI(overlay, currentBar);
      return;
    }
    renderCache.lastRenderKey = renderKey;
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
    for (let i = 0; i < CONST.LOOP_BARS; i++) {
      const chord = jamAudio?.getChordById?.(keyId, grid[i]);
      const style = chord
        ? ` style="--chord-color:${chord.color};--chord-bg:${chord.bg};--chord-border:${chord.border};"`
        : '';
      const playing = currentBar >= 0 && i === (currentBar % CONST.LOOP_BARS);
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

  /** @param {any} overlay @param {any} dom @param {any} state @param {any} pending @param {any} jamAudio */
  function syncKeyAndTimbreUI(overlay, dom, state, pending, jamAudio) {
    const { keyId, autoSoloActive, hasActiveAutoSolo, melodyTimbre, motifMode, curatedMotifIdx, soloMotif } = state;
    const audibleKey = pending.key ? (state._activeKeyId || keyId) : keyId;
    const keyBtns = dom.keyBtns?.length ? dom.keyBtns : (overlay.querySelectorAll?.('[data-jam-key]') || []);
    for (const btn of keyBtns) {
      const btnKey = btn.getAttribute('data-jam-key');
      btn.classList.toggle('active', btnKey === audibleKey);
      btn.classList.toggle('waiting', Boolean(pending.key && btnKey === pending.keyId));
      btn.setAttribute('aria-pressed', String(btnKey === keyId));
    }
    const timbreBtns = dom.timbreBtns?.length ? dom.timbreBtns : (overlay.querySelectorAll?.('[data-jam-timbre]') || []);
    for (const btn of timbreBtns) {
      const tid = btn.getAttribute('data-jam-timbre') || '';
      const active = Boolean(autoSoloActive && melodyTimbre === tid);
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    }
    if (dom.motifNextBtnEl) {
      const randActive = Boolean(hasActiveAutoSolo && motifMode === 'random');
      setBtnIcon(dom.motifNextBtnEl, randActive ? 'shuffle' : 'nextMotif');
      const nextTip = randActive
        ? 'Random Melody · Click: Next · Hold: Presets'
        : (soloMotif?.name ? `Motif: ${soloMotif.name} · Hold: Random` : 'Next Motif · Hold: Random');
      dom.motifNextBtnEl.classList.toggle('active', randActive);
      dom.motifNextBtnEl.setAttribute('aria-pressed', String(randActive));
      dom.motifNextBtnEl.setAttribute('aria-label', nextTip);
      dom.motifNextBtnEl.setAttribute('data-tip', nextTip);
    }
    if (dom.motifRingEl) {
      if (motifMode === 'random') {
        dom.motifRingEl.classList.remove('lit');
      } else if (dom.motifDotEl) {
        const motifCount = Math.max(1, (jamAudio?.SOLO_MOTIF_LIBRARY || []).length || 12);
        const activeIdx = (((Number(curatedMotifIdx) || 0) % motifCount) + motifCount) % motifCount;
        const ang = ((-90 + activeIdx * (360 / motifCount)) * Math.PI) / 180;
        dom.motifDotEl.setAttribute?.('cx', (32 + 31 * Math.cos(ang)).toFixed(2));
        dom.motifDotEl.setAttribute?.('cy', (32 + 31 * Math.sin(ang)).toFixed(2));
        dom.motifDotEl.setAttribute?.('data-motif-idx', String(activeIdx));
      }
    }
  }

  /** @param {any} overlay @param {any} dom @param {any} state @param {any} pending @param {any} jamAudio @param {any} ctxState */
  function syncGrooveActionUI(overlay, dom, state, pending, jamAudio, ctxState) {
    const {
      openFlag, toolsUnlocked, activePanel, bpm, hasActiveGroove,
      rhythmPattern, bassPattern, accompPattern, beatsPerCell, accompEnabled,
      accompPresetIdx, grid, groovePaused, drumPreset, bassEnabled
    } = state;
    const patBtns = dom.patBtns?.length ? dom.patBtns : (overlay.querySelectorAll?.('[data-jam-pattern]') || []);
    for (const btn of patBtns) {
      const active = btn.getAttribute('data-jam-pattern') === rhythmPattern;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    }
    const bassPatBtns = dom.bassPatBtns?.length ? dom.bassPatBtns : (overlay.querySelectorAll?.('[data-jam-bass-pattern]') || []);
    for (const btn of bassPatBtns) {
      const active = btn.getAttribute('data-jam-bass-pattern') === bassPattern;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    }
    const accompPatBtns = dom.accompPatBtns?.length ? dom.accompPatBtns : (overlay.querySelectorAll?.('[data-jam-accomp-pattern]') || []);
    for (const btn of accompPatBtns) {
      const active = btn.getAttribute('data-jam-accomp-pattern') === accompPattern;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    }
    if (dom.rateBtnEl) {
      const showRate = Boolean(toolsUnlocked && accompEnabled && grid.some(Boolean));
      const fullBar = beatsPerCell === 4;
      const rateTip = fullBar ? 'Chord length: 1 bar (4 beats)' : 'Chord length: ½ bar (2 beats)';
      dom.rateBtnEl.textContent = fullBar ? '1' : '½';
      dom.rateBtnEl.classList.toggle('visible', showRate);
      dom.rateBtnEl.setAttribute('aria-hidden', String(!showRate));
      dom.rateBtnEl.setAttribute('aria-pressed', String(fullBar));
      dom.rateBtnEl.setAttribute('aria-label', rateTip);
      dom.rateBtnEl.setAttribute('data-tip', rateTip);
    }
    if (dom.centerBtnEl) {
      const bpmTip = `Tempo ${bpm} BPM · Drag ↕ · Hold: Stop/Resume`;
      const swingOn = Boolean(openFlag && !groovePaused && (drumPreset !== 'off' || bassEnabled));
      dom.centerBtnEl.classList.toggle('swinging', swingOn);
      dom.centerBtnEl.style?.setProperty?.('--jam-beat-dur', `${(60 / Math.max(40, bpm)).toFixed(3)}s`);
      dom.centerBtnEl.setAttribute('aria-label', bpmTip);
      dom.centerBtnEl.setAttribute('data-tip', bpmTip);
    }
    if (dom.bpmFlashEl) dom.bpmFlashEl.textContent = String(bpm);
    const sleepActive = Boolean((Number(ctxState?.sleepEndMs) || 0) > 0 || ctxState?.sleepEndOfTrack);
    const showStopToggle = hasActiveGroove || groovePaused || sleepActive;
    if (dom.unlockBarEl) dom.unlockBarEl.classList.toggle('unlocked', toolsUnlocked);
    if (dom.grooveToggleWrapEl) dom.grooveToggleWrapEl.classList.toggle('visible', showStopToggle);
    if (dom.grooveToggleBtnEl) {
      dom.grooveToggleBtnEl.classList.toggle('visible', showStopToggle);
      dom.grooveToggleBtnEl.classList.toggle('paused', !hasActiveGroove && groovePaused);
      setBtnIcon(dom.grooveToggleBtnEl, hasActiveGroove ? 'stop' : 'play');
      const tip = hasActiveGroove ? 'Stop Groove · Hold & Pull ↓: Sleep Timer' : 'Resume Groove · Hold & Pull ↓: Sleep Timer';
      dom.grooveToggleBtnEl.setAttribute('data-tip', tip);
      dom.grooveToggleBtnEl.setAttribute('aria-label', tip);
    }
    if (dom.drumsBtnEl) {
      const drumOn = drumPreset !== 'off';
      const drumMeta = (jamAudio?.DRUM_PRESETS || []).find((/** @type {any} */ d) => d.id === drumPreset);
      const drumTip = drumOn ? `Drums: ${drumMeta ? drumMeta.label : drumPreset} · Hold: Groove` : 'Drums · Hold: Groove';
      dom.drumsBtnEl.classList.toggle('active', drumOn);
      setBtnIcon(dom.drumsBtnEl, drumOn && JAM_ICONS[drumPreset] ? drumPreset : 'drumsAction');
      dom.drumsBtnEl.setAttribute('data-tip', drumTip);
      dom.drumsBtnEl.setAttribute('aria-label', drumTip);
      dom.drumsBtnEl.setAttribute('aria-expanded', String(activePanel === 'drums'));
    }
    if (dom.bassBtnEl) {
      const bassMeta = (jamAudio?.BASS_PATTERN_MODES || []).find((/** @type {any} */ b) => b.id === bassPattern);
      const bassTip = bassEnabled ? `Bass: ${bassMeta ? bassMeta.label : bassPattern} · Hold: Pattern` : 'Bass (S) · Hold: Pattern';
      dom.bassBtnEl.classList.toggle('active', bassEnabled);
      dom.bassBtnEl.setAttribute('aria-pressed', String(bassEnabled));
      dom.bassBtnEl.setAttribute('data-tip', bassTip);
      dom.bassBtnEl.setAttribute('aria-label', bassTip);
      dom.bassBtnEl.setAttribute('aria-expanded', String(activePanel === 'bass'));
    }
    if (dom.accompBtnEl) {
      const presets = jamAudio?.CHORD_PRESETS || jamAudio?.ACCOMP_PRESETS || [];
      const activePreset = accompEnabled && accompPresetIdx >= 0 ? presets[accompPresetIdx] : null;
      const accompOn = Boolean(accompEnabled && grid.some(Boolean));
      const patMeta = (jamAudio?.ACCOMP_PATTERNS || []).find((/** @type {any} */ p) => p.id === accompPattern);
      const patLabel = patMeta ? patMeta.label : accompPattern;
      /** @type {Record<string, string>} */
      const presetIconMap = { circle: 'presetCircle', square: 'presetSquare', diamond: 'presetDiamond', oval: 'presetOval' };
      const accompIcon = accompOn ? ((activePreset && presetIconMap[activePreset.id]) || 'hammond') : 'accompAction';
      const accompTip = activePreset
        ? `Accomp: ${activePreset.label} (${patLabel}) · Hold: Style`
        : accompOn ? `Accomp: Custom (${patLabel}) · Hold: Style` : `Accomp: Off (${patLabel}) · Hold: Style`;
      const accompWaiting = Boolean(accompOn && pending.accomp);
      dom.accompBtnEl.classList.toggle('active', Boolean(accompOn && !accompWaiting));
      dom.accompBtnEl.classList.toggle('waiting', accompWaiting);
      dom.accompBtnEl.setAttribute('aria-pressed', String(accompOn));
      dom.accompBtnEl.setAttribute('aria-expanded', String(activePanel === 'accomp'));
      setBtnIcon(dom.accompBtnEl, accompIcon);
      dom.accompBtnEl.setAttribute('data-tip', accompTip);
      dom.accompBtnEl.setAttribute('aria-label', accompTip);
    }
    if (dom.timelineStripEl) {
      dom.timelineStripEl.classList.toggle('waiting', Boolean(accompEnabled && grid.some(Boolean) && (pending.accomp || pending.key)));
    }
  }

  /** @param {any} overlay @param {any} dom @param {any} viewState */
  function syncAmbientAndFlyoutUI(overlay, dom, viewState) {
    const { jamAudio, state, getAmbientFlags, getAmbientLayerVolume, syncAmbientVolUI, ambVolActiveKind, masterVolPeeking } = viewState;
    const { toolsUnlocked, activePanel, spatialMode } = state;
    if (dom.spatialBtnEl) {
      const spMeta = (jamAudio?.SPATIAL_MODES || []).find((/** @type {any} */ m) => m.id === spatialMode)
        || { id: 0, label: 'Spatial: Off' };
      const spIcon = spatialMode === 1 ? 'spatialSpeakers' : spatialMode === 2 ? 'spatialHeadphones' : 'spatialOff';
      const spTip = `${spMeta.label} · Volume`;
      dom.spatialBtnEl.classList.toggle('active', spatialMode > 0);
      dom.spatialBtnEl.setAttribute('aria-pressed', String(spatialMode > 0));
      dom.spatialBtnEl.setAttribute('aria-expanded', String(activePanel === 'spatial'));
      dom.spatialBtnEl.setAttribute('aria-label', spTip);
      dom.spatialBtnEl.setAttribute('data-tip', spTip);
      setBtnIcon(dom.spatialBtnEl, spIcon);
    }
    const amb = getAmbientFlags();
    const ambBtns = dom.ambBtns?.length ? dom.ambBtns : (overlay.querySelectorAll?.('[data-jam-ambient]') || []);
    for (const btn of ambBtns) {
      const kind = btn.getAttribute('data-jam-ambient');
      const active = kind === 'purr' ? amb.purr : kind === 'noise' ? amb.noise : kind === 'fire' ? amb.fire : false;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
      if (kind === 'purr' || kind === 'noise' || kind === 'fire') {
        syncAmbientVolUI(kind, getAmbientLayerVolume(kind), ambVolActiveKind === kind);
      }
    }
    if (dom.ambientBtnEl) {
      const names = [];
      if (amb.purr) names.push('Purr');
      if (amb.noise) names.push('Noise');
      if (amb.fire) names.push('Fire');
      const ambIcon = names.length === 1 ? (amb.purr ? 'ambientPurr' : amb.noise ? 'ambientNoise' : 'ambientFire') : 'ambient';
      const ambTip = names.length ? `Ambient: ${names.join(' + ')} · Hold: Layers` : 'Ambient · Hold: Layers';
      dom.ambientBtnEl.classList.toggle('active', amb.any);
      dom.ambientBtnEl.setAttribute('aria-pressed', String(amb.any));
      dom.ambientBtnEl.setAttribute('aria-expanded', String(activePanel === 'ambient'));
      dom.ambientBtnEl.setAttribute('aria-label', ambTip);
      dom.ambientBtnEl.setAttribute('data-tip', ambTip);
      setBtnIcon(dom.ambientBtnEl, ambIcon);
    }
    const drumsOpen = toolsUnlocked && activePanel === 'drums';
    const bassOpen = toolsUnlocked && activePanel === 'bass';
    const accompOpen = toolsUnlocked && activePanel === 'accomp';
    const ambientOpen = toolsUnlocked && activePanel === 'ambient';
    const spatialOpen = toolsUnlocked && activePanel === 'spatial';
    dom.drumsPanelEl?.classList.toggle('open', drumsOpen);
    dom.bassPanelEl?.classList.toggle('open', bassOpen);
    dom.accompPanelEl?.classList.toggle('open', accompOpen);
    dom.ambientPanelEl?.classList.toggle('open', ambientOpen);
    if (dom.masterVolPopEl) {
      const volPopVisible = spatialOpen || Boolean(masterVolPeeking);
      dom.masterVolPopEl.classList.toggle('open', volPopVisible);
      dom.masterVolPopEl.setAttribute('aria-hidden', String(!volPopVisible));
    }
    dom.drumsWrapEl?.classList.toggle('flyout-open', drumsOpen);
    dom.bassWrapEl?.classList.toggle('flyout-open', bassOpen);
    dom.accompWrapEl?.classList.toggle('flyout-open', accompOpen);
    dom.ambientWrapEl?.classList.toggle('flyout-open', ambientOpen);
    dom.spatialWrapEl?.classList.toggle('flyout-open', spatialOpen);
  }

  /**
   * @param {any} overlay
   * @param {any} dom
   * @param {any} viewState
   */
  function syncTopControlsUI(overlay, dom, viewState) {
    if (!overlay || !dom) return;
    const { jamAudio, engine, state, ctxState, syncVolStripUI } = viewState;
    overlay.classList.toggle('notes-hidden', state.notesHidden);
    overlay.classList.toggle('has-panel', state.toolsUnlocked && state.activePanel !== null);
    overlay.style?.setProperty?.('--jam-beat-dur', `${(60 / Math.max(40, state.bpm)).toFixed(3)}s`);
    const pending = engine?.getPendingState?.() || {
      active: Boolean(engine?.isAccompPending?.()),
      accomp: Boolean(engine?.isAccompPending?.()),
      key: false,
      keyId: null
    };
    const keyState = pending.key ? { ...state, _activeKeyId: engine?.getActiveKeyId?.() || state.keyId } : state;
    syncKeyAndTimbreUI(overlay, dom, keyState, pending, jamAudio);
    syncGrooveActionUI(overlay, dom, state, pending, jamAudio, ctxState);
    syncVolStripUI();
    syncAmbientAndFlyoutUI(overlay, dom, viewState);
  }

  /**
   * @param {any} overlay
   * @param {boolean} mobile
   */
  function renderJamHotkeys(overlay, mobile) {
    const keysIco = overlay?.querySelector('#jamHotkeysKeysIco');
    const touchIco = overlay?.querySelector('#jamHotkeysTouchIco');
    const btn = overlay?.querySelector('#jamHotkeysBtn');
    const titleEl = overlay?.querySelector('#jamHotkeysTitle');
    const modal = overlay?.querySelector('#jamHotkeysModal');
    const gridEl = overlay?.querySelector('#jamHotkeysGrid');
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
            ['T', 'Repeat last toast'],
            ['Shift+T / Hold bg', 'Chime on/off'],
            ['RMB / 2× bg', 'Clean Mode'],
            ['Z / Hold pad', 'Zen Mode on/off']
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

  ns.jamView = {
    CONST,
    clamp01,
    getAccentHiRgb,
    JAM_BALL_DOTS,
    JAM_CURSOR_DOTS,
    JAM_SAND_GRAINS,
    JAM_ICONS,
    setBtnIcon,
    buildMarkup,
    queryDomRefs,
    syncPlayingBarUI,
    syncChordLabels,
    renderGridAndStrip,
    syncTopControlsUI,
    renderJamHotkeys
  };
})();
