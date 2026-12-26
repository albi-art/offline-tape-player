// @ts-check
(() => {
  'use strict';

  const ns = /** @type {any} */ (window).TapeBeta = /** @type {any} */ (window).TapeBeta || {};
  const { closestEl, isMobileDevice } = ns.utils;
  const jamAudio = ns.jamAudio;

  const UNLOCK_TAP_TARGET = 10;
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

  // Concentric SVG arc spans (degrees in SVG coords, center 180,180, body r=172)
  const KEY_ARC_SPANS = [[-138, -110], [-104, -76], [-70, -42]];
  const STRIP_ARC_SPANS = [[144, 119.5], [116.17, 91.67], [88.33, 63.83], [60.5, 36]];

  /**
   * @param {number} cx
   * @param {number} cy
   * @param {number} r
   * @param {number} deg
   * @returns {[number, number]}
   */
  function arcPoint(cx, cy, r, deg) {
    const rad = (deg * Math.PI) / 180;
    return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)];
  }

  /**
   * @param {number} cx
   * @param {number} cy
   * @param {number} rIn
   * @param {number} rOut
   * @param {number} aStartDeg
   * @param {number} aEndDeg
   * @param {number} cr
   */
  function describeRoundedArc(cx, cy, rIn, rOut, aStartDeg, aEndDeg, cr) {
    const aMin = Math.min(aStartDeg, aEndDeg);
    const aMax = Math.max(aStartDeg, aEndDeg);
    const daOut = (cr / rOut) * (180 / Math.PI);
    const daIn = (cr / rIn) * (180 / Math.PI);
    const fmt = (/** @type {[number, number]} */ p) => `${p[0].toFixed(2)} ${p[1].toFixed(2)}`;

    const o1 = arcPoint(cx, cy, rOut, aMin + daOut);
    const o2 = arcPoint(cx, cy, rOut, aMax - daOut);
    const cO2 = arcPoint(cx, cy, rOut, aMax);
    const r2o = arcPoint(cx, cy, rOut - cr, aMax);
    const r2i = arcPoint(cx, cy, rIn + cr, aMax);
    const cI2 = arcPoint(cx, cy, rIn, aMax);
    const i2 = arcPoint(cx, cy, rIn, aMax - daIn);
    const i1 = arcPoint(cx, cy, rIn, aMin + daIn);
    const cI1 = arcPoint(cx, cy, rIn, aMin);
    const r1i = arcPoint(cx, cy, rIn + cr, aMin);
    const r1o = arcPoint(cx, cy, rOut - cr, aMin);
    const cO1 = arcPoint(cx, cy, rOut, aMin);

    const midR = (rIn + rOut) / 2;
    const h1 = arcPoint(cx, cy, midR, aMin);
    const h2 = arcPoint(cx, cy, midR, aMax);
    const [midX, midY] = arcPoint(cx, cy, midR, (aMin + aMax) / 2);

    const shapeD =
      `M ${fmt(o1)} A ${rOut} ${rOut} 0 0 1 ${fmt(o2)} ` +
      `Q ${fmt(cO2)} ${fmt(r2o)} L ${fmt(r2i)} ` +
      `Q ${fmt(cI2)} ${fmt(i2)} A ${rIn} ${rIn} 0 0 0 ${fmt(i1)} ` +
      `Q ${fmt(cI1)} ${fmt(r1i)} L ${fmt(r1o)} ` +
      `Q ${fmt(cO1)} ${fmt(o1)} Z`;
    const outerEdgeD = `M ${fmt(o1)} A ${rOut} ${rOut} 0 0 1 ${fmt(o2)}`;
    const hitD = `M ${fmt(h1)} A ${midR} ${midR} 0 0 1 ${fmt(h2)}`;
    return { shapeD, outerEdgeD, hitD, midX, midY };
  }

  const KEY_ARCS = KEY_ARC_SPANS.map((span) => describeRoundedArc(180, 180, 184, 193, span[0], span[1], 4.2));
  const STRIP_ARCS = STRIP_ARC_SPANS.map((span) => describeRoundedArc(180, 180, 184, 212, span[0], span[1], 6.5));

  /** @type {Record<string, string>} */
  const JAM_ICONS = {
    // Melody instruments
    glucophone: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.6"/><path d="M12 5.4a6.6 6.6 0 0 1 2.2.4"/><path d="M12 18.6a6.6 6.6 0 0 1-2.2-.4"/><path d="M5.4 12a6.6 6.6 0 0 1 .4-2.2"/><path d="M18.6 12a6.6 6.6 0 0 1-.4 2.2"/></svg>',
    trumpet: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12h11l6-4v8l-6-4"/><path d="M3 10v4"/><line x1="8" y1="8.5" x2="8" y2="12"/><line x1="10.8" y1="8.5" x2="10.8" y2="12"/><line x1="13.6" y1="8.5" x2="13.6" y2="12"/></svg>',
    saxophone: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4h3l1 12a3.5 3.5 0 0 0 7 0v-3l2.5-1.5"/><circle cx="18.2" cy="11.2" r="2.3"/><line x1="9.6" y1="9" x2="11.6" y2="9"/><line x1="9.9" y1="12.5" x2="11.9" y2="12.5"/></svg>',
    flute: '<svg viewBox="0 0 24 24" aria-hidden="true"><line x1="3.5" y1="18.5" x2="20.5" y2="5.5"/><circle cx="9.2" cy="14.1" r="0.85" fill="currentColor" stroke="none"/><circle cx="12.5" cy="11.6" r="0.85" fill="currentColor" stroke="none"/><circle cx="15.8" cy="9.1" r="0.85" fill="currentColor" stroke="none"/></svg>',
    xylophone: '<svg viewBox="0 0 24 24" aria-hidden="true"><line x1="3" y1="9" x2="21" y2="9"/><line x1="3" y1="15" x2="21" y2="15"/><line x1="6" y1="4.5" x2="6" y2="19.5"/><line x1="10" y1="6" x2="10" y2="18"/><line x1="14" y1="7.5" x2="14" y2="16.5"/><line x1="18" y1="8.8" x2="18" y2="15.2"/></svg>',

    // Unlock bar actions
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
    close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 5h4.5a1 1 0 0 1 1 1v14"/><line x1="3.5" y1="20" x2="6" y2="20"/><line x1="13" y1="20" x2="20.5" y2="20"/><path d="M13 4.4V20.6a.9.9 0 0 1-1.1.88L6 20V5.4a1.2 1.2 0 0 1 .92-1.17l4.9-1.1A1 1 0 0 1 13 4.4z"/><circle cx="10.4" cy="12.5" r="0.85" fill="currentColor" stroke="none"/></svg>',
    keys: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="5" width="20" height="14" rx="2.5"/><path d="M6 9.5h.01M10 9.5h.01M14 9.5h.01M18 9.5h.01M6 12.5h.01M10 12.5h.01M14 12.5h.01M18 12.5h.01M8 15.5h8"/></svg>',
    touch: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="2.2"/><path d="M12 5.5a6.5 6.5 0 0 1 6.5 6.5"/><path d="M5.5 12A6.5 6.5 0 0 1 12 5.5"/><path d="M12 18.5a6.5 6.5 0 0 1-6.5-6.5"/><path d="M18.5 12a6.5 6.5 0 0 1-6.5 6.5"/><path d="M12 2v1.5M12 20.5V22M2 12h1.5M20.5 12H22"/></svg>'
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
    let melodyTimbre = 'glucophone';
    let tapCount = 0;
    let toolsUnlocked = false;
    /** @type {null | 'drums' | 'bass' | 'accomp'} */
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

    let bpm = 86;
    let bpmRevealed = false;
    let tempoAutoStarted = false;
    /** @type {number[]} */
    let tapTimes = [];

    let groovePaused = false;
    let savedDrumPreset = 'off';
    let savedBassEnabled = false;
    let savedAccompEnabled = true;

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
    let centerDragBaseBpm = 86;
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
    /** @type {null | 'drums' | 'bass' | 'accomp'} */
    let flyoutKind = null;
    /** @type {HTMLElement | null} */
    let flyoutBtnEl = null;
    let flyoutHoldFired = false;
    /** @type {null | 'drums' | 'bass' | 'accomp'} */
    let flyoutMouseHovered = null;
    let ignoreNextBgClick = false;
    let ignoreNextStripOpen = false;
    let suppressNextActionClick = false;

    // Active pointer -> petal index map for touch/mouse glissando slides
    /** @type {Map<number, number>} */
    const pointerPetalMap = new Map();

    // Loop strip long-press chord replacement popover state
    let popoverCellIdx = -1;
    /** @type {number | undefined} */
    let stripHoldTimer;
    let stripHoldPointerId = -1;
    let stripHoldStartX = 0;
    let stripHoldStartY = 0;
    let suppressNextStripClick = false;

    // Sustained voices currently held (keyed by 'p:<pointerId>' or 'k:<petalIdx>')
    /** @type {Map<string, { idx: number, release: () => void }>} */
    const heldVoices = new Map();
    /** @type {Map<number, number>} */
    const petalHitTimers = new Map();

    // Cached DOM refs
    /** @type {Element | null} */
    let drumSvgEl = null;
    /** @type {Element | null} */
    let beatRingEl = null;
    /** @type {Element | null} */
    let bpmTextEl = null;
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
    let chordPopoverEl = null;

    function hasActiveGroove() {
      if (drumPreset !== 'off' || bassEnabled) return true;
      return Boolean(accompEnabled && grid.some(Boolean));
    }

    function buildMarkup() {
      const keysSvg = (jamAudio?.JAM_KEYS || [])
        .map((/** @type {any} */ k, /** @type {number} */ i) => {
          const arc = KEY_ARCS[i] || KEY_ARCS[1];
          return `<g class="jam-key-pill" data-jam-key="${k.id}" role="button" aria-label="${k.label}" data-tip="${k.label}"><path class="jam-key-hit" d="${arc.hitD}"/><path class="jam-key-shape" d="${arc.shapeD}"/></g>`;
        })
        .join('');

      const timbresHtml = (jamAudio?.MELODY_TIMBRES || [])
        .map((/** @type {any} */ t, /** @type {number} */ i) => {
          const sep = i === 2 ? '<span class="jam-timbre-sep" aria-hidden="true"></span>' : '';
          return `${sep}<button type="button" class="jam-pill jam-icon-pill" data-jam-timbre="${t.id}" aria-label="${t.label}" data-tip="${t.label}">${JAM_ICONS[t.id] || ''}</button>`;
        })
        .join('');

      const petals = jamAudio?.getTransposedPetals?.(keyId) || [];
      const petalsSvg = petals.map((/** @type {any} */ p) => {
        const rad = (p.angleDeg * Math.PI) / 180;
        const cx = 180 + Math.cos(rad) * 104;
        const cy = 180 + Math.sin(rad) * 104;
        const rot = p.angleDeg + 90;
        return `
          <g class="jam-petal${p.isRoot ? ' is-root' : ''}" data-petal="${p.idx}" transform="translate(${cx.toFixed(1)} ${cy.toFixed(1)}) rotate(${rot.toFixed(1)})">
            <circle class="jam-petal-wave" cx="0" cy="-4" r="27"/>
            <circle class="jam-petal-wave jam-petal-wave-2" cx="0" cy="-4" r="27"/>
            <path class="jam-petal-shape" d="M -15.5 45 L -37 -24 A 37 25 0 0 1 37 -24 L 15.5 45 Q 0 50 -15.5 45 Z"/>
            <path class="jam-petal-slit" d="M -12.5 33 L -28.5 -18 A 28.5 18 0 0 1 28.5 -18 L 12.5 33"/>
            ${p.isRoot ? '<circle class="jam-petal-root-dot" cx="0" cy="34" r="2"/>' : ''}
            <g class="jam-petal-note-group" transform="translate(0 -3) rotate(${(-rot).toFixed(1)})">
              <text class="jam-petal-note" x="0" y="0" text-anchor="middle" dominant-baseline="middle">${p.degree ?? p.label}</text>
              ${p.octaveShift > 0 ? '<circle class="jam-petal-oct-dot" cx="0" cy="-9.5" r="1.3"/>' : ''}
              ${p.octaveShift < 0 ? '<circle class="jam-petal-oct-dot" cx="0" cy="9.5" r="1.3"/>' : ''}
            </g>
            <text class="jam-petal-num" x="0" y="0" text-anchor="middle" dominant-baseline="middle" transform="translate(0 -3) rotate(${(-rot).toFixed(1)})">${p.keyLabel}</text>
          </g>`;
      }).join('');

      const rhythmHtml = (jamAudio?.RHYTHM_PATTERNS || [])
        .map((/** @type {any} */ r) => `<button type="button" class="jam-pill jam-icon-pill" data-jam-pattern="${r.id}" aria-label="${r.label}" data-tip="${r.label}">${JAM_ICONS[r.id] || ''}</button>`)
        .join('');

      const bassPatternsHtml = (jamAudio?.BASS_PATTERN_MODES || [])
        .map((/** @type {any} */ b) => `<button type="button" class="jam-pill jam-icon-pill" data-jam-bass-pattern="${b.id}" aria-label="${b.label}" data-tip="${b.label}">${JAM_ICONS[b.id] || ''}</button>`)
        .join('');

      const accompPatternsHtml = (jamAudio?.ACCOMP_PATTERNS || [])
        .map((/** @type {any} */ a) => `<button type="button" class="jam-pill jam-icon-pill" data-jam-accomp-pattern="${a.id}" aria-label="${a.label}" data-tip="${a.label}">${JAM_ICONS[a.id] || ''}</button>`)
        .join('');

      const beatsHtml = [
        '<button type="button" class="jam-pill jam-rate-pill" data-jam-beats="2" aria-label="Half bar per chord (2 beats)" data-tip="½ bar (2 beats)">½</button>',
        '<button type="button" class="jam-pill jam-rate-pill" data-jam-beats="4" aria-label="Full bar per chord (4 beats)" data-tip="1 bar (4 beats)">1</button>'
      ].join('');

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

      return `
        <div class="jam-stage-row">
          <div class="jam-side-col jam-unlock-col" id="jamUnlockBar">
            <button type="button" class="jam-action-btn jam-groove-toggle" id="jamGrooveToggleBtn" aria-label="Stop or Resume Groove" data-tip="Stop Groove">${JAM_ICONS.stop}</button>
            <span class="jam-timbre-sep jam-groove-sep" id="jamGrooveSep" aria-hidden="true"></span>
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
                <div class="jam-pill-group">${beatsHtml}</div>
                <span class="jam-timbre-sep" aria-hidden="true"></span>
                <div class="jam-pill-group">${presetsHtml}</div>
              </div>
            </div>
          </div>
          <div class="jam-drum-stage">
            <svg class="jam-drum-svg" id="jamDrumSvg" viewBox="0 -22 360 430" aria-label="Glucophone">
              <defs>
                <radialGradient id="jamShellGrad" cx="46%" cy="38%" r="65%">
                  <stop offset="0%" stop-color="#2c2420"/>
                  <stop offset="68%" stop-color="#191413"/>
                  <stop offset="100%" stop-color="#0f0c0b"/>
                </radialGradient>
                <radialGradient id="jamCenterGrad" cx="45%" cy="38%" r="70%">
                  <stop offset="0%" stop-color="#3a2f29"/>
                  <stop offset="100%" stop-color="#1c1614"/>
                </radialGradient>
              </defs>
              <g class="jam-key-arc" id="jamKeyRow" role="group" aria-label="Key">${keysSvg}</g>
              <circle class="jam-body-ring" id="jamBodyRing" cx="180" cy="180" r="172" fill="url(#jamShellGrad)"/>
              <circle class="jam-face-ring" cx="180" cy="180" r="158"/>
              <g class="jam-petals">${petalsSvg}</g>
              <g class="jam-center" id="jamCenter" role="button" aria-label="Tap Tempo · Drag Up/Down: Fine-Tune BPM · Hold: Stop or Resume Groove">
                <circle class="jam-beat-ring" id="jamBeatRing" cx="180" cy="180" r="46"/>
                <circle class="jam-center-disc" cx="180" cy="180" r="40" fill="url(#jamCenterGrad)"/>
                <text class="jam-bpm-text" id="jamBpmText" x="180" y="180" text-anchor="middle" dominant-baseline="middle"></text>
              </g>
              <g class="jam-timeline-strip" id="jamTimelineStrip" aria-hidden="true"></g>
            </svg>
            <div class="jam-chord-popover" id="jamChordPopover" role="dialog" aria-label="Replace Chord">${chordsHtml}</div>
          </div>
          <div class="jam-side-col" id="jamTimbreRow" role="group" aria-label="Instrument">${timbresHtml}</div>
        </div>
        <button type="button" class="jam-exit-btn" id="jamExitBtn" aria-label="Exit Jam Mode (Esc)" data-tip="Exit Jam Mode (Esc)">${JAM_ICONS.close}</button>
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

    function syncSequencerConfig() {
      engine?.setConfig?.({
        bpm,
        keyId,
        drumPreset,
        rhythmPattern,
        accompEnabled,
        accompTimbre,
        accompPattern,
        bassEnabled,
        bassPattern,
        beatsPerCell,
        loopBars: LOOP_BARS,
        grid,
        onStep: handleSeqStep
      });
      if (openFlag) engine?.syncRunning?.();
      else engine?.stopAll?.();
    }

    /** @param {{ barIdx: number, cellIdx?: number, stepIdx: number, beatIdx: number, isDownbeat: boolean, isCellStart?: boolean }} info */
    function handleSeqStep(info) {
      if (!openFlag) return;
      if (info.beatIdx >= 0) pulseBeatRing(info.isDownbeat);
      if (info.isCellStart || info.isDownbeat) {
        currentBar = info.cellIdx ?? info.barIdx;
        syncPlayingBarUI();
      }
    }

    /** @param {boolean} isDownbeat */
    function pulseBeatRing(isDownbeat) {
      if (!beatRingEl?.classList) return;
      beatRingEl.classList.remove('pulse', 'downbeat');
      try { void /** @type {any} */ (beatRingEl).getBoundingClientRect?.(); } catch {}
      beatRingEl.classList.add('pulse');
      if (isDownbeat) beatRingEl.classList.add('downbeat');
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
        const active = btn.getAttribute('data-jam-timbre') === melodyTimbre;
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

      const beatsBtns = overlay.querySelectorAll?.('[data-jam-beats]') || [];
      for (const btn of beatsBtns) {
        const active = Number(btn.getAttribute('data-jam-beats')) === beatsPerCell;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', String(active));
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

      if (bpmTextEl) {
        bpmTextEl.textContent = bpmRevealed ? String(bpm) : '';
        bpmTextEl.classList?.toggle('visible', bpmRevealed);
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
      const drumsOpen = toolsUnlocked && activePanel === 'drums';
      const bassOpen = toolsUnlocked && activePanel === 'bass';
      const accompOpen = toolsUnlocked && activePanel === 'accomp';
      if (drumsPanelEl) drumsPanelEl.classList.toggle('open', drumsOpen);
      if (bassPanelEl) bassPanelEl.classList.toggle('open', bassOpen);
      if (accompPanelEl) accompPanelEl.classList.toggle('open', accompOpen);
      if (drumsWrapEl) drumsWrapEl.classList.toggle('flyout-open', drumsOpen);
      if (bassWrapEl) bassWrapEl.classList.toggle('flyout-open', bassOpen);
      if (accompWrapEl) accompWrapEl.classList.toggle('flyout-open', accompOpen);
    }

    function syncPetalAndChordLabels() {
      const overlay = el.jamOverlay;
      if (!overlay) return;
      const petals = jamAudio?.getTransposedPetals?.(keyId) || [];
      for (const p of petals) {
        const txt = overlay.querySelector?.(`.jam-petal[data-petal="${p.idx}"] .jam-petal-note`);
        if (txt) txt.textContent = p.degree ?? p.label;
      }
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
      let html = '';
      for (let i = 0; i < LOOP_BARS; i++) {
        const chord = jamAudio?.getChordById?.(keyId, grid[i]);
        const arc = STRIP_ARCS[i] || STRIP_ARCS[0];
        const style = chord
          ? ` style="--chord-color:${chord.color};--chord-bg:${chord.bg};--chord-border:${chord.border};"`
          : '';
        const playing = currentBar >= 0 && i === (currentBar % LOOP_BARS);
        const editing = i === popoverCellIdx;
        html += `<g class="jam-strip-cell${chord ? ' filled' : ''}${playing ? ' playing' : ''}${editing ? ' editing' : ''}" data-cell="${i}" data-quality="${chord ? chord.quality : ''}"${style} role="button" aria-label="Bar ${i + 1}${chord ? ': ' + chord.name : ''}">
          <path class="jam-strip-shape" d="${arc.shapeD}"/>
          <path class="jam-strip-edge" d="${arc.outerEdgeD}"/>
          <text class="jam-cell-label" x="${arc.midX.toFixed(1)}" y="${arc.midY.toFixed(1)}" text-anchor="middle" dominant-baseline="middle">${chord ? chord.name : ''}</text>
        </g>`;
      }
      timelineStripEl.innerHTML = html;
      if (!wasOpen) {
        try { void timelineStripEl.getBoundingClientRect?.(); } catch {}
        timelineStripEl.classList.add('open');
      }
    }

    function snapshotTempoState() {
      return {
        tapTimes: tapTimes.slice(),
        bpm,
        bpmRevealed,
        tempoAutoStarted,
        drumPreset,
        toolsUnlocked,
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
      toolsUnlocked = snap.toolsUnlocked;
      activePanel = snap.activePanel;
    }

    function cancelCenterHold() {
      if (centerHoldTimer !== undefined) {
        clearTimeout(centerHoldTimer);
        centerHoldTimer = undefined;
      }
      centerPointerId = -1;
      centerDragging = false;
      drumSvgEl?.classList?.remove('dragging-bpm');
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
      syncPetalAndChordLabels();
      renderGridAndStrip();
    }

    function closeChordPopover() {
      if (popoverCellIdx === -1 && !chordPopoverEl?.classList?.contains('open')) return;
      popoverCellIdx = -1;
      chordPopoverEl?.classList?.remove('open');
      syncPetalAndChordLabels();
      renderGridAndStrip();
    }

    /** @param {number} idx */
    function animatePetalHit(idx) {
      const petalEl = el.jamOverlay?.querySelector?.(`.jam-petal[data-petal="${idx}"]`);
      if (!petalEl?.classList) return;
      const prevTimer = petalHitTimers.get(idx);
      if (prevTimer !== undefined) clearTimeout(prevTimer);
      petalEl.classList.remove('hit');
      try { void /** @type {any} */ (petalEl).getBoundingClientRect?.(); } catch {}
      petalEl.classList.add('hit');
      const tid = window.setTimeout(() => {
        petalHitTimers.delete(idx);
        petalEl.classList.remove('hit');
      }, 780);
      petalHitTimers.set(idx, tid);
    }

    /** @param {number} idx */
    function syncPetalSustainedClass(idx) {
      const petalEl = el.jamOverlay?.querySelector?.(`.jam-petal[data-petal="${idx}"]`);
      if (!petalEl?.classList) return;
      let held = false;
      for (const v of heldVoices.values()) {
        if (v.idx === idx) { held = true; break; }
      }
      petalEl.classList.toggle('sustained', held);
    }

    /** @param {string} voiceKey */
    function releaseVoice(voiceKey) {
      const entry = heldVoices.get(voiceKey);
      if (!entry) return;
      heldVoices.delete(voiceKey);
      try { entry.release(); } catch {}
      syncPetalSustainedClass(entry.idx);
    }

    function releaseAllVoices() {
      for (const key of Array.from(heldVoices.keys())) {
        releaseVoice(key);
      }
    }

    /** @param {number} idx */
    function playPetal(idx) {
      if (!jamAudio) return;
      const petals = jamAudio.getTransposedPetals(keyId);
      const petal = petals[idx];
      if (!petal) return;
      engine?.playMelodyNote?.(petal.midi, melodyTimbre);
      animatePetalHit(idx);
      tapCount += 1;
      if (!toolsUnlocked && tapCount >= UNLOCK_TAP_TARGET) {
        toolsUnlocked = true;
        syncTopControlsUI();
        showToast?.('Drums & Accompaniment unlocked');
      }
    }

    /**
     * Press a petal (one-shot for percussive timbres, sustained for wind/brass).
     * @param {number} idx
     * @param {string} [voiceKey]
     */
    function pressPetal(idx, voiceKey = `k:${idx}`) {
      if (!jamAudio) return;
      if (!jamAudio.isSustainTimbre?.(melodyTimbre)) {
        playPetal(idx);
        return;
      }
      const petals = jamAudio.getTransposedPetals(keyId);
      const petal = petals[idx];
      if (!petal) return;
      if (heldVoices.has(voiceKey)) releaseVoice(voiceKey);
      const handle = engine?.startSustainedNote?.(petal.midi, melodyTimbre) || { release: () => {} };
      heldVoices.set(voiceKey, { idx, release: handle.release });
      syncPetalSustainedClass(idx);
      tapCount += 1;
      if (!toolsUnlocked && tapCount >= UNLOCK_TAP_TARGET) {
        toolsUnlocked = true;
        syncTopControlsUI();
        showToast?.('Drums & Accompaniment unlocked');
      }
    }

    /**
     * Release a sustained petal voice.
     * @param {number} idx
     * @param {string} [voiceKey]
     */
    function releasePetal(idx, voiceKey = `k:${idx}`) {
      void idx;
      releaseVoice(voiceKey);
    }

    /** @param {number} nextBpm */
    function setBpm(nextBpm) {
      if (typeof nextBpm !== 'number' || !Number.isFinite(nextBpm)) return;
      const clamped = Math.max(BPM_MIN, Math.min(BPM_MAX, Math.round(nextBpm)));
      bpm = clamped;
      bpmRevealed = true;
      syncTopControlsUI();
      syncSequencerConfig();
    }

    /** @param {number} [nowMs] */
    function tapCenter(nowMs = performance.now()) {
      tapTimes.push(nowMs);
      if (tapTimes.length > 8) tapTimes = tapTimes.slice(-8);
      const nextBpm = jamAudio?.computeTapTempoBpm?.(tapTimes);
      if (typeof nextBpm === 'number') {
        bpm = nextBpm;
        bpmRevealed = true;
        if (!tempoAutoStarted) {
          tempoAutoStarted = true;
          if (drumPreset === 'off' && !groovePaused) drumPreset = 'shaker';
          toolsUnlocked = true;
        }
        syncTopControlsUI();
        renderGridAndStrip();
        syncSequencerConfig();
      }
      engine?.playTapPulse?.();
      pulseBeatRing(true);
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
        drumPreset = 'off';
        bassEnabled = false;
        accompEnabled = false;
        groovePaused = true;
        currentBar = -1;
        syncPlayingBarUI();
        syncTopControlsUI();
        syncSequencerConfig();
      } else if (groovePaused) {
        drumPreset = savedDrumPreset;
        bassEnabled = savedBassEnabled;
        accompEnabled = savedAccompEnabled;
        groovePaused = false;
        syncTopControlsUI();
        syncSequencerConfig();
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
      if (!bassEnabled) toolsUnlocked = true;
      setBassEnabled(!bassEnabled);
      if (announce) showToast?.(bassEnabled ? 'Bass: ON' : 'Bass: OFF', 1200);
    }

    /** @param {string} nextKeyId */
    function setKey(nextKeyId) {
      const valid = jamAudio?.JAM_KEYS?.some((/** @type {any} */ k) => k.id === nextKeyId);
      if (!valid) return;
      releaseAllVoices();
      keyId = nextKeyId;
      syncTopControlsUI();
      syncPetalAndChordLabels();
      renderGridAndStrip();
      syncSequencerConfig();
    }

    /** @param {string} nextTimbre */
    function setMelodyTimbre(nextTimbre) {
      const valid = jamAudio?.MELODY_TIMBRES?.some((/** @type {any} */ t) => t.id === nextTimbre);
      if (!valid) return;
      releaseAllVoices();
      melodyTimbre = nextTimbre;
      syncTopControlsUI();
    }

    /** @param {string} nextPreset */
    function setDrumPreset(nextPreset) {
      const valid = jamAudio?.DRUM_PRESETS?.some((/** @type {any} */ d) => d.id === nextPreset);
      if (!valid) return;
      drumPreset = nextPreset;
      if (nextPreset !== 'off') {
        lastActiveDrumPreset = nextPreset;
        groovePaused = false;
        toolsUnlocked = true;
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
      toolsUnlocked = true;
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
      toolsUnlocked = true;
      syncTopControlsUI();
      renderGridAndStrip();
      syncSequencerConfig();
    }

    function seedDefaultAccompIfNeeded() {
      if (accompDefaultSeeded) return false;
      accompDefaultSeeded = true;
      if (!grid.some(Boolean)) {
        const def = jamAudio?.CHORD_PRESETS?.[0]?.chords || ['III', 'i', 'VI', 'VII'];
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
      toolsUnlocked = true;
      cancelStripHold();
      closeChordPopover();
      syncTopControlsUI();
      renderGridAndStrip();
      syncSequencerConfig();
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
     * Swap (or move) chords between two loop grid cells.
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
    }

    /** @param {null | 'drums' | 'bass' | 'accomp'} panel */
    function openPanel(panel) {
      if (!toolsUnlocked && panel !== null) return;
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
      const idx = list.findIndex((/** @type {any} */ t) => t.id === melodyTimbre);
      const next = list[(idx + 1) % list.length];
      setMelodyTimbre(next.id);
      showToast?.(next.label, 1200);
    }

    function cycleDrumPreset() {
      const list = (jamAudio?.DRUM_PRESETS || []).filter((/** @type {any} */ d) => d.id !== 'off');
      if (!list.length) return;
      const idx = list.findIndex((/** @type {any} */ d) => d.id === drumPreset);
      const next = idx === -1 ? list[0] : list[(idx + 1) % list.length];
      toolsUnlocked = true;
      setDrumPreset(next.id);
      showToast?.(`Drums: ${next.label}`, 1200);
    }

    function cycleDrumPresetWithOff() {
      const list = jamAudio?.DRUM_PRESETS || [];
      if (!list.length) return;
      const idx = list.findIndex((/** @type {any} */ d) => d.id === drumPreset);
      const next = list[(idx + 1) % list.length];
      toolsUnlocked = true;
      setDrumPreset(next.id);
    }

    function disableDrums() {
      setDrumPreset('off');
      showToast?.('Drums: Off', 1200);
    }

    function toggleDrums() {
      toolsUnlocked = true;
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
      toolsUnlocked = true;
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
      toolsUnlocked = true;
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
      toolsUnlocked = true;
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
      flyoutKind = null;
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
          : '#jamAccompBtn';
      return Boolean(closestEl(target, triggerSel));
    }

    /** @param {any} target */
    function isBgTarget(target) {
      return !closestEl(target, '#jamDrumSvg, .jam-side-col, .jam-panel, .jam-flyout, .jam-chord-popover, .jam-hotkeys-modal, #jamExitBtn, #jamHotkeysBtn, button');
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
            { title: 'Glucophone & Tempo', keys: [
              ['Tap / slide', 'Play & glissando'],
              ['Tap center', 'Tap tempo'],
              ['Drag center', 'Fine-tune BPM ↕'],
              ['Hold center', 'Play / Stop'],
              ['Top arc', 'Key A / C / E'],
              ['Right side', 'Instrument']
            ]},
            { title: 'Rhythm & Controls', keys: [
              ['Left icons', 'Drums · Bass · Acc'],
              ['Hold left', 'Groove / presets'],
              ['Hold chord', 'Replace chord'],
              ['2× tap bg', 'Clean Mode'],
              ['Bottom-left', 'Exit Jam'],
              ['Bottom-right', 'Jam Gestures']
            ]}
          ]
        : [
            { title: 'Play & Tempo', keys: [
              ['1–5', 'Left petals'],
              ['6–0', 'Right petals'],
              ['Space', 'Tap · hold: play'],
              ['P / Enter', 'Play / Pause'],
              ['I', 'Instrument'],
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
              ['. / /', 'Jam hotkeys'],
              ['Esc', 'Close / Exit'],
              ['Shift+J', 'Exit Jam'],
              ['Drag center', 'BPM ↕'],
              ['Hold center', 'Play / Stop'],
              ['Hover left', 'Groove / presets'],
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

    /**
     * @param {number} x
     * @param {number} y
     * @param {any} fallbackTarget
     * @returns {number}
     */
    function findPetalAtPoint(x, y, fallbackTarget) {
      if (typeof document.elementFromPoint === 'function') {
        const hit = document.elementFromPoint(x, y);
        const petal = closestEl(hit, '.jam-petal');
        if (petal) {
          const idx = Number(petal.getAttribute('data-petal'));
          if (Number.isInteger(idx) && idx >= 0) return idx;
        }
        return -1;
      }
      const petal = closestEl(fallbackTarget, '.jam-petal');
      if (petal) {
        const idx = Number(petal.getAttribute('data-petal'));
        if (Number.isInteger(idx) && idx >= 0) return idx;
      }
      return -1;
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
        if (timbreBtn) { setMelodyTimbre(timbreBtn.getAttribute('data-jam-timbre') || 'glucophone'); return; }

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

        const patBtn = closestEl(e.target, '[data-jam-pattern]');
        if (patBtn) { setRhythmPattern(patBtn.getAttribute('data-jam-pattern') || 'straight'); if (activePanel !== null) resetFlyoutIdleTimer(); return; }

        const bassPatBtn = closestEl(e.target, '[data-jam-bass-pattern]');
        if (bassPatBtn) { setBassPattern(bassPatBtn.getAttribute('data-jam-bass-pattern') || 'groove'); if (activePanel !== null) resetFlyoutIdleTimer(); return; }

        const accompPatBtn = closestEl(e.target, '[data-jam-accomp-pattern]');
        if (accompPatBtn) { setAccompPattern(accompPatBtn.getAttribute('data-jam-accomp-pattern') || 'pad'); if (activePanel !== null) resetFlyoutIdleTimer(); return; }

        const beatsBtn = closestEl(e.target, '[data-jam-beats]');
        if (beatsBtn) { setBeatsPerCell(Number(beatsBtn.getAttribute('data-jam-beats')) === 4 ? 4 : 2); if (activePanel !== null) resetFlyoutIdleTimer(); return; }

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
        if (stripCell && toolsUnlocked) {
          if (ignoreNextStripOpen) {
            ignoreNextStripOpen = false;
            return;
          }
          if (suppressNextStripClick) {
            suppressNextStripClick = false;
            return;
          }
          if (popoverCellIdx !== -1) {
            closeChordPopover();
            return;
          }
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

      // Glucophone petals (with glissando slide) and center tap-tempo / hold-to-stop
      drumSvgEl?.addEventListener('pointerdown', (/** @type {Event} */ rawE) => {
        const e = /** @type {PointerEvent} */ (rawE);
        if (e.pointerType === 'mouse' && e.button !== 0) return;

        if (activePanel !== null && !closestEl(e.target, '#jamTimelineStrip')) {
          openPanel(null);
        }

        const petal = closestEl(e.target, '.jam-petal');
        if (petal) {
          e.preventDefault();
          const idx = Number(petal.getAttribute('data-petal'));
          if (Number.isInteger(idx) && idx >= 0) {
            pointerPetalMap.set(e.pointerId, idx);
            pressPetal(idx, `p:${e.pointerId}`);
          }
          return;
        }

        if (closestEl(e.target, '#jamCenter')) {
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
              // Restore pre-tap state so the hold gesture doesn't alter tempo or auto-start
              restoreTempoState(centerTempoSnap);
              centerTempoSnap = null;
              toggleGroove();
            }, CENTER_HOLD_MS);
          }
        }
      });

      // Desktop mouse hover flyouts & touch long-tap toggle for Drums (groove), Bass (pattern), and Accomp (pattern/beats/presets)
      /** @type {Array<[HTMLElement | null, HTMLElement | null, 'drums' | 'bass' | 'accomp']>} */
      const flyoutPairs = [
        [drumsWrapEl, drumsBtnEl, 'drums'],
        [bassWrapEl, bassBtnEl, 'bass'],
        [accompWrapEl, accompBtnEl, 'accomp']
      ];
      for (const [wrap, btn, kind] of flyoutPairs) {
        wrap?.addEventListener('pointerenter', (/** @type {PointerEvent} */ e) => {
          if (e.pointerType !== 'mouse' || !toolsUnlocked) return;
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
          if ((e.pointerType === 'mouse' && e.button !== 0) || !toolsUnlocked) return;
          cancelFlyoutTimers();
          flyoutPointerId = e.pointerId;
          flyoutKind = kind;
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

      // Long-press on a loop strip cell opens the 6-chord replacement popover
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
        if (pointerPetalMap.has(e.pointerId)) {
          const prevIdx = pointerPetalMap.get(e.pointerId);
          const nextIdx = findPetalAtPoint(e.clientX, e.clientY, e.target);
          if (nextIdx !== prevIdx) {
            pointerPetalMap.set(e.pointerId, nextIdx);
            if (nextIdx >= 0) pressPetal(nextIdx, `p:${e.pointerId}`);
            else releaseVoice(`p:${e.pointerId}`);
          }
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
              drumSvgEl?.classList?.add('dragging-bpm');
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
        if (fired) {
          window.setTimeout(() => { suppressNextActionClick = false; }, 0);
        }
      };

      const onWindowPointerUp = (/** @type {PointerEvent} */ e) => {
        pointerPetalMap.delete(e.pointerId);
        releaseVoice(`p:${e.pointerId}`);
        if (centerPointerId !== -1 && e.pointerId === centerPointerId) {
          if (centerDragging) tapTimes = [];
          cancelCenterHold();
        }
        if (stripHoldPointerId !== -1 && e.pointerId === stripHoldPointerId) {
          cancelStripHold();
        }
        endFlyoutHold(e);
      };
      const onWindowPointerCancel = (/** @type {PointerEvent} */ e) => {
        pointerPetalMap.delete(e.pointerId);
        releaseVoice(`p:${e.pointerId}`);
        if (centerPointerId !== -1 && e.pointerId === centerPointerId) {
          cancelCenterHold();
        }
        if (stripHoldPointerId !== -1 && e.pointerId === stripHoldPointerId) {
          cancelStripHold();
        }
        if (flyoutPointerId !== -1 && e.pointerId === flyoutPointerId) {
          endFlyoutHold(null);
        }
      };
      window.addEventListener('pointerup', onWindowPointerUp);
      window.addEventListener('pointercancel', onWindowPointerCancel);
      window.addEventListener('blur', () => {
        pointerPetalMap.clear();
        lastBgTapMs = 0;
        clearFlyoutIdleTimer();
        flyoutMouseHovered = null;
        ignoreNextBgClick = false;
        ignoreNextStripOpen = false;
        cancelFlyoutTimers();
        suppressNextActionClick = false;
        releaseAllVoices();
        cancelSpaceHold();
      });
    }

    function init() {
      const overlay = el.jamOverlay;
      if (!overlay || domReady) return;
      domReady = true;
      overlay.innerHTML = buildMarkup();

      drumSvgEl = overlay.querySelector?.('#jamDrumSvg') || null;
      beatRingEl = overlay.querySelector?.('#jamBeatRing') || null;
      bpmTextEl = overlay.querySelector?.('#jamBpmText') || null;
      unlockBarEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamUnlockBar') || null);
      drumsBtnEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamDrumsBtn') || null);
      grooveToggleBtnEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamGrooveToggleBtn') || null);
      bassBtnEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamBassBtn') || null);
      accompBtnEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamAccompBtn') || null);
      timelineStripEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamTimelineStrip') || null);
      drumsWrapEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamDrumsWrap') || null);
      bassWrapEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamBassWrap') || null);
      accompWrapEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamAccompWrap') || null);
      drumsPanelEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamDrumsPanel') || null);
      bassPanelEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamBassPanel') || null);
      accompPanelEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamAccompPanel') || null);
      chordPopoverEl = /** @type {HTMLElement | null} */ (overlay.querySelector?.('#jamChordPopover') || null);

      bindDomEvents();
      syncTopControlsUI();
      syncPetalAndChordLabels();
      renderGridAndStrip();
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
      syncPetalAndChordLabels();
      renderGridAndStrip();
      renderJamHotkeys();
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
      flyoutMouseHovered = null;
      ignoreNextBgClick = false;
      ignoreNextStripOpen = false;
      cancelFlyoutTimers();
      suppressNextActionClick = false;
      cancelStripHold();
      pointerPetalMap.clear();
      lastBgTapMs = 0;
      closeChordPopover();
      releaseAllVoices();
      engine?.stopAll?.();
      currentBar = -1;
      syncPlayingBarUI();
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
        melodyTimbre,
        tapCount,
        toolsUnlocked,
        activePanel,
        drumPreset,
        rhythmPattern,
        accompEnabled,
        accompTimbre,
        accompPattern,
        bassEnabled,
        bassPattern,
        beatsPerCell,
        loopBars: LOOP_BARS,
        grid: [...grid],
        popoverCellIdx,
        bpm,
        bpmRevealed,
        groovePaused,
        hasActiveGroove: hasActiveGroove(),
        notesHidden,
        currentBar,
        activeSustainedCount: heldVoices.size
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
      playPetal,
      pressPetal,
      releasePetal,
      tapCenter,
      pressSpaceTempo,
      releaseSpaceTempo,
      setBpm,
      toggleGroove,
      setKey,
      setMelodyTimbre,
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
