// @ts-check
(() => {
  'use strict';

  /**
   * @param {EventTarget | null} target
   * @param {string} sel
   * @returns {HTMLElement | null}
   */
  const closestEl = (target, sel) => (target instanceof Element ? /** @type {HTMLElement | null} */ (target.closest(sel)) : null);

  /**
   * @param {Element | null} node
   * @returns {boolean}
   */
  const isEditableEl = (node) => node instanceof HTMLElement && (node.tagName === 'INPUT' || node.tagName === 'TEXTAREA' || node.isContentEditable);

  const isMobileDevice = () => Boolean(window.matchMedia?.('(pointer: coarse)')?.matches);

  /**
   * @param {unknown} x
   * @returns {x is Record<string, any>}
   */
  const isObj = (x) => Boolean(x && typeof x === 'object' && !Array.isArray(x));

  /**
   * @param {number} v
   * @param {number} min
   * @param {number} max
   */
  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

  /** @param {number} n */
  const round3 = (n) => Math.round(n * 1000) / 1000;

  /** @param {unknown} s */
  const escapeHtml = (s) => String(s || '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  const storage = {
    /** @param {string} key */
    get(key) { try { return localStorage.getItem(key); } catch { return null; } },
    /**
     * @param {string} key
     * @param {string} val
     */
    set(key, val) { try { localStorage.setItem(key, val); } catch {} },
    /** @param {string} key */
    del(key) { try { localStorage.removeItem(key); } catch {} },
    /** @param {string} key */
    getJson(key) { try { return JSON.parse(this.get(key) || 'null'); } catch { return null; } },
    /**
     * @param {string} key
     * @param {unknown} val
     */
    setJson(key, val) {
      if (val === null || val === undefined) this.del(key);
      else this.set(key, JSON.stringify(val));
    }
  };

  function stripUrlHash() {
    if (!location.hash) return;
    const url = location.pathname + location.search;
    try {
      if (history?.replaceState) history.replaceState(null, '', url);
      else location.hash = '';
    } catch {
      try { location.hash = ''; } catch {}
    }
  }

  /**
   * @param {number} pos
   * @param {number} duration
   * @param {boolean} isLoop
   */
  function clampPlaybackPos(pos, duration, isLoop) {
    if (Number.isFinite(duration) && duration > 0) {
      if (isLoop) return ((pos % duration) + duration) % duration;
      if (pos >= duration) return Math.max(0, duration - 0.5);
    }
    return Math.max(0, pos);
  }

  /** @param {number} sec */
  function formatTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) return '00:00';
    const s = Math.floor(sec);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    /** @param {number} n */
    const pad = (n) => String(n).padStart(2, '0');
    return (h > 0 ? `${pad(h)}:` : '') + `${pad(m)}:${pad(s % 60)}`;
  }

  /** @param {number} sec */
  function formatCompactDuration(sec) {
    if (!Number.isFinite(sec) || sec <= 0) return '<1m';
    const s = Math.floor(sec);
    if (s < 3600) return Math.max(1, Math.round(s / 60)) + 'm';
    let h = Math.floor(s / 3600);
    let m = Math.round((s % 3600) / 600) * 10;
    if (m >= 60) { h++; m = 0; }
    return m > 0 ? `${h}h${m}m` : `${h}h`;
  }

  /** @param {string} name */
  function stripExtension(name) {
    const str = String(name || '');
    const dot = str.lastIndexOf('.');
    return dot > 0 ? str.slice(0, dot) : str;
  }

  /** @param {string} name */
  function hashTrackName(name) {
    const str = String(name || '');
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(36);
  }

  /** @param {string} str */
  function encodeBase64Url(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    for (const b of bytes) bin += String.fromCharCode(b);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  /** @param {string} b64 */
  function decodeBase64Url(b64) {
    let norm = b64.replace(/-/g, '+').replace(/_/g, '/');
    while (norm.length % 4) norm += '=';
    const bytes = Uint8Array.from(atob(norm), (c) => c.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  }

  /** @param {string} text */
  async function copyTextToClipboard(text) {
    if (typeof navigator.clipboard?.writeText === 'function') {
      try { await navigator.clipboard.writeText(text); return true; } catch {}
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return !!ok;
    } catch {
      return false;
    }
  }

  /**
   * @param {any} dirHandle
   * @param {string} prefix
   * @param {{ file: File, relPath?: string }[]} out
   */
  async function collectDirFiles(dirHandle, prefix, out) {
    for await (const entry of dirHandle.values()) {
      if (entry.kind === 'file') out.push({ file: await entry.getFile(), relPath: prefix + entry.name });
      else if (entry.kind === 'directory') await collectDirFiles(entry, prefix + entry.name + '/', out);
    }
  }

  /**
   * @param {any} entry
   * @param {string} prefix
   * @param {{ file: File, relPath?: string }[]} out
   */
  async function readEntryFiles(entry, prefix, out) {
    if (entry.isFile) {
      await /** @type {Promise<void>} */ (new Promise((res) => entry.file(
        /** @param {File} f */
        (f) => { out.push({ file: f, relPath: prefix + entry.name }); res(); },
        () => res()
      )));
    } else if (entry.isDirectory) {
      const reader = entry.createReader();
      while (true) {
        const batch = await /** @type {Promise<any[]>} */ (new Promise((res) => reader.readEntries(res, () => res([]))));
        if (!batch.length) break;
        for (const child of batch) await readEntryFiles(child, prefix + entry.name + '/', out);
      }
    }
  }

  /** @param {number[]} timestamps */
  function computeTapBpm(timestamps) {
    if (!Array.isArray(timestamps) || timestamps.length < 2) return 0;
    const intervals = [];
    for (let i = 1; i < timestamps.length; i++) {
      const dt = timestamps[i] - timestamps[i - 1];
      if (dt > 0 && dt <= 2200) intervals.push(dt);
    }
    if (!intervals.length) return 0;
    intervals.sort((a, b) => a - b);
    const trimmed = intervals.length >= 5 ? intervals.slice(1, -1) : intervals;
    const avg = trimmed.reduce((s, v) => s + v, 0) / trimmed.length;
    return avg > 0 ? Math.round(60000 / avg) : 0;
  }

  /**
   * @param {{ channel?: 'beta' | 'stable', onUpdateReady?: (applyUpdate: () => void) => void }} [opts]
   */
  function registerOfflineServiceWorker({ channel, onUpdateReady } = {}) {
    if (!('serviceWorker' in navigator)) return;
    if (!['http:', 'https:'].includes(location.protocol)) return;

    const activeChannel = channel || (String(location.pathname || location.href || '').includes('/stable/') ? 'stable' : 'beta');
    let waitingWorker = /** @type {ServiceWorker | null} */ (null);
    let userRequestedReload = false;
    let reloaded = false;
    let lastCheckMs = Date.now();
    const CHECK_COOLDOWN_MS = 15_000;

    const triggerReload = () => {
      if (reloaded) return;
      reloaded = true;
      location.reload();
    };

    const applyUpdate = () => {
      userRequestedReload = true;
      if (waitingWorker) {
        waitingWorker.postMessage({ type: 'SKIP_WAITING' });
        window.setTimeout(triggerReload, 1500);
      } else {
        triggerReload();
      }
    };

    /** @param {ServiceWorker | null | undefined} sw */
    const querySwVersions = (sw) => new Promise((resolve) => {
      const MC = window.MessageChannel;
      if (!sw || typeof sw.postMessage !== 'function' || typeof MC !== 'function') {
        resolve(null);
        return;
      }
      const ch = new MC();
      const finish = (/** @type {any} */ val) => {
        clearTimeout(timer);
        try { ch.port1.close(); ch.port2.close(); } catch {}
        resolve(val);
      };
      const timer = window.setTimeout(() => finish(null), 500);
      ch.port1.onmessage = (ev) => finish(isObj(ev.data) ? ev.data : null);
      try {
        sw.postMessage({ type: 'GET_VERSIONS' }, [ch.port2]);
      } catch {
        finish(null);
      }
    });

    /** @param {ServiceWorker | null | undefined} sw */
    const notifyReady = (sw) => {
      if (!sw) return;
      const ctrl = navigator.serviceWorker.controller;
      const canCompare = Boolean(
        ctrl && typeof ctrl.postMessage === 'function' &&
        typeof sw.postMessage === 'function' &&
        typeof window.MessageChannel === 'function'
      );
      if (!canCompare) {
        waitingWorker = sw;
        onUpdateReady?.(applyUpdate);
        return;
      }
      Promise.all([querySwVersions(ctrl), querySwVersions(sw)]).then(([curV, nextV]) => {
        if (
          curV && nextV &&
          typeof curV[activeChannel] === 'number' &&
          typeof nextV[activeChannel] === 'number' &&
          curV[activeChannel] === nextV[activeChannel]
        ) {
          return;
        }
        waitingWorker = sw;
        onUpdateReady?.(applyUpdate);
      });
    };

    /** @param {ServiceWorker | null | undefined} sw */
    const watchInstalling = (sw) => {
      if (!sw) return;
      sw.addEventListener('statechange', () => {
        if (sw.state === 'installed' && navigator.serviceWorker.controller) {
          notifyReady(sw);
        }
      });
    };

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (userRequestedReload) triggerReload();
    });

    navigator.serviceWorker.register('../sw.js', { scope: '../', updateViaCache: 'none' })
      .then((reg) => {
        if (reg.waiting && navigator.serviceWorker.controller) notifyReady(reg.waiting);
        else if (reg.installing) watchInstalling(reg.installing);

        reg.addEventListener('updatefound', () => watchInstalling(reg.installing));

        const checkUpdate = () => {
          const now = Date.now();
          if (now - lastCheckMs < CHECK_COOLDOWN_MS) return;
          lastCheckMs = now;
          reg.update().catch(() => {});
        };
        window.addEventListener('online', checkUpdate);
        window.addEventListener('focus', checkUpdate);
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') checkUpdate();
        });
      })
      .catch(() => {});
  }

  /** @type {Uint32Array | null} */
  let crc32Table = null;
  /**
   * Update running CRC-32 with a chunk of bytes (4x unrolled for speed).
   * @param {number} crc
   * @param {Uint8Array} bytes
   */
  function crc32Step(crc, bytes) {
    if (!crc32Table) {
      crc32Table = new Uint32Array(256);
      for (let i = 0; i < 256; i++) {
        let c = i;
        for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
        crc32Table[i] = c >>> 0;
      }
    }
    const tbl = crc32Table;
    const len = bytes.length;
    let i = 0;
    const end4 = len - 3;
    for (; i < end4; i += 4) {
      crc = tbl[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
      crc = tbl[(crc ^ bytes[i + 1]) & 0xff] ^ (crc >>> 8);
      crc = tbl[(crc ^ bytes[i + 2]) & 0xff] ^ (crc >>> 8);
      crc = tbl[(crc ^ bytes[i + 3]) & 0xff] ^ (crc >>> 8);
    }
    for (; i < len; i++) crc = tbl[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    return crc;
  }

  /** @param {Uint8Array} bytes */
  function crc32(bytes) {
    return (crc32Step(0xffffffff, bytes) ^ 0xffffffff) >>> 0;
  }

  /**
   * Compute CRC-32 of a Blob/File in 8 MB slices without loading it all into RAM.
   * @param {Blob} blob
   * @param {(deltaBytes: number) => void} [onBytes]
   */
  async function crc32Blob(blob, onBytes) {
    const SLICE = 8 * 1024 * 1024;
    let crc = 0xffffffff;
    for (let off = 0; off < blob.size; off += SLICE) {
      const end = Math.min(off + SLICE, blob.size);
      const buf = await blob.slice(off, end).arrayBuffer();
      crc = crc32Step(crc, new Uint8Array(buf));
      onBytes?.(end - off);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  /**
   * @param {Array<{ name: string, part: BlobPart, size: number, crc: number }>} prepared
   * @returns {Blob}
   */
  function assembleStoreZip(prepared) {
    const enc = new TextEncoder();
    const now = new Date();
    const dosTime = ((now.getHours() & 0x1f) << 11) | ((now.getMinutes() & 0x3f) << 5) | ((now.getSeconds() >> 1) & 0x1f);
    const dosDate = ((Math.max(0, now.getFullYear() - 1980) & 0x7f) << 9) | (((now.getMonth() + 1) & 0x0f) << 5) | (now.getDate() & 0x1f);
    /** @type {BlobPart[]} */
    const localParts = [];
    /** @type {Uint8Array[]} */
    const centralParts = [];
    let offset = 0;

    for (const entry of prepared) {
      const nameBytes = enc.encode(entry.name);
      const { crc, size, part } = entry;

      const lh = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(lh.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, 0x0800, true);
      lv.setUint16(8, 0, true);
      lv.setUint16(10, dosTime, true);
      lv.setUint16(12, dosDate, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, size, true);
      lv.setUint32(22, size, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);
      lh.set(nameBytes, 30);
      localParts.push(lh, part);

      const ch = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(ch.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, dosTime, true);
      cv.setUint16(14, dosDate, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, size, true);
      cv.setUint32(24, size, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      ch.set(nameBytes, 46);
      centralParts.push(ch);

      offset += lh.length + size;
    }

    const centralSize = centralParts.reduce((acc, p) => acc + p.length, 0);
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, prepared.length, true);
    ev.setUint16(10, prepared.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);

    return new Blob([...localParts, ...centralParts, eocd], { type: 'application/zip' });
  }

  /**
   * Build a standard uncompressed (STORE, method 0) ZIP archive Blob from in-memory entries.
   * @param {Array<{ name: string, data: Uint8Array }>} entries
   * @returns {Blob}
   */
  function buildStoreZip(entries) {
    return assembleStoreZip(entries.map((e) => ({ name: e.name, part: e.data, size: e.data.length, crc: crc32(e.data) })));
  }

  /**
   * Build a STORE ZIP archive from disk-backed Blobs/Files without loading whole files into RAM.
   * @param {Array<{ name: string, blob?: Blob, data?: Uint8Array }>} entries
   * @param {(pct: number) => void} [onProgress]
   * @returns {Promise<Blob>}
   */
  async function buildStoreZipAsync(entries, onProgress) {
    const totalBytes = entries.reduce((acc, e) => acc + (e.blob ? e.blob.size : (e.data ? e.data.length : 0)), 0);
    let doneBytes = 0;
    let lastPct = -1;
    const report = (/** @type {number} */ delta) => {
      doneBytes += delta;
      if (!onProgress || !(totalBytes > 0)) return;
      const pct = Math.min(100, Math.round((doneBytes / totalBytes) * 100));
      if (pct !== lastPct) { lastPct = pct; onProgress(pct); }
    };
    /** @type {Array<{ name: string, part: BlobPart, size: number, crc: number }>} */
    const prepared = [];
    for (const e of entries) {
      if (e.blob) {
        prepared.push({ name: e.name, part: e.blob, size: e.blob.size, crc: await crc32Blob(e.blob, report) });
      } else if (e.data) {
        prepared.push({ name: e.name, part: e.data, size: e.data.length, crc: crc32(e.data) });
        report(e.data.length);
      }
    }
    return assembleStoreZip(prepared);
  }

  /**
   * @param {number} h Hue in [0, 360)
   * @param {number} s Saturation in [0, 100]
   * @param {number} l Lightness in [0, 100]
   * @returns {[number, number, number]}
   */
  function hslToRgbUnit(h, s, l) {
    const sn = s / 100;
    const ln = l / 100;
    const a = sn * Math.min(ln, 1 - ln);
    /** @param {number} n */
    const f = (n) => {
      const k = (n + h / 30) % 12;
      return ln - a * Math.max(-1, Math.min(k - 3, Math.min(9 - k, 1)));
    };
    return [f(0), f(8), f(4)];
  }

  /**
   * WCAG relative luminance for linear-converted sRGB channels in [0, 1].
   * @param {number} r
   * @param {number} g
   * @param {number} b
   * @returns {number}
   */
  function relativeLuminance(r, g, b) {
    /** @param {number} c */
    const lin = (c) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  }

  /**
   * Solve lightness so (h, s, L) matches target WCAG relative luminance.
   * @param {number} h
   * @param {number} s
   * @param {number} targetY
   * @returns {[number, number, number]}
   */
  function solveRgb(h, s, targetY) {
    let lo = 0;
    let hi = 100;
    for (let i = 0; i < 18; i++) {
      const mid = (lo + hi) / 2;
      const [r, g, b] = hslToRgbUnit(h, s, mid);
      if (relativeLuminance(r, g, b) < targetY) lo = mid;
      else hi = mid;
    }
    const [r, g, b] = hslToRgbUnit(h, s, (lo + hi) / 2);
    return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)];
  }

  /**
   * Parse a monochrome theme token ('gray' or 'gray:<0..100>') into a dimming level in [0, 100].
   * @param {unknown} val
   * @returns {number | null}
   */
  function parseGrayLevel(val) {
    if (val === 'gray') return 0;
    if (typeof val === 'string' && val.startsWith('gray:')) {
      const raw = val.slice(5);
      if (raw.trim() !== '' && Number.isFinite(Number(raw))) {
        return clamp(Math.round(Number(raw)), 0, 100);
      }
    }
    return null;
  }

  /**
   * Build luminance-matched full theme CSS custom properties for a hue or neutral gray scale.
   * Returns null when using the default :root palette.
   * @param {number | string | null | undefined} hue
   * @returns {Record<string, string> | null}
   */
  function buildThemePalette(hue) {
    const grayLevel = parseGrayLevel(hue);
    const isGray = grayLevel !== null;
    let h = 0;
    if (!isGray) {
      if (typeof hue === 'number' && Number.isFinite(hue)) {
        h = ((Math.round(hue) % 360) + 360) % 360;
      } else {
        return null;
      }
    }
    const dim = isGray ? Math.pow(0.24, grayLevel / 100) : 1;
    const bg = solveRgb(h, isGray ? 0 : 43, 0.00249 * dim);

    const bgDeep = solveRgb(h, isGray ? 0 : 24, 0.0051 * dim);
    const surface = solveRgb(h, isGray ? 0 : 20, 0.0065 * dim);
    const surface2 = solveRgb(h, isGray ? 0 : 18, 0.0123 * dim);
    const surface2Hover = solveRgb(h, isGray ? 0 : 18, 0.0189 * dim);
    const surface3 = solveRgb(h, isGray ? 0 : 20, 0.0273 * dim);
    const borderSub = solveRgb(h, isGray ? 0 : 18, 0.0190 * dim);
    const border = solveRgb(h, isGray ? 0 : 20, 0.0333 * dim);
    const borderHi = solveRgb(h, isGray ? 0 : 18, 0.0554 * dim);

    const textHi = solveRgb(h, isGray ? 0 : 28, 0.8476 * dim);
    const text = solveRgb(h, isGray ? 0 : 22, 0.7837 * dim);
    const text2 = solveRgb(h, isGray ? 0 : 16, 0.5683 * dim);
    const textDim = solveRgb(h, isGray ? 0 : 13, 0.4230 * dim);
    const mutedHi = solveRgb(h, isGray ? 0 : 10, 0.2593 * dim);
    const muted = solveRgb(h, isGray ? 0 : 10, 0.2206 * dim);
    const mutedDim = solveRgb(h, isGray ? 0 : 10, 0.1687 * dim);

    const accent = solveRgb(h, isGray ? 0 : 21, 0.0952 * dim);
    const accentHi = solveRgb(h, isGray ? 0 : 35, 0.5070 * dim);
    const accentMid = solveRgb(h, isGray ? 0 : 20, 0.1753 * dim);
    const accentSoft = solveRgb(h, isGray ? 0 : 25, 0.0593 * dim);
    const accentHover = solveRgb(h, isGray ? 0 : 33, 0.0823 * dim);

    /** @param {number[]} c */
    const rgb = (c) => `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
    /** @param {number[]} c */
    const tri = (c) => `${c[0]}, ${c[1]}, ${c[2]}`;

    return {
      '--bg': rgb(bg),
      '--bg-rgb': tri(bg),
      '--bg-deep': rgb(bgDeep),
      '--surface': `rgba(${tri(surface)}, 0.96)`,
      '--surface-rgb': tri(surface),
      '--surface-2': rgb(surface2),
      '--surface-2-hover': rgb(surface2Hover),
      '--surface-3': rgb(surface3),
      '--border-sub': rgb(borderSub),
      '--border': rgb(border),
      '--border-hi': rgb(borderHi),
      '--text-hi': rgb(textHi),
      '--text': rgb(text),
      '--text-rgb': tri(text),
      '--text-2': rgb(text2),
      '--text-dim': rgb(textDim),
      '--muted-hi': rgb(mutedHi),
      '--muted': rgb(muted),
      '--muted-dim': rgb(mutedDim),
      '--accent': rgb(accent),
      '--accent-rgb': tri(accent),
      '--accent-hi': rgb(accentHi),
      '--accent-hi-rgb': tri(accentHi),
      '--accent-mid': rgb(accentMid),
      '--accent-soft': rgb(accentSoft),
      '--accent-hover': rgb(accentHover)
    };
  }

  const BG_DB_NAME = 'tape_bg_db';
  const BG_DB_STORE = 'kv';
  const BG_DB_KEY = 'custom_bg';

  /** @returns {Promise<IDBDatabase | null>} */
  function openBgDb() {
    return new Promise((resolve) => {
      try {
        if (typeof indexedDB === 'undefined') { resolve(null); return; }
        const req = indexedDB.open(BG_DB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(BG_DB_STORE)) db.createObjectStore(BG_DB_STORE);
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  const bgImageStore = {
    /** @returns {Promise<Blob | null>} */
    async getStrict() {
      const db = await new Promise((resolve, reject) => {
        const req = indexedDB.open(BG_DB_NAME, 1);
        let blocked = false;
        req.onupgradeneeded = () => {
          if (!req.result.objectStoreNames.contains(BG_DB_STORE)) req.result.createObjectStore(BG_DB_STORE);
        };
        req.onsuccess = () => { if (blocked) req.result.close(); else resolve(req.result); };
        req.onerror = () => reject(req.error || new Error('Unable to open background storage.'));
        req.onblocked = () => { blocked = true; reject(new Error('Background storage is blocked.')); };
      });
      try {
        return await new Promise((resolve, reject) => {
          const tx = db.transaction(BG_DB_STORE, 'readonly');
          const req = tx.objectStore(BG_DB_STORE).get(BG_DB_KEY);
          tx.oncomplete = () => {
            if (req.result == null) resolve(null);
            else if (req.result instanceof Blob) resolve(req.result);
            else reject(new Error('Stored background is not an image.'));
          };
          req.onerror = () => reject(req.error || new Error('Unable to read background.'));
          tx.onabort = () => reject(tx.error || new Error('Background read aborted.'));
        });
      } finally { db.close(); }
    },
    /** @returns {Promise<Blob | null>} */
    async get() {
      const db = await openBgDb();
      if (!db) return null;
      return new Promise((resolve) => {
        try {
          const tx = db.transaction(BG_DB_STORE, 'readonly');
          const req = tx.objectStore(BG_DB_STORE).get(BG_DB_KEY);
          req.onsuccess = () => resolve(req.result instanceof Blob ? req.result : null);
          req.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      });
    },
    /** @param {Blob} blob @returns {Promise<boolean>} */
    async set(blob) {
      const db = await openBgDb();
      if (!db) return false;
      return new Promise((resolve) => {
        try {
          const tx = db.transaction(BG_DB_STORE, 'readwrite');
          tx.objectStore(BG_DB_STORE).put(blob, BG_DB_KEY);
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => resolve(false);
        } catch {
          resolve(false);
        }
      });
    },
    /** @returns {Promise<boolean>} */
    async del() {
      const db = await openBgDb();
      if (!db) return false;
      return new Promise((resolve) => {
        try {
          const tx = db.transaction(BG_DB_STORE, 'readwrite');
          tx.objectStore(BG_DB_STORE).delete(BG_DB_KEY);
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => resolve(false);
        } catch {
          resolve(false);
        }
      });
    }
  };

  /**
   * Managed registry of named timeouts and intervals so controllers can clear all timers cleanly.
   */
  function createTimerBag() {
    /** @type {Map<string, number>} */
    const timers = new Map();
    /** @type {Map<string, number>} */
    const intervals = new Map();
    /** @param {string} name */
    function clear(name) {
      const tid = timers.get(name);
      if (tid !== undefined) {
        clearTimeout(tid);
        timers.delete(name);
      }
      const iid = intervals.get(name);
      if (iid !== undefined) {
        clearInterval(iid);
        intervals.delete(name);
      }
    }
    return {
      /** @param {string} name @param {() => void} fn @param {number} ms */
      set(name, fn, ms) {
        clear(name);
        const id = window.setTimeout(() => {
          timers.delete(name);
          fn();
        }, ms);
        timers.set(name, id);
        return id;
      },
      /** @param {string} name @param {() => void} fn @param {number} ms */
      setInterval(name, fn, ms) {
        clear(name);
        const id = window.setInterval(fn, ms);
        intervals.set(name, id);
        return id;
      },
      clear,
      /** @param {string} name */
      has(name) {
        return timers.has(name) || intervals.has(name);
      },
      clearAll() {
        for (const id of timers.values()) clearTimeout(id);
        for (const id of intervals.values()) clearInterval(id);
        timers.clear();
        intervals.clear();
      }
    };
  }

  /** @param {any[]} records */
  function etherFileNames(records, legacy = false) {
    const labels = { 48: 'ul', 64: 'l', 96: 'm', 128: 'h', 192: 'uh' };
    const used = new Set();
    const names = new Map();
    const sorted = [...records].sort((a, b) => (a.started - b.started) || String(a.id).localeCompare(String(b.id)));
    for (const record of sorted) {
      const base = (String(record.name || 'ether').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').trim().slice(0, 80) || 'ether');
      const quality = labels[record.bitrate];
      const date = new Date(Number(record.started) || 0).toISOString().replace(/[:.]/g, '-');
      const stem = legacy ? (quality ? `${base} - ${quality}` : `${base} - unknown - ${date}`) : base;
      let candidate = `${stem}.mp3`, n = 2;
      while (used.has(candidate.toLowerCase())) candidate = `${stem} (${n++}).mp3`;
      used.add(candidate.toLowerCase());
      names.set(record.id, candidate);
    }
    return names;
  }

  /** @param {any[]} records */
  function etherLegacyNames(records) {
    const names = etherFileNames(records);
    const legacy = etherFileNames(records, true);
    const owners = new Map([...names].map(([id, name]) => [name.toLowerCase(), id]));
    const aliases = new Map();
    for (const [id, oldName] of legacy) {
      if (!owners.has(oldName.toLowerCase()) || owners.get(oldName.toLowerCase()) === id) aliases.set(oldName, names.get(id));
    }
    return aliases;
  }

  /** @param {any[]} records @param {Map<any, string>} names @param {Map<any, number>} durations */
  function etherRecordingAbout(records, names, durations) {
    const sections = [];
    for (const record of records) {
      const cues = (record.trackCues || []).filter((/** @type {any} */ cue) => Number.isFinite(cue.byteOffset) &&
        cue.byteOffset >= 0 && cue.byteOffset < record.bytes && typeof cue.title === 'string' && cue.title.trim());
      if (!cues.length) continue;
      const duration = durations.get(record.id);
      if (!(duration > 0)) throw new Error(`Duration unavailable for ${record.name}; cannot create track timestamps.`);
      const heading = names.get(record.id).replace(/\.mp3$/i, '').replace(/[`*]/g, '');
      const lines = cues.map((/** @type {any} */ cue) => {
        const seconds = Math.floor(cue.byteOffset / record.bytes * duration);
        const hours = Math.floor(seconds / 3600), minutes = Math.floor(seconds / 60) % 60, rest = seconds % 60;
        const time = hours ? `${hours}:${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}` :
          `${minutes}:${String(rest).padStart(2, '0')}`;
        return `${time} ${cue.title.replace(/[\r\n\x00-\x1f\x7f]/g, ' ').trim()}`;
      });
      sections.push(`# ${heading}\n${lines.join('\n')}`);
    }
    return sections.length ? sections.join('\n\n') + '\n' : '';
  }

  /** @param {Blob} blob @returns {Promise<number>} */
  async function audioBlobDuration(blob) {
    const url = URL.createObjectURL(blob);
    /** @type {HTMLAudioElement | undefined} */
    let audio;
    try {
      audio = new Audio();
      audio.preload = 'metadata';
      const element = audio;
      return await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Audio metadata timed out.')), 15000);
        element.onloadedmetadata = () => {
          clearTimeout(timer);
          if (Number.isFinite(element.duration) && element.duration > 0) resolve(element.duration);
          else reject(new Error('Audio duration is unavailable.'));
        };
        element.onerror = () => { clearTimeout(timer); reject(new Error('Unable to read audio metadata.')); };
        element.src = url;
      });
    } finally {
      if (audio) {
        audio.onloadedmetadata = audio.onerror = null;
        audio.removeAttribute('src');
        audio.load();
      }
      URL.revokeObjectURL(url);
    }
  }

  const ns = /** @type {any} */ (window).TapeBeta = /** @type {any} */ (window).TapeBeta || {};
  ns.utils = {
    createTimerBag,
    closestEl,
    isEditableEl,
    isMobileDevice,
    isObj,
    clamp,
    round3,
    escapeHtml,
    storage,
    stripUrlHash,
    clampPlaybackPos,
    formatTime,
    formatCompactDuration,
    stripExtension,
    hashTrackName,
    encodeBase64Url,
    decodeBase64Url,
    copyTextToClipboard,
    collectDirFiles,
    readEntryFiles,
    computeTapBpm,
    registerOfflineServiceWorker,
    buildStoreZip,
    buildStoreZipAsync,
    buildThemePalette,
    parseGrayLevel,
    bgImageStore,
    etherFileNames,
    etherLegacyNames,
    etherRecordingAbout,
    audioBlobDuration
  };
})();
