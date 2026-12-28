// @ts-check
(() => {
  'use strict';

  const ns = /** @type {any} */ (window).TapeBeta;
  const {
    clamp, storage, clampPlaybackPos, formatTime, formatCompactDuration, stripExtension,
    hashTrackName, encodeBase64Url, decodeBase64Url, registerOfflineServiceWorker, buildThemePalette, parseGrayLevel, isMobileDevice
  } = ns.utils;
  const { sanitizeHref, parseTimestampSec, renderMarkdown } = ns.markdown;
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
    timerNotes: PREFIX + 'timer_notes'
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
    launcher: $('launcherOverlay'), openBtn: $('fullscreenOpenBtn'), sub: $('launcherSub'), launcherModeBar: $('launcherModeBar'), launcherJamBtn: $('launcherJamBtn'), launcherMeditationBtn: $('launcherMeditationBtn'),
    analogClock: $('analogClock'), purrCat: $('purrCat'), ambientWidgets: $('ambientWidgets'), clockFace: $('clockFace'), clockHandH: $('clockHandH'), clockHandM: $('clockHandM'), clockHandHOffset: $('clockHandHOffset'), clockHandMOffset: $('clockHandMOffset'), clockBreathRing: $('clockBreathRing'), clockBreathGuide: $('clockBreathGuide'), clockTimerDot: $('clockTimerDot'), clockCrown: $('clockCrown'), clockCalArc: $('clockCalArc'), clockCalDay: $('clockCalDay'), clockCalWeekday: $('clockCalWeekday'),
    app: $('appRoot'), playerSheet: $('playerSheet'), playerCard: $('playerCard'), tapeArcSvg: /** @type {SVGSVGElement} */ (/** @type {unknown} */ ($('tapeArcSvg'))),
    aboutBtn: $('aboutToggleBtn'), aboutSheet: $('aboutSheet'), aboutBody: $('aboutBody'),
    plSheet: $('playlistSheet'), plExpandBtn: $('playlistExpandBtn'), hideInactiveBtn: $('hideInactiveBtn'), resetSessionBtn: $('resetSessionBtn'), sheetBtn: $('sheetToggleBtn'), sheetSleepFill: $('sheetSleepFill'), chevron: $('sheetToggleChevron'),
    modeBtn: $('modeBtn'),
    volRail: $('volumeRail'), volStrip: $('volumeStrip'), volFill: $('volumeFill'), balancePop: $('balancePop'), balanceThumb: $('balanceThumb'), bgColorPop: $('bgColorPop'), bgColorLast: $('bgColorLast'), bgColorCustomImg: $('bgColorCustomImg'), bgColorImg: $('bgColorImg'), bgColorThumb: $('bgColorThumb'),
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
    qrPopup: $('qrPopup'), qrPopupTitle: $('qrPopupTitle'), qrCloseBtn: $('qrCloseBtn'), qrCanvas: /** @type {HTMLCanvasElement} */ ($('qrCanvas')), qrLinkPreview: $('qrLinkPreview'), qrCopyBtn: $('qrCopyBtn'), qrActiveOnlyWrap: $('qrActiveOnlyWrap'), qrActiveOnlyChk: /** @type {HTMLInputElement} */ ($('qrActiveOnlyChk')), qrActiveOnlyLabel: $('qrActiveOnlyLabel'), qrActionsRow: $('qrActionsRow'), qrShareZipBtn: $('qrShareZipBtn'), qrShareSessionBtn: $('qrShareSessionBtn'),
    obsPopup: $('obsPopup'), obsCloseBtn: $('obsCloseBtn'), obsForm: $('obsForm'),
    obsNoteInput: /** @type {HTMLInputElement} */ ($('obsNoteInput')), obsHeadingInput: /** @type {HTMLInputElement} */ ($('obsHeadingInput')), obsCancelBtn: $('obsCancelBtn'),
    toast: $('toastEl'), tooltip: $('uiTooltip'), swUpdateBtn: $('swUpdateBtn'),
    hotkeysSheet: $('hotkeysSheet'), hotkeysTitle: $('hotkeysTitle'), hotkeysCloseBtn: $('hotkeysCloseBtn'), hotkeysBody: $('hotkeysBody'), hotkeysGrid: $('hotkeysGrid'),
    infoSheet: $('infoSheet'), infoCloseBtn: $('infoCloseBtn'), infoJamBtn: $('infoJamBtn'), infoMeditationBtn: $('infoMeditationBtn'), infoShareBtn: $('infoShareBtn'), infoGuideBtn: $('infoGuideBtn'), infoGuideKeysIco: $('infoGuideKeysIco'), infoGuideTouchIco: $('infoGuideTouchIco'),
    jamOverlay: $('jamOverlay')
  };

  /** @type {Track[]} */
  let tracks = [];
  /** @type {Record<string, number>} */
  let trackIndexById = {};
  let curIdx = -1;
  /** @type {string | null} */
  let aboutMdText = null;

  /** @type {Record<string, TrackProgress>} */
  let progressCache = {};
  /** @type {string | null} */
  let activeTrackId = null;
  let activeTrackOffset = 0;
  let curSpeed = 1, curVolume = 1, preMuteVol = 1, isMuted = false;
  let mode = MODE_NORMAL;
  let shuffleOn = false;
  let radioOn = false;
  let loopOn = false;
  let radioPausedAtMs = 0;
  let chimeOn = false;
  let bgNoiseOn = false;
  let bgNoiseVol = 0.35;
  const ambient = {
    purr: { on: false, vol: 0.35 },
    fire: { on: false, vol: 0.35 }
  };
  let spatialMode = 0;
  let audioBalance = 0;
  let eqX = 0;
  let eqY = 0;
  let minimalView = false;
  let uiHidden = false;
  let appClean = false;
  let minimalPinned = false;
  let initClockPref = false;
  let initCalPref = false;
  let fadingToPause = false;

  /** @type {InitSnapshot | null} */
  let initSnapshot = null;
  let serverClockOffsetMs = 0;
  let radioOffsetMs = 0;

  let seeking = false, curDisplayedPos = 0, lastCurLabel = '';
  let curTimeHovering = false, curTimePinned = false, durHovering = false, durPinned = false;
  let pickingFolder = false, applyingFolder = false, plExpanded = false, hideInactive = false;
  let sleepEndMs = 0;
  let sleepTotalMs = 0;
  let sleepPreset = '0';
  let sleepEndOfTrack = false;
  let sleepWaitReturn = false;
  /** @type {number | string | null} */
  let bgColorHue = null;
  /** @type {'color' | 'black' | 'custom' | 'folder'} */
  let bgMode = 'color';
  /** @type {string | null} */
  let bgCustomImageUrl = null;
  /** @type {string | null} */
  let bgFolderImageUrl = null;
  /** @type {number | null} */
  let bgLastColorHue = null;

  // =========================================================================
  // Startup
  // =========================================================================

  const { showToast, showSliderToast, showTimerNoteToast, showTtsToast, hideTtsToast } = createToast(el.toast);
  const { setTip, hideTooltip, bindTooltips } = createTooltips(el.tooltip, () => appClean);
  const { renderQrPopup, closeQrPopup, getCurrentQrLink } = createQrPopup(el);

  const appState = {
    get tracks() { return tracks; }, set tracks(v) { tracks = v; },
    get trackIndexById() { return trackIndexById; }, set trackIndexById(v) { trackIndexById = v; },
    get curIdx() { return curIdx; }, set curIdx(v) { curIdx = v; },
    get aboutMdText() { return aboutMdText; }, set aboutMdText(v) { aboutMdText = v; },
    get progressCache() { return progressCache; }, set progressCache(v) { progressCache = v; },
    get activeTrackId() { return activeTrackId; }, set activeTrackId(v) { activeTrackId = v; },
    get activeTrackOffset() { return activeTrackOffset; }, set activeTrackOffset(v) { activeTrackOffset = v; },
    get curSpeed() { return curSpeed; }, set curSpeed(v) { curSpeed = v; },
    get curVolume() { return curVolume; }, set curVolume(v) { curVolume = v; },
    get preMuteVol() { return preMuteVol; }, set preMuteVol(v) { preMuteVol = v; },
    get isMuted() { return isMuted; }, set isMuted(v) { isMuted = v; },
    get mode() { return mode; }, set mode(v) { mode = v; },
    get shuffleOn() { return shuffleOn; }, set shuffleOn(v) { shuffleOn = v; },
    get radioOn() { return radioOn; }, set radioOn(v) { radioOn = v; },
    get loopOn() { return loopOn; }, set loopOn(v) { loopOn = v; },
    get radioPausedAtMs() { return radioPausedAtMs; }, set radioPausedAtMs(v) { radioPausedAtMs = v; },
    get chimeOn() { return chimeOn; }, set chimeOn(v) { chimeOn = v; },
    get bgNoiseOn() { return bgNoiseOn; }, set bgNoiseOn(v) { bgNoiseOn = v; },
    get bgNoiseVol() { return bgNoiseVol; }, set bgNoiseVol(v) { bgNoiseVol = v; },
    ambient,
    get spatialMode() { return spatialMode; }, set spatialMode(v) { spatialMode = v; },
    get audioBalance() { return audioBalance; }, set audioBalance(v) { audioBalance = v; },
    get eqX() { return eqX; }, set eqX(v) { eqX = v; },
    get eqY() { return eqY; }, set eqY(v) { eqY = v; },
    get minimalView() { return minimalView; }, set minimalView(v) { minimalView = v; },
    get uiHidden() { return uiHidden; }, set uiHidden(v) { uiHidden = v; },
    get appClean() { return appClean; }, set appClean(v) { appClean = v; },
    get minimalPinned() { return minimalPinned; }, set minimalPinned(v) { minimalPinned = v; },
    get initClockPref() { return initClockPref; }, set initClockPref(v) { initClockPref = v; },
    get initCalPref() { return initCalPref; }, set initCalPref(v) { initCalPref = v; },
    get fadingToPause() { return fadingToPause; }, set fadingToPause(v) { fadingToPause = v; },
    get initSnapshot() { return initSnapshot; }, set initSnapshot(v) { initSnapshot = v; },
    get serverClockOffsetMs() { return serverClockOffsetMs; }, set serverClockOffsetMs(v) { serverClockOffsetMs = v; },
    get radioOffsetMs() { return radioOffsetMs; }, set radioOffsetMs(v) { radioOffsetMs = v; },
    get seeking() { return seeking; }, set seeking(v) { seeking = v; },
    get curDisplayedPos() { return curDisplayedPos; }, set curDisplayedPos(v) { curDisplayedPos = v; },
    get lastCurLabel() { return lastCurLabel; }, set lastCurLabel(v) { lastCurLabel = v; },
    get curTimeHovering() { return curTimeHovering; }, set curTimeHovering(v) { curTimeHovering = v; },
    get curTimePinned() { return curTimePinned; }, set curTimePinned(v) { curTimePinned = v; },
    get durHovering() { return durHovering; }, set durHovering(v) { durHovering = v; },
    get durPinned() { return durPinned; }, set durPinned(v) { durPinned = v; },
    get pickingFolder() { return pickingFolder; }, set pickingFolder(v) { pickingFolder = v; },
    get applyingFolder() { return applyingFolder; }, set applyingFolder(v) { applyingFolder = v; },
    get plExpanded() { return plExpanded; }, set plExpanded(v) { plExpanded = v; },
    get hideInactive() { return hideInactive; }, set hideInactive(v) { hideInactive = v; },
    get sleepEndMs() { return sleepEndMs; }, set sleepEndMs(v) { sleepEndMs = v; },
    get sleepTotalMs() { return sleepTotalMs; }, set sleepTotalMs(v) { sleepTotalMs = v; },
    get sleepPreset() { return sleepPreset; }, set sleepPreset(v) { sleepPreset = v; },
    get sleepEndOfTrack() { return sleepEndOfTrack; }, set sleepEndOfTrack(v) { sleepEndOfTrack = v; },
    get sleepWaitReturn() { return sleepWaitReturn; }, set sleepWaitReturn(v) { sleepWaitReturn = v; },
    get bgColorHue() { return bgColorHue; }, set bgColorHue(v) { bgColorHue = v; },
    get bgLastColorHue() { return bgLastColorHue; }, set bgLastColorHue(v) { bgLastColorHue = v; },
    get bgMode() { return bgMode; }, set bgMode(v) { bgMode = (v === 'black' || v === 'custom' || v === 'folder') ? v : 'color'; },
    get bgCustomImageUrl() { return bgCustomImageUrl; }, set bgCustomImageUrl(v) { bgCustomImageUrl = v; },
    get bgFolderImageUrl() { return bgFolderImageUrl; }, set bgFolderImageUrl(v) { bgFolderImageUrl = v; }
  };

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

  function syncThemePalette() {
    const isBlack = bgMode === 'black';
    const key = `${bgColorHue}:${isBlack ? 1 : 0}`;
    if (key === appliedThemeKey) return appliedThemePalette;
    appliedThemeKey = key;
    const palette = buildThemePalette(bgColorHue);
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
    const hasCustom = parseGrayLevel(bgColorHue) !== null || (typeof bgColorHue === 'number' && Number.isFinite(bgColorHue));
    const isBlack = bgMode === 'black';
    const activeImgUrl = bgMode === 'custom' ? bgCustomImageUrl : (bgMode === 'folder' ? bgFolderImageUrl : null);
    const meditating = Boolean(ctx.clock?.getState?.().breathOn);
    const showImg = Boolean(activeImgUrl && !meditating);
    const hasActiveBg = hasCustom || isBlack || Boolean(activeImgUrl);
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
    const palette = syncThemePalette();
    const color = isBlack
      ? '#000000'
      : (hasActiveBg && meditating ? '#000000' : (hasCustom && palette ? palette['--bg'] : ''));
    document.body.style.backgroundColor = color;
    try {
      document.querySelector?.('meta[name="theme-color"]')?.setAttribute('content', color || '#090808');
    } catch {}
  }

  function syncBgImageUI() {
    const hasCustomImg = Boolean(bgCustomImageUrl);
    el.bgColorPop?.classList.toggle('has-custom-bg-image', hasCustomImg);
    if (el.bgColorCustomImg) {
      el.bgColorCustomImg.style.backgroundImage = hasCustomImg ? `url("${bgCustomImageUrl}")` : '';
    }
    const hasFolderImg = Boolean(bgFolderImageUrl);
    el.bgColorPop?.classList.toggle('has-bg-image', hasFolderImg);
    if (el.bgColorImg) {
      el.bgColorImg.style.backgroundImage = hasFolderImg ? `url("${bgFolderImageUrl}")` : '';
    }
  }

  function syncBgLastColorUI() {
    const hasLast = typeof bgLastColorHue === 'number' && Number.isFinite(bgLastColorHue);
    el.bgColorPop?.classList.toggle('has-last-color', hasLast);
    if (el.bgColorLast) {
      el.bgColorLast.style.backgroundColor = hasLast ? `hsl(${bgLastColorHue}, 43%, 16%)` : '';
    }
  }

  /**
   * @param {number | string | null | undefined} hue
   * @param {boolean} [persist]
   */
  function setBgColor(hue, persist = true) {
    const grayLevel = parseGrayLevel(hue);
    if (grayLevel !== null) {
      bgColorHue = grayLevel === 0 ? 'gray' : `gray:${grayLevel}`;
    } else if (hue === null || hue === undefined || hue === '' || !Number.isFinite(Number(hue))) {
      bgColorHue = null;
    } else {
      bgColorHue = ((Math.round(Number(hue)) % 360) + 360) % 360;
    }
    syncBgColor();
    if (persist) {
      try {
        if (bgColorHue === null) window.sessionStorage?.removeItem(KEYS.bgColor);
        else window.sessionStorage?.setItem(KEYS.bgColor, String(bgColorHue));
      } catch {}
      if (typeof bgColorHue === 'number' && Number.isFinite(bgColorHue)) {
        bgLastColorHue = bgColorHue;
        ctx.library?.savePrefs?.();
        syncBgLastColorUI();
      }
    }
  }

  /**
   * @param {'color' | 'black' | 'custom' | 'folder'} mode
   * @param {boolean} [persist]
   */
  function setBgMode(mode, persist = true) {
    bgMode = (mode === 'black' || mode === 'custom' || mode === 'folder') ? mode : 'color';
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
    ui: { showToast, showSliderToast, showTimerNoteToast, showTtsToast, hideTtsToast, setTip, hideTooltip, bindTooltips, renderQrPopup, closeQrPopup, getCurrentQrLink, syncBgColor, setBgColor, setBgMode, syncBgImageUI, loadBgColor },
    setSheets: (/** @type {boolean} */ plOpen, /** @type {boolean} */ abOpen, /** @type {boolean} */ hkOpen, /** @type {boolean} */ infoOpen) => setSheets(plOpen, abOpen, hkOpen, infoOpen),
    toggleAboutHeading: (/** @type {Element | null} */ hEl, /** @type {boolean | undefined} */ forceOpen) => toggleAboutHeading(hEl, forceOpen)
  };

  const obsidian = ctx.obsidian = createObsidianController(ctx);
  const soundCtrl = ctx.sound = createSoundController(ctx);
  const timersCtrl = ctx.timers = createTimersController(ctx);
  const clockCtrl = ctx.clock = createClockController(ctx);
  ctx.tts = createTtsController ? createTtsController(ctx) : null;
  const jamCtrl = ctx.jam = createJamController ? createJamController(ctx) : null;
  const playlistCtrl = ctx.playlist = createPlaylistController(ctx);
  const modesCtrl = ctx.modes = createModesController(ctx);
  const playerCtrl = ctx.player = createPlayerController(ctx);
  ctx.gestures = createGesturesController(ctx);
  const libraryCtrl = ctx.library = createLibraryController(ctx);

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
    updateAnalogClock, setAnalogClock, renderCalendarScale, setCalendarScale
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

  function init() {
    loadServerClockOffset();
    loadLastTrack();
    loadPrefs();
    loadSleepTimer();
    syncAudioLoopToRadio();
    setVolume(curVolume, false);
    soundCtrl.setSpatialMode(spatialMode, false, false);
    soundCtrl.setAudioBalance(audioBalance, false);
    soundCtrl.setEq(eqX, eqY, false);
    updateModeAndShuffleUI();
    updatePlayUI();
    setSheets(false, false);
    renderDuration();
    renderCurTime(0, 0);
    renderCassetteTape(0);
    setMinimalView(minimalView, false);
    setAnalogClock(initClockPref, false);
    setCalendarScale(initCalPref, false);
    loadBgColor();
    libraryCtrl.loadCustomBackground();
    loadObsidianConfig();
    jamCtrl?.init?.();
    bindEvents(ctx);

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
        initSnapshot = snap;
        if (migratedFromB64) storage.setJson(KEYS.init, serializeInitSnapshot(snap));
        for (const [id, off] of Object.entries(snap.tracks)) {
          if (!progressCache[id]) progressCache[id] = { t: off, a: true };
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
    if (!aboutMdText) {
      el.aboutBody.innerHTML = '<span class="about-status">_about.md not in folder</span>';
      return;
    }
    el.aboutBody.innerHTML = renderMarkdown(aboutMdText);
    if (curIdx < 0 || !tracks[curIdx]) return;

    /** @param {string | null} s */
    const norm = (s) => String(s || '').toLowerCase().replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();
    const needles = [norm(stripExtension(tracks[curIdx].name)), norm(tracks[curIdx].name)].filter(Boolean);
    for (const h of el.aboutBody.querySelectorAll('.about-heading')) {
      const hText = norm(h.getAttribute('data-raw'));
      if (!hText || !needles.includes(hText)) continue;
      h.classList.add('matched-track');
      toggleAboutHeading(h, true);
      for (let p = h.parentElement; p && p !== el.aboutBody; p = p.parentElement) {
        if (p.classList.contains('about-sec')) {
          p.classList.remove('collapsed');
          toggleAboutHeading(el.aboutBody.querySelector(`.about-heading[data-sec="${p.getAttribute('data-sec')}"]`), true);
        }
      }
      requestAnimationFrame(() => {
        const offsetTop = h.getBoundingClientRect().top - el.aboutBody.getBoundingClientRect().top;
        el.aboutBody.scrollTop = Math.max(0, el.aboutBody.scrollTop + offsetTop - 6);
      });
      break;
    }
  }

  /**
   * @param {boolean} plOpen
   * @param {boolean} abOpen
   * @param {boolean} [hkOpen]
   * @param {boolean} [infoOpen]
   */
  function setSheets(plOpen, abOpen, hkOpen = false, infoOpen = false) {
    if ((plOpen || abOpen || hkOpen || infoOpen) && uiHidden) playerCtrl.setUiHidden(false);
    clearSheetChime();
    if (!plOpen) {
      plExpanded = false;
      updatePlaylistExpandUI();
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
    if (plOpen && curIdx >= 0) requestAnimationFrame(() => el.plEl.children[curIdx]?.scrollIntoView({ block: 'nearest' }));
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
            ['Shift+T', 'Chime'],
            ['Shift+W', 'Stopwatch'],
            ['Shift+S', 'Save State'],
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
            ['Crown', 'Timer (Shift: 1m)'],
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
