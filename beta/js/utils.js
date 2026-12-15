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

  const ns = /** @type {any} */ (window).TapeBeta = /** @type {any} */ (window).TapeBeta || {};
  ns.utils = {
    closestEl,
    isEditableEl,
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
    registerOfflineServiceWorker
  };
})();
