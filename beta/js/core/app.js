// @ts-check
(() => {
  'use strict';

  const ns = /** @type {any} */ (window).TapeBeta;
  const {
    clamp, storage, clampPlaybackPos, formatTime, formatCompactDuration, stripExtension,
    hashTrackName, encodeBase64Url, decodeBase64Url, registerOfflineServiceWorker, buildThemePalette, parseGrayLevel, isMobileDevice
  } = ns.utils;
  const { sanitizeHref, parseTimestampSec, renderMarkdown, findActiveTimestampEl, applyAboutCleanTimestamps } = ns.markdown;
  const { CASSETTE } = ns.cassette;
  const {
    parseBase36BigInt, serializeInitSnapshot, encodeInitSnapshotB64,
    normalizeSnapshotObj, extractRawBase64, parseRawStateBase64
  } = ns.session;
  const { createToast, createTooltips, createQrPopup } = ns.ui;
  const { createObsidianController } = ns.obsidian;
  const { createSoundController } = ns.sound;
  const { createTimersController } = ns.timers;
  const { createClockController } = ns.clock;
  const createTtsController = ns.tts?.createTtsController;
  const createJamController = ns.jam?.createJamController;
  const createTapperController = ns.tapper?.createTapperController;
  const { createPlaylistController } = ns.playlist;
  const { MODE_NORMAL, MODE_RANDOM_PLUS, MODE_RADIO, createModesController } = ns.modes;
  const { createPlayerController } = ns.player;
  const { createGesturesController } = ns.gestures;
  const { createLibraryController } = ns.library;
  const { bindEvents } = ns.events;

  /**
   * @typedef {{ id: string, name: string, file: File, duration: number }} Track
   * @typedef {{ t: number, a: boolean }} TrackProgress
   * @typedef {{ b64: string, ts: number, active_track: string | null, tracks: Record<string, number>, m?: string }} SessionSnapshot
   * @typedef {{ ts: number, active_track: string | null, tracks: Record<string, number>, m?: string }} InitSnapshot
   * @typedef {{ file: File, relPath?: string }} CollectedFile
   */

  /**
   * @template {HTMLElement} [T=HTMLElement]
   * @param {string} id
   * @returns {T}
   */
  const $ = (id) => /** @type {T} */ (document.getElementById(id));

  const PREFIX = 'tape_';
  const KEYS = {
    last: PREFIX + 'last',
    prefs: PREFIX + 'prefs',
    init: PREFIX + 'init',
    clockOffset: PREFIX + 'clock_offset',
    sleepTs: PREFIX + 'sleep_ts',
    bgColor: PREFIX + 'bg_color',
    obsidian: PREFIX + 'obsidian',
    timerNotes: PREFIX + 'timer_notes',
    watch: PREFIX + 'watch',
    tapper: PREFIX + 'tapper'
  };
  const ALLOWED_EXTS = new Set(['opus', 'ogg', 'mp3', 'm4a', 'wav', 'flac', 'aac', 'mp4', 'm4v', 'mov', 'webm']);
  ns.ALLOWED_EXTS = ALLOWED_EXTS;

  const ICONS = {
    play: '<svg viewBox="0 0 20 20" fill="currentColor"><path d="M4.5 3.2c0-.8.88-1.3 1.56-.9l10.6 6.25c.67.4.67 1.38 0 1.78L6.06 16.58c-.68.4-1.56-.1-1.56-.9V3.2z"/></svg>',
    pause: '<svg viewBox="0 0 20 20" fill="currentColor"><rect x="4" y="3" width="4.2" height="14" rx="1.2"/><rect x="11.8" y="3" width="4.2" height="14" rx="1.2"/></svg>',
    prev: '<svg viewBox="0 0 24 24"><polygon points="19 20 9 12 19 4 19 20"/><line x1="5" y1="19" x2="5" y2="5"/></svg>',
    next: '<svg viewBox="0 0 24 24"><polygon points="5 4 15 12 5 20 5 4"/><line x1="19" y1="5" x2="19" y2="19"/></svg>',
    rew: '<svg viewBox="0 0 24 24"><polygon points="11 19 2 12 11 5 11 19"/><polygon points="22 19 13 12 22 5 22 19"/></svg>',
    ffwd: '<svg viewBox="0 0 24 24"><polygon points="13 19 22 12 13 5 13 19"/><polygon points="2 19 11 12 2 5 2 19"/></svg>',
    up: '<svg viewBox="0 0 24 24"><polyline points="18 15 12 9 6 15"/></svg>',
    down: '<svg viewBox="0 0 24 24"><polyline points="6 9 12 15 18 9"/></svg>',
    upDown: '<svg viewBox="0 0 24 24"><polyline points="7 9 12 4 17 9"/><polyline points="7 15 12 20 17 15"/></svg>',
    radio: '<svg viewBox="0 0 24 24"><path d="M12 12m-2 0a2 2 0 1 0 4 0a2 2 0 1 0 -4 0"/><path d="M16.24 7.76a6 6 0 0 1 0 8.49"/><path d="M7.76 16.24a6 6 0 0 1 0-8.49"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/><path d="M4.93 19.07a10 10 0 0 1 0-14.14"/></svg>',
    dice: '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="3" ry="3"/><circle cx="8.5" cy="8.5" r="1.2" fill="currentColor" stroke="none"/><circle cx="15.5" cy="8.5" r="1.2" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="8.5" cy="15.5" r="1.2" fill="currentColor" stroke="none"/><circle cx="15.5" cy="15.5" r="1.2" fill="currentColor" stroke="none"/></svg>',
    eye: '<svg viewBox="0 0 24 24"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>',
    eyeOff: '<svg viewBox="0 0 24 24"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>'
  };

  const el = {
    launcher: $('launcherOverlay'), openBtn: $('fullscreenOpenBtn'), sub: $('launcherSub'), launcherModeBar: $('launcherModeBar'), launcherJamBtn: $('launcherJamBtn'), launcherMeditationBtn: $('launcherMeditationBtn'), launcherMeditationExitBtn: $('launcherMeditationExitBtn'), launcherTapperBtn: $('launcherTapperBtn'),
    analogClock: $('analogClock'), purrCat: $('purrCat'), tapperWidget: $('tapperWidget'), ambientWidgets: $('ambientWidgets'), clockFace: $('clockFace'), clockHandH: $('clockHandH'), clockHandM: $('clockHandM'), clockSegH: $('clockSegH'), clockSegM: $('clockSegM'), clockHandHOffset: $('clockHandHOffset'), clockHandMOffset: $('clockHandMOffset'), clockBreathRing: $('clockBreathRing'), clockBreathGuide: $('clockBreathGuide'), clockTimerDot: $('clockTimerDot'), clockCrown: $('clockCrown'), clockPusher: $('clockPusher'), clockCalArc: $('clockCalArc'), clockCalDay: $('clockCalDay'), clockCalWeekday: $('clockCalWeekday'), clockCalDelta: $('clockCalDelta'),
    app: $('appRoot'), playerSheet: $('playerSheet'), playerCard: $('playerCard'), tapeArcSvg: /** @type {SVGSVGElement} */ (/** @type {unknown} */ ($('tapeArcSvg'))),
    aboutBtn: $('aboutToggleBtn'), aboutSheet: $('aboutSheet'), aboutBody: $('aboutBody'),
    infoTtsBtn: $('infoTtsBtn'), launcherTtsBtn: $('launcherTtsBtn'), ttsDialog: /** @type {HTMLDialogElement} */ ($('ttsDialog')), ttsForm: $('ttsForm'), ttsTextInput: /** @type {HTMLTextAreaElement} */ ($('ttsTextInput')), ttsDialogError: $('ttsDialogError'),
    plSheet: $('playlistSheet'), plExpandBtn: $('playlistExpandBtn'), hideInactiveBtn: $('hideInactiveBtn'), resetSessionBtn: $('resetSessionBtn'), sheetBtn: $('sheetToggleBtn'), sheetSleepFill: $('sheetSleepFill'), chevron: $('sheetToggleChevron'),
    modeBtn: $('modeBtn'),
    volRail: $('volumeRail'), volStrip: $('volumeStrip'), volFill: $('volumeFill'), balancePop: $('balancePop'), balanceThumb: $('balanceThumb'), radioOffsetPop: $('radioOffsetPop'), radioOffsetThumb: $('radioOffsetThumb'), bgColorPop: $('bgColorPop'), bgColorLast: $('bgColorLast'), bgColorCustomImg: $('bgColorCustomImg'), bgColorImg: $('bgColorImg'), bgColorThumb: $('bgColorThumb'),
    shuffleBtn: $('shuffleBtn'),
    audio: /** @type {HTMLAudioElement} */ ($('audio')), seekWrap: $('seekWrap'), seekFill: $('seekFill'), seekHoverMark: $('seekHoverMark'), seekHoverTime: $('seekHoverTime'), seekBar: /** @type {HTMLInputElement} */ ($('seekBar')),
    cassetteWindow: $('cassetteWindow'), eqPad: $('eqPad'), eqPadSvg: $('eqPadSvg'), reelL: $('reelL'), reelR: $('reelR'), reelPackL: $('reelPackL'), reelPackR: $('reelPackR'),
    reelHubL: $('reelHubL'), reelHubR: $('reelHubR'),
    tapeStrandL: $('tapeStrandL'), tapeStrandR: $('tapeStrandR'),
    tapePlayed: $('tapePlayed'), tapePlayhead: $('tapePlayhead'), tapeMotionLine: $('tapeMotionLine'),
    playWrap: $('playWrap'), playBtn: $('playBtn'), playGlyph: $('playGlyph'),
    speedTag: $('playSpeedTag'), speedMenu: $('speedMenu'), prevBtn: $('prevBtn'), nextBtn: $('nextBtn'),
    title: $('nowTitle'), curTime: $('curTime'), durTime: $('durTime'),
    plEl: $('playlistEl'), countBtn: $('playlistCountBtn'),
    pickBtn: $('pickFolderBtn'), folderLbl: $('folderLabel'), folderIn: /** @type {HTMLInputElement} */ ($('folderInput')),
    pastePrompt: $('pastePrompt'), pastePromptMeta: $('pastePromptMeta'),
    pasteRadioChk: /** @type {HTMLInputElement} */ ($('pasteRadioChk')), pasteTrackWrap: $('pasteTrackWrap'), pasteTrackChk: /** @type {HTMLInputElement} */ ($('pasteTrackChk')), pasteApplyBtn: $('pasteApplyBtn'), pasteCancelBtn: $('pasteCancelBtn'),
    qrPopup: $('qrPopup'), qrPopupTitle: $('qrPopupTitle'), qrCloseBtn: $('qrCloseBtn'), qrCanvas: /** @type {HTMLCanvasElement} */ ($('qrCanvas')), qrLinkPreview: $('qrLinkPreview'), qrCopyBtn: $('qrCopyBtn'), qrActiveOnlyWrap: $('qrActiveOnlyWrap'), qrActiveOnlyChk: /** @type {HTMLInputElement} */ ($('qrActiveOnlyChk')), qrActiveOnlyLabel: $('qrActiveOnlyLabel'), qrActionsRow: $('qrActionsRow'), qrShareZipBtn: $('qrShareZipBtn'), qrShareSessionBtn: $('qrShareSessionBtn'), qrSharePrefsBtn: $('qrSharePrefsBtn'),
    prefsPrompt: $('prefsPrompt'), prefsCheckGrid: $('prefsCheckGrid'), prefsCloseBtn: $('prefsCloseBtn'), prefsCancelBtn: $('prefsCancelBtn'), prefsApplyBtn: $('prefsApplyBtn'),
    obsPopup: $('obsPopup'), obsCloseBtn: $('obsCloseBtn'), obsForm: $('obsForm'),
    obsNoteInput: /** @type {HTMLInputElement} */ ($('obsNoteInput')), obsHeadingInput: /** @type {HTMLInputElement} */ ($('obsHeadingInput')), obsCancelBtn: $('obsCancelBtn'),
    toast: $('toastEl'), toastRecallDot: $('toastRecallDot'), tooltip: $('uiTooltip'), swUpdateBtn: $('swUpdateBtn'),
    hotkeysSheet: $('hotkeysSheet'), hotkeysTitle: $('hotkeysTitle'), hotkeysExpandBtn: $('hotkeysExpandBtn'), hotkeysCloseBtn: $('hotkeysCloseBtn'), hotkeysBody: $('hotkeysBody'), hotkeysGrid: $('hotkeysGrid'),
    infoSheet: $('infoSheet'), infoCloseBtn: $('infoCloseBtn'), infoJamBtn: $('infoJamBtn'), infoMeditationBtn: $('infoMeditationBtn'), infoTapperBtn: $('infoTapperBtn'), infoShareBtn: $('infoShareBtn'), infoGuideBtn: $('infoGuideBtn'), infoGuideKeysIco: $('infoGuideKeysIco'), infoGuideTouchIco: $('infoGuideTouchIco'),
    jamOverlay: $('jamOverlay'),
    tapperOverlay: $('tapperOverlay')
  };

  /** @type {any} */
  const appState = {
    tracks: /** @type {Track[]} */ ([]),
    trackIndexById: /** @type {Record<string, number>} */ ({}),
    curIdx: -1,
    aboutMdText: /** @type {string | null} */ (null),
    progressCache: /** @type {Record<string, TrackProgress>} */ ({}),
    activeTrackId: /** @type {string | null} */ (null),
    activeTrackOffset: 0,
    curSpeed: 1,
    curVolume: 1,
    preMuteVol: 1,
    isMuted: false,
    mode: MODE_NORMAL,
    shuffleOn: false,
    radioOn: false,
    loopOn: false,
    radioPausedAtMs: 0,
    chimeOn: false,
    bgNoiseOn: false,
    bgNoiseVol: 0.35,
    ambient: {
      purr: { on: false, vol: 0.35 },
      fire: { on: false, vol: 0.35 }
    },
    spatialMode: 0,
    audioBalance: 0,
    eqX: 0,
    eqY: 0,
    minimalView: false,
    uiHidden: false,
    appClean: false,
    minimalPinned: false,
    initClockPref: false,
    initCalPref: false,
    initOneHandPref: false,
    obsidian: /** @type {{ note: string, heading: string, empty?: boolean } | null} */ (null),
    savedTimerNotes: /** @type {string[]} */ ([]),
    fadingToPause: false,
    initSnapshot: /** @type {InitSnapshot | null} */ (null),
    serverClockOffsetMs: 0,
    radioOffsetMs: 0,
    seeking: false,
    curDisplayedPos: 0,
    lastCurLabel: '',
    curTimeHovering: false,
    curTimePinned: false,
    durHovering: false,
    durPinned: false,
    pickingFolder: false,
    applyingFolder: false,
    plExpanded: false,
    hideInactive: false,
    sleepEndMs: 0,
    sleepTotalMs: 0,
    sleepPreset: '0',
    sleepEndOfTrack: false,
    sleepWaitReturn: false,
    bgColorHue: /** @type {number | string | null} */ (null),
    bgLastColorHue: /** @type {number | null} */ (null),
    _bgMode: /** @type {'color' | 'black' | 'custom' | 'folder' | 'lamp'} */ ('color'),
    get bgMode() { return this._bgMode; },
    set bgMode(v) { this._bgMode = (v === 'black' || v === 'custom' || v === 'folder' || v === 'lamp') ? v : 'color'; },
    bgCustomImageUrl: /** @type {string | null} */ (null),
    bgFolderImageUrl: /** @type {string | null} */ (null)
  };

  // =========================================================================
  // Startup
  // =========================================================================

  const { showToast, replayLastToast, hideRecallDot, onToastHostVisible, showTimerNoteToast, showTtsToast, hideTtsToast } = createToast(el.toast, {
    recallDotEl: el.toastRecallDot,
    canShowRecallDot: () => !ctx?.clock?.getState?.().breathOn && !ctx?.jam?.isZenMode?.()
  });
  const { setTip, hideTooltip, bindTooltips } = createTooltips(el.tooltip, () => appState.appClean);
  const { renderQrPopup, closeQrPopup, getCurrentQrLink } = createQrPopup(el);

  const THEME_VARS = [
    '--bg', '--bg-rgb', '--bg-deep', '--surface', '--surface-rgb', '--surface-2',
    '--surface-2-hover', '--surface-3', '--border-sub', '--border', '--border-hi',
    '--text-hi', '--text', '--text-rgb', '--text-2', '--text-dim', '--muted-hi',
    '--muted', '--muted-dim', '--accent', '--accent-rgb', '--accent-hi',
    '--accent-hi-rgb', '--accent-mid', '--accent-soft', '--accent-hover'
  ];
  let appliedThemeKey = '';
  /** @type {Record<string, string> | null} */
  let appliedThemePalette = null;
  /** @type {number | undefined} */
  let folderBgDetachTimer;
  /** @type {any} */
  let lampWakeLock = null;
  let lampWakeLockSuspended = false;
  let lampLevel = 1;
  let lampSleptThroughHide = false;

  function requestLampWakeLock() {
    try {
      const wl = navigator?.wakeLock;
      if (typeof wl?.request !== 'function' || lampWakeLock) return;
      const p = wl.request('screen');
      if (p && typeof p.then === 'function') {
        p.then((/** @type {any} */ sentinel) => {
          const meditating = Boolean(ctx.clock?.getState?.().breathOn);
          if (appState.bgMode !== 'lamp' || lampWakeLockSuspended || meditating || document.hidden || el.jamOverlay?.classList?.contains('open')) {
            try { sentinel?.release?.(); } catch {}
            return;
          }
          lampWakeLock = sentinel;
          sentinel?.addEventListener?.('release', () => {
            if (lampWakeLock === sentinel) lampWakeLock = null;
          });
        }).catch(() => {});
      }
    } catch {}
  }

  function releaseLampWakeLock() {
    const sentinel = lampWakeLock;
    lampWakeLock = null;
    try {
      if (sentinel && typeof sentinel.release === 'function') {
        const p = sentinel.release();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      }
    } catch {}
  }

  function suspendLampWakeLock() {
    lampWakeLockSuspended = true;
    releaseLampWakeLock();
  }

  /**
   * @param {number} level
   * @param {{ suspendWakeLock?: boolean }} [opts]
   */
  function setLampLevel(level, { suspendWakeLock = false } = {}) {
    const rounded = Math.round(clamp(Number.isFinite(level) ? level : 1, 0, 1) * 1000) / 1000;
    const prevLevel = lampLevel;
    const prevSuspended = lampWakeLockSuspended;
    lampLevel = rounded;
    if (suspendWakeLock) {
      lampWakeLockSuspended = true;
    } else if (rounded > 0) {
      lampWakeLockSuspended = false;
      lampSleptThroughHide = false;
    }
    const lampLayer = document.getElementById?.('lampBg') || null;
    lampLayer?.style?.setProperty?.('--lamp-level', String(rounded));
    if (appState.bgMode === 'lamp' && (rounded !== prevLevel || lampWakeLockSuspended !== prevSuspended)) {
      syncBgColor();
    }
  }

  function syncThemePalette() {
    const isBlack = appState.bgMode === 'black';
    const key = `${appState.bgColorHue}:${isBlack ? 1 : 0}`;
    if (key === appliedThemeKey) return appliedThemePalette;
    appliedThemeKey = key;
    const palette = buildThemePalette(appState.bgColorHue);
    appliedThemePalette = palette;
    const rootStyle = document.documentElement?.style;
    if (rootStyle) {
      if (palette) {
        for (const prop of THEME_VARS) rootStyle.setProperty(prop, palette[prop]);
      } else {
        for (const prop of THEME_VARS) rootStyle.removeProperty?.(prop);
      }
      if (isBlack) {
        rootStyle.setProperty('--bg', '#000000');
        rootStyle.setProperty('--bg-rgb', '0, 0, 0');
      }
    }
    return palette;
  }

  function syncBgColor() {
    const hasCustom = parseGrayLevel(appState.bgColorHue) !== null || (typeof appState.bgColorHue === 'number' && Number.isFinite(appState.bgColorHue));
    const isBlack = appState.bgMode === 'black';
    const isLamp = appState.bgMode === 'lamp';
    const activeImgUrl = appState.bgMode === 'custom' ? appState.bgCustomImageUrl : (appState.bgMode === 'folder' ? appState.bgFolderImageUrl : null);
    if (document.hidden && lampWakeLockSuspended) {
      lampSleptThroughHide = true;
    } else if (!document.hidden && lampSleptThroughHide) {
      lampSleptThroughHide = false;
      lampWakeLockSuspended = false;
      lampLevel = 1;
    }
    const meditating = Boolean(ctx.clock?.getState?.().breathOn);
    const showImg = Boolean(activeImgUrl && !meditating);
    const showLamp = Boolean(isLamp && !meditating && lampLevel > 0);
    const hasActiveBg = hasCustom || isBlack || isLamp || Boolean(activeImgUrl);
    document.body.classList.toggle('has-custom-bg', hasCustom || isBlack);
    document.body.classList.toggle('meditation-bg', hasActiveBg && meditating);
    let layer = document.getElementById?.('folderBg') || null;
    if (showImg) {
      clearTimeout(folderBgDetachTimer);
      folderBgDetachTimer = undefined;
      if (!layer && document.createElement) {
        layer = document.createElement('div');
        layer.id = 'folderBg';
        layer.className = 'folder-bg';
        layer.setAttribute('aria-hidden', 'true');
        document.body.prepend?.(layer);
        layer.style.backgroundImage = !document.hidden ? `url("${activeImgUrl}")` : '';
        void layer.offsetWidth;
      } else if (layer) {
        layer.style.backgroundImage = !document.hidden ? `url("${activeImgUrl}")` : '';
      }
    }
    document.body.classList.toggle('has-folder-bg', showImg);
    if (!showImg && layer) {
      clearTimeout(folderBgDetachTimer);
      folderBgDetachTimer = undefined;
      if (document.hidden) {
        layer.style.backgroundImage = '';
      } else {
        const targetLayer = layer;
        folderBgDetachTimer = window.setTimeout(() => {
          folderBgDetachTimer = undefined;
          if (!document.body.classList.contains('has-folder-bg')) targetLayer.style.backgroundImage = '';
        }, 600);
      }
    }
    let lampLayer = document.getElementById?.('lampBg') || null;
    if (showLamp && !lampLayer && document.createElement) {
      lampLayer = document.createElement('div');
      lampLayer.id = 'lampBg';
      lampLayer.className = 'lamp-bg';
      lampLayer.setAttribute('aria-hidden', 'true');
      document.body.prepend?.(lampLayer);
      void lampLayer.offsetWidth;
    }
    lampLayer?.style?.setProperty?.('--lamp-level', String(lampLevel));
    document.body.classList.toggle('has-lamp-bg', showLamp);
    if (showLamp && !lampWakeLockSuspended && !document.hidden && !el.jamOverlay?.classList?.contains('open')) {
      requestLampWakeLock();
    } else {
      releaseLampWakeLock();
    }
    const palette = syncThemePalette();
    const lampColor = showLamp
      ? (lampLevel >= 0.999 ? '#140803' : `rgb(${Math.round(20 * lampLevel)}, ${Math.round(8 * lampLevel)}, ${Math.round(3 * lampLevel)})`)
      : '#000000';
    const color = isBlack
      ? '#000000'
      : (hasActiveBg && meditating ? '#000000' : (isLamp ? lampColor : (hasCustom && palette ? palette['--bg'] : '')));
    document.body.style.backgroundColor = color;
    try {
      document.querySelector?.('meta[name="theme-color"]')?.setAttribute('content', color || '#090808');
    } catch {}
  }

  function syncBgImageUI() {
    const hasCustomImg = Boolean(appState.bgCustomImageUrl);
    el.bgColorPop?.classList.toggle('has-custom-bg-image', hasCustomImg);
    if (el.bgColorCustomImg) {
      el.bgColorCustomImg.style.backgroundImage = hasCustomImg ? `url("${appState.bgCustomImageUrl}")` : '';
    }
    const hasFolderImg = Boolean(appState.bgFolderImageUrl);
    el.bgColorPop?.classList.toggle('has-bg-image', hasFolderImg);
    if (el.bgColorImg) {
      el.bgColorImg.style.backgroundImage = hasFolderImg ? `url("${appState.bgFolderImageUrl}")` : '';
    }
  }

  function syncBgLastColorUI() {
    const hasLast = typeof appState.bgLastColorHue === 'number' && Number.isFinite(appState.bgLastColorHue);
    el.bgColorPop?.classList.toggle('has-last-color', hasLast);
    if (el.bgColorLast) {
      el.bgColorLast.style.backgroundColor = hasLast ? `hsl(${appState.bgLastColorHue}, 43%, 16%)` : '';
    }
  }

  /**
   * @param {number | string | null | undefined} hue
   * @param {boolean} [persist]
   */
  function setBgColor(hue, persist = true) {
    const grayLevel = parseGrayLevel(hue);
    if (grayLevel !== null) {
      appState.bgColorHue = grayLevel === 0 ? 'gray' : `gray:${grayLevel}`;
    } else if (hue === null || hue === undefined || hue === '' || !Number.isFinite(Number(hue))) {
      appState.bgColorHue = null;
    } else {
      appState.bgColorHue = ((Math.round(Number(hue)) % 360) + 360) % 360;
    }
    syncBgColor();
    if (persist) {
      try {
        if (appState.bgColorHue === null) window.sessionStorage?.removeItem(KEYS.bgColor);
        else window.sessionStorage?.setItem(KEYS.bgColor, String(appState.bgColorHue));
      } catch {}
      if (typeof appState.bgColorHue === 'number' && Number.isFinite(appState.bgColorHue)) {
        appState.bgLastColorHue = appState.bgColorHue;
        ctx.library?.savePrefs?.();
        syncBgLastColorUI();
      }
    }
  }

  /**
   * @param {'color' | 'black' | 'custom' | 'folder' | 'lamp'} mode
   * @param {boolean} [persist]
   */
  function setBgMode(mode, persist = true) {
    const prevMode = appState.bgMode;
    const nextMode = (mode === 'black' || mode === 'custom' || mode === 'folder' || mode === 'lamp') ? mode : 'color';
    appState.bgMode = nextMode;
    if (nextMode !== prevMode || (nextMode === 'lamp' && lampWakeLockSuspended)) {
      lampLevel = 1;
      lampWakeLockSuspended = false;
      lampSleptThroughHide = false;
    }
    syncBgColor();
    if (persist) ctx.library?.savePrefs?.();
  }

  function loadBgColor() {
    syncBgLastColorUI();
    try {
      const raw = window.sessionStorage?.getItem(KEYS.bgColor);
      if (parseGrayLevel(raw) !== null) {
        setBgColor(raw, false);
        return;
      }
      if (raw !== null && raw !== '' && Number.isFinite(Number(raw))) {
        setBgColor(Number(raw), false);
        return;
      }
    } catch {}
    syncBgColor();
  }

  /** @type {any} */
  const ctx = {
    el,
    ICONS,
    KEYS,
    ALLOWED_EXTS,
    MODES: { MODE_NORMAL, MODE_RANDOM_PLUS, MODE_RADIO },
    state: appState,
    ui: { showToast, replayLastToast, hideRecallDot, onToastHostVisible, showTimerNoteToast, showTtsToast, hideTtsToast, setTip, hideTooltip, bindTooltips, renderQrPopup, closeQrPopup, getCurrentQrLink, syncBgColor, setBgColor, setBgMode, syncBgImageUI, loadBgColor, suspendLampWakeLock, setLampLevel },
    setSheets: (/** @type {boolean} */ plOpen, /** @type {boolean} */ abOpen, /** @type {boolean} */ hkOpen, /** @type {boolean} */ infoOpen) => setSheets(plOpen, abOpen, hkOpen, infoOpen),
    toggleAboutHeading: (/** @type {Element | null} */ hEl, /** @type {boolean | undefined} */ forceOpen) => toggleAboutHeading(hEl, forceOpen)
  };

  const obsidian = ctx.obsidian = createObsidianController(ctx);
  const soundCtrl = ctx.sound = createSoundController(ctx);
  const timersCtrl = ctx.timers = createTimersController(ctx);
  const clockCtrl = ctx.clock = createClockController(ctx);
  ctx.tts = createTtsController ? createTtsController(ctx) : null;
  const jamCtrl = ctx.jam = createJamController ? createJamController(ctx) : null;
  const tapperCtrl = ctx.tapper = createTapperController ? createTapperController(ctx) : null;
  const playlistCtrl = ctx.playlist = createPlaylistController(ctx);
  const modesCtrl = ctx.modes = createModesController(ctx);
  const playerCtrl = ctx.player = createPlayerController(ctx);
  ctx.gestures = createGesturesController(ctx);
  const libraryCtrl = ctx.library = createLibraryController(ctx);
  ns.openEtherLibrary = () => libraryCtrl.openEtherLibrary();
  ns.openEtherFiles = (/** @type {File[]} */ files, /** @type {[string, string][]} */ aliases, /** @type {string} */ about, /** @type {string[]} */ selectedNames) => libraryCtrl.openEtherLibrary(files, aliases, about, selectedNames);
  ns.buildEtherArchiveState = (/** @type {string[]} */ names) => libraryCtrl.buildEtherArchiveState(names);

  const {
    buildObsidianOpenUrl, loadObsidianConfig, saveObsidianConfig,
    openObsidianModal, openObsidianNote
  } = obsidian;
  const {
    formatLocalClockParts, cancelAudioDuck, rampAudioVolume,
    runChimeAudioSequence, clearSheetChime, triggerHalfHourChime, scheduleHalfHourChime
  } = soundCtrl;
  const {
    loadSleepTimer, clearSleepTimer, setSleepTimer, isStopwatchRunning
  } = timersCtrl;
  const {
    updateAnalogClock, setAnalogClock, renderCalendarScale, setCalendarScale, setOneHandClock
  } = clockCtrl;
  const { updatePlaylistExpandUI } = playlistCtrl;
  const { syncAudioLoopToRadio, setLoop, updateModeAndShuffleUI, setMode } = modesCtrl;
  const {
    renderCassetteTape, computeRandomPos, syncLayout, setMinimalView,
    renderDuration, renderCurTime, setVolume, updatePlayUI
  } = playerCtrl;
  const {
    setTapeInit, saveLastTrack, loadLastTrack, loadPrefs,
    loadServerClockOffset, syncServerClockOffset, getInitTrackOffset, resolveEffectivePos
  } = libraryCtrl;

  const ROOM_HASH_ALIASES = {
    jam: 'jam',
    meditation: 'meditation',
    med: 'meditation',
    presence: 'presence',
    pres: 'presence',
    tapper: 'presence',
    counter: 'presence'
  };

  /** @param {string} [rawHash] */
  function getHashTokens(rawHash = typeof location !== 'undefined' ? location.hash : '') {
    const clean = String(rawHash || '').replace(/^#/, '');
    return clean ? clean.split('&').map((p) => p.trim().toLowerCase()).filter(Boolean) : [];
  }

  /** @param {string} [rawHash] */
  function parseRoomHash(rawHash = typeof location !== 'undefined' ? location.hash : '') {
    for (const token of getHashTokens(rawHash)) {
      if (token in ROOM_HASH_ALIASES) return ROOM_HASH_ALIASES[token];
    }
    return null;
  }

  /** @param {string} [rawHash] */
  function isOnlyRoomHash(rawHash = typeof location !== 'undefined' ? location.hash : '') {
    const parts = getHashTokens(rawHash);
    return parts.length === 0 || parts.every((p) => p in ROOM_HASH_ALIASES);
  }

  function syncRoomHash() {
    if (typeof location === 'undefined' || !isOnlyRoomHash(location.hash)) return;
    const launcherVisible = Boolean(el.launcher && !el.launcher.classList.contains('hidden'));
    const activeRoom = jamCtrl?.isOpen?.()
      ? 'jam'
      : tapperCtrl?.isOpen?.()
        ? 'presence'
        : clockCtrl?.getState?.().breathOn
          ? 'meditation'
          : null;
    const nextHash = (launcherVisible && activeRoom) ? `#${activeRoom}` : '';
    if ((location.hash || '') === nextHash) return;
    const nextUrl = `${location.pathname}${location.search}${nextHash}`;
    try {
      if (typeof history !== 'undefined' && typeof history.replaceState === 'function') {
        history.replaceState(null, '', nextUrl);
      } else {
        location.hash = nextHash;
      }
    } catch {
      try { location.hash = nextHash; } catch {}
    }
  }
  ctx.syncRoomHash = syncRoomHash;

  /** @param {boolean} [closeWhenEmpty] */
  function applyRoomHashFromUrl(closeWhenEmpty = false) {
    if (typeof location === 'undefined') return;
    const room = parseRoomHash(location.hash);
    if (room === 'jam') {
      if (tapperCtrl?.isOpen?.()) tapperCtrl.close?.();
      jamCtrl?.open?.();
    } else if (room === 'meditation') {
      if (jamCtrl?.isOpen?.()) jamCtrl.close?.();
      if (tapperCtrl?.isOpen?.()) tapperCtrl.close?.();
      if (!clockCtrl?.getState?.().analogClockOn) setAnalogClock(true, false);
      if (!clockCtrl?.getState?.().breathOn) clockCtrl?.setClockBreath?.(true, false);
    } else if (room === 'presence') {
      if (jamCtrl?.isOpen?.()) jamCtrl.close?.();
      if (clockCtrl?.getState?.().breathOn) clockCtrl?.setClockBreath?.(false, false);
      tapperCtrl?.open?.();
    } else if (closeWhenEmpty && isOnlyRoomHash(location.hash) && el.launcher && !el.launcher.classList.contains('hidden')) {
      if (jamCtrl?.isOpen?.()) jamCtrl.close?.();
      if (tapperCtrl?.isOpen?.()) tapperCtrl.close?.();
      if (clockCtrl?.getState?.().breathOn) clockCtrl?.setClockBreath?.(false, false);
    }
    syncRoomHash();
  }
  ns.rooms = { parseRoomHash, isOnlyRoomHash, syncRoomHash, applyRoomHashFromUrl };

  function init() {
    loadServerClockOffset();
    loadLastTrack();
    loadPrefs();
    loadSleepTimer();
    syncAudioLoopToRadio();
    setVolume(appState.curVolume, false);
    soundCtrl.setSpatialMode(appState.spatialMode, false, false);
    soundCtrl.setAudioBalance(appState.audioBalance, false);
    soundCtrl.setEq(appState.eqX, appState.eqY, false);
    updateModeAndShuffleUI();
    updatePlayUI();
    setSheets(false, false);
    renderDuration();
    renderCurTime(0, 0);
    renderCassetteTape(0);
    setMinimalView(appState.minimalView, false);
    setAnalogClock(appState.initClockPref, false);
    setCalendarScale(appState.initCalPref, false);
    setOneHandClock(appState.initOneHandPref, false);
    loadBgColor();
    libraryCtrl.loadCustomBackground();
    loadObsidianConfig();
    jamCtrl?.init?.();
    tapperCtrl?.init?.();
    bindEvents(ctx);
    const pendingHashPrefs = libraryCtrl.takeUrlHashPrefs?.();
    if (pendingHashPrefs) ctx.shareIo?.openPrefsPrompt?.(pendingHashPrefs);
    applyRoomHashFromUrl(false);
    window.addEventListener('hashchange', () => {
      const nextHashPrefs = libraryCtrl.takeUrlHashPrefs?.();
      if (nextHashPrefs) ctx.shareIo?.openPrefsPrompt?.(nextHashPrefs);
      applyRoomHashFromUrl(true);
    });

    const storedInit = storage.get(KEYS.init) || '';
    if (storedInit) {
      let snap = null;
      let migratedFromB64 = false;
      try {
        snap = normalizeSnapshotObj(JSON.parse(storedInit));
      } catch {}
      if (!snap) {
        const b64Snap = parseRawStateBase64(storedInit);
        if (b64Snap) {
          snap = { ts: b64Snap.ts, active_track: b64Snap.active_track, tracks: b64Snap.tracks, m: b64Snap.m, f: b64Snap.f };
          migratedFromB64 = true;
        }
      }
      if (snap) {
        appState.initSnapshot = snap;
        if (migratedFromB64) storage.setJson(KEYS.init, serializeInitSnapshot(snap));
        for (const [id, off] of Object.entries(snap.tracks)) {
          if (!appState.progressCache[id]) appState.progressCache[id] = { t: off, a: true };
        }
      } else {
        setTapeInit('', null);
      }
    }
    updateModeAndShuffleUI();
    syncServerClockOffset();
    scheduleHalfHourChime();
    window.addEventListener('tape:chime', (e) => {
      const fh = e instanceof CustomEvent && typeof e.detail?.fullHour === 'boolean' ? e.detail.fullHour : null;
      triggerHalfHourChime(true, fh);
    });
    window.addEventListener('online', syncServerClockOffset);
    registerOfflineServiceWorker({
      onUpdateReady: (applyUpdate) => {
        const btn = el.swUpdateBtn;
        if (!btn) return;
        btn.classList.add('show');
        btn.onclick = () => {
          btn.disabled = true;
          const lbl = btn.querySelector('span');
          if (lbl) lbl.textContent = 'Updating...';
          applyUpdate();
        };
      }
    });
    const etherQuery = new URLSearchParams(location.search);
    if (etherQuery.has('ether')) {
      const selectionToken = etherQuery.get('ether');
      etherQuery.delete('ether');
      const query = etherQuery.toString();
      history.replaceState(null, '', `${location.pathname}${query ? `?${query}` : ''}${location.hash}`);
      void libraryCtrl.openEtherLibrary(undefined, undefined, undefined, undefined, selectionToken === '1' ? undefined : selectionToken);
    }
  }

  // =========================================================================
  // About Sheet & Overlay Sheets
  // =========================================================================

  /**
   * @param {Element | null} hEl
   * @param {boolean} [forceOpen]
   */
  function toggleAboutHeading(hEl, forceOpen) {
    const sec = hEl && el.aboutBody.querySelector(`.about-sec[data-sec="${hEl.getAttribute('data-sec')}"]`);
    if (!sec) return;
    const open = forceOpen ?? sec.classList.contains('collapsed');
    sec.classList.toggle('collapsed', !open);
    hEl.classList.toggle('collapsed', !open);
    hEl.setAttribute('aria-expanded', String(!!open));
  }

  function renderAbout() {
    if (!appState.aboutMdText) {
      el.aboutBody.innerHTML = '<span class="about-status">_about.md not in folder</span>';
      return;
    }
    el.aboutBody.innerHTML = renderMarkdown(appState.aboutMdText);
    applyAboutCleanTimestamps(el.aboutBody, Boolean(appState.appClean));
    if (appState.curIdx < 0 || !appState.tracks[appState.curIdx]) return;

    /** @param {Element | null} node */
    const expandAncestors = (node) => {
      for (let p = node?.parentElement || null; p && p !== el.aboutBody; p = p.parentElement) {
        if (p.classList.contains('about-sec')) {
          p.classList.remove('collapsed');
          toggleAboutHeading(el.aboutBody.querySelector(`.about-heading[data-sec="${p.getAttribute('data-sec')}"]`), true);
        }
      }
    };
    /** @param {Element} targetEl @param {number} [topOffset] */
    const scrollAboutTo = (targetEl, topOffset) => {
      requestAnimationFrame(() => {
        const bodyRect = el.aboutBody.getBoundingClientRect();
        const pad = topOffset ?? Math.max(6, Math.round(bodyRect.height * 0.28));
        const offsetTop = targetEl.getBoundingClientRect().top - bodyRect.top;
        el.aboutBody.scrollTop = Math.max(0, el.aboutBody.scrollTop + offsetTop - pad);
      });
    };

    const curSec = (el.audio.src && Number.isFinite(el.audio.currentTime) && el.audio.currentTime >= 0)
      ? el.audio.currentTime
      : (appState.curDisplayedPos || 0);

    /** @param {string | null} s */
    const norm = (s) => String(s || '').toLowerCase().replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();
    const needles = [norm(stripExtension(appState.tracks[appState.curIdx].name)), norm(appState.tracks[appState.curIdx].name)].filter(Boolean);
    const headings = el.aboutBody.querySelectorAll('.about-heading');
    let matched = false;
    for (const h of headings) {
      const hText = norm(h.getAttribute('data-raw'));
      if (!hText || !needles.includes(hText)) continue;
      matched = true;
      h.classList.add('matched-track');
      toggleAboutHeading(h, true);
      expandAncestors(h);
      const matchedSec = el.aboutBody.querySelector(`.about-sec[data-sec="${h.getAttribute('data-sec')}"]`);
      const activeTs = findActiveTimestampEl(matchedSec, curSec);
      if (activeTs) {
        activeTs.classList.add('active-ts');
        expandAncestors(activeTs);
        scrollAboutTo(activeTs);
      } else {
        scrollAboutTo(h, 6);
      }
      break;
    }
    if (!matched && appState.tracks.length === 1 && headings.length === 0) {
      const activeTs = findActiveTimestampEl(el.aboutBody, curSec);
      if (activeTs) {
        activeTs.classList.add('active-ts');
        scrollAboutTo(activeTs);
      }
    }
  }

  /**
   * @param {boolean} plOpen
   * @param {boolean} abOpen
   * @param {boolean} [hkOpen]
   * @param {boolean} [infoOpen]
   */
  function setSheets(plOpen, abOpen, hkOpen = false, infoOpen = false) {
    if ((plOpen || abOpen || hkOpen || infoOpen) && appState.uiHidden) playerCtrl.setUiHidden(false);
    clearSheetChime();
    if (!plOpen) {
      appState.plExpanded = false;
      updatePlaylistExpandUI();
    }
    if (!hkOpen) {
      el.hotkeysSheet?.classList.remove('expanded');
      el.hotkeysExpandBtn?.setAttribute('aria-expanded', 'false');
    }
    syncLayout();
    el.obsPopup?.classList.remove('open');
    el.plSheet.classList.toggle('open', !!plOpen);
    el.aboutSheet.classList.toggle('open', !!abOpen);
    el.hotkeysSheet?.classList.toggle('open', !!hkOpen);
    el.infoSheet?.classList.toggle('open', !!infoOpen);
    el.playerSheet.classList.toggle('covered', !!plOpen || !!abOpen || !!hkOpen || !!infoOpen);
    el.aboutBtn.classList.toggle('open', !!abOpen || !!infoOpen);
    el.aboutBtn.setAttribute('aria-expanded', String(!!abOpen || !!infoOpen));
    if (plOpen && appState.curIdx >= 0) requestAnimationFrame(() => el.plEl.children[appState.curIdx]?.scrollIntoView({ block: 'nearest' }));
    if (abOpen) renderAbout();
    if (hkOpen) renderHotkeys();
    if (infoOpen) renderInfo();
  }

  function renderInfo() {
    const isMobile = isMobileDevice();
    if (el.infoJamBtn) {
      const jamLabel = el.jamOverlay?.classList.contains('open') ? 'Exit Jam' : 'Jam Mode';
      el.infoJamBtn.setAttribute('aria-label', jamLabel);
      el.infoJamBtn.setAttribute('data-tip', jamLabel);
    }
    if (el.infoMeditationBtn) {
      const medOn = Boolean(clockCtrl.getState().breathOn);
      const medLabel = medOn ? 'Stop Meditation' : 'Meditation';
      el.infoMeditationBtn.classList.toggle('active', medOn);
      el.infoMeditationBtn.setAttribute('aria-pressed', String(medOn));
      el.infoMeditationBtn.setAttribute('aria-label', medLabel);
      el.infoMeditationBtn.setAttribute('data-tip', medLabel);
    }
    if (el.infoTapperBtn) {
      const tapOn = Boolean(el.tapperOverlay?.classList.contains('open'));
      const tapLabel = tapOn ? 'Exit Presence' : 'Presence (Shift+P)';
      el.infoTapperBtn.classList.toggle('active', tapOn);
      el.infoTapperBtn.setAttribute('aria-pressed', String(tapOn));
      el.infoTapperBtn.setAttribute('aria-label', tapLabel);
      el.infoTapperBtn.setAttribute('data-tip', tapLabel);
    }
    if (el.infoGuideBtn) {
      const guideLabel = isMobile ? 'Gestures' : 'Hotkeys';
      el.infoGuideBtn.setAttribute('aria-label', guideLabel);
      el.infoGuideBtn.setAttribute('data-tip', guideLabel);
    }
    if (el.infoGuideKeysIco) el.infoGuideKeysIco.hidden = isMobile;
    if (el.infoGuideTouchIco) el.infoGuideTouchIco.hidden = !isMobile;
  }

  function renderHotkeys() {
    if (!el.hotkeysGrid) return;
    const isMobile = isMobileDevice();
    if (el.hotkeysTitle) el.hotkeysTitle.textContent = isMobile ? 'Gestures' : 'Hotkeys';
    el.hotkeysSheet?.setAttribute('aria-label', isMobile ? 'Touch Gestures' : 'Keyboard Shortcuts');

    const sections = isMobile
      ? [
          { title: 'Player', keys: [
            ['Tap deck', 'Clean Mode'],
            ['Swipe ↑ / ↓', 'Playlist / Min'],
            ['Hold time', 'Share QR'],
            ['Hold dur', 'Loop track'],
            ['Hold Play', 'Speed menu'],
            ['Hold ◀ / ▶', 'Seek ±5s / 15s'],
            ['Hold bar', 'Chime · ↔ sleep']
          ]},
          { title: 'Clock & Ambient', keys: [
            ['Left reel', 'Clock · Calendar'],
            ['Right reel', 'Obsidian · 2× Edit · Hold Jam'],
            ['Hold clock', 'Meditation'],
            ['Swipe clock/cat', '2D EQ pad'],
            ['Crown', 'Timer 1–60m'],
            ['Hold bg', 'Purr · Noise · Fire'],
            ['2-finger tap', 'All ambient'],
            ['Swipe bg ↔', 'Accent color']
          ]},
          { title: 'Info & Jam', keys: [
            ['Hold i', 'Player Info'],
            ['Toast dot', 'Repeat last toast'],
            ['Jam: X/Y pad', 'Pitch ↕ · Density ↔'],
            ['Jam: 2× bg', 'Clean Mode'],
            ['Jam: door', 'Exit Jam'],
            ['Jam: bottom-right', 'Jam Gestures']
          ]}
        ]
      : [
          { title: 'Playback', keys: [
            ['Esc', 'Close All'],
            ['Space', 'Play / Pause'],
            ['← →', 'Seek ±5s'],
            ['↑ ↓', 'Prev / Next'],
            ['Alt/Cmd ↑↓', 'Vol ±5%'],
            ['M', 'Mute'],
            ['Shift+M', 'Meditation'],
            ['Shift+J', 'Jam Mode']
          ]},
          { title: 'Modes', keys: [
            ['R', 'Radio'],
            ['Shift+R', 'Random+'],
            ['S', 'Shuffle'],
            ['L', 'Loop'],
            ['N', 'Noise'],
            ['Shift+N', 'All Ambient'],
            ['A', 'Spatial'],
            ['Shift+A', 'Vocal Cut'],
            ['E', 'EQ Toggle']
          ]},
          { title: 'Interface', keys: [
            ['C', 'Clock'],
            ['Shift+C', 'Calendar'],
            ['P', 'Playlist'],
            ['I', 'About'],
            ['Shift+I', 'Player Info'],
            ['O', 'Obsidian'],
            ['H', 'Hide Player'],
            ['V', 'Minimal'],
            ['Enter', 'Open Folder']
          ]},
          { title: 'Actions', keys: [
            ['T', 'Repeat Toast'],
            ['Shift+T', 'Chime'],
            ['W', 'Interval · Hold Off'],
            ['Shift+W', 'Stopwatch'],
            ['Shift+S', 'Save State'],
            ['Shift+1 / 2 / 3', 'TTS / plusminus / ether'],
            ['Cmd/Ctrl+C', 'Share QR'],
            ['Cmd/Ctrl+V', 'Session / TTS'],
            ['Cmd/Ctrl+X', 'Clear Session']
          ]},
          { title: 'Mouse & Gestures', keys: [
            ['Click deck', 'Clean Mode'],
            ['Hold Play', 'Speed menu'],
            ['Hold ◀ / ▶', 'Seek ±5s / 15s'],
            ['Hold time', 'Share QR'],
            ['Hold dur', 'Loop track'],
            ['Vol rail', 'Scroll · Spatial · Bal'],
            ['Left reel', 'Clock · Calendar'],
            ['Right reel', 'Obsidian · 2× Edit · Hold Jam'],
            ['Crown / Pusher', 'Timer · Interval'],
            ['Clock / cat', 'Meditation · EQ'],
            ['Hold bg', 'Purr · Noise · Fire'],
            ['RMB / bg ↔', 'Ambient · Color'],
            ['Center bar', 'Hide · Sleep · Chime'],
            ['Hold i / dir', 'Info · Save state']
          ]}
        ];

    let html = '';
    for (const section of sections) {
      html += `<div class="hotkeys-section">
        <div class="hotkeys-section-title">${section.title}</div>
        <div class="hotkeys-items">`;
      
      for (const [key, desc] of section.keys) {
        html += `<div class="hotkeys-item">
          <span class="hotkeys-key">${key}</span>
          <span class="hotkeys-desc">${desc}</span>
        </div>`;
      }
      
      html += `</div></div>`;
    }
    
    el.hotkeysGrid.innerHTML = html;
  }

  init();
})();
