// @ts-check
(() => {
  'use strict';

  const ns = /** @type {any} */ (window).TapeBeta = /** @type {any} */ (window).TapeBeta || {};
  const { isObj, encodeBase64Url, decodeBase64Url } = ns.utils;

  const CLOCK_TIMER_NOTE_MAX_LEN = 60;
  const CLOCK_TIMER_SAVED_MAX = 5;

  const PREFS_SECTIONS = ['view', 'clock', 'ambient', 'obsidian', 'audio', 'playback'];
  const PREFS_KEYS = new Set([
    'view', 'clock', 'ambient', 'obsidian', 'audio', 'playback',
    'vol', 'minimal', 'noise', 'cal', 'bgMode', 'bgLastColor',
    'mode', 'eq', 'spatial', 'balance', 'chime', 'oneHand', 'radioOffset'
  ]);
  const COMPACT_PREFS_KEYS = ['v', 'c', 'm', 'o', 'a', 'p'];

  /**
   * @param {unknown} p
   * @returns {string[]}
   */
  function getPrefsSections(p) {
    if (!isObj(p)) return [];
    if (Object.keys(p).length === 0) return [...PREFS_SECTIONS];
    /** @type {string[]} */
    const out = [];
    if (isObj(p.view) || 'minimal' in p || 'minimalPinned' in p || 'appClean' in p || 'bgMode' in p || 'bgBlack' in p || 'bgLastColor' in p) out.push('view');
    if (isObj(p.clock) || p.clock === true || 'cal' in p || 'oneHand' in p || 'chime' in p || 'timerNotes' in p) out.push('clock');
    if (isObj(p.ambient) || 'noise' in p || 'noiseVol' in p) out.push('ambient');
    if ('obsidian' in p) out.push('obsidian');
    if (isObj(p.audio) || 'vol' in p || 'spatial' in p || 'balance' in p || 'eq' in p) out.push('audio');
    if (isObj(p.playback) || 'mode' in p || 'shuffle' in p || 'loop' in p || 'radioOffset' in p) out.push('playback');
    return out;
  }

  /** @param {unknown} raw */
  function normalizeTimerNote(raw) {
    const clean = String(raw ?? '').replace(/\s+/g, ' ').trim();
    if (!clean) return '';
    if (clean.length <= CLOCK_TIMER_NOTE_MAX_LEN) return clean;
    const cut = clean.slice(0, CLOCK_TIMER_NOTE_MAX_LEN);
    if (clean[CLOCK_TIMER_NOTE_MAX_LEN] !== ' ') {
      const sp = cut.lastIndexOf(' ');
      if (sp >= Math.floor(CLOCK_TIMER_NOTE_MAX_LEN * 0.5)) return cut.slice(0, sp).trim();
    }
    return cut.trim();
  }

  /** @param {unknown} raw @returns {string[]} */
  function normalizeTimerNotesList(raw) {
    if (!Array.isArray(raw)) return [];
    /** @type {string[]} */
    const out = [];
    const seen = new Set();
    for (const item of raw) {
      const clean = normalizeTimerNote(item);
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(clean);
      if (out.length >= CLOCK_TIMER_SAVED_MAX) break;
    }
    return out;
  }

  /** @param {Record<string, any> | null} prefs */
  function packPrefsForB64(prefs) {
    if (!isObj(prefs)) return null;
    /** @type {Record<string, any>} */
    const out = {};

    if (isObj(prefs.view)) {
      /** @type {Record<string, any>} */
      const v = {};
      if ('mode' in prefs.view && [0, 1].includes(Number(prefs.view.mode))) v.m = Number(prefs.view.mode);
      if (prefs.view.clean) v.c = 1;
      if (typeof prefs.view.bg === 'string' && prefs.view.bg) v.b = prefs.view.bg;
      if (typeof prefs.view.bgHue === 'number' && Number.isFinite(prefs.view.bgHue)) v.h = prefs.view.bgHue;
      if (Object.keys(v).length) out.v = v;
    }

    if (isObj(prefs.clock)) {
      /** @type {Record<string, any>} */
      const c = {};
      if (prefs.clock.on) c.o = 1;
      if (prefs.clock.cal) c.l = 1;
      if (prefs.clock.oneHand) c['1'] = 1;
      if (prefs.clock.chime) c.h = 1;
      if (Array.isArray(prefs.clock.notes) && prefs.clock.notes.length) c.n = prefs.clock.notes;
      if (Object.keys(c).length) out.c = c;
    }

    if (isObj(prefs.ambient)) {
      /** @type {Record<string, any>} */
      const m = {};
      for (const [fullKey, shortKey] of [['noise', 'n'], ['purr', 'p'], ['fire', 'f']]) {
        const layer = prefs.ambient[fullKey];
        if (!isObj(layer)) continue;
        const on = Boolean(layer.on);
        const hasVol = 'vol' in layer && Number.isFinite(Number(layer.vol));
        if (on && !hasVol) m[shortKey] = 1;
        else if (hasVol) m[shortKey] = [on ? 1 : 0, Number(layer.vol)];
      }
      if (Object.keys(m).length) out.m = m;
    }

    if (isObj(prefs.obsidian)) {
      /** @type {Record<string, any>} */
      const o = {};
      if (typeof prefs.obsidian.note === 'string' && prefs.obsidian.note) o.n = prefs.obsidian.note;
      if (typeof prefs.obsidian.heading === 'string' && prefs.obsidian.heading) o.h = prefs.obsidian.heading;
      if (prefs.obsidian.empty) o.e = 1;
      if (Object.keys(o).length) out.o = o;
    }

    if (isObj(prefs.audio)) {
      /** @type {Record<string, any>} */
      const a = {};
      if ('vol' in prefs.audio && Math.abs(Number(prefs.audio.vol) - 1) > 0.001) a.v = Number(prefs.audio.vol);
      if (prefs.audio.spatial) a.s = Number(prefs.audio.spatial);
      if (prefs.audio.balance) a.b = Number(prefs.audio.balance);
      if (Array.isArray(prefs.audio.eq) && prefs.audio.eq.length >= 2) a.e = [Number(prefs.audio.eq[0]), Number(prefs.audio.eq[1])];
      if (Object.keys(a).length) out.a = a;
    }

    if (isObj(prefs.playback)) {
      /** @type {Record<string, any>} */
      const p = {};
      if (prefs.playback.mode) p.m = Number(prefs.playback.mode);
      if (prefs.playback.shuffle) p.s = 1;
      if (prefs.playback.loop) p.l = 1;
      if (prefs.playback.radioOffset) p.r = Number(prefs.playback.radioOffset);
      if (Object.keys(p).length) out.p = p;
    }

    return out;
  }

  /**
   * @param {unknown} raw
   * @returns {Record<string, any> | null}
   */
  function unpackPrefsFromB64(raw) {
    if (!isObj(raw)) return null;
    if ('t' in raw && 'ts' in raw) return null;
    if (Object.keys(raw).length === 0) return {};
    if (Object.keys(raw).some((k) => PREFS_KEYS.has(k))) return raw;
    if (!COMPACT_PREFS_KEYS.some((k) => isObj(raw[k]))) return null;

    /** @type {Record<string, any>} */
    const out = {};

    if (isObj(raw.v)) {
      /** @type {Record<string, any>} */
      const view = {};
      if ('m' in raw.v && [0, 1, 2].includes(Number(raw.v.m))) view.mode = Number(raw.v.m);
      if (raw.v.c) view.clean = true;
      if (typeof raw.v.b === 'string' && raw.v.b) view.bg = raw.v.b;
      if (typeof raw.v.h === 'number' && Number.isFinite(raw.v.h)) view.bgHue = raw.v.h;
      if (Object.keys(view).length) out.view = view;
    }

    if (isObj(raw.c)) {
      /** @type {Record<string, any>} */
      const clock = {};
      if (raw.c.o) clock.on = true;
      if (raw.c.l) clock.cal = true;
      if (raw.c['1']) clock.oneHand = true;
      if (raw.c.h) clock.chime = true;
      if (Array.isArray(raw.c.n) && raw.c.n.length) clock.notes = raw.c.n;
      if (Object.keys(clock).length) out.clock = clock;
    }

    if (isObj(raw.m)) {
      /** @type {Record<string, any>} */
      const ambient = {};
      for (const [shortKey, fullKey] of [['n', 'noise'], ['p', 'purr'], ['f', 'fire']]) {
        const entry = raw.m[shortKey];
        if (entry === 1) {
          ambient[fullKey] = { on: true };
        } else if (Array.isArray(entry) && entry.length >= 2) {
          ambient[fullKey] = { ...(entry[0] ? { on: true } : {}), vol: Number(entry[1]) };
        }
      }
      if (Object.keys(ambient).length) out.ambient = ambient;
    }

    if (isObj(raw.o)) {
      /** @type {Record<string, any>} */
      const obsidian = {};
      if (raw.o.e) {
        obsidian.empty = true;
      } else {
        if (typeof raw.o.n === 'string' && raw.o.n) obsidian.note = raw.o.n;
        if (typeof raw.o.h === 'string' && raw.o.h) obsidian.heading = raw.o.h;
      }
      if (Object.keys(obsidian).length) out.obsidian = obsidian;
    }

    if (isObj(raw.a)) {
      /** @type {Record<string, any>} */
      const audio = {};
      if ('v' in raw.a) audio.vol = Number(raw.a.v);
      if (raw.a.s) audio.spatial = Number(raw.a.s);
      if (raw.a.b) audio.balance = Number(raw.a.b);
      if (Array.isArray(raw.a.e) && raw.a.e.length >= 2) audio.eq = [Number(raw.a.e[0]), Number(raw.a.e[1])];
      if (Object.keys(audio).length) out.audio = audio;
    }

    if (isObj(raw.p)) {
      /** @type {Record<string, any>} */
      const playback = {};
      if (raw.p.m) playback.mode = Number(raw.p.m);
      if (raw.p.s) playback.shuffle = true;
      if (raw.p.l) playback.loop = true;
      if (raw.p.r) playback.radioOffset = Number(raw.p.r);
      if (Object.keys(playback).length) out.playback = playback;
    }

    return out;
  }

  /** @param {Record<string, any> | null} prefs */
  function encodePrefsB64(prefs) {
    const packed = packPrefsForB64(prefs);
    return packed ? encodeBase64Url(JSON.stringify(packed)) : '';
  }

  /** @param {string} raw */
  function extractPrefsBase64(raw) {
    if (!raw || typeof raw !== 'string') return '';
    const s = raw.trim();
    const hashIdx = s.indexOf('#');
    const frag = hashIdx >= 0 ? s.slice(hashIdx + 1) : s;
    const m = frag.match(/(?:^|&)p=([^&\s]+)/);
    return m ? m[1].trim() : '';
  }

  /**
   * @param {string} raw
   * @returns {Record<string, any> | null}
   */
  function parseRawPrefsBase64(raw) {
    const b64 = extractPrefsBase64(raw);
    if (!b64) return null;
    try {
      return unpackPrefsFromB64(JSON.parse(decodeBase64Url(b64)));
    } catch {
      return null;
    }
  }

  ns.prefs = {
    PREFS_SECTIONS,
    CLOCK_TIMER_NOTE_MAX_LEN,
    CLOCK_TIMER_SAVED_MAX,
    getPrefsSections,
    normalizeTimerNote,
    normalizeTimerNotesList,
    packPrefsForB64,
    unpackPrefsFromB64,
    encodePrefsB64,
    extractPrefsBase64,
    parseRawPrefsBase64
  };
})();
