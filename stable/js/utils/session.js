// @ts-check
(() => {
  'use strict';

  const ns = /** @type {any} */ (window).TapeBeta = /** @type {any} */ (window).TapeBeta || {};
  const { isObj, round3, encodeBase64Url, decodeBase64Url } = ns.utils;

  /**
   * @typedef {{ ts: number, active_track: string | null, tracks: Record<string, number>, m?: string, f?: string }} InitSnapshot
   * @typedef {{ b64: string, ts: number, active_track: string | null, tracks: Record<string, number>, m?: string, f?: string }} SessionSnapshot
   */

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

  /** @param {InitSnapshot} snap */
  function serializeInitSnapshot(snap) {
    /** @type {Record<string, number>} */
    const tracks = {};
    if (isObj(snap.tracks)) {
      for (const [id, val] of Object.entries(snap.tracks)) {
        const t = round3(Math.max(0, Number(val) || 0));
        if (t > 0) tracks[id] = t;
      }
    }
    /** @type {Record<string, any>} */
    const payload = { t: tracks, ts: snap.ts };
    if (snap.active_track) payload.a = snap.active_track;
    if (snap.m) payload.m = snap.m;
    if (snap.f) payload.f = snap.f;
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
        const rounded = Number.isFinite(t) ? round3(t) : NaN;
        if (Number.isFinite(rounded) && rounded > 0) tracksMap[id] = rounded;
      }
    }
    const m = typeof obj.m === 'string' && obj.m ? obj.m : undefined;
    const f = typeof obj.f === 'string' && obj.f ? obj.f : undefined;
    return { ts, active_track: activeTrack, tracks: tracksMap, m, f };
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

  ns.session = {
    parseBase36BigInt,
    serializeInitSnapshot,
    encodeInitSnapshotB64,
    normalizeSnapshotObj,
    extractRawBase64,
    parseRawStateBase64
  };
})();
