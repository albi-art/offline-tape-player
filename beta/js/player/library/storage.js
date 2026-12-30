// @ts-check
(() => {
  'use strict';

  const ns = /** @type {any} */ (window).TapeBeta || (/** @type {any} */ (window).TapeBeta = {});
  const { isObj, clamp, round3, storage, clampPlaybackPos, bgImageStore, stripUrlHash } = ns.utils;
  const { encodePrefsB64, parseRawPrefsBase64, normalizeTimerNotesList } = ns.prefs;

  const BG_NAMES = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'].map((ext) => `_bg.${ext}`));
  const BG_MAX_MB = 10;
  const BG_MAX_BYTES = BG_MAX_MB * 1024 * 1024;
  const BG_MAX_SIDE = 2560;            // larger static images are downscaled to this long side
  const BG_MAX_SRC_PIXELS = 40e6;      // sources above this are skipped (decoding alone would be too heavy)
  const CLOCK_OFFSET_DEADZONE_MS = 2000;
  const RADIO_OFFSET_MAX_MS = 2000;
  const DEFAULT_AMB_VOL = 0.35;

  /**
   * Create library persistence, background-image, and clock-offset helpers.
   * @param {any} ctx
   */
  function createLibraryStorage(ctx) {
    const { el, KEYS, MODES, state: s, ui: { showToast } } = ctx;
    const { MODE_NORMAL, MODE_RANDOM_PLUS, MODE_RADIO } = MODES;

    /** @type {string | null} */
    let customBgUrl = null;
    /** @type {string | null} */
    let folderBgUrl = null;
    let customBgToken = 0;
    let folderBgToken = 0;

    /** @param {string} url @returns {Promise<HTMLImageElement>} */
    function loadImage(url) {
      return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('decode failed'));
        img.src = url;
      });
    }

    /**
     * Validate and, if needed, downscale the background image.
     * @param {File} file
     * @returns {Promise<{ url: string, blob: Blob } | { error: string }>}
     */
    async function prepareFolderBg(file) {
      if (file.size > BG_MAX_BYTES) return { error: `${file.name} is larger than ${BG_MAX_MB} MB — skipped` };
      const srcUrl = URL.createObjectURL(file);
      try {
        const img = await loadImage(srcUrl);
        const w = img.naturalWidth, h = img.naturalHeight;
        if (!(w > 0 && h > 0)) throw new Error('bad size');
        if (w * h > BG_MAX_SRC_PIXELS) { URL.revokeObjectURL(srcUrl); return { error: `${file.name} is too large (${w}×${h}) — skipped` }; }
        const longSide = Math.max(w, h);
        if (longSide <= BG_MAX_SIDE) return { url: srcUrl, blob: file };
        if (file.type === 'image/gif' || /\.gif$/i.test(file.name)) {
          URL.revokeObjectURL(srcUrl);
          return { error: `${file.name} is larger than ${BG_MAX_SIDE}px — skipped` };
        }
        const k = BG_MAX_SIDE / longSide;
        const tw = Math.round(w * k), th = Math.round(h * k);
        const canvas = document.createElement('canvas');
        canvas.width = tw; canvas.height = th;
        const g = canvas.getContext('2d');
        if (!g) throw new Error('no 2d context');
        g.imageSmoothingQuality = 'high';
        g.drawImage(img, 0, 0, tw, th);
        URL.revokeObjectURL(srcUrl);
        const blob = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', 0.9));
        canvas.width = canvas.height = 0;
        if (!blob) throw new Error('encode failed');
        const outBlob = /** @type {Blob} */ (blob);
        return { url: URL.createObjectURL(outBlob), blob: outBlob };
      } catch {
        URL.revokeObjectURL(srcUrl);
        return { error: `${file.name} could not be loaded` };
      }
    }

    async function loadCustomBackground() {
      const token = ++customBgToken;
      const blob = await bgImageStore.get();
      if (token !== customBgToken || !blob) return;
      if (customBgUrl) URL.revokeObjectURL(customBgUrl);
      customBgUrl = URL.createObjectURL(blob);
      s.bgCustomImageUrl = customBgUrl;
      ctx.ui?.syncBgImageUI?.();
      ctx.ui?.syncBgColor?.();
    }

    /** @param {File} file */
    async function applyCustomBackground(file) {
      const token = ++customBgToken;
      const res = await prepareFolderBg(file);
      if (token !== customBgToken) { if ('url' in res) URL.revokeObjectURL(res.url); return; }
      if ('error' in res) { showToast(res.error, 3000, { recallable: true }); return; }
      if (customBgUrl) URL.revokeObjectURL(customBgUrl);
      customBgUrl = res.url;
      s.bgCustomImageUrl = res.url;
      await bgImageStore.set(res.blob);
      ctx.ui?.syncBgImageUI?.();
      ctx.ui?.setBgMode?.('custom', true);
    }

    /**
     * @param {File} file
     * @returns {boolean} true if the paste was handled as a background
     */
    function setPastedBackground(file) {
      applyCustomBackground(file);
      return true;
    }

    /** @param {File | null} file */
    async function setFolderBackground(file) {
      const token = ++folderBgToken;
      if (folderBgUrl) { URL.revokeObjectURL(folderBgUrl); folderBgUrl = null; }
      s.bgFolderImageUrl = null;
      ctx.ui?.syncBgImageUI?.();
      ctx.ui?.syncBgColor?.();
      if (!file) return;

      const res = await prepareFolderBg(file);
      if (token !== folderBgToken) { if ('url' in res) URL.revokeObjectURL(res.url); return; }
      if ('error' in res) { showToast(res.error, 3000, { recallable: true }); return; }

      folderBgUrl = res.url;
      s.bgFolderImageUrl = res.url;
      ctx.ui?.syncBgImageUI?.();
      ctx.ui?.syncBgColor?.();
    }

    /**
     * @param {string | null} id
     * @param {number} offsetSec
     * @param {{ updateCache?: boolean }} [opts]
     */
    function saveLastTrack(id, offsetSec, { updateCache = true } = {}) {
      if (!id) {
        s.activeTrackId = null;
        s.activeTrackOffset = 0;
        storage.del(KEYS.last);
        return;
      }
      const off = round3(Math.max(0, Number(offsetSec) || 0));
      s.activeTrackId = id;
      s.activeTrackOffset = off;
      if (updateCache) {
        if (!s.progressCache[id]) s.progressCache[id] = { t: off, a: true };
        else s.progressCache[id].t = off;
      }
      storage.setJson(KEYS.last, [id, off]);
    }

    function loadLastTrack() {
      const raw = storage.getJson(KEYS.last);
      if (Array.isArray(raw) && typeof raw[0] === 'string') {
        s.activeTrackId = raw[0];
        s.activeTrackOffset = Math.max(0, Number(raw[1]) || 0);
        if (s.activeTrackId) {
          s.progressCache[s.activeTrackId] = { t: s.activeTrackOffset, a: true };
        }
      } else {
        s.activeTrackId = null;
        s.activeTrackOffset = 0;
      }
    }

    /** @param {{ includeBeta?: boolean }} [opts] */
    function buildPrefsObject({ includeBeta = true } = {}) {
      const cs = ctx.clock?.getState?.() || {};
      const previousPrefs = includeBeta ? storage.getJson(KEYS.prefs) : null;
      const stashedAmb = ctx.sound?.getStashedAmbientSet?.() || null;

      /** @type {Record<string, any>} */
      const out = {};
      if (includeBeta && typeof previousPrefs?.beta === 'boolean') out.beta = previousPrefs.beta;

      const viewMode = s.minimalView ? (s.minimalPinned ? 0 : 1) : 2;
      /** @type {Record<string, any>} */
      const view = {};
      if (viewMode !== 2) view.mode = viewMode;
      if (s.appClean) view.clean = true;
      if (s.bgMode === 'black' || s.bgMode === 'custom' || s.bgMode === 'folder' || s.bgMode === 'lamp') view.bg = s.bgMode;
      if (typeof s.bgLastColorHue === 'number' && Number.isFinite(s.bgLastColorHue)) view.bgHue = s.bgLastColorHue;
      if (Object.keys(view).length) out.view = view;

      const notes = normalizeTimerNotesList(ctx.clock?.getSavedTimerNotes?.() ?? s.savedTimerNotes ?? []);
      /** @type {Record<string, any>} */
      const clock = {};
      if (cs.analogClockOn) clock.on = true;
      if (cs.calendarOn) clock.cal = true;
      if (cs.oneHandOn) clock.oneHand = true;
      if (s.chimeOn) clock.chime = true;
      if (notes.length) clock.notes = notes;
      if (Object.keys(clock).length) out.clock = clock;

      /** @param {boolean} on @param {unknown} rawAmbVol */
      const buildAmbLayer = (on, rawAmbVol) => {
        const vol = Number.isFinite(Number(rawAmbVol)) ? Number(rawAmbVol) : DEFAULT_AMB_VOL;
        /** @type {Record<string, any>} */
        const layer = {};
        if (on) layer.on = true;
        if (Math.abs(vol - DEFAULT_AMB_VOL) > 0.001) layer.vol = vol;
        return Object.keys(layer).length ? layer : null;
      };
      if (isObj(s.ambient)) {
        /** @type {Record<string, any>} */
        const ambient = {};
        const noiseLayer = buildAmbLayer(stashedAmb ? !!stashedAmb.noise : !!s.bgNoiseOn, s.bgNoiseVol);
        if (noiseLayer) ambient.noise = noiseLayer;
        if (isObj(s.ambient.purr)) {
          const purrLayer = buildAmbLayer(stashedAmb ? !!stashedAmb.purr : !!s.ambient.purr.on, s.ambient.purr.vol);
          if (purrLayer) ambient.purr = purrLayer;
        }
        if (isObj(s.ambient.fire)) {
          const fireLayer = buildAmbLayer(stashedAmb ? !!stashedAmb.fire : !!s.ambient.fire.on, s.ambient.fire.vol);
          if (fireLayer) ambient.fire = fireLayer;
        }
        if (Object.keys(ambient).length) out.ambient = ambient;
      }

      const rawObs = ctx.obsidian?.getObsidianConfig?.() ?? s.obsidian;
      if (isObj(rawObs)) {
        const note = typeof rawObs.note === 'string' ? rawObs.note.trim() : '';
        const heading = typeof rawObs.heading === 'string' ? rawObs.heading.trim().replace(/^#+\s*/, '') : '';
        if (note) out.obsidian = heading ? { note, heading } : { note };
        else if (rawObs.empty) out.obsidian = { empty: true };
      }

      /** @type {Record<string, any>} */
      const rawVol = s.isMuted ? s.preMuteVol : s.curVolume;
      const vol = Number.isFinite(Number(rawVol)) ? Number(rawVol) : 1;
      const audio = {};
      if (Math.abs(vol - 1) > 0.001) audio.vol = vol;
      if (s.spatialMode) audio.spatial = s.spatialMode;
      if (s.audioBalance) audio.balance = s.audioBalance;
      if (s.eqX || s.eqY) audio.eq = [s.eqX || 0, s.eqY || 0];
      if (Object.keys(audio).length) out.audio = audio;

      /** @type {Record<string, any>} */
      const playback = {};
      if (s.mode) playback.mode = s.mode;
      if (s.shuffleOn) playback.shuffle = true;
      if (s.loopOn) playback.loop = true;
      if (s.radioOffsetMs) playback.radioOffset = s.radioOffsetMs;
      if (Object.keys(playback).length) out.playback = playback;

      return out;
    }

    function savePrefs() {
      const prefs = buildPrefsObject({ includeBeta: true });
      if (Object.keys(prefs).length) storage.setJson(KEYS.prefs, prefs);
      else storage.del(KEYS.prefs);
      if (KEYS.obsidian) storage.del(KEYS.obsidian);
      if (KEYS.timerNotes) storage.del(KEYS.timerNotes);
    }

    /**
     * @param {any} p
     * @param {{ mergeNotes?: boolean, applyRuntime?: boolean, persist?: boolean, sections?: string[] | Set<string> | null }} [opts]
     */
    function applyPrefsObject(p, { mergeNotes = false, applyRuntime = false, persist = false, sections = null } = {}) {
      if (!isObj(p)) return;
      /** @param {string} sec */
      const allow = (sec) => !sections || (sections instanceof Set ? sections.has(sec) : sections.includes(sec));

      if (allow('audio')) {
        const a = isObj(p.audio) ? p.audio : null;
        const rawVol = a && 'vol' in a ? a.vol : p.vol;
        s.curVolume = Number.isFinite(Number(rawVol)) ? Number(rawVol) : 1;
        const rawSpatial = a && 'spatial' in a ? a.spatial : p.spatial;
        s.spatialMode = [0, 1, 2, 3].includes(Number(rawSpatial)) ? Number(rawSpatial) : 0;
        const rawBal = a && 'balance' in a ? a.balance : p.balance;
        s.audioBalance = Number.isFinite(Number(rawBal)) ? Math.round(clamp(Number(rawBal), -1, 1) * 100) / 100 : 0;
        const rawEq = a && 'eq' in a ? a.eq : p.eq;
        if (Array.isArray(rawEq) && rawEq.length >= 2 && Number.isFinite(Number(rawEq[0])) && Number.isFinite(Number(rawEq[1]))) {
          s.eqX = Math.round(clamp(Number(rawEq[0]), -1, 1) * 100) / 100;
          s.eqY = Math.round(clamp(Number(rawEq[1]), -1, 1) * 100) / 100;
        } else {
          s.eqX = 0;
          s.eqY = 0;
        }
      }

      if (allow('playback')) {
        const pb = isObj(p.playback) ? p.playback : null;
        const rawMode = pb && 'mode' in pb ? pb.mode : p.mode;
        s.mode = [MODE_NORMAL, MODE_RANDOM_PLUS, MODE_RADIO].includes(Number(rawMode)) ? Number(rawMode) : MODE_NORMAL;
        s.shuffleOn = pb ? Boolean(pb.shuffle) : Boolean(p.shuffle);
        s.loopOn = pb ? Boolean(pb.loop) : Boolean(p.loop);
        s.radioOn = s.mode === MODE_RADIO;
        const rawRadioOff = pb && 'radioOffset' in pb ? pb.radioOffset : p.radioOffset;
        s.radioOffsetMs = Number.isFinite(Number(rawRadioOff))
          ? clamp(Math.round(Number(rawRadioOff)), -RADIO_OFFSET_MAX_MS, RADIO_OFFSET_MAX_MS)
          : 0;
      }

      if (allow('ambient')) {
        const amb = isObj(p.ambient) ? p.ambient : null;
        const noiseObj = amb && isObj(amb.noise) ? amb.noise : null;
        s.bgNoiseOn = noiseObj ? Boolean(noiseObj.on) : Boolean(p.noise);
        const rawNoiseVol = noiseObj ? noiseObj.vol : p.noiseVol;
        s.bgNoiseVol = Number.isFinite(Number(rawNoiseVol)) ? clamp(Number(rawNoiseVol), 0.05, 1) : DEFAULT_AMB_VOL;
        if (isObj(s.ambient)) {
          for (const kind of ['purr', 'fire']) {
            if (!isObj(s.ambient[kind])) continue;
            const saved = amb && isObj(amb[kind]) ? amb[kind] : null;
            s.ambient[kind].on = Boolean(saved?.on);
            s.ambient[kind].vol = (saved && typeof saved.vol === 'number' && Number.isFinite(saved.vol))
              ? clamp(saved.vol, 0.05, 1)
              : DEFAULT_AMB_VOL;
          }
        }
      }

      if (allow('view')) {
        const v = isObj(p.view) ? p.view : null;
        if (v && 'mode' in v && [0, 1, 2].includes(Number(v.mode))) {
          const vm = Number(v.mode);
          s.minimalView = vm < 2;
          s.minimalPinned = vm === 0;
        } else if ('minimal' in p || 'minimalPinned' in p) {
          s.minimalView = Boolean(p.minimal);
          s.minimalPinned = Boolean(p.minimalPinned);
        } else {
          s.minimalView = false;
          s.minimalPinned = false;
        }
        s.appClean = v ? Boolean(v.clean) : Boolean(p.appClean);
        const rawBgLast = v && 'bgHue' in v ? v.bgHue : p.bgLastColor;
        if ((typeof rawBgLast === 'number' || (typeof rawBgLast === 'string' && rawBgLast.trim() !== '')) && Number.isFinite(Number(rawBgLast))) {
          s.bgLastColorHue = ((Math.round(Number(rawBgLast)) % 360) + 360) % 360;
        } else {
          s.bgLastColorHue = null;
        }
        const rawBg = v && typeof v.bg === 'string' ? v.bg : p.bgMode;
        s.bgMode = (rawBg === 'black' || rawBg === 'custom' || rawBg === 'folder' || rawBg === 'lamp')
          ? rawBg
          : (rawBg === 'image' ? 'folder' : (p.bgBlack ? 'black' : 'color'));
      }

      if (allow('clock')) {
        const c = isObj(p.clock) ? p.clock : null;
        s.initClockPref = c ? Boolean(c.on) : Boolean(p.clock);
        s.initCalPref = c && 'cal' in c ? Boolean(c.cal) : Boolean(p.cal);
        s.initOneHandPref = c && 'oneHand' in c ? Boolean(c.oneHand) : Boolean(p.oneHand);
        s.chimeOn = c && 'chime' in c ? Boolean(c.chime) : Boolean(p.chime);
        const rawNotes = c && Array.isArray(c.notes) ? c.notes : (Array.isArray(p.timerNotes) ? p.timerNotes : null);
        if (rawNotes) {
          const incoming = normalizeTimerNotesList(rawNotes);
          if (mergeNotes) {
            const existing = normalizeTimerNotesList(ctx.clock?.getSavedTimerNotes?.() ?? s.savedTimerNotes ?? []);
            s.savedTimerNotes = normalizeTimerNotesList([...existing, ...incoming]);
          } else {
            s.savedTimerNotes = incoming;
          }
        } else if (!mergeNotes) {
          s.savedTimerNotes = [];
        }
      }

      if (allow('obsidian')) {
        if ('obsidian' in p) {
          if (isObj(p.obsidian)) {
            const note = typeof p.obsidian.note === 'string' ? p.obsidian.note.trim() : '';
            const heading = typeof p.obsidian.heading === 'string' ? p.obsidian.heading.trim().replace(/^#+\s*/, '') : '';
            if (note) s.obsidian = { note, heading };
            else if (p.obsidian.empty) s.obsidian = { note: '', heading: '', empty: true };
            else s.obsidian = null;
          } else if (p.obsidian === null) {
            s.obsidian = null;
          }
        } else if (!mergeNotes) {
          s.obsidian = null;
        }
      }

      if (applyRuntime) {
        if (allow('audio')) {
          ctx.player?.setVolume?.(s.curVolume, false);
          ctx.sound?.setSpatialMode?.(s.spatialMode, false, false);
          ctx.sound?.setAudioBalance?.(s.audioBalance, false);
          ctx.sound?.setEq?.(s.eqX, s.eqY, false);
        }
        if (allow('ambient')) {
          ctx.sound?.syncBgNoiseVolume?.();
        }
        if (allow('playback')) {
          ctx.modes?.syncAudioLoopToRadio?.();
          ctx.modes?.updateModeAndShuffleUI?.();
          ctx.player?.renderDuration?.();
        }
        if (allow('view')) {
          ctx.player?.setMinimalView?.(s.minimalView, false);
          el.playerCard?.classList?.toggle?.('app-clean', Boolean(s.appClean));
          ctx.ui?.syncBgColor?.();
        }
        if (allow('clock')) {
          ctx.clock?.setAnalogClock?.(s.initClockPref, false);
          ctx.clock?.setCalendarScale?.(s.initCalPref, false);
          ctx.clock?.setOneHandClock?.(s.initOneHandPref, false);
          ctx.sound?.scheduleHalfHourChime?.();
        }
        if (allow('obsidian')) {
          ctx.obsidian?.loadObsidianConfig?.();
        }
      }
      if (persist) savePrefs();
    }

    function loadPrefs() {
      const stored = storage.getJson(KEYS.prefs);
      const legacyObs = KEYS.obsidian ? storage.getJson(KEYS.obsidian) : null;
      const legacyNotes = KEYS.timerNotes ? storage.getJson(KEYS.timerNotes) : null;
      if (!isObj(stored) && !isObj(legacyObs) && !Array.isArray(legacyNotes)) return;
      /** @type {Record<string, any>} */
      const merged = isObj(stored) ? { ...stored } : {};
      if (!('obsidian' in merged) && isObj(legacyObs)) merged.obsidian = legacyObs;
      if (Array.isArray(legacyNotes)) {
        const hasNewNotes = isObj(merged.clock) && Array.isArray(merged.clock.notes);
        if (!hasNewNotes) {
          merged.clock = merged.clock === true
            ? { on: true, notes: legacyNotes }
            : (isObj(merged.clock) ? { ...merged.clock, notes: legacyNotes } : { notes: legacyNotes });
        }
      }
      applyPrefsObject(merged, { mergeNotes: false, applyRuntime: false, persist: false });
    }

    function buildPrefsBase64() {
      return encodePrefsB64(buildPrefsObject({ includeBeta: false }));
    }

    /**
     * @param {Record<string, any>} p
     * @param {{ sections?: string[] | Set<string> | null }} [opts]
     */
    function applyImportedPrefs(p, { sections = null } = {}) {
      applyPrefsObject(p, { mergeNotes: true, applyRuntime: true, persist: true, sections });
    }

    /** @returns {Record<string, any> | null} */
    function takeUrlHashPrefs() {
      if (!location.hash) return null;
      const imported = parseRawPrefsBase64(location.hash);
      if (!imported) return null;
      const parts = location.hash.slice(1).split('&').filter((part) => part && !part.startsWith('p='));
      if (parts.length) {
        const nextUrl = location.pathname + location.search + '#' + parts.join('&');
        try {
          if (history?.replaceState) history.replaceState(null, '', nextUrl);
          else location.hash = '#' + parts.join('&');
        } catch {
          try { location.hash = '#' + parts.join('&'); } catch {}
        }
      } else {
        stripUrlHash();
      }
      return imported;
    }

    /** @param {{ applyRuntime?: boolean, persist?: boolean, sections?: string[] | Set<string> | null }} [opts] */
    function consumeUrlHashPrefs({ applyRuntime = false, persist = true, sections = null } = {}) {
      const imported = takeUrlHashPrefs();
      if (!imported) return false;
      applyPrefsObject(imported, { mergeNotes: true, applyRuntime, persist, sections });
      return true;
    }

    /** @param {number} val */
    function saveRadioOffset(val) {
      if (!Number.isFinite(val)) return;
      s.radioOffsetMs = clamp(Math.round(val), -RADIO_OFFSET_MAX_MS, RADIO_OFFSET_MAX_MS);
      savePrefs();
    }

    function loadServerClockOffset() {
      const raw = storage.get(KEYS.clockOffset);
      if (raw === null) return;
      const saved = Number(raw);
      if (Number.isFinite(saved)) {
        const offset = Math.abs(saved) >= CLOCK_OFFSET_DEADZONE_MS ? Math.round(saved) : 0;
        s.serverClockOffsetMs = offset;
        if (offset === 0 && saved !== 0) storage.del(KEYS.clockOffset);
      }
    }

    /** @param {number} val */
    function saveServerClockOffset(val) {
      if (!Number.isFinite(val)) return;
      // HTTP Date has 1-second resolution (±500..1000ms quantization noise).
      // Trust OS NTP clock when within ±2s; only apply coarse correction if device clock is genuinely skewed.
      const offset = Math.abs(val) >= CLOCK_OFFSET_DEADZONE_MS ? Math.round(val) : 0;
      s.serverClockOffsetMs = offset;
      if (offset === 0) storage.del(KEYS.clockOffset);
      else storage.set(KEYS.clockOffset, String(offset));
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
        const estimatedServerNow = parsed + 500 + (t1 - t0) / 2;
        saveServerClockOffset(estimatedServerNow - Date.now());
      } catch {}
    }

    function getSyncedNowMs() {
      return Date.now() + s.serverClockOffsetMs;
    }

    function getRadioRefTs() {
      return s.initSnapshot && s.initSnapshot.ts > 0 ? s.initSnapshot.ts : null;
    }

    /** @param {any} track */
    function getInitTrackOffset(track) {
      if (!track) return 0;
      if (s.initSnapshot) {
        if (s.initSnapshot.tracks && Object.hasOwn(s.initSnapshot.tracks, track.id)) {
          return Math.max(0, Number(s.initSnapshot.tracks[track.id]) || 0);
        }
        return 0;
      }
      if (s.progressCache[track.id] && Number.isFinite(s.progressCache[track.id].t)) {
        return Math.max(0, s.progressCache[track.id].t);
      }
      return 0;
    }

    /**
     * @param {number} savedTime
     * @param {number} duration
     * @param {number | null} [refTs]
     * @param {{ useDeviceOffset?: boolean }} [opts]
     */
    function resolveEffectivePos(savedTime, duration, refTs, { useDeviceOffset = true } = {}) {
      const baseT = Math.max(0, Number(savedTime) || 0);
      const ts = refTs !== undefined ? refTs : getRadioRefTs();
      const isRadio = Boolean(s.radioOn && ts !== null && ts > 0);
      const elapsedSec = isRadio && ts !== null ? Math.max(0, (getSyncedNowMs() - ts) / 1000) : 0;
      const devOffsetSec = (isRadio && useDeviceOffset) ? ((Number(s.radioOffsetMs) || 0) / 1000) : 0;
      return clampPlaybackPos(baseT + elapsedSec + devOffsetSec, Number(duration), isRadio);
    }

    function persistCurrentProgress() {
      if (s.curIdx < 0 || !s.tracks[s.curIdx]) return;
      if (s.radioOn) {
        const id = s.tracks[s.curIdx].id;
        saveLastTrack(id, s.progressCache[id]?.t ?? 0, { updateCache: false });
        return;
      }
      if (el.audio.src && Number.isFinite(el.audio.currentTime)) {
        saveLastTrack(s.tracks[s.curIdx].id, el.audio.currentTime);
      }
    }

    return {
      BG_NAMES,
      loadCustomBackground,
      setPastedBackground,
      setFolderBackground,
      saveLastTrack,
      loadLastTrack,
      buildPrefsObject,
      buildPrefsBase64,
      applyImportedPrefs,
      takeUrlHashPrefs,
      consumeUrlHashPrefs,
      savePrefs,
      loadPrefs,
      saveRadioOffset,
      loadServerClockOffset,
      syncServerClockOffset,
      getSyncedNowMs,
      getRadioRefTs,
      getInitTrackOffset,
      resolveEffectivePos,
      persistCurrentProgress
    };
  }

  ns.libraryStorage = { createLibraryStorage };
})();
