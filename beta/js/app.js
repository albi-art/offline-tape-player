// @ts-check
(() => {
  'use strict';

  const ns = /** @type {any} */ (window).TapeBeta;
  const {
    closestEl, isEditableEl, isObj, clamp, round1, escapeHtml, storage, stripUrlHash,
    clampPlaybackPos, formatTime, formatCompactDuration, stripExtension, hashTrackName,
    encodeBase64Url, decodeBase64Url, copyTextToClipboard, collectDirFiles, readEntryFiles,
    computeTapBpm, registerOfflineServiceWorker
  } = ns.utils;
  const { sanitizeHref, parseTimestampSec, renderMarkdown } = ns.markdown;
  const { CASSETTE, createCassetteDeck } = ns.cassette;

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

  // 0 = normal, 1 = random+, 2 = radio (loop + synced timestamp drift)
  const MODE_NORMAL = 0;
  const MODE_RANDOM_PLUS = 1;
  const MODE_RADIO = 2;

  const PREFIX = 'tape_';
  const KEYS = {
    last: PREFIX + 'last',
    prefs: PREFIX + 'prefs',
    init: PREFIX + 'init',
    clockOffset: PREFIX + 'clock_offset',
    sleepTs: PREFIX + 'sleep_ts',
    obsidian: PREFIX + 'obsidian'
  };
  const ALLOWED_EXTS = new Set(['opus', 'ogg', 'mp3', 'm4a', 'wav', 'flac', 'aac']);

  const ICONS = {
    play: '<svg viewBox="0 0 20 20" fill="currentColor"><path d="M4.5 3.2c0-.8.88-1.3 1.56-.9l10.6 6.25c.67.4.67 1.38 0 1.78L6.06 16.58c-.68.4-1.56-.1-1.56-.9V3.2z"/></svg>',
    pause: '<svg viewBox="0 0 20 20" fill="currentColor"><rect x="4" y="3" width="4.2" height="14" rx="1.2"/><rect x="11.8" y="3" width="4.2" height="14" rx="1.2"/></svg>',
    prev: '<svg viewBox="0 0 24 24"><polygon points="19 20 9 12 19 4 19 20"/><line x1="5" y1="19" x2="5" y2="5"/></svg>',
    next: '<svg viewBox="0 0 24 24"><polygon points="5 4 15 12 5 20 5 4"/><line x1="19" y1="5" x2="19" y2="19"/></svg>',
    rew: '<svg viewBox="0 0 24 24"><polygon points="11 19 2 12 11 5 11 19"/><polygon points="22 19 13 12 22 5 22 19"/></svg>',
    ffwd: '<svg viewBox="0 0 24 24"><polygon points="13 19 22 12 13 5 13 19"/><polygon points="2 19 11 12 2 5 2 19"/></svg>',
    up: '<svg viewBox="0 0 24 24"><polyline points="18 15 12 9 6 15"/></svg>',
    down: '<svg viewBox="0 0 24 24"><polyline points="6 9 12 15 18 9"/></svg>',
    radio: '<svg viewBox="0 0 24 24"><path d="M12 12m-2 0a2 2 0 1 0 4 0a2 2 0 1 0 -4 0"/><path d="M16.24 7.76a6 6 0 0 1 0 8.49"/><path d="M7.76 16.24a6 6 0 0 1 0-8.49"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/><path d="M4.93 19.07a10 10 0 0 1 0-14.14"/></svg>',
    dice: '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="3" ry="3"/><circle cx="8.5" cy="8.5" r="1.2" fill="currentColor" stroke="none"/><circle cx="15.5" cy="8.5" r="1.2" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="8.5" cy="15.5" r="1.2" fill="currentColor" stroke="none"/><circle cx="15.5" cy="15.5" r="1.2" fill="currentColor" stroke="none"/></svg>',
    eye: '<svg viewBox="0 0 24 24"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>',
    eyeOff: '<svg viewBox="0 0 24 24"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>'
  };

  const el = {
    launcher: $('launcherOverlay'), openBtn: $('fullscreenOpenBtn'), sub: $('launcherSub'), launcherModeBar: $('launcherModeBar'), launcherVerBar: $('launcherVerBar'),
    analogClock: $('analogClock'), ambientWidgets: $('ambientWidgets'), clockFace: $('clockFace'), clockHandH: $('clockHandH'), clockHandM: $('clockHandM'), clockHandHOffset: $('clockHandHOffset'), clockHandMOffset: $('clockHandMOffset'), clockBreathRing: $('clockBreathRing'), clockBreathGuide: $('clockBreathGuide'), clockTimerDot: $('clockTimerDot'), clockCrown: $('clockCrown'), clockCalArc: $('clockCalArc'), calReadout: $('calReadout'),
    app: $('appRoot'), playerSheet: $('playerSheet'), playerCard: $('playerCard'), tapeArcSvg: /** @type {SVGSVGElement} */ (/** @type {unknown} */ ($('tapeArcSvg'))),
    aboutBtn: $('aboutToggleBtn'), aboutSheet: $('aboutSheet'), aboutBody: $('aboutBody'),
    plSheet: $('playlistSheet'), plExpandBtn: $('playlistExpandBtn'), hideInactiveBtn: $('hideInactiveBtn'), resetSessionBtn: $('resetSessionBtn'), sheetBtn: $('sheetToggleBtn'), sheetSleepFill: $('sheetSleepFill'), chevron: $('sheetToggleChevron'),
    modeBtn: $('modeBtn'),
    volRail: $('volumeRail'), volStrip: $('volumeStrip'), volFill: $('volumeFill'),
    shuffleBtn: $('shuffleBtn'),
    audio: /** @type {HTMLAudioElement} */ ($('audio')), seekWrap: $('seekWrap'), seekFill: $('seekFill'), seekHoverMark: $('seekHoverMark'), seekHoverTime: $('seekHoverTime'), seekBar: /** @type {HTMLInputElement} */ ($('seekBar')),
    cassetteWindow: $('cassetteWindow'), reelL: $('reelL'), reelR: $('reelR'), reelPackL: $('reelPackL'), reelPackR: $('reelPackR'),
    reelHubL: $('reelHubL'), reelHubR: $('reelHubR'),
    tapeStrandL: $('tapeStrandL'), tapeStrandR: $('tapeStrandR'),
    tapePlayed: $('tapePlayed'), tapePlayhead: $('tapePlayhead'), tapeMotionLine: $('tapeMotionLine'),
    playWrap: $('playWrap'), playBtn: $('playBtn'), playGlyph: $('playGlyph'),
    speedTag: $('playSpeedTag'), speedMenu: $('speedMenu'), prevBtn: $('prevBtn'), nextBtn: $('nextBtn'),
    title: $('nowTitle'), curTime: $('curTime'), durTime: $('durTime'),
    plEl: $('playlistEl'), countBtn: $('playlistCountBtn'),
    pickBtn: $('pickFolderBtn'), folderLbl: $('folderLabel'), folderIn: /** @type {HTMLInputElement} */ ($('folderInput')),
    pastePrompt: $('pastePrompt'), pastePromptMeta: $('pastePromptMeta'),
    pasteRadioChk: /** @type {HTMLInputElement} */ ($('pasteRadioChk')), pasteApplyBtn: $('pasteApplyBtn'), pasteCancelBtn: $('pasteCancelBtn'),
    qrPopup: $('qrPopup'), qrCloseBtn: $('qrCloseBtn'), qrCanvas: /** @type {HTMLCanvasElement} */ ($('qrCanvas')), qrLinkPreview: $('qrLinkPreview'), qrCopyBtn: $('qrCopyBtn'),
    obsPopup: $('obsPopup'), obsCloseBtn: $('obsCloseBtn'), obsForm: $('obsForm'),
    obsNoteInput: /** @type {HTMLInputElement} */ ($('obsNoteInput')), obsHeadingInput: /** @type {HTMLInputElement} */ ($('obsHeadingInput')), obsCancelBtn: $('obsCancelBtn'),
    toast: $('toastEl'), tooltip: $('uiTooltip')
  };

  /** @type {Track[]} */
  let tracks = [];
  /** @type {Record<string, number>} */
  let trackIndexById = {};
  let curIdx = -1;
  /** @type {string | null} */
  let currentAudioUrl = null;
  /** @type {HTMLAudioElement[]} */
  let probeAudios = [];
  let probeRunId = 0;
  /** @type {any} */
  let activeDirHandle = null;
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
  let betaOn = true;
  let minimalView = false;
  let analogClockOn = false;
  let calendarOn = false;
  let breathOn = false;
  let breathDucking = false;
  let breathNoiseDucking = false;
  let breathStartedMs = 0;
  /** @type {number[]} */
  let breathTimers = [];
  const CLOCK_TIMER_PRESETS = [0, 1, 2, 5, 10, 15, 20, 30, 40, 60];
  let clockTimerPresetIdx = 0;
  let clockTimerEndMs = 0;
  let clockTimerRinging = false;
  let clockTimerDucking = false;
  let clockTimerNoiseDucking = false;
  let clockHandPreviewing = false;
  /** @type {number | undefined} */
  let clockTimerTickId;
  /** @type {number | undefined} */
  let clockTimerAlarmInterval;
  /** @type {number | undefined} */
  let clockTimerAlarmStopTimer;
  /** @type {number | undefined} */
  let clockCrownHideTimer;
  /** @type {number | undefined} */
  let clockCrownWheelTimer;
  /** @type {Notification | null} */
  let clockTimerNotification = null;
  let fadingToPause = false;
  /** @type {number | undefined} */
  let playFadeTimer;
  const PLAY_FADE_MS = 200;
  let obsidianNote = '';
  let obsidianHeading = '';

  /** @type {InitSnapshot | null} */
  let initSnapshot = null;
  let serverClockOffsetMs = 0;

  let seeking = false, curDisplayedPos = 0, lastCurLabel = '';
  let curTimeHovering = false, curTimePinned = false, durHovering = false, durPinned = false;
  let pickingFolder = false, applyingFolder = false, plExpanded = false, hideInactive = false;
  /** @type {number | undefined} */
  let toastTimer;
  let resetArmed = false;
  /** @type {number | undefined} */
  let resetArmTimer;
  /** @type {number | undefined} */
  let chimeNextTimer;
  /** @type {number | undefined} */
  let chimeHideTimer;
  /** @type {number | undefined} */
  let duckTimer;
  /** @type {number | undefined} */
  let duckRestoreTimer;
  /** @type {number | undefined} */
  let chimeSoundTimer;
  /** @type {AudioContext | null} */
  let chimeAudioCtx = null;
  /** @type {AudioBufferSourceNode | null} */
  let bgNoiseSrc = null;
  /** @type {GainNode | null} */
  let bgNoiseGain = null;
  /** @type {number | undefined} */
  let bgNoiseStopTimer;
  let sleepEndMs = 0;
  let sleepTotalMs = 0;
  let sleepPreset = '0';
  let sleepEndOfTrack = false;
  /** @type {number | undefined} */
  let sleepTimer;
  /** @type {number | undefined} */
  let sleepTickTimer;
  /** @type {number | undefined} */
  let sleepFadeTimer;

  // =========================================================================
  // Startup
  // =========================================================================

  function init() {
    loadServerClockOffset();
    loadLastTrack();
    loadPrefs();
    loadSleepTimer();
    syncAudioLoopToRadio();
    setVolume(curVolume, false);
    updateModeAndShuffleUI();
    updatePlayUI();
    setSheets(false, false);
    renderDuration();
    renderCurTime(0, 0);
    renderCassetteTape(0);
    setMinimalView(minimalView, false);
    const initCal = calendarOn;
    setAnalogClock(analogClockOn, false);
    setCalendarScale(initCal, false);
    loadObsidianConfig();
    updateReelRTip();
    bindEvents();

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
          snap = { ts: b64Snap.ts, active_track: b64Snap.active_track, tracks: b64Snap.tracks, m: b64Snap.m };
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
    registerOfflineServiceWorker();
  }

  // =========================================================================
  // Playback, Folder Loading & Radio Mode
  // =========================================================================

  function syncRadioLivePos() {
    if (!radioOn || !el.audio.src) return;
    const tr = curIdx >= 0 ? tracks[curIdx] : null;
    const radioTs = getRadioRefTs();
    if (!tr || radioTs === null) return;
    const baseT = getInitTrackOffset(tr);
    const dur = getTrackDuration(curIdx);
    applySeekSec(resolveEffectivePos(baseT, dur, radioTs), false);
  }

  function getTargetAudioVolume() {
    let target = curVolume;
    if (breathDucking) target = Math.min(target, bgNoiseOn ? 0.1 : 0.2);
    if (clockTimerDucking) target = Math.min(target, 0.15);
    return target;
  }

  function cancelPlayFade() {
    clearTimeout(playFadeTimer);
    playFadeTimer = undefined;
    fadingToPause = false;
  }

  function togglePlay() {
    if (!el.audio.src) return;
    const targetVol = getTargetAudioVolume();
    if (el.audio.paused || fadingToPause) {
      const wasPaused = el.audio.paused;
      cancelPlayFade();
      if (radioOn) {
        radioPausedAtMs = 0;
        syncRadioLivePos();
      }
      if (wasPaused) {
        el.audio.volume = 0;
        const p = el.audio.play();
        if (p && typeof p.then === 'function') {
          p.then(() => rampAudioVolume(0, targetVol, PLAY_FADE_MS))
            .catch(() => { el.audio.volume = targetVol; });
        } else {
          rampAudioVolume(0, targetVol, PLAY_FADE_MS);
        }
      } else {
        rampAudioVolume(el.audio.volume, targetVol, PLAY_FADE_MS);
      }
    } else {
      cancelPlayFade();
      if (targetVol <= 0.01) {
        el.audio.pause();
        return;
      }
      fadingToPause = true;
      rampAudioVolume(el.audio.volume, 0, PLAY_FADE_MS);
      playFadeTimer = window.setTimeout(() => {
        playFadeTimer = undefined;
        fadingToPause = false;
        el.audio.pause();
        el.audio.volume = getTargetAudioVolume();
      }, PLAY_FADE_MS + 10);
    }
  }

  /** @param {number} dir */
  function getNextTrackIndex(dir) {
    if (!tracks.length) return -1;
    if (shuffleOn) {
      let pool = tracks.map((_, i) => i).filter((i) => isTrackActive(tracks[i]) && i !== curIdx);
      if (!pool.length) pool = tracks.map((_, i) => i).filter((i) => isTrackActive(tracks[i]));
      return pool.length ? pool[Math.floor(Math.random() * pool.length)] : -1;
    }
    const step = dir >= 0 ? 1 : -1;
    const start = curIdx >= 0 ? curIdx : (step > 0 ? -1 : 0);
    for (let i = 1; i <= tracks.length; i++) {
      const idx = (start + step * i + tracks.length * 100) % tracks.length;
      if (isTrackActive(tracks[idx])) return idx;
    }
    return -1;
  }

  /**
   * @param {number} dir
   * @param {boolean} shouldPlay
   */
  function stepTrack(dir, shouldPlay) {
    const n = getNextTrackIndex(dir);
    if (n >= 0) selectTrack(n, shouldPlay, mode === MODE_RANDOM_PLUS);
  }

  function pickRandomTrackAndPos(shouldPlay = true) {
    const pool = tracks.map((_, i) => i).filter((i) => isTrackActive(tracks[i]));
    if (!pool.length) return;
    const targetIdx = pool[Math.floor(Math.random() * pool.length)];
    selectTrack(targetIdx, shouldPlay, true);
  }

  /** @param {number} duration */
  function computeRandomPos(duration) {
    if (!Number.isFinite(duration) || duration <= 2) return 1;
    const maxS = duration - 300;
    return maxS >= 1
      ? Math.floor(1 + Math.random() * maxS)
      : clamp(Math.floor(1 + Math.random() * (duration - 1)), 1, duration - 1);
  }

  /** @param {File | null} file */
  function setAudioFile(file) {
    if (currentAudioUrl) { URL.revokeObjectURL(currentAudioUrl); currentAudioUrl = null; }
    if (file) { currentAudioUrl = URL.createObjectURL(file); el.audio.src = currentAudioUrl; }
    else el.audio.removeAttribute('src');
  }

  /**
   * @param {number} index
   * @param {boolean} shouldPlay
   * @param {boolean} [randomStart]
   */
  function selectTrack(index, shouldPlay, randomStart = false) {
    if (index < 0 || index >= tracks.length) return;
    cancelPlayFade();
    el.audio.volume = getTargetAudioVolume();
    const prevIdx = curIdx;
    if (!applyingFolder && prevIdx >= 0 && prevIdx !== index) {
      saveLastTrack(tracks[prevIdx].id, el.audio.currentTime || 0);
    }

    curIdx = index;
    curTimePinned = false;
    durPinned = false;

    const tr = tracks[index];
    if (progressCache[tr.id]?.a === false) {
      progressCache[tr.id].a = true;
      updateCountUI();
    }
    const sv = progressCache[tr.id];
    const origTs = getRadioRefTs();
    const hasRadio = radioOn && origTs !== null;
    const savedT = sv?.t > 0 ? sv.t : 0;
    const savedD = getTrackDuration(index);
    const baseT = hasRadio ? getInitTrackOffset(tr) : savedT;
    const initPos = (!randomStart && (hasRadio || savedT > 0))
      ? resolveEffectivePos(baseT, savedD, origTs)
      : 0;

    setAudioFile(tr.file);
    syncAudioLoopToRadio();
    el.audio.playbackRate = curSpeed;
    el.audio.volume = curVolume;
    el.title.textContent = stripExtension(tr.name);
    setTip(el.title, `${tr.name} · Hold: Copy`);
    renderCurTime(initPos, savedD);
    updateSeekUI(savedD > 0 ? (initPos / savedD) * 1000 : 0);
    renderDuration();

    if ('mediaSession' in navigator) {
      try {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: stripExtension(tr.name),
          artist: `${curIdx + 1} / ${tracks.length}`,
          album: 'Offline Tape Player'
        });
      } catch {}
    }

    el.audio.onloadedmetadata = () => {
      if (Number.isFinite(el.audio.duration) && el.audio.duration > 0) {
        tr.duration = round1(el.audio.duration);
      }
      renderDuration();
      const pos = randomStart
        ? computeRandomPos(el.audio.duration)
        : (hasRadio
          ? resolveEffectivePos(getInitTrackOffset(tr), el.audio.duration, origTs)
          : (savedT > 0 ? resolveEffectivePos(savedT, el.audio.duration, origTs) : (el.audio.currentTime || 0)));
      el.audio.currentTime = pos;
      renderCurTime(pos, el.audio.duration);
      updateSeekUI(el.audio.duration > 0 ? (pos / el.audio.duration) * 1000 : 0);
      if (!applyingFolder) saveLastTrack(tr.id, pos);
      updatePlaylistItem(index);
      syncMediaPosition();
      syncLayout();
      if (shouldPlay) el.audio.play().catch(() => {});
    };

    if (prevIdx >= 0 && prevIdx !== index) updatePlaylistItem(prevIdx);
    updatePlaylistItem(index);
    renderTapeArc();
  }

  function stopProbing() {
    probeRunId++;
    for (const p of probeAudios) { p.onloadedmetadata = p.onerror = null; p.src = ''; }
    probeAudios = [];
  }

  function probeDurations() {
    stopProbing();
    const runId = probeRunId;
    const queue = tracks.map((_, i) => i).filter((i) => !(tracks[i].duration > 0));
    if (!queue.length) return;

    let cursor = 0;
    const concurrency = Math.min(3, queue.length);
    for (let w = 0; w < concurrency; w++) {
      const p = new Audio();
      p.preload = 'metadata';
      probeAudios.push(p);
      /** @type {string | null} */
      let tmpUrl = null;

      const step = () => {
        if (runId !== probeRunId || cursor >= queue.length) { p.onloadedmetadata = p.onerror = null; p.src = ''; return; }
        const idx = queue[cursor++];
        const tr = tracks[idx];
        tmpUrl = URL.createObjectURL(tr.file);

        const done = () => {
          p.onloadedmetadata = p.onerror = null;
          p.src = '';
          if (tmpUrl) { URL.revokeObjectURL(tmpUrl); tmpUrl = null; }
          step();
        };

        p.onloadedmetadata = () => {
          if (runId === probeRunId && Number.isFinite(p.duration) && p.duration > 0) {
            tr.duration = round1(p.duration);
            updatePlaylistItem(idx);
            renderTapeArc();
            if (idx === curIdx) { renderDuration(); renderCurTime(); }
          }
          done();
        };
        p.onerror = done;
        p.src = tmpUrl;
      };
      step();
    }
  }

  /** @param {string} [rawB64] */
  async function writeStateB64File(rawB64) {
    const payload = rawB64 || buildRawStateBase64(getSyncedNowMs());
    if (activeDirHandle?.getFileHandle) {
      try {
        const fh = await activeDirHandle.getFileHandle('_state.b64', { create: true });
        const w = await fh.createWritable();
        await w.write(payload);
        await w.close();
        return true;
      } catch {}
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([payload], { type: 'text/plain;charset=utf-8' }));
    a.download = '_state.b64';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    return false;
  }

  /**
   * @param {Iterable<File | CollectedFile>} files
   * @param {{ folderName?: string, dirHandle?: any }} [opts]
   */
  async function applyFiles(files, opts = {}) {
    /** @type {File[]} */
    const aud = [];
    /** @type {File | null} */
    let stateFile = null;
    /** @type {File | null} */
    let aboutFile = null;
    let folderName = opts.folderName || '';

    for (const item of files) {
      const f = 'file' in item ? item.file : item;
      const rel = (('relPath' in item ? item.relPath : '') || f?.webkitRelativePath || '').replace(/^\/+/, '');
      if (!folderName && rel.includes('/')) folderName = rel.slice(0, rel.indexOf('/'));
      const fn = (f?.name || '').toLowerCase();
      const dot = fn.lastIndexOf('.');
      const isRoot = !rel || !rel.includes('/') || (rel.indexOf('/') === rel.lastIndexOf('/') && rel.startsWith(folderName + '/'));

      if (fn === '_state.b64' && (!stateFile || isRoot)) stateFile = f;
      else if (fn === '_about.md' && (!aboutFile || isRoot)) aboutFile = f;
      else if (dot > 0 && ALLOWED_EXTS.has(fn.slice(dot + 1))) aud.push(f);
    }

    if (!aud.length) {
      el.sub.textContent = '0';
      if (el.launcher.classList.contains('hidden')) showToast('No audio files found');
      return;
    }

    applyingFolder = true;
    try {
      activeDirHandle = opts.dirHandle || null;
      aboutMdText = aboutFile ? await aboutFile.text().catch(() => null) : null;

      el.audio.pause();
      curIdx = -1;
      loadLastTrack();
      const prevLocalMask = initSnapshot?.m || '';

      const urlSnap = consumeUrlHashSession();
      const radioSelected = mode === MODE_RADIO;
      let foundHashOrState = Boolean(urlSnap);
      let generatedNewRadioState = false;

      if (!urlSnap && stateFile) {
        const txt = (await stateFile.text().catch(() => '')).trim();
        const snap = parseRawStateBase64(txt);
        if (snap) {
          foundHashOrState = true;
          setTapeInit(snap.b64, snap, { autoRadio: radioSelected });
          for (const [id, off] of Object.entries(snap.tracks)) {
            if (!radioSelected && activeTrackId && id === activeTrackId) continue;
            progressCache[id] = { t: off, a: progressCache[id]?.a !== false };
          }
          if (snap.active_track && (radioOn || !activeTrackId)) {
            saveLastTrack(snap.active_track, Number(snap.tracks[snap.active_track]) || 0);
          }
        }
      }

      if (!foundHashOrState && initSnapshot) {
        for (const [id, off] of Object.entries(initSnapshot.tracks || {})) {
          if (!progressCache[id]) progressCache[id] = { t: off, a: true };
        }
        if (initSnapshot.active_track && !activeTrackId) {
          saveLastTrack(initSnapshot.active_track, Number(initSnapshot.tracks?.[initSnapshot.active_track]) || 0);
        }
      }

      if (!foundHashOrState && (radioSelected || !initSnapshot)) {
        const freshB64 = buildRawStateBase64(getSyncedNowMs());
        const freshSnap = parseRawStateBase64(freshB64);
        if (freshSnap) {
          setTapeInit(freshSnap.b64, freshSnap, { autoRadio: radioSelected });
          if (radioSelected) generatedNewRadioState = true;
        }
      }

      stopProbing();
      setAudioFile(null);
      aud.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

      el.folderLbl.textContent = folderName;
      el.pickBtn.classList.toggle('has-folder', Boolean(folderName));
      setTip(el.pickBtn, (folderName ? `Select Folder · ${folderName}` : 'Select Folder') + ' · Hold: Save _state.b64');

      trackIndexById = {};
      tracks = aud.map((f, idx) => {
        const id = hashTrackName(f.name);
        trackIndexById[id] = idx;
        return { id, name: f.name, file: f, duration: 0 };
      });
      const maskToApply = initSnapshot?.m || (!urlSnap ? prevLocalMask : '');
      if (maskToApply) {
        applyInactiveMask(maskToApply);
        if (initSnapshot && !initSnapshot.m) syncMaskToTapeInit();
      }

      el.launcher.classList.add('hidden');
      setSheets(false, false);
      renderPlaylist();
      probeDurations();
      syncLayout();
      if (bgNoiseOn) setBgNoise(true, { persist: false, silent: true });

      let idx = (activeTrackId && trackIndexById[activeTrackId] !== undefined) ? trackIndexById[activeTrackId] : -1;
      if (idx < 0 || !isTrackActive(tracks[idx])) idx = getNextTrackIndex(1);

      const keepLastPos = !radioOn && Boolean(activeTrackId && initSnapshot?.active_track === activeTrackId && idx >= 0 && tracks[idx]?.id === activeTrackId);
      if (idx >= 0) selectTrack(idx, true, mode === MODE_RANDOM_PLUS && !keepLastPos);
      if (!initSnapshot && tracks.length > 0) {
        const freshB64 = buildRawStateBase64(getSyncedNowMs());
        const freshSnap = parseRawStateBase64(freshB64);
        if (freshSnap) setTapeInit(freshSnap.b64, freshSnap, { autoRadio: false });
      }

      if ((urlSnap || generatedNewRadioState) && initSnapshot) {
        const savedDirectly = await writeStateB64File(encodeInitSnapshotB64(initSnapshot));
        showToast(savedDirectly ? '_state.b64 saved' : '_state.b64 downloaded');
      }
    } finally {
      setTimeout(() => { applyingFolder = false; }, 0);
    }
  }

  /** @param {DataTransfer | null} dataTransfer */
  async function handleFileDrop(dataTransfer) {
    const items = Array.from(dataTransfer?.items || []);
    const entries = items.map((it) => it.webkitGetAsEntry?.()).filter(Boolean);
    const fallbackFiles = Array.from(dataTransfer?.files || []);
    const firstItem = /** @type {any} */ (items[0]);
    const handlePromise = (entries.length === 1 && entries[0]?.isDirectory && typeof firstItem?.getAsFileSystemHandle === 'function')
      ? firstItem.getAsFileSystemHandle().catch(() => null)
      : null;

    /** @type {CollectedFile[]} */
    const collected = [];
    if (entries.length) {
      for (const entry of entries) await readEntryFiles(entry, '', collected);
    } else {
      collected.push(...fallbackFiles.map((file) => ({ file })));
    }
    if (!collected.length) return;

    const dirHandle = handlePromise ? await handlePromise : null;
    const folderName = (entries.length === 1 && entries[0]?.isDirectory) ? entries[0].name : '';
    applyFiles(collected, {
      folderName,
      dirHandle: dirHandle?.kind === 'directory' ? dirHandle : null
    });
  }

  async function openFolder() {
    const picker = /** @type {any} */ (window).showDirectoryPicker;
    if (typeof picker === 'function') {
      pickingFolder = true;
      try {
        const handle = await picker({ mode: 'readwrite' });
        pickingFolder = false;
        /** @type {CollectedFile[]} */
        const collected = [];
        await collectDirFiles(handle, '', collected);
        applyFiles(collected, { folderName: handle.name, dirHandle: handle });
        return;
      } catch (err) {
        pickingFolder = false;
        if (err instanceof Error && err.name === 'AbortError') return;
      }
    }
    pickingFolder = true;
    el.folderIn.value = '';
    el.folderIn.click();
  }

  function syncToRadioSnapshotTrack(shouldPlay = null) {
    const snapActiveId = initSnapshot?.active_track || null;
    const radioTs = getRadioRefTs();
    if (!snapActiveId || radioTs === null) return false;

    const targetIdx = trackIndexById[snapActiveId];
    if (targetIdx === undefined || targetIdx < 0 || !tracks[targetIdx]) return false;

    const playNow = shouldPlay !== null ? shouldPlay : (!el.audio.paused || !el.audio.src);
    if (targetIdx !== curIdx) {
      selectTrack(targetIdx, playNow, false);
    } else if (el.audio.src) {
      const baseT = getInitTrackOffset(tracks[targetIdx]);
      const dur = getTrackDuration(targetIdx);
      applySeekSec(resolveEffectivePos(baseT, dur, radioTs), false);
      if (playNow && el.audio.paused) el.audio.play().catch(() => {});
    }
    return true;
  }

  async function activateRadioMode() {
    const wasUninitialized = !initSnapshot;
    if (!initSnapshot) {
      const rawB64 = buildRawStateBase64(getSyncedNowMs());
      setTapeInit(rawB64, parseRawStateBase64(rawB64));
    }
    setMode(MODE_RADIO);

    const tr = curIdx >= 0 ? tracks[curIdx] : null;
    const radioTs = getRadioRefTs();
    if (tr && el.audio.src && radioTs !== null) {
      const baseT = getInitTrackOffset(tr);
      const dur = getTrackDuration(curIdx);
      applySeekSec(resolveEffectivePos(baseT, dur, radioTs), false);
      if (el.audio.paused) el.audio.play().catch(() => {});
    } else {
      const synced = syncToRadioSnapshotTrack(true);
      if (!synced && el.audio.src && el.audio.paused) el.audio.play().catch(() => {});
    }

    if (wasUninitialized && tracks.length > 0 && initSnapshot) {
      const savedDirectly = await writeStateB64File(encodeInitSnapshotB64(initSnapshot));
      showToast(savedDirectly ? '_state.b64 saved' : '_state.b64 downloaded');
    }
  }

  // =========================================================================
  // Session, State Persistence & Clock Sync
  // =========================================================================

  /** @type {SessionSnapshot | null} */
  let pendingPasteSnap = null;

  function closePastePrompt() {
    pendingPasteSnap = null;
    el.pastePrompt?.classList.remove('open');
  }

  /**
   * @param {SessionSnapshot | null} snap
   * @param {{ enableRadio?: boolean }} [opts]
   */
  function applySessionSnapshot(snap, { enableRadio = false } = {}) {
    if (!snap) return;
    for (const [id, off] of Object.entries(snap.tracks || {})) {
      progressCache[id] = { t: off, a: progressCache[id]?.a !== false };
    }
    setTapeInit(snap.b64, snap, { autoRadio: Boolean(enableRadio) });
    if (!enableRadio && mode === MODE_RADIO) {
      setMode(MODE_NORMAL);
    }
    const preferredId = snap.active_track || (enableRadio ? activeTrackId : null);
    if (preferredId) {
      const off = Number(snap.tracks?.[preferredId] ?? progressCache[preferredId]?.t ?? 0) || 0;
      saveLastTrack(preferredId, off);
    }
    if (tracks.length > 0) {
      applyInactiveMask(snap.m || '');
      const targetId = (preferredId && trackIndexById[preferredId] !== undefined)
        ? preferredId
        : ((activeTrackId && trackIndexById[activeTrackId] !== undefined)
          ? activeTrackId
          : Object.keys(snap.tracks || {}).find((id) => trackIndexById[id] !== undefined));
      const nextIdx = targetId !== undefined ? trackIndexById[targetId] : (curIdx >= 0 ? curIdx : 0);
      if (nextIdx >= 0) {
        selectTrack(nextIdx, !el.audio.paused || !el.audio.src, false);
      }
      tracks.forEach((_, i) => updatePlaylistItem(i));
      updateCountUI();
    }
    showToast(enableRadio ? 'Session applied · Radio on' : 'Session applied');
  }

  /** @param {string} rawText */
  function openPastePrompt(rawText) {
    const snap = parseRawStateBase64(rawText);
    if (!snap) {
      showToast('Invalid session hash');
      return false;
    }
    pendingPasteSnap = snap;
    const trackCount = Object.keys(snap.tracks || {}).length;
    const tsLabel = snap.ts > 0 ? new Date(snap.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '--:--';
    if (el.pastePromptMeta) el.pastePromptMeta.textContent = `${trackCount} tr · ${tsLabel}`;
    if (el.pasteRadioChk) el.pasteRadioChk.checked = true;
    el.pastePrompt?.classList.add('open');
    return true;
  }

  function buildInactiveMask() {
    let mask = 0n;
    for (let i = 0; i < tracks.length; i++) {
      if (!isTrackActive(tracks[i])) mask |= 1n << BigInt(i);
    }
    return mask > 0n ? mask.toString(36) : '';
  }

  /** @param {string} str */
  function parseBase36BigInt(str) {
    if (!str || typeof str !== 'string') return 0n;
    let res = 0n;
    for (const ch of str.trim().toLowerCase()) {
      const d = parseInt(ch, 36);
      if (!Number.isFinite(d) || d < 0) return 0n;
      res = res * 36n + BigInt(d);
    }
    return res;
  }

  /** @param {string} maskStr */
  function applyInactiveMask(maskStr) {
    const mask = parseBase36BigInt(maskStr);
    for (let i = 0; i < tracks.length; i++) {
      const id = tracks[i].id;
      const isInactive = ((mask >> BigInt(i)) & 1n) === 1n;
      if (isInactive && i !== curIdx) {
        progressCache[id] = { t: progressCache[id]?.t || 0, a: false };
      } else if (progressCache[id]) {
        progressCache[id].a = true;
      }
    }
  }

  /** @param {InitSnapshot} snap */
  function serializeInitSnapshot(snap) {
    /** @type {Record<string, any>} */
    const payload = { t: snap.tracks, ts: snap.ts };
    if (snap.active_track) payload.a = snap.active_track;
    if (snap.m) payload.m = snap.m;
    return payload;
  }

  /** @param {InitSnapshot | null} snap */
  function encodeInitSnapshotB64(snap) {
    return snap ? encodeBase64Url(JSON.stringify(serializeInitSnapshot(snap))) : '';
  }

  /**
   * @param {unknown} obj
   * @returns {InitSnapshot | null}
   */
  function normalizeSnapshotObj(obj) {
    if (!isObj(obj)) return null;
    const ts = Number(obj.ts) || 0;
    const rawActive = obj.a ?? obj.active_track;
    const activeTrack = typeof rawActive === 'string' && rawActive ? rawActive : null;
    /** @type {Record<string, number>} */
    const tracksMap = {};
    const rawTracks = obj.t ?? obj.tracks;
    if (isObj(rawTracks)) {
      for (const [id, val] of Object.entries(rawTracks)) {
        const t = Array.isArray(val) ? Number(val[0]) : (isObj(val) ? Number(val.t) : Number(val));
        if (Number.isFinite(t) && t >= 0) tracksMap[id] = round1(t);
      }
    }
    const m = typeof obj.m === 'string' && obj.m ? obj.m : undefined;
    return { ts, active_track: activeTrack, tracks: tracksMap, m };
  }

  function syncMaskToTapeInit() {
    if (!initSnapshot) return;
    initSnapshot.m = buildInactiveMask() || undefined;
    storage.setJson(KEYS.init, serializeInitSnapshot(initSnapshot));
  }

  function buildRawStateBase64(ts = getSyncedNowMs()) {
    /** @type {Record<string, number>} */
    const map = {};
    for (const [id, v] of Object.entries(progressCache)) {
      if (!v || !Number.isFinite(v.t)) continue;
      map[id] = round1(Math.max(0, v.t));
    }
    let curTrackId = activeTrackId || null;
    if (curIdx >= 0 && tracks[curIdx]) {
      curTrackId = tracks[curIdx].id;
      if (el.audio.src && Number.isFinite(el.audio.currentTime)) {
        map[curTrackId] = round1(Math.max(0, el.audio.currentTime));
      }
    }
    const m = buildInactiveMask();
    /** @type {Record<string, any>} */
    const payload = { t: map, ts: Math.round(ts) };
    if (curTrackId) payload.a = curTrackId;
    if (m) payload.m = m;
    return encodeBase64Url(JSON.stringify(payload));
  }

  /** @param {string} raw */
  function extractRawBase64(raw) {
    if (!raw || typeof raw !== 'string') return '';
    let s = raw.trim();
    const hashIdx = s.indexOf('#s=');
    if (hashIdx >= 0) s = s.slice(hashIdx + 3).split('&')[0].trim();
    else if (s.startsWith('s=')) s = s.slice(2).split('&')[0].trim();
    return s;
  }

  /**
   * @param {string} raw
   * @returns {SessionSnapshot | null}
   */
  function parseRawStateBase64(raw) {
    const b64 = extractRawBase64(raw);
    if (!b64) return null;
    try {
      const snap = normalizeSnapshotObj(JSON.parse(decodeBase64Url(b64)));
      return snap ? { b64, ...snap } : null;
    } catch {
      return null;
    }
  }

  /**
   * @param {string} rawOrB64
   * @param {InitSnapshot | SessionSnapshot | null} [parsedSnapshot]
   * @param {{ autoRadio?: boolean }} [opts]
   */
  function setTapeInit(rawOrB64, parsedSnapshot, { autoRadio = false } = {}) {
    const snap = parsedSnapshot || parseRawStateBase64(rawOrB64);
    if (!snap) {
      initSnapshot = null;
      storage.del(KEYS.init);
      return;
    }
    initSnapshot = { ts: snap.ts, active_track: snap.active_track || null, tracks: snap.tracks, m: snap.m };
    storage.setJson(KEYS.init, serializeInitSnapshot(initSnapshot));
    if (autoRadio && mode !== MODE_RADIO) {
      setMode(MODE_RADIO);
    }
  }

  function consumeUrlHashSession() {
    if (!location.hash.startsWith('#s=')) return null;
    const snap = parseRawStateBase64(location.hash);
    stripUrlHash();
    if (!snap) return null;
    setTapeInit(snap.b64, snap, { autoRadio: true });
    for (const [id, off] of Object.entries(snap.tracks)) {
      progressCache[id] = { t: off, a: progressCache[id]?.a !== false };
    }
    if (snap.active_track) {
      const off = Number(snap.tracks[snap.active_track]) || 0;
      saveLastTrack(snap.active_track, off);
    }
    return snap;
  }

  /**
   * @param {string | null} id
   * @param {number} offsetSec
   */
  function saveLastTrack(id, offsetSec) {
    if (!id) {
      activeTrackId = null;
      activeTrackOffset = 0;
      storage.del(KEYS.last);
      return;
    }
    const off = round1(Math.max(0, Number(offsetSec) || 0));
    activeTrackId = id;
    activeTrackOffset = off;
    if (!progressCache[id]) progressCache[id] = { t: off, a: true };
    else progressCache[id].t = off;
    storage.setJson(KEYS.last, [id, off]);
  }

  function loadLastTrack() {
    const raw = storage.getJson(KEYS.last);
    if (Array.isArray(raw) && typeof raw[0] === 'string') {
      activeTrackId = raw[0];
      activeTrackOffset = Math.max(0, Number(raw[1]) || 0);
      if (activeTrackId) {
        progressCache[activeTrackId] = { t: activeTrackOffset, a: true };
      }
    } else {
      activeTrackId = null;
      activeTrackOffset = 0;
    }
  }

  function savePrefs() {
    storage.setJson(KEYS.prefs, { vol: isMuted ? preMuteVol : curVolume, mode, shuffle: !!shuffleOn, loop: !!loopOn, chime: !!chimeOn, noise: !!bgNoiseOn, noiseVol: bgNoiseVol, beta: !!betaOn, minimal: !!minimalView, clock: !!analogClockOn, cal: !!calendarOn });
  }

  function loadPrefs() {
    const p = storage.getJson(KEYS.prefs);
    if (!isObj(p)) return;
    curVolume = Number.isFinite(Number(p.vol)) ? Number(p.vol) : 1;
    if ([MODE_NORMAL, MODE_RANDOM_PLUS, MODE_RADIO].includes(Number(p.mode))) {
      mode = Number(p.mode);
    }
    shuffleOn = Boolean(p.shuffle);
    loopOn = Boolean(p.loop);
    radioOn = mode === MODE_RADIO;
    chimeOn = Boolean(p.chime);
    bgNoiseOn = Boolean(p.noise);
    if (Number.isFinite(Number(p.noiseVol))) bgNoiseVol = clamp(Number(p.noiseVol), 0.05, 1);
    minimalView = Boolean(p.minimal);
    analogClockOn = Boolean(p.clock);
    calendarOn = Boolean(p.cal);
  }

  function loadServerClockOffset() {
    const raw = storage.get(KEYS.clockOffset);
    if (raw === null) return;
    const saved = Number(raw);
    if (Number.isFinite(saved)) serverClockOffsetMs = Math.round(saved);
  }

  /** @param {number} val */
  function saveServerClockOffset(val) {
    if (!Number.isFinite(val)) return;
    serverClockOffsetMs = Math.round(val);
    storage.set(KEYS.clockOffset, String(serverClockOffsetMs));
  }

  async function syncServerClockOffset() {
    if (navigator.onLine === false || !['http:', 'https:'].includes(location.protocol)) return;
    try {
      const baseUrl = location.href.split('#')[0];
      const t0 = performance.now();
      let res = await fetch(baseUrl, { method: 'HEAD', cache: 'no-store' });
      let t1 = performance.now();
      let hdr = res.headers.get('Date');
      let parsed = hdr ? Date.parse(hdr) : NaN;
      if (!Number.isFinite(parsed)) {
        res = await fetch(baseUrl, { method: 'GET', cache: 'no-store' });
        t1 = performance.now();
        hdr = res.headers.get('Date');
        parsed = hdr ? Date.parse(hdr) : NaN;
      }
      if (!Number.isFinite(parsed)) return;
      const estimatedServerNow = parsed + (t1 - t0) / 2;
      saveServerClockOffset(estimatedServerNow - Date.now());
    } catch {}
  }

  function getSyncedNowMs() {
    return Date.now() + serverClockOffsetMs;
  }

  function getRadioRefTs() {
    return initSnapshot && initSnapshot.ts > 0 ? initSnapshot.ts : null;
  }

  /** @param {Track | null} track */
  function getInitTrackOffset(track) {
    if (!track) return 0;
    if (initSnapshot) {
      if (initSnapshot.tracks && Object.hasOwn(initSnapshot.tracks, track.id)) {
        return Math.max(0, Number(initSnapshot.tracks[track.id]) || 0);
      }
      return 0;
    }
    if (progressCache[track.id] && Number.isFinite(progressCache[track.id].t)) {
      return Math.max(0, progressCache[track.id].t);
    }
    return 0;
  }

  /**
   * @param {number} savedTime
   * @param {number} duration
   * @param {number | null} [refTs]
   */
  function resolveEffectivePos(savedTime, duration, refTs) {
    const baseT = Math.max(0, Number(savedTime) || 0);
    const ts = refTs !== undefined ? refTs : getRadioRefTs();
    const isRadio = Boolean(radioOn && ts !== null && ts > 0);
    const computedShift = isRadio && ts !== null ? Math.max(0, (getSyncedNowMs() - ts) / 1000) : 0;
    return clampPlaybackPos(baseT + computedShift, Number(duration), isRadio);
  }

  function disarmSessionReset() {
    resetArmed = false;
    clearTimeout(resetArmTimer);
    resetArmTimer = undefined;
    if (el.resetSessionBtn) {
      el.resetSessionBtn.classList.remove('armed');
      setTip(el.resetSessionBtn, 'Reset Session (Cmd/Ctrl+X)');
    }
  }

  function resetSession() {
    disarmSessionReset();
    progressCache = {};
    saveLastTrack(null, 0);
    setTapeInit('', null);
    stripUrlHash();
    if (mode === MODE_RADIO) setMode(MODE_NORMAL);
    if (curIdx >= 0 && tracks[curIdx] && el.audio.src) {
      applySeekSec(0, false);
    }
    tracks.forEach((_, i) => updatePlaylistItem(i));
    updateCountUI();
    showToast('Session cleared');
  }

  function triggerSessionReset(viaKey = false) {
    if (resetArmed) {
      resetSession();
      return;
    }
    resetArmed = true;
    if (el.resetSessionBtn) {
      el.resetSessionBtn.classList.add('armed');
      setTip(el.resetSessionBtn, 'Click again to clear session');
    }
    showToast(viaKey ? 'Press Cmd/Ctrl+X again to clear' : 'Click again to clear session');
    clearTimeout(resetArmTimer);
    resetArmTimer = window.setTimeout(disarmSessionReset, 2500);
  }

  function persistCurrentProgress() {
    if (curIdx >= 0 && tracks[curIdx] && el.audio.src && Number.isFinite(el.audio.currentTime)) {
      saveLastTrack(tracks[curIdx].id, el.audio.currentTime);
    }
  }

  // =========================================================================
  // Player UI, Playlist, Chime & Background Noise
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

  // =========================================================================
  function renderTapeArc() {
    const svg = el.tapeArcSvg;
    if (!svg || !el.playerCard) return;
    const rect = el.playerCard.getBoundingClientRect();
    const w = Math.round(rect.width) + 8;
    const h = Math.round(rect.height) + 4;
    if (w <= 20 || h <= 20) return;

    const activeItems = tracks
      .map((tr, idx) => ({ tr, idx }))
      .filter(({ tr }) => isTrackActive(tr));

    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    if (!activeItems.length) {
      svg.innerHTML = '';
      return;
    }

    const r = 17;
    const x0 = 1.5, x1 = w - 1.5, y0 = 1.5, y1 = h - 1;
    const d = `M ${x0} ${y1} L ${x0} ${y0 + r} A ${r} ${r} 0 0 1 ${x0 + r} ${y0} L ${x1 - r} ${y0} A ${r} ${r} 0 0 1 ${x1} ${y0 + r} L ${x1} ${y1}`;

    const totalLen = (y1 - (y0 + r)) * 2 + (x1 - r - (x0 + r)) + Math.PI * r;
    const count = activeItems.length;
    const gap = count > 1 ? Math.min(8, Math.max(3, totalLen / (count * 6))) : 0;
    const usable = Math.max(1, totalLen - gap * (count - 1));

    const knownDurs = activeItems.map(({ idx }) => getTrackDuration(idx));
    const totalDur = knownDurs.reduce((acc, v) => acc + v, 0);
    const knownCount = knownDurs.filter((v) => v > 0).length;
    const avgDur = knownCount > 0 ? totalDur / knownCount : 1;
    const weights = knownDurs.map((v) => (v > 0 ? v : avgDur));
    const totalW = weights.reduce((acc, v) => acc + v, 0) || 1;

    const durLabel = totalDur > 0
      ? (knownCount < count ? `~${formatTime(totalDur)}` : formatTime(totalDur))
      : '--:--';
    const totalTip = `${count} tr · ${durLabel}`;

    let offset = 0;
    const visParts = [];
    const hitParts = [];
    for (let i = 0; i < count; i++) {
      const { tr, idx } = activeItems[i];
      const segLen = Math.max(2, (weights[i] / totalW) * usable);
      const cls = idx === curIdx ? 'tape-arc-seg current' : 'tape-arc-seg';
      const dash = `${segLen.toFixed(2)} ${(totalLen + 10).toFixed(2)}`;
      const dashOff = (-offset).toFixed(2);
      visParts.push(
        `<path class="${cls}" data-seg-idx="${idx}" d="${d}" stroke-dasharray="${dash}" stroke-dashoffset="${dashOff}"/>`
      );
      const trDur = knownDurs[i] > 0 ? ` (${formatCompactDuration(knownDurs[i])})` : '';
      const segTip = `${stripExtension(tr.name)}${trDur} · ${totalTip} · Hold: Compact Playlist`;
      hitParts.push(
        `<path class="tape-arc-hit" data-idx="${idx}" data-tip="${escapeHtml(segTip)}" d="${d}" stroke-dasharray="${dash}" stroke-dashoffset="${dashOff}"/>`
      );
      offset += segLen + gap;
    }

    svg.innerHTML = visParts.join('') + hitParts.join('');
    if (plExpanded) updatePlaylistExpandUI();
  }

  function syncLayout() {
    const h = Math.round(el.playerCard.getBoundingClientRect().height);
    if (h > 0) el.app.style.setProperty('--player-h', h + 'px');
    renderTapeArc();
  }

  function updatePlaylistExpandUI() {
    el.plSheet.classList.toggle('expanded', plExpanded);
    if (plExpanded) {
      let totalActiveSec = 0;
      for (let i = 0; i < tracks.length; i++) {
        if (isTrackActive(tracks[i])) totalActiveSec += getTrackDuration(i);
      }
      el.plExpandBtn.textContent = totalActiveSec > 0 ? formatCompactDuration(totalActiveSec) : '';
      setTip(el.plExpandBtn, totalActiveSec > 0 ? formatTime(totalActiveSec) : '');
    } else {
      el.plExpandBtn.innerHTML = ICONS.down;
      setTip(el.plExpandBtn, 'Close Playlist');
    }
  }

  function cancelAudioDuck() {
    clearInterval(duckTimer);
    duckTimer = undefined;
    clearTimeout(duckRestoreTimer);
    duckRestoreTimer = undefined;
    clearTimeout(chimeSoundTimer);
    chimeSoundTimer = undefined;
    el.audio.volume = curVolume;
  }

  /**
   * @param {number} fromVol
   * @param {number} toVol
   * @param {number} ms
   */
  function rampAudioVolume(fromVol, toVol, ms) {
    clearInterval(duckTimer);
    duckTimer = undefined;
    if (ms <= 0) {
      el.audio.volume = clamp(toVol, 0, 1);
      return;
    }
    const start = performance.now();
    const tick = () => {
      const p = clamp((performance.now() - start) / ms, 0, 1);
      const eased = 0.5 - 0.5 * Math.cos(Math.PI * p);
      el.audio.volume = clamp(fromVol + (toVol - fromVol) * eased, 0, 1);
      if (p >= 1) {
        clearInterval(duckTimer);
        duckTimer = undefined;
      }
    };
    tick();
    duckTimer = window.setInterval(tick, 25);
  }

  /** @param {boolean} isFullHour */
  function runChimeAudioSequence(isFullHour) {
    clearTimeout(duckRestoreTimer);
    clearTimeout(chimeSoundTimer);
    const isPlayingMusic = Boolean(el.audio.src && !el.audio.paused && curVolume > 0.01);
    const fadeOutMs = isPlayingMusic ? 1400 : 0;
    const chimeTailMs = isFullHour ? 3800 : 2500;

    if (isPlayingMusic) {
      rampAudioVolume(el.audio.volume, 0, fadeOutMs);
    }

    chimeSoundTimer = window.setTimeout(() => {
      chimeSoundTimer = undefined;
      if (isPlayingMusic) {
        clearInterval(duckTimer);
        duckTimer = undefined;
        el.audio.volume = 0;
      }
      playChimeSound(isFullHour);
    }, fadeOutMs + 80);

    if (isPlayingMusic) {
      duckRestoreTimer = window.setTimeout(() => {
        duckRestoreTimer = undefined;
        rampAudioVolume(el.audio.volume, curVolume, 1500);
      }, fadeOutMs + chimeTailMs);
    }
  }

  /** @type {number | undefined} */
  let analogClockTimer;
  /** @type {number | undefined} */
  let calReadoutTimer;
  let renderedCalKey = '';

  function updateAnalogClock(date = new Date()) {
    if (clockHandPreviewing) return;
    const m = date.getMinutes() + date.getSeconds() / 60;
    const h = (date.getHours() % 12) + m / 60;
    el.clockHandH?.setAttribute('transform', `rotate(${(h * 30).toFixed(1)} 60 60)`);
    el.clockHandM?.setAttribute('transform', `rotate(${(m * 6).toFixed(1)} 60 60)`);
  }

  function stopAnalogClockLoop() {
    clearInterval(analogClockTimer);
    analogClockTimer = undefined;
  }

  function startAnalogClockLoop() {
    stopAnalogClockLoop();
    if (!analogClockOn || document.hidden) return;
    updateAnalogClock();
    analogClockTimer = window.setInterval(updateAnalogClock, 10000);
  }

  function stopBreathHaptics() {
    for (const id of breathTimers) clearTimeout(id);
    breathTimers = [];
  }

  function pulseHaptic(ms = 15) {
    try { if (typeof navigator.vibrate === 'function') navigator.vibrate(ms); } catch {}
  }

  /**
   * @param {'in' | 'out'} phase
   * @param {boolean} [isPre]
   */
  function playBreathCue(phase, isPre = false) {
    try {
      const ctx = getSharedAudioCtx();
      if (!ctx) return;
      const t0 = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      const isIn = phase === 'in';
      const fStart = isIn ? 165 : 130;
      const fEnd = isIn ? 78 : 62;
      const dur = isPre ? 0.07 : (isIn ? 0.105 : 0.125);
      const peak = isPre ? 0.8 : 1.0;
      osc.frequency.setValueAtTime(fStart, t0);
      osc.frequency.exponentialRampToValueAtTime(fEnd, t0 + dur);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.linearRampToValueAtTime(peak, t0 + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + dur + 0.01);
    } catch {}
  }

  function scheduleBreathHaptics() {
    stopBreathHaptics();
    if (!breathOn) return;
    pulseHaptic(20);
    playBreathCue('in', false);
    breathTimers.push(window.setTimeout(() => {
      if (breathOn) {
        pulseHaptic(10);
        playBreathCue('out', true);
      }
    }, 3000));
    breathTimers.push(window.setTimeout(() => {
      if (breathOn) {
        pulseHaptic(16);
        playBreathCue('out', false);
      }
    }, 4000));
    breathTimers.push(window.setTimeout(() => {
      if (breathOn) {
        pulseHaptic(10);
        playBreathCue('in', true);
      }
    }, 9000));
    breathTimers.push(window.setTimeout(() => {
      if (breathOn) scheduleBreathHaptics();
    }, 10000));
  }

  /**
   * @param {boolean} next
   * @param {boolean} [announce]
   */
  function setClockBreath(next, announce = false) {
    breathOn = Boolean(next);
    const ring = el.clockBreathRing;
    const guide = el.clockBreathGuide;
    ring?.classList.remove('breathing');
    guide?.classList.remove('breathing');
    el.clockFace?.classList.toggle('breathing', breathOn);
    el.analogClock?.classList.toggle('breathing', breathOn);
    if (breathOn) {
      try { void ring?.getBoundingClientRect(); } catch {}
      ring?.classList.add('breathing');
      guide?.classList.add('breathing');
    }
    if (breathOn) {
      breathStartedMs = Date.now();
      const audioCap = bgNoiseOn ? 0.1 : 0.2;
      if (curVolume > audioCap) {
        breathDucking = true;
        rampAudioVolume(el.audio.volume, audioCap, 450);
      }
      if (bgNoiseOn && bgNoiseVol > 0.5) {
        breathNoiseDucking = true;
        syncBgNoiseVolume(0.22);
      }
      scheduleBreathHaptics();
    } else {
      const elapsedSec = breathStartedMs > 0 ? Math.max(1, Math.round((Date.now() - breathStartedMs) / 1000)) : 0;
      breathStartedMs = 0;
      stopBreathHaptics();
      if (breathDucking) {
        breathDucking = false;
        if (!fadingToPause) rampAudioVolume(el.audio.volume, curVolume, 1400);
      }
      if (breathNoiseDucking) {
        breathNoiseDucking = false;
        syncBgNoiseVolume(0.45);
      }
      if (announce && elapsedSec > 0) showSheetPulse(formatStopwatch(elapsedSec), { visMs: 5000 });
    }
    if (announce) showToast(breathOn ? 'Meditation: Begin' : 'Meditation: Done');
  }

  function playClockTimerTone() {
    try {
      const ctx = getSharedAudioCtx();
      if (!ctx) return;
      const now = ctx.currentTime;
      const notes = [659.25, 493.88, 830.61]; // E5 -> B4 -> G#5 soft warm chime
      notes.forEach((f, i) => {
        const t = now + i * 0.26;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f, t);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.26, t + 0.035);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 1.15);
        osc.connect(g);
        g.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 1.2);
      });
    } catch {}
  }

  /** @param {number} [ms] */
  function showClockCrown(ms = 2500) {
    if (!analogClockOn || !el.clockCrown) return;
    clearTimeout(clockCrownHideTimer);
    clockCrownHideTimer = undefined;
    el.clockCrown.classList.add('shown');
    if (ms > 0 && !clockTimerRinging) {
      clockCrownHideTimer = window.setTimeout(() => {
        clockCrownHideTimer = undefined;
        if (!clockTimerRinging && !el.clockCrown?.classList.contains('dragging')) {
          el.clockCrown?.classList.remove('shown');
        }
      }, ms);
    }
  }

  function hideClockCrown() {
    clearTimeout(clockCrownHideTimer);
    clockCrownHideTimer = undefined;
    el.clockCrown?.classList.remove('shown');
  }

  /** @param {number} mins */
  function previewClockMinuteOffset(mins) {
    if (!el.clockHandMOffset) return;
    clockHandPreviewing = true;
    el.clockHandMOffset.classList.add('winding');
    el.clockHandHOffset?.classList.add('winding');
    el.clockHandMOffset.style.transform = `rotate(${mins * 6}deg)`;
    if (el.clockHandHOffset) el.clockHandHOffset.style.transform = `rotate(${mins * 0.5}deg)`;
  }

  function restoreClockMinuteHand() {
    clearTimeout(clockCrownWheelTimer);
    clockCrownWheelTimer = undefined;
    el.clockHandMOffset?.classList.remove('winding');
    el.clockHandHOffset?.classList.remove('winding');
    if (el.clockHandMOffset) el.clockHandMOffset.style.transform = 'rotate(0deg)';
    if (el.clockHandHOffset) el.clockHandHOffset.style.transform = 'rotate(0deg)';
    if (!clockHandPreviewing) return;
    clockHandPreviewing = false;
    updateAnalogClock();
  }

  function updateClockTimerVisual() {
    const crown = el.clockCrown;
    const dot = el.clockTimerDot;
    if (clockTimerRinging) {
      crown?.classList.add('shown', 'active', 'ringing');
      dot?.classList.remove('active');
      dot?.classList.add('ringing');
      return;
    }
    crown?.classList.remove('ringing');
    dot?.classList.remove('ringing');
    if (clockTimerEndMs <= 0) {
      crown?.classList.remove('active');
      dot?.classList.remove('active');
      return;
    }
    crown?.classList.add('active');
    dot?.classList.add('active');
  }

  function closeClockTimerNotification() {
    try { clockTimerNotification?.close(); } catch {}
    clockTimerNotification = null;
  }

  function showClockTimerNotification() {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    closeClockTimerNotification();
    /** @type {NotificationOptions} */
    const opts = {
      body: 'Timer finished',
      tag: 'tape-clock-timer'
    };
    if (location.protocol === 'http:' || location.protocol === 'https:') {
      try { opts.icon = new URL('../assets/icons/icon-192.png', location.href).href; } catch {}
    }
    try {
      const n = new Notification('Offline Tape Player', opts);
      n.onclick = () => {
        try { window.focus(); } catch {}
        stopClockTimerAlarm(true);
        n.close();
      };
      clockTimerNotification = n;
    } catch {
      try {
        navigator.serviceWorker?.ready?.then((reg) => reg.showNotification('Offline Tape Player', opts)).catch(() => {});
      } catch {}
    }
  }

  function stopClockTimerAlarm(restoreAudio = true) {
    const wasRinging = clockTimerRinging;
    clockTimerRinging = false;
    clearInterval(clockTimerAlarmInterval);
    clockTimerAlarmInterval = undefined;
    clearTimeout(clockTimerAlarmStopTimer);
    clockTimerAlarmStopTimer = undefined;
    closeClockTimerNotification();
    if (restoreAudio) {
      if (clockTimerDucking) {
        clockTimerDucking = false;
        if (!fadingToPause) rampAudioVolume(el.audio.volume, getTargetAudioVolume(), 1400);
      }
      if (clockTimerNoiseDucking) {
        clockTimerNoiseDucking = false;
        syncBgNoiseVolume(0.45);
      }
    }
    updateClockTimerVisual();
    if (wasRinging) hideClockCrown();
  }

  function triggerClockTimerAlarm() {
    clearInterval(clockTimerTickId);
    clockTimerTickId = undefined;
    clockTimerEndMs = 0;
    clockTimerPresetIdx = 0;
    clockTimerRinging = true;
    if (curVolume > 0.15) {
      clockTimerDucking = true;
      rampAudioVolume(el.audio.volume, getTargetAudioVolume(), 450);
    }
    if (bgNoiseOn && bgNoiseVol > 0.3) {
      clockTimerNoiseDucking = true;
      syncBgNoiseVolume(0.22);
    }
    updateClockTimerVisual();
    showClockTimerNotification();
    const ringOnce = () => {
      if (!clockTimerRinging) return;
      pulseHaptic(22);
      playClockTimerTone();
    };
    ringOnce();
    clockTimerAlarmInterval = window.setInterval(ringOnce, 2600);
    clockTimerAlarmStopTimer = window.setTimeout(() => stopClockTimerAlarm(true), 10000);
  }

  /** @param {boolean} [announce] */
  function clearClockTimer(announce = false) {
    clearInterval(clockTimerTickId);
    clockTimerTickId = undefined;
    clockTimerEndMs = 0;
    clockTimerPresetIdx = 0;
    stopClockTimerAlarm(true);
    updateClockTimerVisual();
    if (announce) showToast('Timer: Off');
  }

  /** @param {number} mins */
  function startClockTimer(mins) {
    stopClockTimerAlarm(true);
    clearInterval(clockTimerTickId);
    clockTimerTickId = undefined;
    const m = Number(mins) || 0;
    if (m <= 0) {
      clearClockTimer(true);
      return;
    }
    clockTimerEndMs = Date.now() + m * 60 * 1000;
    clockTimerPresetIdx = Math.max(0, CLOCK_TIMER_PRESETS.indexOf(m));
    try {
      if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
        Notification.requestPermission().catch(() => {});
      }
    } catch {}
    if (el.clockTimerDot) {
      const targetDate = new Date(clockTimerEndMs);
      const deg = (targetDate.getMinutes() + targetDate.getSeconds() / 60) * 6;
      el.clockTimerDot.style.transform = `rotate(${deg.toFixed(1)}deg)`;
    }
    updateClockTimerVisual();
    clockTimerTickId = window.setInterval(() => {
      if (clockTimerEndMs <= 0) return;
      if (Date.now() >= clockTimerEndMs) triggerClockTimerAlarm();
    }, 500);
  }

  function syncCompactClockSlot() {
    if (!el.analogClock || !el.cassetteWindow || !el.ambientWidgets) return;
    const compact = Boolean(analogClockOn && !minimalView && window.innerHeight <= 480);
    el.analogClock.classList.toggle('compact', compact);
    el.cassetteWindow.classList.toggle('clock-in-deck', compact);
    if (compact) {
      if (el.analogClock.parentNode !== el.cassetteWindow && typeof el.cassetteWindow.appendChild === 'function') {
        el.cassetteWindow.appendChild(el.analogClock);
      }
    } else if (el.analogClock.parentNode !== el.ambientWidgets && typeof el.ambientWidgets.insertBefore === 'function') {
      el.ambientWidgets.insertBefore(el.analogClock, el.calReadout || null);
    }
  }

  function syncAmbientClockShell() {
    const visible = analogClockOn || calendarOn;
    el.analogClock?.classList.toggle('visible', visible);
    if (!analogClockOn) hideClockCrown();
    if (!visible && breathOn) setClockBreath(false);
    syncCompactClockSlot();
  }

  /**
   * @param {boolean} next
   * @param {boolean} [persist]
   */
  function setAnalogClock(next, persist = true) {
    analogClockOn = Boolean(next);
    el.clockFace?.classList.toggle('visible', analogClockOn);
    if (!analogClockOn && calendarOn) {
      calendarOn = false;
      el.clockCalArc?.classList.remove('visible');
      showCalReadout('');
    }
    syncAmbientClockShell();
    if (analogClockOn) startAnalogClockLoop();
    else stopAnalogClockLoop();
    if (persist) savePrefs();
  }

  /** @param {string} text @param {number} [autoHideMs] */
  function showCalReadout(text, autoHideMs = 0) {
    if (!el.calReadout) return;
    clearTimeout(calReadoutTimer);
    calReadoutTimer = undefined;
    el.calReadout.textContent = text;
    el.calReadout.classList.toggle('show', Boolean(text));
    if (autoHideMs > 0 && text) {
      calReadoutTimer = window.setTimeout(() => {
        calReadoutTimer = undefined;
        el.calReadout?.classList.remove('show');
      }, autoHideMs);
    }
  }

  function renderCalendarScale(date = new Date()) {
    if (!el.clockCalArc) return;
    const y = date.getFullYear();
    const m = date.getMonth();
    const today = date.getDate();
    const key = `${y}-${m}-${today}`;
    if (key === renderedCalKey && el.clockCalArc.innerHTML) return;
    renderedCalKey = key;

    const daysInMonth = new Date(y, m + 1, 0).getDate();
    /** @type {number[][]} */
    const weeks = [];
    /** @type {number[]} */
    let curWeek = [];
    for (let d = 1; d <= daysInMonth; d++) {
      const dow = (new Date(y, m, d).getDay() + 6) % 7;
      if (dow === 0 && curWeek.length > 0) {
        weeks.push(curWeek);
        curWeek = [];
      }
      curWeek.push(d);
    }
    if (curWeek.length > 0) weeks.push(curWeek);

    const activeWeekDays = weeks.find((wk) => wk.includes(today)) || [];
    let fmt;
    try { fmt = new Intl.DateTimeFormat('en-US', { day: 'numeric', weekday: 'short' }); } catch {}

    const stepDeg = 360 / daysInMonth;
    const dashPad = 1.4;
    const weekPad = 2.4;
    const R = 48;
    const pt = (/** @type {number} */ deg) => {
      const rad = ((deg - 90) * Math.PI) / 180;
      return [60 + R * Math.cos(rad), 60 + R * Math.sin(rad)];
    };
    const parts = [];
    for (const wk of weeks) {
      if (wk === activeWeekDays || !wk.length) continue;
      const a1 = (wk[0] - 1) * stepDeg + weekPad;
      const a2 = wk[wk.length - 1] * stepDeg - weekPad;
      if (a2 <= a1) continue;
      const [x1, y1] = pt(a1);
      const [x2, y2] = pt(a2);
      const largeArc = (a2 - a1) > 180 ? 1 : 0;
      parts.push(`<path class="clock-cal-other" d="M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${R} ${R} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}"/>`);
    }
    const activeSet = new Set(activeWeekDays);
    for (let d = 1; d <= daysInMonth; d++) {
      const a1 = (d - 1) * stepDeg + dashPad;
      const a2 = d * stepDeg - dashPad;
      const [x1, y1] = pt(a1);
      const [x2, y2] = pt(a2);
      const segD = `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${R} ${R} 0 0 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`;
      const [hx1, hy1] = pt((d - 1) * stepDeg);
      const [hx2, hy2] = pt(d * stepDeg);
      const hitD = `M ${hx1.toFixed(2)} ${hy1.toFixed(2)} A ${R} ${R} 0 0 1 ${hx2.toFixed(2)} ${hy2.toFixed(2)}`;
      const label = fmt ? fmt.format(new Date(y, m, d)) : String(d);
      const cls = activeSet.has(d)
        ? (d === today ? 'clock-cal-seg today' : 'clock-cal-seg')
        : 'clock-cal-seg other-day';
      parts.push(`<path class="${cls}" data-cal-day="${d}" d="${segD}"/>`);
      parts.push(`<path class="clock-cal-hit" data-cal-day="${d}" data-label="${escapeHtml(label)}" d="${hitD}"/>`);
    }
    el.clockCalArc.innerHTML = parts.join('');
  }

  /**
   * @param {boolean} next
   * @param {boolean} [persist]
   */
  function setCalendarScale(next, persist = true) {
    calendarOn = Boolean(next) && analogClockOn;
    el.clockCalArc?.classList.toggle('visible', calendarOn);
    syncAmbientClockShell();
    if (calendarOn) renderCalendarScale();
    else showCalReadout('');
    if (persist) savePrefs();
  }

  function getSharedAudioCtx() {
    const Ctx = window.AudioContext || /** @type {any} */ (window).webkitAudioContext;
    if (!Ctx) return null;
    if (!chimeAudioCtx) chimeAudioCtx = new Ctx();
    if (chimeAudioCtx.state === 'suspended') chimeAudioCtx.resume().catch(() => {});
    return chimeAudioCtx;
  }

  function getBgNoiseTargetGain() {
    let effVol = bgNoiseVol;
    if (breathNoiseDucking) effVol = Math.min(effVol, 0.5);
    if (clockTimerNoiseDucking) effVol = Math.min(effVol, 0.3);
    return Math.pow(effVol, 1.6) * 0.9;
  }

  /** @param {number} [tau] */
  function syncBgNoiseVolume(tau = 0.08) {
    if (!bgNoiseOn || !bgNoiseGain || !chimeAudioCtx) return;
    try {
      const now = chimeAudioCtx.currentTime;
      bgNoiseGain.gain.cancelScheduledValues(now);
      bgNoiseGain.gain.setTargetAtTime(getBgNoiseTargetGain(), now, tau);
    } catch {}
  }

  /**
   * @param {number} nextVol
   * @param {boolean} [persist]
   */
  function setBgNoiseVolume(nextVol, persist = true) {
    breathNoiseDucking = false;
    clockTimerNoiseDucking = false;
    bgNoiseVol = Math.round(clamp(nextVol, 0.05, 1) * 100) / 100;
    syncBgNoiseVolume();
    if (persist) savePrefs();
    showToast(`Noise: ${Math.round(bgNoiseVol * 100)}%`);
  }

  /**
   * @param {boolean} enable
   * @param {{ persist?: boolean, silent?: boolean, fadeMs?: number }} [opts]
   */
  function setBgNoise(enable, { persist = true, silent = false, fadeMs = 1400 } = {}) {
    bgNoiseOn = Boolean(enable);
    document.body.classList.toggle('noise-on', bgNoiseOn);
    if (persist) savePrefs();
    clearTimeout(bgNoiseStopTimer);
    bgNoiseStopTimer = undefined;

    if (bgNoiseOn) {
      try {
        const ctx = getSharedAudioCtx();
        if (!ctx) { bgNoiseOn = false; document.body.classList.remove('noise-on'); return; }
        let isNew = false;
        if (!bgNoiseSrc || !bgNoiseGain) {
          isNew = true;
          const sampleRate = ctx.sampleRate;
          const length = sampleRate * 4;
          const buf = ctx.createBuffer(2, length, sampleRate);
          for (let ch = 0; ch < 2; ch++) {
            const data = buf.getChannelData(ch);
            let b0 = 0, b1 = 0, b2 = 0;
            for (let i = 0; i < length; i++) {
              const white = Math.random() * 2 - 1;
              b0 = 0.997 * b0 + white * 0.029;
              b1 = 0.985 * b1 + white * 0.032;
              b2 = 0.950 * b2 + white * 0.048;
              data[i] = clamp((b0 + b1 + b2 + white * 0.05) * 0.28, -1, 1);
            }
          }
          const src = ctx.createBufferSource();
          src.buffer = buf;
          src.loop = true;

          const filter = ctx.createBiquadFilter();
          filter.type = 'lowpass';
          filter.frequency.value = 1100;

          const gain = ctx.createGain();
          gain.gain.value = 0.0001;
          gain.gain.setValueAtTime(0.0001, ctx.currentTime);

          src.connect(filter);
          filter.connect(gain);
          gain.connect(ctx.destination);
          src.start();

          bgNoiseSrc = src;
          bgNoiseGain = gain;
        }
        const scheduleRampIn = () => {
          if (!bgNoiseOn || !bgNoiseGain || !chimeAudioCtx) return;
          const now = chimeAudioCtx.currentTime;
          const startGain = isNew ? 0.0001 : Math.max(0.0001, bgNoiseGain.gain.value);
          bgNoiseGain.gain.cancelScheduledValues(now);
          bgNoiseGain.gain.setValueAtTime(startGain, now);
          bgNoiseGain.gain.setTargetAtTime(Math.max(0.0002, getBgNoiseTargetGain()), now, 0.55);
        };
        if (ctx.state === 'suspended') {
          ctx.resume().then(scheduleRampIn).catch(() => {});
        } else {
          scheduleRampIn();
        }
        if (!silent) showToast(`Noise: ON (${Math.round(bgNoiseVol * 100)}%)`);
      } catch {
        bgNoiseOn = false;
        document.body.classList.remove('noise-on');
      }
      return;
    }

    const offMs = Math.max(50, Number(fadeMs) || 1400);
    if (bgNoiseGain && chimeAudioCtx) {
      try {
        const now = chimeAudioCtx.currentTime;
        const curG = Math.max(0.0001, bgNoiseGain.gain.value);
        bgNoiseGain.gain.cancelScheduledValues(now);
        bgNoiseGain.gain.setValueAtTime(curG, now);
        bgNoiseGain.gain.setTargetAtTime(0.0001, now, (offMs / 1000) * 0.25);
      } catch {}
    }
    bgNoiseStopTimer = window.setTimeout(() => {
      bgNoiseStopTimer = undefined;
      if (bgNoiseOn) return;
      try { bgNoiseSrc?.stop(); } catch {}
      bgNoiseSrc = null;
      bgNoiseGain = null;
    }, offMs + 50);
    if (!silent) showToast('Noise: OFF');
  }

  /** @param {boolean} isFullHour */
  function playChimeSound(isFullHour) {
    try {
      const ctx = getSharedAudioCtx();
      if (!ctx) return;

      const now = ctx.currentTime + 0.08;
      const gainScale = Math.max(0.08, curVolume * 0.22);
      const seq = isFullHour
        ? [
            { f: 392.0, at: 0 },
            { f: 523.25, at: 0.48 },
            { f: 659.25, at: 0.96 },
            { f: 587.33, at: 1.56 },
            { f: 523.25, at: 2.08 }
          ]
        : [
            { f: 392.0, at: 0 },
            { f: 523.25, at: 0.45 },
            { f: 659.25, at: 0.9 }
          ];

      seq.forEach(({ f, at }, i) => {
        const t = now + at;
        const decay = i === seq.length - 1 ? 2.6 : 1.75;
        const osc1 = ctx.createOscillator();
        const osc2 = ctx.createOscillator();
        const g = ctx.createGain();
        const g2 = ctx.createGain();

        osc1.type = 'sine';
        osc1.frequency.setValueAtTime(f, t);
        osc2.type = 'triangle';
        osc2.frequency.setValueAtTime(f * 2, t);

        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(gainScale, t + 0.06);
        g.gain.exponentialRampToValueAtTime(0.0001, t + decay);

        g2.gain.setValueAtTime(0.0001, t);
        g2.gain.linearRampToValueAtTime(gainScale * 0.1, t + 0.05);
        g2.gain.exponentialRampToValueAtTime(0.0001, t + decay * 0.55);

        osc1.connect(g);
        osc2.connect(g2);
        g2.connect(g);
        g.connect(ctx.destination);

        osc1.start(t);
        osc2.start(t);
        osc1.stop(t + decay + 0.05);
        osc2.stop(t + decay * 0.6);
      });
    } catch {}
  }

  function clearSheetChime() {
    clearTimeout(chimeHideTimer);
    chimeHideTimer = undefined;
    if (stopwatchStartMs > 0) {
      renderStopwatchRunning();
      return;
    }
    if (!el.sheetBtn.classList.contains('chime')) return;
    el.sheetBtn.classList.remove('chime');
    el.chevron.innerHTML = (el.plSheet.classList.contains('open') && plExpanded) ? ICONS.down : ICONS.up;
  }

  /** @param {Date} date */
  function formatLocalClockParts(date) {
    try {
      const parts = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' }).formatToParts(date);
      const hh = parts.find((p) => p.type === 'hour')?.value || String(date.getHours()).padStart(2, '0');
      const mm = parts.find((p) => p.type === 'minute')?.value || String(date.getMinutes()).padStart(2, '0');
      return { hh, mm };
    } catch {
      return {
        hh: String(date.getHours()).padStart(2, '0'),
        mm: String(date.getMinutes()).padStart(2, '0')
      };
    }
  }

  /**
   * @param {Date} date
   * @param {number} visMs
   */
  function showSheetClock(date, visMs) {
    clearTimeout(chimeHideTimer);
    const { hh, mm } = formatLocalClockParts(date);
    el.sheetBtn.classList.add('chime');
    const clockEl = document.createElement('span');
    clockEl.className = 'sheet-chime-clock';
    clockEl.style.animationDuration = `${visMs}ms`;
    const hEl = document.createElement('span');
    hEl.textContent = hh;
    const cEl = document.createElement('span');
    cEl.className = 'sheet-chime-colon';
    cEl.textContent = ':';
    const mEl = document.createElement('span');
    mEl.textContent = mm;
    clockEl.append(hEl, cEl, mEl);
    el.chevron.replaceChildren(clockEl);
    chimeHideTimer = window.setTimeout(clearSheetChime, visMs);
  }

  const PULSE_TARGET = 10;
  const PULSE_RESET_MS = 2200;
  const PULSE_COOLDOWN_MS = 4000;
  /** @type {number[]} */
  let pulseTaps = [];
  let pulseCooldownUntil = 0;

  /**
   * @param {string} mainText
   * @param {{ visMs: number, unit?: string, counting?: boolean }} opts
   */
  function showSheetPulse(mainText, { visMs, unit = '', counting = false }) {
    clearTimeout(chimeHideTimer);
    el.sheetBtn.classList.add('chime');
    const wrap = document.createElement('span');
    wrap.className = counting ? 'sheet-pulse-readout counting' : 'sheet-pulse-readout';
    if (!counting) wrap.style.animationDuration = `${visMs}ms`;
    const mainEl = document.createElement('span');
    mainEl.textContent = mainText;
    wrap.append(mainEl);
    if (unit) {
      const unitEl = document.createElement('span');
      unitEl.className = 'sheet-pulse-unit';
      unitEl.textContent = unit;
      wrap.append(unitEl);
    }
    el.chevron.replaceChildren(wrap);
    chimeHideTimer = window.setTimeout(clearSheetChime, visMs);
  }

  /** @param {number} tapMs */
  function handleBgTap(tapMs) {
    if (tapMs < pulseCooldownUntil) return;
    if (pulseTaps.length && (tapMs - pulseTaps[pulseTaps.length - 1]) > PULSE_RESET_MS) {
      pulseTaps = [];
    }
    pulseTaps.push(tapMs);
    if (pulseTaps.length >= PULSE_TARGET) {
      const bpm = computeTapBpm(pulseTaps);
      pulseTaps = [];
      pulseCooldownUntil = performance.now() + PULSE_COOLDOWN_MS;
      if (bpm > 0) showSheetPulse(`♥ ${bpm}`, { visMs: 6000, unit: 'bpm' });
      return;
    }
    if (pulseTaps.length >= 3) {
      showSheetPulse(`♥ ${pulseTaps.length}/${PULSE_TARGET}`, { visMs: 2500, counting: true });
      return;
    }
    showSheetClock(new Date(), 4500);
  }

  let stopwatchStartMs = 0;
  /** @type {number | undefined} */
  let stopwatchTickTimer;

  /** @param {number} sec */
  function formatStopwatch(sec) {
    if (sec < 3600) return formatTime(sec);
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    return `${h}h${String(m).padStart(2, '0')}m`;
  }

  function renderStopwatchRunning() {
    if (stopwatchStartMs <= 0) return;
    if (el.sheetBtn.classList.contains('sleep-dragging') || chimeHideTimer !== undefined) return;
    const sec = Math.max(0, Math.floor((performance.now() - stopwatchStartMs) / 1000));
    el.sheetBtn.classList.add('chime');
    const span = document.createElement('span');
    span.className = 'sheet-sw-readout';
    span.textContent = formatStopwatch(sec);
    el.chevron.replaceChildren(span);
  }

  function toggleStopwatch() {
    clearTimeout(chimeHideTimer);
    chimeHideTimer = undefined;
    if (stopwatchStartMs > 0) {
      const sec = Math.max(0, Math.floor((performance.now() - stopwatchStartMs) / 1000));
      clearInterval(stopwatchTickTimer);
      stopwatchTickTimer = undefined;
      stopwatchStartMs = 0;
      el.sheetBtn.classList.add('chime');
      const span = document.createElement('span');
      span.className = 'sheet-sw-readout stopped';
      span.style.animationDuration = '5000ms';
      span.textContent = formatStopwatch(sec);
      el.chevron.replaceChildren(span);
      chimeHideTimer = window.setTimeout(clearSheetChime, 5000);
      return;
    }
    stopwatchStartMs = performance.now();
    renderStopwatchRunning();
    stopwatchTickTimer = window.setInterval(renderStopwatchRunning, 250);
  }

  /**
   * @param {boolean} [force]
   * @param {boolean | null} [forceFullHour]
   */
  function triggerHalfHourChime(force = false, forceFullHour = null) {
    if (!force && !chimeOn) return;
    if (!el.launcher.classList.contains('hidden')) return;
    const now = new Date();
    const isFullHour = forceFullHour !== null ? forceFullHour : now.getMinutes() === 0;
    const displayDate = (forceFullHour === true && now.getMinutes() === 59) ? new Date(now.getTime() + 60000) : new Date(now.getTime());
    if (forceFullHour === true) displayDate.setMinutes(0, 0, 0);
    else if (forceFullHour === false) displayDate.setMinutes(30, 0, 0);
    const visMs = isFullHour ? 8200 : 7000;
    showSheetClock(displayDate, visMs);
    runChimeAudioSequence(isFullHour);
  }

  function scheduleHalfHourChime() {
    clearTimeout(chimeNextTimer);
    const now = new Date();
    const mins = now.getMinutes();
    const nextMin = mins < 30 ? 30 : 60;
    const targetIsFullHour = nextMin === 60;
    const delayMs = ((nextMin - mins) * 60 - now.getSeconds()) * 1000 - now.getMilliseconds() + 50;
    chimeNextTimer = window.setTimeout(() => {
      triggerHalfHourChime(false, targetIsFullHour);
      scheduleHalfHourChime();
    }, Math.max(1000, delayMs));
  }

  /**
   * @param {boolean} plOpen
   * @param {boolean} abOpen
   */
  function setSheets(plOpen, abOpen) {
    clearSheetChime();
    if (!plOpen) {
      plExpanded = false;
      updatePlaylistExpandUI();
    }
    syncLayout();
    el.obsPopup?.classList.remove('open');
    el.plSheet.classList.toggle('open', !!plOpen);
    el.aboutSheet.classList.toggle('open', !!abOpen);
    el.playerSheet.classList.toggle('covered', !!plOpen || !!abOpen);
    const expandedOpen = Boolean(plOpen && plExpanded);
    el.sheetBtn.classList.toggle('open', expandedOpen);
    el.sheetBtn.setAttribute('aria-expanded', String(expandedOpen));
    if (stopwatchStartMs <= 0) el.chevron.innerHTML = expandedOpen ? ICONS.down : ICONS.up;
    el.aboutBtn.classList.toggle('open', !!abOpen);
    el.aboutBtn.setAttribute('aria-expanded', String(!!abOpen));
    if (plOpen && curIdx >= 0) requestAnimationFrame(() => el.plEl.children[curIdx]?.scrollIntoView({ block: 'nearest' }));
    if (abOpen) renderAbout();
  }

  const { renderCassetteTape, startReelLoop, stopReelLoop } = createCassetteDeck(el, () => ({ seeking, curSpeed, minimalView }));

  /**
   * @param {boolean} next
   * @param {boolean} [persist]
   */
  function setMinimalView(next, persist = true) {
    minimalView = Boolean(next);
    el.cassetteWindow?.classList.toggle('minimal', minimalView);
    el.playerCard?.classList.toggle('minimal', minimalView);
    setTip(el.cassetteWindow, minimalView ? 'Hold: Cassette View' : 'Hold: Minimal View');
    syncCompactClockSlot();
    if (minimalView) {
      stopReelLoop();
    } else {
      const val = Number(el.seekBar.value) || 0;
      renderCassetteTape(val / 1000);
      if (!el.audio.paused) startReelLoop();
    }
    syncLayout();
    if (persist) {
      savePrefs();
      showToast(minimalView ? 'Minimal view' : 'Cassette view');
    }
  }

  /** @param {number | string} permille */
  function updateSeekUI(permille) {
    const c = clamp(Number(permille) || 0, 0, 1000);
    el.seekBar.value = String(Math.round(c));
    el.seekFill.style.width = (c / 10) + '%';
    renderCassetteTape(c / 1000);
  }

  /** @param {number} idx */
  function getTrackDuration(idx) {
    if (idx < 0 || !tracks[idx]) return 0;
    if (idx === curIdx && Number.isFinite(el.audio.duration) && el.audio.duration > 0) return el.audio.duration;
    return tracks[idx].duration > 0 ? tracks[idx].duration : 0;
  }

  function renderDuration() {
    const d = getTrackDuration(curIdx);
    el.durTime.classList.toggle('pinned', durPinned || loopOn);
    const timeStr = d > 0 ? ((durHovering || durPinned) ? formatTime(d) : formatCompactDuration(d)) : '--';
    el.durTime.textContent = loopOn ? `↻ ${timeStr}` : timeStr;
    const tipBase = d > 0 ? formatTime(d) : 'Duration';
    setTip(el.durTime, `${tipBase} · Hold: Loop ${loopOn ? 'Off' : 'On'}`);
  }

  const SLEEP_FADE_MS = 6000;

  function saveSleepTimer() {
    if (sleepEndOfTrack) {
      storage.set(KEYS.sleepTs, '-1');
    } else if (sleepEndMs > 0) {
      storage.set(KEYS.sleepTs, String(sleepEndMs));
    } else {
      storage.del(KEYS.sleepTs);
    }
  }

  function loadSleepTimer() {
    const raw = storage.get(KEYS.sleepTs);
    if (raw === null) return;
    const ts = Number(raw);
    if (ts === -1) {
      sleepPreset = 'end';
      sleepEndOfTrack = true;
      syncAudioLoopToRadio();
      sleepTickTimer = window.setInterval(updateSleepBarUI, 1000);
      updateSleepBarUI();
      return;
    }
    if (!Number.isFinite(ts) || ts <= Date.now()) {
      storage.del(KEYS.sleepTs);
      return;
    }
    const remMs = ts - Date.now();
    const is30 = remMs > 15 * 60 * 1000;
    sleepPreset = is30 ? '30' : '15';
    sleepTotalMs = (is30 ? 30 : 15) * 60 * 1000;
    sleepEndMs = ts;
    sleepTimer = window.setTimeout(finishSleepTimer, remMs);
    sleepTickTimer = window.setInterval(updateSleepBarUI, 1000);
    updateSleepBarUI();
  }

  function updateSleepBarUI() {
    if (!el.sheetBtn || !el.sheetSleepFill) return;
    if (el.sheetBtn.classList.contains('sleep-dragging')) return;
    if (sleepEndMs > 0 && Date.now() >= sleepEndMs) {
      finishSleepTimer();
      return;
    }
    const active = sleepEndMs > 0 || sleepEndOfTrack;
    el.sheetBtn.classList.toggle('sleep-active', active);
    if (!active) {
      el.sheetSleepFill.style.width = '0%';
      setTip(el.sheetBtn, `Click: Full Playlist · Hold: Chime ${chimeOn ? 'OFF' : 'ON'} · Drag: Sleep Timer`);
      return;
    }
    if (sleepEndOfTrack) {
      const dur = getTrackDuration(curIdx);
      const ct = el.audio.currentTime || 0;
      const pct = dur > 0 ? clamp(((dur - ct) / dur) * 100, 0, 100) : 100;
      el.sheetSleepFill.style.width = `${pct.toFixed(2)}%`;
      setTip(el.sheetBtn, 'Sleep: End of track · Drag left to cancel');
      return;
    }
    const remMs = Math.max(0, sleepEndMs - Date.now());
    const basePct = sleepPreset === '15' ? 33.33 : (sleepPreset === '30' ? 66.67 : 100);
    const pct = sleepTotalMs > 0 ? clamp((remMs / sleepTotalMs) * basePct, 0, basePct) : 0;
    el.sheetSleepFill.style.width = `${pct.toFixed(2)}%`;
    setTip(el.sheetBtn, `Sleep: ${formatTime(Math.ceil(remMs / 1000))} · Drag left to cancel`);
  }

  function clearSleepTimer({ silent = true } = {}) {
    const wasFading = sleepFadeTimer !== undefined;
    const wasActive = sleepEndMs > 0 || sleepEndOfTrack || sleepTimer !== undefined || wasFading;
    clearTimeout(sleepTimer);
    sleepTimer = undefined;
    clearInterval(sleepTickTimer);
    sleepTickTimer = undefined;
    clearTimeout(sleepFadeTimer);
    sleepFadeTimer = undefined;
    sleepEndMs = 0;
    sleepTotalMs = 0;
    sleepPreset = '0';
    sleepEndOfTrack = false;
    storage.del(KEYS.sleepTs);
    if (wasFading) cancelAudioDuck();
    syncAudioLoopToRadio();
    updateSleepBarUI();
    if (!silent && wasActive) showToast('Sleep timer: OFF');
  }

  function finishSleepTimer({ immediate = false } = {}) {
    clearTimeout(sleepTimer);
    sleepTimer = undefined;
    clearInterval(sleepTickTimer);
    sleepTickTimer = undefined;
    sleepEndMs = 0;
    sleepTotalMs = 0;
    sleepPreset = '0';
    sleepEndOfTrack = false;
    storage.del(KEYS.sleepTs);
    syncAudioLoopToRadio();
    updateSleepBarUI();

    const shouldFade = !immediate && Boolean(el.audio.src && !el.audio.paused && curVolume > 0.01);
    const fadeMs = shouldFade ? SLEEP_FADE_MS : 0;
    if (shouldFade) rampAudioVolume(el.audio.volume, 0, fadeMs);
    if (bgNoiseOn) setBgNoise(false, { persist: false, silent: true, fadeMs: fadeMs || 450 });

    const finalizePause = () => {
      sleepFadeTimer = undefined;
      if (el.audio.src && !el.audio.paused) el.audio.pause();
      else exitRadioIfActive();
      cancelAudioDuck();
      showToast('Sleep timer paused');
    };
    if (fadeMs > 0) sleepFadeTimer = window.setTimeout(finalizePause, fadeMs + 60);
    else finalizePause();
  }

  /** @param {number | string | null} val */
  function setSleepTimer(val) {
    const key = String(val ?? '0');
    clearSleepTimer({ silent: true });
    if (key === 'end') {
      sleepPreset = 'end';
      sleepEndOfTrack = true;
      saveSleepTimer();
      syncAudioLoopToRadio();
      sleepTickTimer = window.setInterval(updateSleepBarUI, 1000);
      updateSleepBarUI();
      showToast('Sleep: End of track');
      return;
    }
    const m = Math.max(0, Math.round(Number(key) || 0));
    if (m <= 0) {
      showToast('Sleep timer: OFF');
      return;
    }
    const ms = m * 60 * 1000;
    sleepPreset = String(m);
    sleepTotalMs = ms;
    sleepEndMs = Date.now() + ms;
    saveSleepTimer();
    sleepTimer = window.setTimeout(finishSleepTimer, ms);
    sleepTickTimer = window.setInterval(updateSleepBarUI, 1000);
    updateSleepBarUI();
    showToast(`Sleep timer: ${m}m`);
  }

  /**
   * @param {number} [pos]
   * @param {number} [dur]
   */
  function renderCurTime(pos, dur) {
    if (pos !== undefined && Number.isFinite(pos)) curDisplayedPos = Math.max(0, pos);
    el.curTime.classList.toggle('pinned', curTimePinned);
    setTip(el.curTime, (curTimePinned ? 'Click: Show %' : 'Click: Show Time') + ' · Hold: Share QR');
    const d = (dur !== undefined && Number.isFinite(dur) && dur > 0) ? dur : getTrackDuration(curIdx);
    const label = (curTimeHovering || curTimePinned)
      ? formatTime(curDisplayedPos)
      : (d > 0 ? clamp(Math.round((curDisplayedPos / d) * 100), 0, 100) : 0) + '%';
    if (label !== lastCurLabel) {
      lastCurLabel = label;
      el.curTime.textContent = label;
    }
  }

  function syncMediaPosition() {
    if (!navigator.mediaSession?.setPositionState || !(el.audio.duration > 0)) return;
    try {
      navigator.mediaSession.setPositionState({
        duration: el.audio.duration,
        playbackRate: el.audio.playbackRate || 1,
        position: Math.min(el.audio.currentTime || 0, el.audio.duration)
      });
    } catch {}
  }

  function exitRadioIfActive() {
    if (radioOn) setMode(MODE_NORMAL);
  }

  /**
   * @param {number} sec
   * @param {boolean} [persist]
   */
  function applySeekSec(sec, persist = true) {
    if (curIdx < 0 || !tracks[curIdx] || !el.audio.src) return;
    if (persist) exitRadioIfActive();
    const dur = getTrackDuration(curIdx);
    const pos = dur > 0 ? clamp(sec, 0, dur) : Math.max(0, sec);
    el.audio.currentTime = pos;
    renderCurTime(pos, dur);
    if (dur > 0) updateSeekUI((pos / dur) * 1000);
    if (persist) saveLastTrack(tracks[curIdx].id, pos);
    updatePlaylistItem(curIdx);
    syncMediaPosition();
  }

  /**
   * @param {number | string} val
   * @param {boolean} [persist]
   */
  function setVolume(val, persist = false) {
    const num = Number.isFinite(Number(val)) ? Number(val) : 1;
    curVolume = Math.round(clamp(num, 0, 1) * 100) / 100;
    isMuted = false;
    breathDucking = false;
    clockTimerDucking = false;
    cancelAudioDuck();
    const pct = Math.round(curVolume * 100);
    el.volFill.style.height = pct + '%';
    el.volStrip.setAttribute('aria-valuenow', String(pct));
    setTip(el.volStrip, `Volume: ${pct}%`);
    if (persist) savePrefs();
  }

  function syncAudioLoopToRadio() {
    el.audio.loop = (radioOn || loopOn) && !sleepEndOfTrack;
  }

  /**
   * @param {boolean} next
   * @param {boolean} [persist]
   */
  function setLoop(next, persist = true) {
    loopOn = Boolean(next);
    syncAudioLoopToRadio();
    renderDuration();
    if (persist) {
      savePrefs();
      showToast(loopOn ? 'Loop: ON' : 'Loop: OFF');
    }
  }

  function updateModeAndShuffleUI() {
    const isRndPlus = mode === MODE_RANDOM_PLUS;
    const isRadio = mode === MODE_RADIO;
    el.modeBtn.classList.toggle('active-toggle', isRadio);
    el.modeBtn.classList.toggle('random-plus-mode', isRndPlus);
    el.modeBtn.setAttribute('aria-pressed', String(mode !== MODE_NORMAL));
    el.modeBtn.innerHTML = isRndPlus ? ICONS.dice : ICONS.radio;

    /** @type {Record<number, string>} */
    const titles = {
      [MODE_NORMAL]: 'Mode 0: Off · Click: Radio · Hold: Random+',
      [MODE_RANDOM_PLUS]: 'Mode 1: Random+ · Click: Off · Hold: Off',
      [MODE_RADIO]: 'Mode 2: Radio · Click: Off · Hold: Random+'
    };
    setTip(el.modeBtn, titles[mode] || titles[MODE_NORMAL]);

    el.shuffleBtn.classList.toggle('active-toggle', shuffleOn);
    el.shuffleBtn.setAttribute('aria-pressed', String(shuffleOn));
    setTip(el.shuffleBtn, shuffleOn ? 'Shuffle: ON' : 'Shuffle: OFF');

    if (el.launcherModeBar) {
      el.launcherModeBar.querySelectorAll('.launcher-mode-btn').forEach((btn) => {
        const active = Number(btn.getAttribute('data-mode')) === mode;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', String(active));
      });
    }
  }

  /** @param {number} nextMode */
  function setMode(nextMode) {
    const prevMode = mode;
    mode = [MODE_NORMAL, MODE_RANDOM_PLUS, MODE_RADIO].includes(nextMode) ? nextMode : MODE_NORMAL;
    if (mode === MODE_RANDOM_PLUS && prevMode !== MODE_RANDOM_PLUS) {
      shuffleOn = true;
    } else if (prevMode === MODE_RANDOM_PLUS && mode !== MODE_RANDOM_PLUS) {
      shuffleOn = false;
    }
    if (mode === MODE_RADIO && prevMode !== MODE_RADIO) {
      loopOn = true;
    } else if (prevMode === MODE_RADIO && mode !== MODE_RADIO) {
      loopOn = false;
    }
    radioOn = mode === MODE_RADIO;
    if (radioOn && curSpeed !== 1) setSpeed(1);
    syncAudioLoopToRadio();
    savePrefs();
    updateModeAndShuffleUI();
    updateHideInactiveUI();
    renderDuration();
  }

  /** @param {boolean} nextShuffle */
  function setShuffle(nextShuffle) {
    shuffleOn = Boolean(nextShuffle);
    savePrefs();
    updateModeAndShuffleUI();
  }

  function updatePlayUI() {
    const playing = !el.audio.paused;
    el.playGlyph.innerHTML = playing ? ICONS.pause : ICONS.play;
    el.speedTag.style.display = curSpeed !== 1 ? 'inline' : 'none';
    el.speedTag.textContent = curSpeed !== 1 ? (curSpeed < 1 ? 'Slower' : 'Faster') : '';
    el.playerCard?.classList.toggle('playing', playing);
    if (playing) startReelLoop();
    else stopReelLoop();
  }

  /** @param {number | string | null} val */
  function setSpeed(val) {
    curSpeed = Number(val) || 1;
    if (curSpeed !== 1) exitRadioIfActive();
    el.audio.playbackRate = curSpeed;
    el.speedMenu.querySelectorAll('.speed-opt').forEach((opt) => {
      opt.classList.toggle('active', Number(opt.getAttribute('data-speed')) === curSpeed);
      opt.classList.remove('hover-opt');
    });
    updatePlayUI();
    syncMediaPosition();
  }

  /** @param {Track | undefined} tr */
  const isTrackActive = (tr) => !tr || progressCache[tr.id]?.a !== false;
  const areAllActive = () => tracks.length > 0 && tracks.every(isTrackActive);

  function updateCountUI() {
    el.countBtn.textContent = String(tracks.filter(isTrackActive).length);
    el.countBtn.classList.toggle('active-toggle', areAllActive());
    updateHideInactiveUI();
    renderTapeArc();
  }

  function updateHideInactiveUI() {
    const hasInactive = tracks.some((tr) => !isTrackActive(tr));
    if (!hasInactive && hideInactive) hideInactive = false;
    el.hideInactiveBtn.style.display = hasInactive ? '' : 'none';
    el.hideInactiveBtn.classList.toggle('active-toggle', hideInactive);
    el.hideInactiveBtn.setAttribute('aria-pressed', String(hideInactive));
    setTip(el.hideInactiveBtn, hideInactive ? 'Show Inactive Tracks' : 'Hide Inactive Tracks');
    el.hideInactiveBtn.innerHTML = hideInactive ? ICONS.eyeOff : ICONS.eye;
  }

  /**
   * @param {number[]} indices
   * @param {boolean} activeVal
   */
  function setTrackActiveState(indices, activeVal) {
    for (const idx of indices) {
      if (!activeVal && idx === curIdx) continue;
      const tr = tracks[idx];
      const sv = progressCache[tr.id] || { t: 0, a: true };
      const t = (idx === curIdx && el.audio.currentTime > 0) ? round1(el.audio.currentTime) : sv.t;
      progressCache[tr.id] = { t, a: activeVal };
      updatePlaylistItem(idx);
    }
    updateCountUI();
    syncMaskToTapeInit();
  }

  /**
   * @param {number} idx
   * @param {number} total
   */
  const padTrackNumber = (idx, total) => String(idx + 1).padStart(String(Math.max(1, total)).length, '0');

  /** @param {number} idx */
  function updatePlaylistItem(idx) {
    const row = el.plEl.children[idx];
    const tr = tracks[idx];
    if (!row || !tr) return;
    const sv = progressCache[tr.id];
    const active = !sv || sv.a !== false;
    const curT = (idx === curIdx && el.audio.currentTime > 0) ? el.audio.currentTime : (sv ? sv.t : 0);
    const durT = getTrackDuration(idx);
    const hideRow = hideInactive && !active && idx !== curIdx;

    row.className = 'track-item' + (idx === curIdx ? ' active' : '') + (!active ? ' inactive' : '') + (hideRow ? ' hidden-inactive' : '');
    const dot = /** @type {HTMLElement} */ (row.children[0]);
    dot.textContent = padTrackNumber(idx, tracks.length);
    dot.classList.toggle('active', active);
    dot.setAttribute('aria-pressed', String(active));
    setTip(dot, idx === curIdx ? 'Current Track (always active)' : 'Toggle Track in Rotation');
    row.children[2].children[0].textContent = (idx === curIdx || curT < 1) ? '' : ('@' + formatTime(curT));
    row.children[2].children[1].textContent = durT > 0 ? formatCompactDuration(durT) : '--';
    /** @type {HTMLElement} */ (row.children[3]).style.width = (durT > 0 ? Math.min(100, (curT / durT) * 100) : 0) + '%';
  }

  function renderPlaylist() {
    updateCountUI();
    updateHideInactiveUI();
    const frag = document.createDocumentFragment();
    tracks.forEach((tr, i) => {
      const row = document.createElement('div');
      row.setAttribute('data-idx', String(i));
      row.setAttribute('data-tip', tr.name);
      row.innerHTML =
        '<button type="button" class="active-dot-btn" data-tip="Toggle Track in Rotation" aria-label="Active Track"></button>' +
        '<div class="track-item-name"></div>' +
        '<div class="track-item-meta"><span class="track-listened-label"></span><span class="track-time-label"></span></div>' +
        '<div class="track-progress-bg"></div>';
      row.children[1].textContent = stripExtension(tr.name);
      frag.appendChild(row);
    });
    el.plEl.innerHTML = '';
    el.plEl.appendChild(frag);
    tracks.forEach((_, i) => updatePlaylistItem(i));
  }

  // =========================================================================
  // Event Bindings
  // =========================================================================

  function bindEvents() {
    bindTooltips();
    bindVolumeControl();
    bindPlaySpeedMenu();
    bindSheetSleepBar();
    bindStepSeek(el.prevBtn, -1, ICONS.prev, ICONS.rew);
    bindStepSeek(el.nextBtn, 1, ICONS.next, ICONS.ffwd);

    el.plExpandBtn.onclick = () => { if (!plExpanded) setSheets(false, false); };
    el.hideInactiveBtn.onclick = () => { hideInactive = !hideInactive; updateHideInactiveUI(); tracks.forEach((_, i) => updatePlaylistItem(i)); };
    el.resetSessionBtn?.addEventListener('click', () => triggerSessionReset(false));
    bindHoldAction(el.aboutBtn, {
      onClick: () => setSheets(false, !el.aboutSheet.classList.contains('open')),
      onHold: () => { window.open('https://github.com/albi-art/offline-tape-player', '_blank', 'noopener,noreferrer'); }
    });
    el.openBtn.onclick = openFolder;

    const saveFreshStateSnapshot = async () => {
      persistCurrentProgress();
      const freshB64 = buildRawStateBase64(getSyncedNowMs());
      const freshSnap = parseRawStateBase64(freshB64);
      if (!freshSnap) { showToast('Failed to build state'); return; }
      setTapeInit(freshSnap.b64, freshSnap, { autoRadio: radioOn });
      const savedDirectly = await writeStateB64File(freshSnap.b64);
      showToast(savedDirectly ? '_state.b64 saved' : '_state.b64 downloaded');
    };
    bindHoldAction(el.pickBtn, { onClick: openFolder, onHold: saveFreshStateSnapshot });
    el.launcherModeBar?.addEventListener('click', (e) => {
      const btn = closestEl(e.target, '.launcher-mode-btn');
      if (!btn) return;
      const nextMode = Number(btn.getAttribute('data-mode'));
      setMode(nextMode);
      if (nextMode === MODE_RADIO) syncToRadioSnapshotTrack();
    });
    el.launcherVerBar?.addEventListener('click', (e) => {
      const btn = closestEl(e.target, '.launcher-mode-btn');
      if (!btn) return;
      const wantBeta = btn.getAttribute('data-ver') === 'beta';
      if (wantBeta) return;
      betaOn = false;
      savePrefs();
      const target = location.protocol === 'file:' ? '../stable/index.html' : '../stable/';
      location.replace(target + location.search + location.hash);
    });
    el.folderIn.onchange = () => {
      pickingFolder = false;
      if (el.folderIn.files?.length) applyFiles(el.folderIn.files, { dirHandle: null });
      else el.sub.textContent = '!';
    };
    window.addEventListener('focus', () => {
      if (pickingFolder) setTimeout(() => { if (!el.folderIn.files?.length) pickingFolder = false; }, 300);
    });

    /** @param {HTMLElement} node */
    const bindKeyClick = (node) => {
      node.onkeydown = (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); node.click(); }
      };
    };

    const buildSessionLink = () => `${location.href.split('#')[0]}#s=${buildRawStateBase64(getSyncedNowMs())}`;
    const openSessionQrPopup = () => renderQrPopup(buildSessionLink());

    /** @type {number | undefined} */
    let curCopyTimer;
    const copyQrLink = async () => {
      const ok = await copyTextToClipboard(currentQrLink || buildSessionLink());
      const msg = ok ? 'Link copied' : 'Failed to copy';
      showToast(msg);
      if (!el.launcher.classList.contains('hidden')) el.sub.textContent = msg;
      if (ok) {
        el.curTime.classList.add('copied');
        clearTimeout(curCopyTimer);
        curCopyTimer = window.setTimeout(() => el.curTime.classList.remove('copied'), 700);
      }
    };

    el.curTime.onpointerenter = () => { curTimeHovering = true; renderCurTime(); };
    el.curTime.onpointerleave = () => { curTimeHovering = false; renderCurTime(); };
    bindHoldAction(el.curTime, {
      holdClass: false,
      onClick: () => { curTimePinned = !curTimePinned; renderCurTime(); },
      onHold: openSessionQrPopup
    });
    bindKeyClick(el.curTime);

    /** @type {number | undefined} */
    let titleCopyTimer;
    bindHoldAction(el.title, {
      holdClass: false,
      canHold: () => curIdx >= 0 && Boolean(tracks[curIdx]),
      onHold: async () => {
        const txt = el.title.textContent || '';
        if (!txt) return;
        const ok = await copyTextToClipboard(txt);
        showToast(ok ? 'Title copied' : 'Failed to copy');
        if (ok) {
          el.title.classList.add('copied');
          clearTimeout(titleCopyTimer);
          titleCopyTimer = window.setTimeout(() => el.title.classList.remove('copied'), 700);
        }
      }
    });

    bindHoldAction(el.reelL, {
      delayMs: 400,
      holdClass: false,
      onClick: () => setAnalogClock(!analogClockOn, true),
      onHold: () => {
        if (!analogClockOn) { showToast('Turn on Clock first'); return; }
        setCalendarScale(!calendarOn, true);
      }
    });

    bindHoldAction(el.reelR, {
      delayMs: 400,
      holdClass: false,
      onClick: () => openObsidianNote(),
      onHold: () => openObsidianModal()
    });

    bindHoldAction(el.cassetteWindow, {
      delayMs: 400,
      match: (e) => !(e.target instanceof Element && e.target.closest('#seekWrap, #nowTitle, #reelL, #reelR, #analogClock')),
      onHold: () => setMinimalView(!minimalView, true)
    });

    let analogClockDownMs = 0;
    let analogClockHeld = false;
    /** @type {number | undefined} */
    let analogClockHoldTimer;
    const cancelClockHold = () => {
      clearTimeout(analogClockHoldTimer);
      analogClockHoldTimer = undefined;
    };
    el.analogClock?.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (closestEl(e.target, '.clock-cal-hit, .clock-crown')) return;
      getSharedAudioCtx();
      analogClockDownMs = performance.now();
      analogClockHeld = false;
      cancelClockHold();
      if (clockTimerRinging) return;
      analogClockHoldTimer = window.setTimeout(() => {
        analogClockHoldTimer = undefined;
        analogClockHeld = true;
        setClockBreath(!breathOn, true);
      }, 400);
    });
    el.analogClock?.addEventListener('pointerup', cancelClockHold);
    el.analogClock?.addEventListener('pointercancel', cancelClockHold);
    el.analogClock?.addEventListener('pointerleave', cancelClockHold);
    el.analogClock?.addEventListener('click', (e) => {
      if (closestEl(e.target, '.clock-cal-hit, .clock-crown')) return;
      if (clockTimerRinging) {
        stopClockTimerAlarm(true);
        analogClockDownMs = 0;
        return;
      }
      if (analogClockHeld) { analogClockHeld = false; return; }
      showClockCrown(2500);
      handleBgTap(analogClockDownMs || performance.now());
      analogClockDownMs = 0;
    });

    let crownPointerId = -1;
    let crownStartY = 0;
    let crownStartIdx = 0;
    let crownCurIdx = 0;
    let crownDragged = false;
    const previewCrownIdx = (/** @type {number} */ idx) => {
      crownCurIdx = clamp(idx, 0, CLOCK_TIMER_PRESETS.length - 1);
      const mins = CLOCK_TIMER_PRESETS[crownCurIdx];
      pulseHaptic(8);
      previewClockMinuteOffset(mins);
      showSheetPulse(mins > 0 ? `${mins}m` : 'Off', { visMs: 2500, counting: mins === 0 });
    };
    el.clockCrown?.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.stopPropagation();
      getSharedAudioCtx();
      clearTimeout(clockCrownHideTimer);
      clockCrownHideTimer = undefined;
      crownPointerId = e.pointerId;
      crownStartY = e.clientY;
      crownStartIdx = clockTimerEndMs > 0 ? clockTimerPresetIdx : 0;
      crownCurIdx = crownStartIdx;
      crownDragged = false;
      el.clockCrown.classList.add('dragging');
      try { el.clockCrown.setPointerCapture(e.pointerId); } catch {}
    });
    el.clockCrown?.addEventListener('pointermove', (e) => {
      if (e.pointerId !== crownPointerId) return;
      const dy = e.clientY - crownStartY;
      if (!crownDragged && Math.abs(dy) < 10) return;
      crownDragged = true;
      const step = Math.round(dy / 16);
      const nextIdx = clamp(crownStartIdx + step, 0, CLOCK_TIMER_PRESETS.length - 1);
      if (nextIdx !== crownCurIdx) previewCrownIdx(nextIdx);
    });
    const finishCrownDrag = (/** @type {PointerEvent} */ e, /** @type {boolean} */ cancelled) => {
      if (e.pointerId !== crownPointerId) return;
      crownPointerId = -1;
      el.clockCrown?.classList.remove('dragging');
      try { el.clockCrown?.releasePointerCapture(e.pointerId); } catch {}
      restoreClockMinuteHand();
      if (cancelled) {
        updateClockTimerVisual();
        showClockCrown(2500);
        return;
      }
      if (!crownDragged) {
        if (clockTimerRinging) stopClockTimerAlarm(true);
        else if (clockTimerEndMs > 0) { clearClockTimer(true); showClockCrown(2500); }
        else showClockCrown(2500);
        return;
      }
      const mins = CLOCK_TIMER_PRESETS[crownCurIdx];
      if (mins > 0) startClockTimer(mins);
      else clearClockTimer(true);
      showClockCrown(2500);
    };
    el.clockCrown?.addEventListener('pointerup', (e) => finishCrownDrag(e, false));
    el.clockCrown?.addEventListener('pointercancel', (e) => finishCrownDrag(e, true));
    el.clockCrown?.addEventListener('click', (e) => e.stopPropagation());
    el.clockCrown?.addEventListener('wheel', (e) => {
      e.preventDefault();
      e.stopPropagation();
      getSharedAudioCtx();
      showClockCrown(2500);
      const baseIdx = clockTimerEndMs > 0 ? clockTimerPresetIdx : 0;
      const dir = e.deltaY > 0 ? 1 : -1;
      const nextIdx = clamp(baseIdx + dir, 0, CLOCK_TIMER_PRESETS.length - 1);
      if (nextIdx === baseIdx) return;
      previewCrownIdx(nextIdx);
      clearTimeout(clockCrownWheelTimer);
      clockCrownWheelTimer = window.setTimeout(restoreClockMinuteHand, 650);
      const mins = CLOCK_TIMER_PRESETS[nextIdx];
      if (mins > 0) startClockTimer(mins);
      else clearClockTimer(true);
    }, { passive: false });

    /** @type {number | undefined} */
    let calTapHoverTimer;
    el.clockCalArc?.addEventListener('pointerover', (e) => {
      if (e.pointerType !== 'mouse') return;
      const hit = closestEl(e.target, '.clock-cal-hit');
      if (!hit) return;
      clearTimeout(calTapHoverTimer);
      calTapHoverTimer = undefined;
      const d = hit.getAttribute('data-cal-day');
      el.clockCalArc.classList.add('hovering');
      el.clockCalArc.querySelectorAll('.clock-cal-seg.hovered').forEach((n) => n.classList.remove('hovered'));
      el.clockCalArc.querySelector(`.clock-cal-seg[data-cal-day="${d}"]`)?.classList.add('hovered');
      showCalReadout(hit.getAttribute('data-label') || '');
    });
    el.clockCalArc?.addEventListener('pointerout', (e) => {
      if (!closestEl(e.relatedTarget, '.clock-cal-hit')) {
        el.clockCalArc.classList.remove('hovering');
        el.clockCalArc.querySelectorAll('.clock-cal-seg.hovered').forEach((n) => n.classList.remove('hovered'));
        if (calReadoutTimer === undefined) showCalReadout('');
      }
    });
    el.clockCalArc?.addEventListener('click', (e) => {
      const hit = closestEl(e.target, '.clock-cal-hit');
      if (!hit) return;
      e.stopPropagation();
      const d = hit.getAttribute('data-cal-day');
      clearTimeout(calTapHoverTimer);
      el.clockCalArc.querySelectorAll('.clock-cal-seg.hovered').forEach((n) => n.classList.remove('hovered'));
      const seg = el.clockCalArc.querySelector(`.clock-cal-seg[data-cal-day="${d}"]`);
      el.clockCalArc.classList.add('hovering');
      seg?.classList.add('hovered');
      calTapHoverTimer = window.setTimeout(() => {
        calTapHoverTimer = undefined;
        seg?.classList.remove('hovered');
        el.clockCalArc.classList.remove('hovering');
      }, 1500);
      showCalReadout(hit.getAttribute('data-label') || '', 1500);
    });

    el.durTime.onpointerenter = () => { durHovering = true; renderDuration(); };
    el.durTime.onpointerleave = () => { durHovering = false; renderDuration(); };
    bindHoldAction(el.durTime, {
      holdClass: false,
      onClick: () => { durPinned = !durPinned; renderDuration(); },
      onHold: () => setLoop(!loopOn)
    });
    bindKeyClick(el.durTime);

    const toggleRadioMode = async () => {
      if (mode === MODE_RADIO) {
        const tr = curIdx >= 0 ? tracks[curIdx] : null;
        const dur = getTrackDuration(curIdx);
        setMode(MODE_NORMAL);
        if (tr && el.audio.src) {
          const baseT = progressCache[tr.id]?.t ?? activeTrackOffset ?? 0;
          applySeekSec(clampPlaybackPos(baseT, dur, false), false);
        }
        showToast('Radio mode off');
      } else {
        await activateRadioMode();
        showToast('Radio mode on');
      }
    };
    const toggleRandomPlusMode = () => {
      if (mode === MODE_RANDOM_PLUS) {
        setMode(MODE_NORMAL);
        showToast('Random+ off');
      } else {
        setMode(MODE_RANDOM_PLUS);
        if (tracks.length > 0) pickRandomTrackAndPos(!el.audio.paused || !el.audio.src);
        showToast('Random+ on');
      }
    };
    const toggleChimeMode = () => {
      chimeOn = !chimeOn;
      savePrefs();
      updateSleepBarUI();
      if (chimeOn) { showToast('Chime: ON'); triggerHalfHourChime(true); }
      else { clearSheetChime(); cancelAudioDuck(); showToast('Chime: OFF'); }
    };
    const toggleFullPlaylist = () => {
      const closingExpanded = el.plSheet.classList.contains('open') && plExpanded;
      if (closingExpanded) {
        setSheets(false, false);
      } else {
        plExpanded = true;
        updatePlaylistExpandUI();
        setSheets(true, false);
      }
    };
    const toggleMute = () => {
      if (curVolume > 0) {
        preMuteVol = curVolume;
        setVolume(0, false);
        isMuted = true;
        showToast('Muted');
      } else {
        const nextVol = preMuteVol > 0 ? preMuteVol : 1;
        setVolume(nextVol, false);
        showToast(`Volume: ${Math.round(nextVol * 100)}%`);
      }
    };

    bindHoldAction(el.modeBtn, {
      onClick: async () => {
        if (mode === MODE_RANDOM_PLUS) {
          setMode(MODE_NORMAL);
          showToast('Random+ off');
        } else {
          await toggleRadioMode();
        }
      },
      onHold: toggleRandomPlusMode
    });

    el.shuffleBtn.onclick = () => {
      setShuffle(!shuffleOn);
    };

    el.countBtn.onclick = () => {
      if (tracks.length) setTrackActiveState(tracks.map((_, i) => i), !areAllActive());
    };
    el.plEl.onclick = (e) => {
      const row = closestEl(e.target, '.track-item');
      if (!row) return;
      const idx = Number(row.getAttribute('data-idx'));
      if (closestEl(e.target, '.active-dot-btn')) { setTrackActiveState([idx], !isTrackActive(tracks[idx])); return; }
      if (idx === curIdx) {
        const dur = getTrackDuration(curIdx), rect = row.getBoundingClientRect();
        if (dur > 0 && rect.width > 0) applySeekSec(clamp((e.clientX - rect.left) / rect.width, 0, 1) * dur, true);
      } else {
        selectTrack(idx, true, mode === MODE_RANDOM_PLUS);
      }
    };

    el.aboutBody.onclick = (e) => {
      const ts = closestEl(e.target, '.md-ts-btn');
      if (ts) {
        const sec = Number(ts.getAttribute('data-sec'));
        if (Number.isFinite(sec) && sec >= 0) {
          if (curIdx >= 0 && el.audio.src) { applySeekSec(sec, true); setSheets(false, false); }
          else renderCurTime(sec, 0);
        }
        return;
      }
      if (closestEl(e.target, 'a')) return;
      const h = closestEl(e.target, '.about-heading');
      if (h) toggleAboutHeading(h);
    };
    el.aboutBody.onkeydown = (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const h = closestEl(e.target, '.about-heading');
      if (h) { e.preventDefault(); toggleAboutHeading(h); }
    };

    if ('mediaSession' in navigator) {
      /** @type {[MediaSessionAction, MediaSessionActionHandler][]} */
      const handlers = [
        ['play', () => el.audio.play().catch(() => {})],
        ['pause', () => el.audio.pause()],
        ['previoustrack', () => stepTrack(-1, true)],
        ['nexttrack', () => stepTrack(1, true)],
        ['seekbackward', (d) => applySeekSec((el.audio.currentTime || 0) - (d?.seekOffset || 15), true)],
        ['seekforward', (d) => applySeekSec((el.audio.currentTime || 0) + (d?.seekOffset || 15), true)],
        ['seekto', (d) => { if (d?.seekTime !== undefined && Number.isFinite(d.seekTime)) applySeekSec(d.seekTime, true); }]
      ];
      for (const [k, fn] of handlers) {
        try { navigator.mediaSession.setActionHandler(k, fn); } catch {}
      }
    }

    el.audio.onplay = () => {
      if (radioOn && radioPausedAtMs > 0) {
        radioPausedAtMs = 0;
        syncRadioLivePos();
      }
      updatePlayUI();
      persistCurrentProgress();
      if ('mediaSession' in navigator) { navigator.mediaSession.playbackState = 'playing'; syncMediaPosition(); }
    };
    el.audio.onpause = () => {
      if (radioOn && !applyingFolder && !el.audio.ended) radioPausedAtMs = Date.now();
      updatePlayUI();
      persistCurrentProgress();
      if (curIdx >= 0) updatePlaylistItem(curIdx);
      if ('mediaSession' in navigator) { navigator.mediaSession.playbackState = 'paused'; syncMediaPosition(); }
    };
    el.audio.ontimeupdate = () => {
      if (!seeking && el.audio.duration > 0) {
        const ct = el.audio.currentTime || 0;
        updateSeekUI((ct / el.audio.duration) * 1000);
        renderCurTime(ct, el.audio.duration);
      }
    };
    el.audio.onended = () => {
      if (sleepEndOfTrack) {
        const ended = curIdx;
        if (ended >= 0) { saveLastTrack(tracks[ended].id, 0); updatePlaylistItem(ended); }
        finishSleepTimer({ immediate: true });
        return;
      }
      if (radioOn || loopOn) return;
      const ended = curIdx;
      if (ended >= 0) { saveLastTrack(tracks[ended].id, 0); updatePlaylistItem(ended); }
      const next = getNextTrackIndex(1);
      if (next >= 0 && (shuffleOn || next > ended || ended + 1 < tracks.length)) {
        selectTrack(next, true, mode === MODE_RANDOM_PLUS);
      }
    };

    /** @type {number | undefined} */
    let seekHoverTimer;
    let seekHoverShown = false;
    const clearSeekHover = () => {
      clearTimeout(seekHoverTimer);
      seekHoverTimer = undefined;
      seekHoverShown = false;
      el.seekWrap?.classList.remove('hovering');
    };
    el.seekWrap?.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch' || seeking) return;
      const dur = el.audio.duration;
      if (!Number.isFinite(dur) || dur <= 0 || !el.seekHoverMark || !el.seekHoverTime) {
        clearSeekHover();
        return;
      }
      const r = el.seekWrap.getBoundingClientRect();
      if (r.width <= 0) return;
      const ratio = clamp((e.clientX - r.left) / r.width, 0, 1);
      el.seekHoverMark.style.left = `${(ratio * 100).toFixed(2)}%`;
      el.seekHoverTime.textContent = formatTime(ratio * dur);
      const halfW = (el.seekHoverTime.offsetWidth || 36) / 2;
      const clampedX = clamp(ratio * r.width, halfW, Math.max(halfW, r.width - halfW));
      el.seekHoverTime.style.left = `${clampedX.toFixed(1)}px`;
      if (!seekHoverShown) {
        clearTimeout(seekHoverTimer);
        seekHoverTimer = window.setTimeout(() => {
          seekHoverTimer = undefined;
          if (!seeking) {
            seekHoverShown = true;
            el.seekWrap?.classList.add('hovering');
          }
        }, 380);
      }
    });
    el.seekWrap?.addEventListener('pointerleave', clearSeekHover);
    el.seekWrap?.addEventListener('pointercancel', clearSeekHover);

    el.seekBar.oninput = () => {
      clearSeekHover();
      exitRadioIfActive();
      seeking = true;
      el.seekWrap.classList.add('dragging');
      el.cassetteWindow?.classList.add('dragging');
      updateSeekUI(el.seekBar.value);
      if (Number.isFinite(el.audio.duration)) renderCurTime((Number(el.seekBar.value) / 1000) * el.audio.duration, el.audio.duration);
    };
    el.seekBar.onchange = () => {
      if (Number.isFinite(el.audio.duration)) applySeekSec((Number(el.seekBar.value) / 1000) * el.audio.duration, true);
      seeking = false;
      el.seekWrap.classList.remove('dragging');
      el.cassetteWindow?.classList.remove('dragging');
    };

    /** @param {DragEvent} e */
    const hasDraggedFiles = (e) => Array.from(e.dataTransfer?.types || []).includes('Files');
    let dragDepth = 0;
    window.addEventListener('dragenter', (e) => {
      if (!hasDraggedFiles(e)) return;
      e.preventDefault();
      dragDepth++;
      document.body.classList.add('drop-active');
    });
    window.addEventListener('dragover', (e) => {
      if (!hasDraggedFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    });
    window.addEventListener('dragleave', () => {
      if (dragDepth > 0 && --dragDepth === 0) document.body.classList.remove('drop-active');
    });
    window.addEventListener('drop', (e) => {
      e.preventDefault();
      dragDepth = 0;
      document.body.classList.remove('drop-active');
      if (hasDraggedFiles(e)) handleFileDrop(e.dataTransfer);
    });

    // Away-duration reminder toast on return (active only when chime mode is ON, >= 15m)
    let awaySinceMs = 0;
    const markAway = () => {
      if (!awaySinceMs) awaySinceMs = Date.now();
    };
    const notifyReturnIfAway = () => {
      if (document.hidden) return;
      if (clockTimerRinging) stopClockTimerAlarm(true);
      if (!awaySinceMs) return;
      const sec = Math.round((Date.now() - awaySinceMs) / 1000);
      awaySinceMs = 0;
      if (chimeOn && sec >= 900 && el.launcher.classList.contains('hidden')) {
        showToast(`Away · ${formatCompactDuration(sec)}`, 10000);
      }
    };
    window.addEventListener('blur', markAway);
    window.addEventListener('focus', notifyReturnIfAway);

    ['visibilitychange', 'pagehide', 'beforeunload'].forEach((ev) => {
      window.addEventListener(ev, () => {
        if (ev === 'visibilitychange') {
          if (document.hidden) {
            markAway();
            stopReelLoop();
            stopAnalogClockLoop();
          } else {
            notifyReturnIfAway();
            scheduleHalfHourChime();
            updateSleepBarUI();
            if (analogClockOn) startAnalogClockLoop();
            if (calendarOn) renderCalendarScale();
            if (clockTimerEndMs > 0 && Date.now() >= clockTimerEndMs) triggerClockTimerAlarm();
            else if (clockTimerEndMs > 0) updateClockTimerVisual();
            if (!el.audio.paused) startReelLoop();
          }
        }
        if (!pickingFolder && (ev !== 'visibilitychange' || document.hidden)) persistCurrentProgress();
      });
    });
    el.pasteApplyBtn.onclick = () => {
      const snap = pendingPasteSnap;
      const enableRadio = Boolean(el.pasteRadioChk?.checked);
      closePastePrompt();
      if (snap) applySessionSnapshot(snap, { enableRadio });
    };
    el.pasteCancelBtn.onclick = () => closePastePrompt();
    window.addEventListener('paste', (e) => {
      if (isEditableEl(document.activeElement)) return;
      const text = e.clipboardData?.getData('text/plain') || '';
      if (text.trim()) {
        e.preventDefault();
        openPastePrompt(text);
      }
    });
    el.qrCopyBtn?.addEventListener('click', copyQrLink);
    el.qrCloseBtn?.addEventListener('click', closeQrPopup);
    el.qrPopup?.addEventListener('click', (e) => {
      if (e.target === el.qrPopup) closeQrPopup();
    });
    el.obsCloseBtn?.addEventListener('click', closeObsidianModal);
    el.obsCancelBtn?.addEventListener('click', closeObsidianModal);
    el.obsForm?.addEventListener('submit', (e) => {
      e.preventDefault();
      saveObsidianConfig(el.obsNoteInput?.value || '', el.obsHeadingInput?.value || '');
      closeObsidianModal();
    });
    el.tapeArcSvg?.addEventListener('pointerover', (e) => {
      const hit = closestEl(e.target, '.tape-arc-hit');
      if (!hit) return;
      el.tapeArcSvg.classList.add('hovering');
      el.tapeArcSvg.querySelectorAll('.tape-arc-seg.hovered').forEach((n) => n.classList.remove('hovered'));
      const idx = hit.getAttribute('data-idx');
      if (idx !== null) el.tapeArcSvg.querySelector(`.tape-arc-seg[data-seg-idx="${idx}"]`)?.classList.add('hovered');
    });
    el.tapeArcSvg?.addEventListener('pointerout', (e) => {
      const next = closestEl(e.relatedTarget, '.tape-arc-hit');
      if (!next) {
        el.tapeArcSvg.classList.remove('hovering');
        el.tapeArcSvg.querySelectorAll('.tape-arc-seg.hovered').forEach((n) => n.classList.remove('hovered'));
      }
    });
    const isBgTarget = (/** @type {Event} */ e) =>
      el.launcher.classList.contains('hidden') && !el.qrPopup?.classList.contains('open')
      && !el.obsPopup?.classList.contains('open')
      && !el.pastePrompt?.classList.contains('open')
      && (e.target === document.body || e.target === document.documentElement);

    bindHoldAction(el.tapeArcSvg, {
      holdClass: false,
      match: (e) => Boolean(closestEl(e.target, '.tape-arc-hit')),
      onHold: () => {
        plExpanded = false;
        updatePlaylistExpandUI();
        setSheets(true, false);
      },
      onClick: (e) => {
        const hit = closestEl(e.target, '.tape-arc-hit');
        const idx = hit ? Number(hit.getAttribute('data-idx')) : -1;
        if (!Number.isInteger(idx) || idx < 0 || idx >= tracks.length) return;
        if (idx !== curIdx) selectTrack(idx, true, mode === MODE_RANDOM_PLUS);
        else if (mode === MODE_RANDOM_PLUS && el.audio.src) {
          const dur = getTrackDuration(curIdx);
          if (dur > 0) applySeekSec(computeRandomPos(dur), true);
        }
      }
    });

    let bgDragId = -1;
    /** @type {number | undefined} */
    let bgHoldTimer;
    let bgStartY = 0;
    let bgStartVol = bgNoiseVol;
    let bgDownMs = 0;
    let bgWasOn = false;
    let bgHeld = false;
    let bgDragged = false;

    /** @param {boolean} cancelled */
    const finishBgGesture = (cancelled) => {
      if (bgDragId === -1) return;
      clearTimeout(bgHoldTimer);
      bgHoldTimer = undefined;
      const wasHeld = bgHeld;
      const wasDragged = bgDragged;
      const wasAlreadyOn = bgWasOn;
      const downMs = bgDownMs;
      const pointerId = bgDragId;
      bgDragId = -1;
      bgHeld = false;
      bgDragged = false;
      document.body.classList.remove('noise-dragging');
      try { if (document.body.hasPointerCapture(pointerId)) document.body.releasePointerCapture(pointerId); } catch {}
      if (cancelled) { pulseTaps = []; return; }
      if (wasDragged) {
        pulseTaps = [];
        savePrefs();
      } else if (wasHeld) {
        pulseTaps = [];
        if (wasAlreadyOn) setBgNoise(false);
      } else {
        handleBgTap(downMs || performance.now());
      }
    };

    document.addEventListener('pointerdown', (e) => {
      if ((e.pointerType === 'mouse' && e.button !== 0) || !isBgTarget(e)) return;
      bgDragId = e.pointerId;
      bgStartY = e.clientY;
      bgStartVol = bgNoiseVol;
      bgDownMs = performance.now();
      bgWasOn = bgNoiseOn;
      bgHeld = false;
      bgDragged = false;
      try { document.body.setPointerCapture(e.pointerId); } catch {}
      clearTimeout(bgHoldTimer);
      bgHoldTimer = window.setTimeout(() => {
        if (bgDragId !== e.pointerId) return;
        bgHeld = true;
        document.body.classList.add('noise-dragging');
        if (!bgNoiseOn) {
          setBgNoise(true);
        } else {
          showToast(`Noise: ${Math.round(bgNoiseVol * 100)}%`);
        }
      }, 280);
    });
    document.addEventListener('contextmenu', (e) => { if (isBgTarget(e)) e.preventDefault(); });

    window.addEventListener('pointermove', (e) => {
      if (bgDragId === -1 || e.pointerId !== bgDragId) return;
      const dy = bgStartY - e.clientY;
      if (!bgDragged) {
        if (Math.abs(dy) < 8) return;
        if (!bgHeld && !bgWasOn) return;
        bgDragged = true;
        bgHeld = true;
        clearTimeout(bgHoldTimer);
        bgHoldTimer = undefined;
        document.body.classList.add('noise-dragging');
        bgStartY = e.clientY;
        bgStartVol = bgNoiseVol;
      }
      const rangePx = Math.max(180, Math.min(300, window.innerHeight * 0.35));
      setBgNoiseVolume(bgStartVol + (bgStartY - e.clientY) / rangePx, false);
    });

    window.addEventListener('pointerup', (e) => {
      if (e.pointerId === bgDragId) finishBgGesture(false);
    });
    window.addEventListener('pointercancel', (e) => {
      if (e.pointerId === bgDragId) finishBgGesture(true);
    });
    document.addEventListener('touchmove', (e) => {
      if (bgDragId !== -1) e.preventDefault();
    }, { passive: false });
    window.addEventListener('resize', () => { syncLayout(); syncCompactClockSlot(); });

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (el.obsPopup?.classList.contains('open')) { e.preventDefault(); closeObsidianModal(); return; }
        if (el.qrPopup?.classList.contains('open')) { e.preventDefault(); closeQrPopup(); return; }
        if (el.pastePrompt?.classList.contains('open')) { e.preventDefault(); closePastePrompt(); return; }
        if (el.plSheet.classList.contains('open') || el.aboutSheet.classList.contains('open')) { e.preventDefault(); setSheets(false, false); return; }
      }
      const isMod = (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey;
      if (isMod && !isEditableEl(document.activeElement)) {
        if (e.code === 'KeyC') { e.preventDefault(); openSessionQrPopup(); return; }
        if (e.code === 'KeyX') { e.preventDefault(); triggerSessionReset(true); return; }
        if (e.code === 'KeyV') {
          if (navigator.clipboard?.readText) {
            e.preventDefault();
            navigator.clipboard.readText()
              .then((txt) => (txt && txt.trim() ? openPastePrompt(txt) : showToast('Clipboard empty')))
              .catch(() => showToast('Paste hash with Ctrl/Cmd+V'));
          }
          return;
        }
      }
      if ((e.altKey || e.metaKey) && !e.ctrlKey && !e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault(); setVolume(curVolume + (e.key === 'ArrowUp' ? 0.05 : -0.05), true); return;
      }
      if (!el.launcher.classList.contains('hidden')) {
        if (e.key === 'Enter' && document.activeElement !== el.openBtn) { e.preventDefault(); el.openBtn.click(); }
        return;
      }
      const ae = document.activeElement;
      if (isEditableEl(ae) || el.obsPopup?.classList.contains('open')) return;

      if (!e.metaKey && !e.ctrlKey && !e.altKey) {
        const sh = e.shiftKey;
        if (e.code === 'KeyR') { e.preventDefault(); if (sh) toggleRandomPlusMode(); else toggleRadioMode(); return; }
        if (e.code === 'KeyS') { e.preventDefault(); if (sh) saveFreshStateSnapshot(); else setShuffle(!shuffleOn); return; }
        if (e.code === 'KeyO') { e.preventDefault(); if (sh) openFolder(); else openObsidianNote(); return; }
        if (e.code === 'KeyC') {
          e.preventDefault();
          if (sh) {
            if (!analogClockOn) showToast('Turn on Clock first');
            else setCalendarScale(!calendarOn, true);
          } else {
            setAnalogClock(!analogClockOn, true);
          }
          return;
        }
        if (e.code === 'KeyT' && sh) { e.preventDefault(); toggleChimeMode(); return; }
        if (e.code === 'KeyW' && sh) { e.preventDefault(); toggleStopwatch(); return; }
        if (e.code === 'KeyM') {
          e.preventDefault();
          if (sh) {
            if (!analogClockOn) setAnalogClock(true, true);
            setClockBreath(!breathOn, true);
          } else {
            toggleMute();
          }
          return;
        }
        if (e.code === 'KeyI') {
          e.preventDefault();
          if (sh) window.open('https://github.com/albi-art/offline-tape-player', '_blank', 'noopener,noreferrer');
          else setSheets(false, !el.aboutSheet.classList.contains('open'));
          return;
        }
        if (e.code === 'KeyL' && !sh) { e.preventDefault(); setLoop(!loopOn); return; }
        if (e.code === 'KeyP' && !sh) { e.preventDefault(); toggleFullPlaylist(); return; }
        if (e.code === 'KeyN' && !sh) { e.preventDefault(); setBgNoise(!bgNoiseOn); return; }
      }

      const tag = ae?.tagName?.toLowerCase();
      const role = ae?.getAttribute?.('role');
      if (tag === 'button' || role === 'button' || role === 'slider') return;

      if (e.code === 'Space' || e.key === ' ') { e.preventDefault(); togglePlay(); }
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault(); applySeekSec((el.audio.currentTime || 0) + (e.key === 'ArrowRight' ? 5 : -5), true);
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault(); stepTrack(e.key === 'ArrowDown' ? 1 : -1, !el.audio.paused);
      }
    });
  }

  // #########################################################################
  // TECHNICAL & HELPER UTILITIES
  // #########################################################################

  // =========================================================================
  // Gesture & Input Helpers
  // =========================================================================

  /**
   * @param {EventTarget | null} node
   * @param {{ onClick?: (e: MouseEvent) => void, onHold: () => void, holdClass?: boolean, canHold?: () => boolean, match?: (e: Event) => boolean, delayMs?: number }} opts
   */
  function bindHoldAction(node, { onClick, onHold, holdClass = true, canHold, match, delayMs = 280 }) {
    if (!node) return;
    const htmlNode = node instanceof Element ? node : null;
    /** @type {number | undefined} */
    let timer;
    let suppressClick = false;
    const cancel = () => {
      clearTimeout(timer);
      timer = undefined;
      if (holdClass && htmlNode) htmlNode.classList.remove('holding');
    };
    node.addEventListener('pointerdown', (ev) => {
      const e = /** @type {PointerEvent} */ (ev);
      if (e.button || (canHold && !canHold()) || (match && !match(e))) return;
      suppressClick = false;
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = undefined;
        suppressClick = true;
        if (holdClass && htmlNode) htmlNode.classList.remove('holding');
        onHold();
      }, delayMs);
      if (holdClass && htmlNode) htmlNode.classList.add('holding');
    });
    node.addEventListener('pointerup', () => {
      cancel();
      if (suppressClick) setTimeout(() => { suppressClick = false; }, 0);
    });
    const abort = () => { cancel(); suppressClick = false; };
    node.addEventListener('pointerleave', abort);
    node.addEventListener('pointercancel', abort);
    node.addEventListener('contextmenu', (e) => { if (!match || match(e)) e.preventDefault(); });
    if (onClick) {
      node.addEventListener('click', (ev) => {
        if (suppressClick) { suppressClick = false; return; }
        if (match && !match(ev)) return;
        onClick(/** @type {MouseEvent} */ (ev));
      });
    }
  }

  /**
   * @param {EventTarget} target
   * @param {(steps: number) => void} onStep
   * @param {(e: WheelEvent) => boolean} [guard]
   */
  function bindWheelSteps(target, onStep, guard) {
    let acc = 0;
    target.addEventListener('wheel', (ev) => {
      const e = /** @type {WheelEvent} */ (ev);
      if (guard && !guard(e)) return;
      e.preventDefault();
      const dy = e.deltaMode === 1 ? e.deltaY * 24 : (e.deltaMode === 2 ? e.deltaY * 120 : e.deltaY);
      if ((acc > 0 && dy < 0) || (acc < 0 && dy > 0)) acc = 0;
      acc += dy;
      const steps = Math.trunc(acc / 24);
      if (steps) { acc -= steps * 24; onStep(steps); }
    }, { passive: false });
  }

  function bindVolumeControl() {
    const volTarget = el.volRail || el.volStrip;
    let drag = false;
    /** @param {PointerEvent} e */
    const setFromY = (e) => {
      const r = el.volStrip.getBoundingClientRect();
      if (r.height > 0) setVolume((r.bottom - e.clientY) / r.height, false);
    };
    /** @param {PointerEvent} e */
    const endDrag = (e) => {
      if (!drag) return;
      drag = false;
      el.volStrip.classList.remove('dragging');
      try { if (e) volTarget.releasePointerCapture(e.pointerId); } catch {}
      setVolume(curVolume, true);
    };

    volTarget.onpointerdown = (e) => {
      if (e.button) return;
      e.preventDefault();
      drag = true;
      el.volStrip.classList.add('dragging');
      try { volTarget.setPointerCapture(e.pointerId); } catch {}
      setFromY(e);
    };
    volTarget.onpointermove = (e) => { if (drag) setFromY(e); };
    volTarget.onpointerup = volTarget.onpointercancel = endDrag;
    bindWheelSteps(volTarget, (steps) => setVolume(curVolume - steps * 0.05, true));
    el.volStrip.onkeydown = (e) => {
      const delta = { ArrowUp: 0.05, ArrowRight: 0.05, ArrowDown: -0.05, ArrowLeft: -0.05 }[e.key];
      if (delta !== undefined) { e.preventDefault(); setVolume(curVolume + delta, true); }
      else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); setVolume(e.key === 'End' ? 1 : 0, true); }
    };
  }

  function bindPlaySpeedMenu() {
    /** @type {number | undefined} */
    let timer;
    let holdId = -1;
    let holding = false, movedToMenu = false, suppressClick = false;
    /** @type {HTMLElement | null} */
    let hov = null;
    /** @param {PointerEvent} e */
    const speedOptAt = (e) => {
      const opt = closestEl(document.elementFromPoint(e.clientX, e.clientY), '.speed-opt');
      return (opt && el.speedMenu.contains(opt)) ? opt : null;
    };
    const close = () => {
      el.speedMenu.classList.remove('open');
      el.playBtn.classList.remove('holding');
      hov?.classList.remove('hover-opt');
      hov = null;
    };

    el.playBtn.onpointerdown = (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      holdId = e.pointerId;
      holding = false;
      movedToMenu = false;
      suppressClick = false;
      try { el.playBtn.setPointerCapture(e.pointerId); } catch {}
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (holdId !== e.pointerId) return;
        holding = true;
        suppressClick = true;
        el.speedMenu.classList.add('open');
        el.playBtn.classList.add('holding');
      }, 280);
    };
    el.playBtn.oncontextmenu = (e) => e.preventDefault();
    window.addEventListener('pointermove', (e) => {
      if (!holding || e.pointerId !== holdId) return;
      const opt = speedOptAt(e);
      if (opt) movedToMenu = true;
      if (opt !== hov) { hov?.classList.remove('hover-opt'); hov = opt; hov?.classList.add('hover-opt'); }
    });
    window.addEventListener('touchmove', (e) => {
      if (holding) e.preventDefault();
    }, { passive: false });
    const endHold = (/** @type {PointerEvent | null} */ e) => {
      if (e && e.pointerId !== holdId) return;
      clearTimeout(timer);
      const pid = holdId;
      holdId = -1;
      try { if (pid !== -1 && el.playBtn.hasPointerCapture(pid)) el.playBtn.releasePointerCapture(pid); } catch {}
      if (!holding) return;
      holding = false;
      const opt = e ? speedOptAt(e) : null;
      if (opt) {
        setSpeed(opt.getAttribute('data-speed'));
        close();
      } else if (movedToMenu || !e) {
        close();
      } else {
        el.playBtn.classList.remove('holding');
      }
      movedToMenu = false;
      setTimeout(() => { suppressClick = false; }, 0);
    };
    window.addEventListener('pointerup', endHold);
    window.addEventListener('pointercancel', (e) => { if (e.pointerId === holdId) endHold(null); });

    el.playBtn.onclick = () => {
      if (suppressClick) { suppressClick = false; return; }
      el.speedMenu.classList.contains('open') ? close() : togglePlay();
    };
    el.speedMenu.onclick = (e) => {
      const opt = closestEl(e.target, '.speed-opt');
      if (opt) { setSpeed(opt.getAttribute('data-speed')); close(); }
    };
    document.addEventListener('pointerdown', (e) => {
      if (el.speedMenu.classList.contains('open') && !(e.target instanceof Node && el.playWrap.contains(e.target))) close();
    });
  }

  function bindSheetSleepBar() {
    if (!el.sheetBtn || !el.sheetSleepFill) return;
    let dragId = -1;
    /** @type {number | undefined} */
    let holdTimer;
    let startX = 0;
    let startEdge = false;
    let held = false;
    let dragged = false;
    let previewPreset = '0';

    const presetMeta = (/** @type {number} */ ratio) => {
      if (ratio < 0.1) return { key: '0', pct: 0, label: 'Off' };
      if (ratio < 0.42) return { key: '15', pct: 33.33, label: '15m' };
      if (ratio < 0.74) return { key: '30', pct: 66.67, label: '30m' };
      return { key: 'end', pct: 100, label: 'End' };
    };

    const restoreChevron = () => {
      if (stopwatchStartMs > 0) {
        renderStopwatchRunning();
        return;
      }
      if (!el.sheetBtn.classList.contains('chime')) {
        el.chevron.innerHTML = (el.plSheet.classList.contains('open') && plExpanded) ? ICONS.down : ICONS.up;
      }
    };

    const finish = (/** @type {boolean} */ cancelled) => {
      if (dragId === -1) return;
      clearTimeout(holdTimer);
      holdTimer = undefined;
      const pid = dragId;
      const wasHeld = held;
      const wasEdge = startEdge;
      const wasDragged = dragged;
      const chosen = previewPreset;
      dragId = -1;
      held = false;
      startEdge = false;
      dragged = false;
      el.sheetBtn.classList.remove('holding', 'sleep-dragging');
      try { if (el.sheetBtn.hasPointerCapture(pid)) el.sheetBtn.releasePointerCapture(pid); } catch {}
      restoreChevron();
      if (cancelled) { updateSleepBarUI(); return; }
      if (wasDragged) {
        setSleepTimer(chosen);
      } else if (wasHeld) {
        if (wasEdge) {
          toggleStopwatch();
        } else {
          chimeOn = !chimeOn;
          savePrefs();
          updateSleepBarUI();
          if (chimeOn) { showToast('Chime: ON'); triggerHalfHourChime(true); }
          else { clearSheetChime(); cancelAudioDuck(); showToast('Chime: OFF'); }
        }
      } else {
        const closingExpanded = el.plSheet.classList.contains('open') && plExpanded;
        if (closingExpanded) {
          setSheets(false, false);
        } else {
          plExpanded = true;
          updatePlaylistExpandUI();
          setSheets(true, false);
        }
      }
    };

    el.sheetBtn.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      dragId = e.pointerId;
      startX = e.clientX;
      const r = el.sheetBtn.getBoundingClientRect();
      const startRatio = r.width > 0 ? (e.clientX - r.left) / r.width : 0.5;
      startEdge = startRatio < 0.25 || startRatio > 0.75;
      held = false;
      dragged = false;
      previewPreset = sleepEndOfTrack ? 'end' : (sleepEndMs > 0 ? sleepPreset : '0');
      el.sheetBtn.classList.add('holding');
      try { el.sheetBtn.setPointerCapture(e.pointerId); } catch {}
      clearTimeout(holdTimer);
      holdTimer = window.setTimeout(() => {
        if (dragId !== e.pointerId || dragged) return;
        held = true;
        el.sheetBtn.classList.remove('holding');
      }, 280);
    });

    const updateEdgeHover = (/** @type {PointerEvent} */ e) => {
      if (dragId !== -1 || e.pointerType !== 'mouse') return;
      const r = el.sheetBtn.getBoundingClientRect();
      const ratio = r.width > 0 ? (e.clientX - r.left) / r.width : 0.5;
      const left = ratio < 0.25;
      const right = ratio > 0.75;
      const wasEdge = el.sheetBtn.classList.contains('edge-left') || el.sheetBtn.classList.contains('edge-right');
      el.sheetBtn.classList.toggle('edge-left', left);
      el.sheetBtn.classList.toggle('edge-right', right);
      if (left || right) {
        setTip(el.sheetBtn, stopwatchStartMs > 0 ? 'Hold Edge: Stop Stopwatch' : 'Hold Edge: Start Stopwatch');
      } else if (wasEdge) {
        updateSleepBarUI();
      }
    };
    const clearEdgeHover = () => {
      if (!el.sheetBtn.classList.contains('edge-left') && !el.sheetBtn.classList.contains('edge-right')) return;
      el.sheetBtn.classList.remove('edge-left', 'edge-right');
      updateSleepBarUI();
    };

    el.sheetBtn.addEventListener('pointerenter', updateEdgeHover);
    el.sheetBtn.addEventListener('pointerleave', clearEdgeHover);
    el.sheetBtn.addEventListener('pointermove', (e) => {
      if (dragId === -1) { updateEdgeHover(e); return; }
      if (e.pointerId !== dragId) return;
      if (!dragged) {
        if (Math.abs(e.clientX - startX) < 10) return;
        dragged = true;
        held = false;
        clearTimeout(holdTimer);
        holdTimer = undefined;
        el.sheetBtn.classList.remove('holding');
        el.sheetBtn.classList.add('sleep-dragging');
      }
      const r = el.sheetBtn.getBoundingClientRect();
      const ratio = r.width > 0 ? clamp((e.clientX - r.left) / r.width, 0, 1) : 0;
      const m = presetMeta(ratio);
      previewPreset = m.key;
      el.sheetSleepFill.style.width = `${m.pct}%`;
      el.chevron.innerHTML = `<span class="sheet-sleep-label">${m.label}</span>`;
    });

    el.sheetBtn.addEventListener('pointerup', (e) => { if (e.pointerId === dragId) finish(false); });
    el.sheetBtn.addEventListener('pointercancel', (e) => { if (e.pointerId === dragId) finish(true); });
    el.sheetBtn.addEventListener('contextmenu', (e) => e.preventDefault());
    el.sheetBtn.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        setSheets(!el.plSheet.classList.contains('open'), false);
      }
    });
  }

  /**
   * @param {HTMLElement} btn
   * @param {number} dir
   * @param {string} idleSvg
   * @param {string} seekSvg
   */
  function bindStepSeek(btn, dir, idleSvg, seekSvg) {
    /** @type {number | undefined} */
    let timer;
    /** @type {number | undefined} */
    let iv;
    let holding = false, ticks = 0, wasPausedBeforeHold = false;
    btn.innerHTML = idleSvg;

    const step = () => {
      if (!el.audio.src) return;
      exitRadioIfActive();
      ticks++;
      applySeekSec((el.audio.currentTime || 0) + dir * (ticks > 10 ? 15 : 5), false);
    };
    btn.onpointerdown = (e) => {
      if (e.button) return;
      holding = false; ticks = 0; wasPausedBeforeHold = false;
      clearTimeout(timer); clearInterval(iv);
      timer = window.setTimeout(() => {
        holding = true; btn.classList.add('holding'); btn.innerHTML = seekSvg;
        step();
        if (el.audio.src && el.audio.paused) {
          wasPausedBeforeHold = true;
          el.audio.play().catch(() => {});
        }
        iv = window.setInterval(step, 150);
      }, 280);
    };
    /** @param {boolean} fire */
    const end = (fire) => {
      clearTimeout(timer); clearInterval(iv);
      btn.classList.remove('holding'); btn.innerHTML = idleSvg;
      if (holding) {
        holding = false;
        if (wasPausedBeforeHold) {
          wasPausedBeforeHold = false;
          el.audio.pause();
        }
        if (curIdx >= 0) { saveLastTrack(tracks[curIdx].id, el.audio.currentTime); updatePlaylistItem(curIdx); }
      } else if (fire) {
        stepTrack(dir, !el.audio.paused);
      }
    };
    btn.onpointerup = () => end(true);
    btn.onpointerleave = btn.onpointercancel = () => end(false);
  }

  // =========================================================================
  // Tooltips, Toasts & QR Renderer
  // =========================================================================

  /**
   * @param {string} msg
   * @param {number} [durationMs]
   */
  function showToast(msg, durationMs = 1500) {
    if (!el.toast) return;
    el.toast.textContent = msg;
    el.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => el.toast.classList.remove('show'), durationMs);
  }

  /** @type {HTMLElement | null} */
  let activeTipTarget = null;
  /** @type {number | undefined} */
  let tipShowTimer;
  const TIP_DELAY_MS = 750;

  /** @param {HTMLElement | null} target */
  function positionTooltip(target) {
    const tipEl = el.tooltip;
    if (!tipEl || !target) return;
    const text = target.getAttribute('data-tip');
    if (!text) { hideTooltip(); return; }
    tipEl.textContent = text;
    const r = target.getBoundingClientRect();
    const tw = tipEl.offsetWidth;
    const th = tipEl.offsetHeight;
    const pad = 10;
    const left = clamp(r.left + r.width / 2 - tw / 2, pad, Math.max(pad, window.innerWidth - tw - pad));
    const aboveTop = r.top - th - 10;
    const top = aboveTop >= pad ? aboveTop : Math.min(window.innerHeight - th - pad, r.bottom + 10);
    tipEl.style.left = Math.round(left) + 'px';
    tipEl.style.top = Math.round(top) + 'px';
    tipEl.classList.add('show');
  }

  /** @param {HTMLElement | null} target */
  function scheduleTooltip(target) {
    clearTimeout(tipShowTimer);
    tipShowTimer = undefined;
    el.tooltip?.classList.remove('show');
    activeTipTarget = target;
    if (!target || !target.getAttribute('data-tip')) return;
    tipShowTimer = window.setTimeout(() => {
      tipShowTimer = undefined;
      if (activeTipTarget === target && target.isConnected) positionTooltip(target);
    }, TIP_DELAY_MS);
  }

  function hideTooltip() {
    clearTimeout(tipShowTimer);
    tipShowTimer = undefined;
    activeTipTarget = null;
    el.tooltip?.classList.remove('show');
  }

  /**
   * @param {HTMLElement | null} node
   * @param {string} text
   */
  function setTip(node, text) {
    if (!node) return;
    const val = String(text || '');
    if (val) node.setAttribute('data-tip', val);
    else node.removeAttribute('data-tip');
    if (activeTipTarget === node && el.tooltip?.classList.contains('show')) {
      if (val) positionTooltip(node);
      else hideTooltip();
    }
  }

  function bindTooltips() {
    document.addEventListener('pointerover', (e) => {
      if (e.pointerType === 'touch') return;
      const target = closestEl(e.target, '[data-tip]');
      if (!target) { if (activeTipTarget) hideTooltip(); return; }
      if (target === activeTipTarget) return;
      scheduleTooltip(target);
    });
    document.addEventListener('pointerout', (e) => {
      if (!activeTipTarget) return;
      const next = closestEl(e.relatedTarget, '[data-tip]');
      if (!next) hideTooltip();
      else if (next !== activeTipTarget) scheduleTooltip(next);
    });
    document.addEventListener('focusin', (e) => {
      const target = closestEl(e.target, '[data-tip]');
      if (target) scheduleTooltip(target);
    });
    document.addEventListener('focusout', hideTooltip);
    document.addEventListener('pointerdown', hideTooltip);
    window.addEventListener('scroll', hideTooltip, true);
    window.addEventListener('blur', hideTooltip);
  }

  // =========================================================================
  let currentQrLink = '';

  /** @param {string} fullLink */
  function renderQrPopup(fullLink) {
    if (!el.qrPopup || !el.qrCanvas) return;
    currentQrLink = String(fullLink || '');
    const ctx = el.qrCanvas.getContext('2d');
    if (!ctx) return;

    const w = el.qrCanvas.width;
    const h = el.qrCanvas.height;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);

    const qrFactory = /** @type {any} */ (window).qrcode;
    if (typeof qrFactory === 'function') {
      try {
        const qr = qrFactory(0, 'L');
        qr.addData(currentQrLink);
        qr.make();
        const count = qr.getModuleCount();
        const quiet = 4;
        const cell = Math.max(1, Math.floor(w / (count + quiet * 2)));
        const pad = Math.floor((w - cell * count) / 2);
        ctx.fillStyle = '#000000';
        for (let r = 0; r < count; r++) {
          for (let c = 0; c < count; c++) {
            if (qr.isDark(r, c)) ctx.fillRect(pad + c * cell, pad + r * cell, cell, cell);
          }
        }
      } catch {
        ctx.fillStyle = '#181414';
        ctx.font = '12px ui-monospace, Menlo, monospace';
        ctx.textAlign = 'center';
        ctx.fillText('Link too long for QR', w / 2, h / 2);
      }
    } else {
      ctx.fillStyle = '#181414';
      ctx.font = '12px ui-monospace, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('QR script not loaded', w / 2, h / 2);
    }

    if (el.qrLinkPreview) el.qrLinkPreview.textContent = currentQrLink;
    el.qrPopup.classList.add('open');
  }

  function closeQrPopup() {
    el.qrPopup?.classList.remove('open');
  }

  let obsArmed = false;
  /** @type {number | undefined} */
  let obsArmTimer;

  function disarmObsidianOpen() {
    obsArmed = false;
    clearTimeout(obsArmTimer);
    obsArmTimer = undefined;
  }

  /**
   * @param {string} note
   * @param {string} [heading]
   */
  function buildObsidianOpenUrl(note, heading = '') {
    const n = String(note || '').trim();
    if (!n) return 'obsidian://open';
    const h = String(heading || '').trim().replace(/^#+\s*/, '');
    return `obsidian://open?file=${encodeURIComponent(h ? `${n}#${h}` : n)}`;
  }

  function loadObsidianConfig() {
    const raw = storage.getJson(KEYS.obsidian);
    if (isObj(raw)) {
      obsidianNote = typeof raw.note === 'string' ? raw.note.trim() : '';
      obsidianHeading = typeof raw.heading === 'string' ? raw.heading.trim().replace(/^#+\s*/, '') : '';
    } else {
      obsidianNote = '';
      obsidianHeading = '';
    }
  }

  function updateReelRTip() {
    if (!el.reelR) return;
    if (obsidianNote) {
      const target = obsidianHeading ? `${obsidianNote} #${obsidianHeading}` : obsidianNote;
      setTip(el.reelR, `Click: Open "${target}" · Hold: Edit`);
    } else {
      setTip(el.reelR, 'Click ×2: Open Obsidian · Hold: Set Note');
    }
  }

  /**
   * @param {string} note
   * @param {string} [heading]
   */
  function saveObsidianConfig(note, heading = '') {
    disarmObsidianOpen();
    obsidianNote = String(note || '').trim();
    obsidianHeading = String(heading || '').trim().replace(/^#+\s*/, '');
    if (obsidianNote) {
      storage.setJson(KEYS.obsidian, { note: obsidianNote, heading: obsidianHeading });
    } else {
      storage.del(KEYS.obsidian);
    }
    updateReelRTip();
  }

  function openObsidianModal() {
    if (!el.obsPopup) return;
    disarmObsidianOpen();
    setSheets(false, false);
    if (el.obsNoteInput) el.obsNoteInput.value = obsidianNote;
    if (el.obsHeadingInput) el.obsHeadingInput.value = obsidianHeading;
    el.obsPopup.classList.add('open');
    el.playerSheet?.classList.add('covered');
    window.setTimeout(() => el.obsNoteInput?.focus(), 0);
  }

  function closeObsidianModal() {
    el.obsPopup?.classList.remove('open');
    if (!el.plSheet.classList.contains('open') && !el.aboutSheet.classList.contains('open')) {
      el.playerSheet?.classList.remove('covered');
    }
  }

  function openObsidianNote() {
    if (!obsidianNote && !obsArmed) {
      obsArmed = true;
      showToast('Click again to open Obsidian · Hold to set note');
      clearTimeout(obsArmTimer);
      obsArmTimer = window.setTimeout(disarmObsidianOpen, 2500);
      return '';
    }
    disarmObsidianOpen();
    const url = buildObsidianOpenUrl(obsidianNote, obsidianHeading);
    const a = document.createElement('a');
    a.href = url;
    if (typeof a.click === 'function') a.click();
    return url;
  }

  init();
})();
