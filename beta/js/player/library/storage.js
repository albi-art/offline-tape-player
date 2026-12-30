// @ts-check
(() => {
  'use strict';

  const ns = /** @type {any} */ (window).TapeBeta || (/** @type {any} */ (window).TapeBeta = {});
  const { isObj, clamp, round3, storage, clampPlaybackPos, bgImageStore } = ns.utils;

  const BG_NAMES = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'].map((ext) => `_bg.${ext}`));
  const BG_MAX_MB = 10;
  const BG_MAX_BYTES = BG_MAX_MB * 1024 * 1024;
  const BG_MAX_SIDE = 2560;            // larger static images are downscaled to this long side
  const BG_MAX_SRC_PIXELS = 40e6;      // sources above this are skipped (decoding alone would be too heavy)
  const CLOCK_OFFSET_DEADZONE_MS = 2000;
  const RADIO_OFFSET_MAX_MS = 2000;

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

    function savePrefs() {
      const cs = ctx.clock.getState();
      const previousPrefs = storage.getJson(KEYS.prefs);
      const stashedAmb = ctx.sound?.getStashedAmbientSet?.() || null;
      storage.setJson(KEYS.prefs, {
        vol: s.isMuted ? s.preMuteVol : s.curVolume,
        mode: s.mode,
        shuffle: !!s.shuffleOn,
        loop: !!s.loopOn,
        chime: !!s.chimeOn,
        noise: stashedAmb ? !!stashedAmb.noise : !!s.bgNoiseOn,
        noiseVol: s.bgNoiseVol,
        ...(isObj(s.ambient) ? {
          ambient: stashedAmb
            ? {
                purr: { ...s.ambient.purr, on: !!stashedAmb.purr },
                fire: { ...s.ambient.fire, on: !!stashedAmb.fire }
              }
            : s.ambient
        } : {}),
        spatial: s.spatialMode || 0,
        ...(s.audioBalance ? { balance: s.audioBalance } : {}),
        ...(s.eqX || s.eqY ? { eq: [s.eqX || 0, s.eqY || 0] } : {}),
        ...(typeof previousPrefs?.beta === 'boolean' ? { beta: previousPrefs.beta } : {}),
        minimal: !!s.minimalView,
        appClean: !!s.appClean,
        minimalPinned: !!s.minimalPinned,
        clock: !!cs.analogClockOn,
        cal: !!cs.calendarOn,
        ...(cs.oneHandOn ? { oneHand: true } : {}),
        ...(s.radioOffsetMs ? { radioOffset: s.radioOffsetMs } : {}),
        ...(typeof s.bgLastColorHue === 'number' && Number.isFinite(s.bgLastColorHue) ? { bgLastColor: s.bgLastColorHue } : {}),
        ...(s.bgMode === 'black' || s.bgMode === 'custom' || s.bgMode === 'folder' || s.bgMode === 'lamp' ? { bgMode: s.bgMode } : {})
      });
    }

    function loadPrefs() {
      const p = storage.getJson(KEYS.prefs);
      if (!isObj(p)) return;
      s.curVolume = Number.isFinite(Number(p.vol)) ? Number(p.vol) : 1;
      if ([MODE_NORMAL, MODE_RANDOM_PLUS, MODE_RADIO].includes(Number(p.mode))) {
        s.mode = Number(p.mode);
      }
      s.shuffleOn = Boolean(p.shuffle);
      s.loopOn = Boolean(p.loop);
      s.radioOn = s.mode === MODE_RADIO;
      s.chimeOn = Boolean(p.chime);
      s.bgNoiseOn = Boolean(p.noise);
      if (Number.isFinite(Number(p.noiseVol))) s.bgNoiseVol = clamp(Number(p.noiseVol), 0.05, 1);
      if (isObj(p.ambient) && isObj(s.ambient)) {
        for (const kind of ['purr', 'fire']) {
          const saved = p.ambient[kind];
          if (!isObj(saved) || !isObj(s.ambient[kind])) continue;
          s.ambient[kind].on = Boolean(saved.on);
          if (typeof saved.vol === 'number' && Number.isFinite(saved.vol)) {
            s.ambient[kind].vol = clamp(saved.vol, 0.05, 1);
          }
        }
      }
      s.spatialMode = [0, 1, 2, 3].includes(Number(p.spatial)) ? Number(p.spatial) : 0;
      s.audioBalance = Number.isFinite(Number(p.balance)) ? Math.round(clamp(Number(p.balance), -1, 1) * 100) / 100 : 0;
      if (Array.isArray(p.eq) && p.eq.length >= 2 && Number.isFinite(Number(p.eq[0])) && Number.isFinite(Number(p.eq[1]))) {
        s.eqX = Math.round(clamp(Number(p.eq[0]), -1, 1) * 100) / 100;
        s.eqY = Math.round(clamp(Number(p.eq[1]), -1, 1) * 100) / 100;
      } else {
        s.eqX = 0;
        s.eqY = 0;
      }
      s.minimalView = Boolean(p.minimal);
      s.appClean = Boolean(p.appClean);
      s.minimalPinned = Boolean(p.minimalPinned);
      s.initClockPref = Boolean(p.clock);
      s.initCalPref = Boolean(p.cal);
      s.initOneHandPref = Boolean(p.oneHand);
      if (Number.isFinite(Number(p.radioOffset))) {
        s.radioOffsetMs = clamp(Math.round(Number(p.radioOffset)), -RADIO_OFFSET_MAX_MS, RADIO_OFFSET_MAX_MS);
      }
      const rawBgLast = p.bgLastColor;
      if ((typeof rawBgLast === 'number' || (typeof rawBgLast === 'string' && rawBgLast.trim() !== '')) && Number.isFinite(Number(rawBgLast))) {
        s.bgLastColorHue = ((Math.round(Number(rawBgLast)) % 360) + 360) % 360;
      } else {
        s.bgLastColorHue = null;
      }
      s.bgMode = (p.bgMode === 'black' || p.bgMode === 'custom' || p.bgMode === 'folder' || p.bgMode === 'lamp')
        ? p.bgMode
        : (p.bgMode === 'image' ? 'folder' : (p.bgBlack ? 'black' : 'color'));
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
