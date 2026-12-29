import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

export const ROOT = path.resolve(import.meta.dirname, '..');

export function readRepoFile(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

export function extractInlineScripts(html) {
  return [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
}

export function checkHtmlAssets(relPath) {
  const html = readRepoFile(relPath);
  const baseDir = path.dirname(path.join(ROOT, relPath));
  const inlineScripts = extractInlineScripts(html);
  const externalScripts = [...html.matchAll(/<script[^>]+src="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(inlineScripts.length + externalScripts.length >= 1, `${relPath} must contain scripts`);

  for (const src of inlineScripts) {
    assert.doesNotThrow(() => new Function(src), `Syntax error in inline script of ${relPath}`);
  }
  assert.doesNotMatch(html, /cdn\.jsdelivr\.net|unpkg\.com|cdnjs\.cloudflare\.com/i, `${relPath} must not use external CDNs`);

  const refs = [
    ...[...html.matchAll(/<link[^>]+href="([^"]+)"/g)].map((m) => m[1]),
    ...externalScripts
  ];
  for (const ref of refs) {
    if (/^(https?:|data:)/.test(ref)) continue;
    const absPath = path.resolve(baseDir, ref);
    assert.ok(fs.existsSync(absPath), `Broken relative asset "${ref}" in ${relPath}`);
    if (ref.endsWith('.js')) {
      assert.doesNotThrow(() => new Function(fs.readFileSync(absPath, 'utf8')), `Syntax error in ${ref} (${relPath})`);
    }
  }
}

/**
 * Loads the main IIFE from a player HTML file (inline or external js/app.js) in a lightweight vm context without running init().
 */
export function loadPlayerModule(relPath, { nowMs = 1_700_000_000_000, rafThrows = false } = {}) {
  const html = readRepoFile(relPath);
  const baseDir = path.dirname(path.join(ROOT, relPath));
  const scripts = extractInlineScripts(html);
  const preScripts = [];
  let mainScript = scripts.find((s) => s.includes('  init();\n})();'));
  if (!mainScript) {
    const extRefs = [...html.matchAll(/<script[^>]+src="([^"]+)"/g)]
      .map((m) => m[1])
      .filter((s) => !s.includes('vendor/') && s !== '../assets/version.js');
    assert.ok(extRefs.length >= 1, `Main script not found in ${relPath}`);
    for (const ref of extRefs) {
      const src = fs.readFileSync(path.resolve(baseDir, ref), 'utf8');
      if (src.includes('  init();\n})();')) mainScript = src;
      else preScripts.push({ filename: ref, src });
    }
    assert.ok(mainScript, `Main init() script not found in ${relPath}`);
  }

  const marker = '  init();\n})();';
  assert.ok(mainScript.includes(marker), `Expected init() marker in ${relPath}`);

  const exportsBlock = `
  window.__TAPE_EXPORTS__ = {
    el,
    clamp,
    stripExtension,
    hashTrackName,
    formatTime,
    formatCompactDuration,
    clampPlaybackPos,
    computeRandomPos,
    encodeBase64Url,
    decodeBase64Url,
    extractRawBase64,
    parseRawStateBase64,
    encodeInitSnapshotB64,
    normalizeSnapshotObj,
    parseBase36BigInt,
    resolveEffectivePos,
    parseTimestampSec,
    sanitizeHref,
    renderMarkdown,
    formatLocalClockParts,
    rampAudioVolume,
    cancelAudioDuck,
    runChimeAudioSequence,
    triggerHalfHourChime,
    scheduleHalfHourChime,
    setMode,
    setVolume,
    getState: () => {
      const st = typeof appState !== 'undefined' ? appState : {
        mode, radioOn, shuffleOn, curVolume, curSpeed, chimeOn, bgNoiseOn, bgNoiseVol,
        serverClockOffsetMs,
        ...(typeof sleepEndMs !== 'undefined' ? { sleepEndMs, sleepEndOfTrack, sleepPreset } : {})
      };
      return {
        mode: st.mode, radioOn: st.radioOn, shuffleOn: st.shuffleOn, curVolume: st.curVolume, curSpeed: st.curSpeed,
        chimeOn: st.chimeOn, bgNoiseOn: st.bgNoiseOn, bgNoiseVol: st.bgNoiseVol,
        serverClockOffsetMs: st.serverClockOffsetMs,
        ...('sleepEndMs' in st ? { sleepEndMs: st.sleepEndMs, sleepEndOfTrack: st.sleepEndOfTrack, sleepPreset: st.sleepPreset } : {})
      };
    },
    setState: (patch) => {
      if (typeof appState !== 'undefined') {
        if ('radioOn' in patch) appState.radioOn = patch.radioOn;
        if ('curVolume' in patch) appState.curVolume = patch.curVolume;
        if ('chimeOn' in patch) appState.chimeOn = patch.chimeOn;
        if ('serverClockOffsetMs' in patch) appState.serverClockOffsetMs = patch.serverClockOffsetMs;
        return;
      }
      if ('radioOn' in patch) radioOn = patch.radioOn;
      if ('curVolume' in patch) curVolume = patch.curVolume;
      if ('chimeOn' in patch) chimeOn = patch.chimeOn;
      if ('serverClockOffsetMs' in patch) serverClockOffsetMs = patch.serverClockOffsetMs;
    },
    ...(typeof setSleepTimer === 'function' ? { setSleepTimer, clearSleepTimer } : {}),
    ...(typeof setLoop === 'function' ? { setLoop, getLoopOn: () => (typeof appState !== 'undefined' ? appState.loopOn : loopOn) } : {}),
    ...(typeof getInitTrackOffset === 'function' ? { getInitTrackOffset, saveLastTrack, setInitSnapshot: (s) => { if (typeof appState !== 'undefined') appState.initSnapshot = s; else initSnapshot = s; } } : {}),
    ...(typeof setAnalogClock === 'function' ? { setAnalogClock, updateAnalogClock, setCalendarScale, renderCalendarScale } : {}),
    ...(typeof buildObsidianOpenUrl === 'function' ? { buildObsidianOpenUrl, saveObsidianConfig, openObsidianModal, openObsidianNote } : {}),
    ...(typeof setMinimalView === 'function' ? { setMinimalView, getMinimalView: () => (typeof appState !== 'undefined' ? appState.minimalView : minimalView) } : {}),
    ...(typeof renderCassetteTape === 'function' ? { renderCassetteTape, CASSETTE } : {}),
    ...(typeof setBgColor === 'function' ? { setBgColor, loadBgColor, syncBgColor } : {}),
    ...(typeof setSheets === 'function' ? { setSheets } : {})
  };
})();`;

  const instrumented = mainScript.replace(marker, exportsBlock);

  const elements = new Map();
  const makeEl = (id = '') => {
    const attrs = new Map();
    const classes = new Set();
    const el = {
      id,
      value: '0',
      textContent: '',
      innerHTML: '',
      style: {
        setProperty: (k, v) => { el.style[k] = String(v); },
        removeProperty: (k) => { delete el.style[k]; },
        getPropertyValue: (k) => el.style[k] || ''
      },
      src: '',
      paused: true,
      loop: false,
      volume: 1,
      duration: 0,
      currentTime: 0,
      playbackRate: 1,
      children: [],
      classList: {
        add: (...cs) => cs.forEach((c) => classes.add(c)),
        remove: (...cs) => cs.forEach((c) => classes.delete(c)),
        toggle: (c, force) => (force === undefined ? (classes.has(c) ? classes.delete(c) : classes.add(c)) : (force ? classes.add(c) : classes.delete(c))),
        contains: (c) => classes.has(c)
      },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => attrs.get(k) ?? null,
      removeAttribute: (k) => attrs.delete(k),
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: () => {},
      removeEventListener: () => {},
      append: (...nodes) => el.children.push(...nodes),
      replaceChildren: (...nodes) => { el.children = [...nodes]; },
      play: () => { el.paused = false; return Promise.resolve(); },
      pause: () => { el.paused = true; },
      getBoundingClientRect: () => ({ width: 400, height: 186, top: 0, bottom: 186, left: 0, right: 400 })
    };
    return el;
  };

  const store = new Map();
  const localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k)
  };
  const sessionStore = new Map();
  const sessionStorage = {
    getItem: (k) => (sessionStore.has(k) ? sessionStore.get(k) : null),
    setItem: (k, v) => sessionStore.set(k, String(v)),
    removeItem: (k) => sessionStore.delete(k)
  };

  let currentMs = nowMs;
  let nextTimerId = 1;
  const timers = new Map();

  const setTimeoutStub = (fn, delay = 0) => {
    const id = nextTimerId++;
    timers.set(id, { fn, runAt: currentMs + Math.max(0, Number(delay) || 0), interval: null });
    return id;
  };
  const clearTimeoutStub = (id) => timers.delete(id);
  const setIntervalStub = (fn, delay = 0) => {
    const id = nextTimerId++;
    const step = Math.max(1, Number(delay) || 1);
    timers.set(id, { fn, runAt: currentMs + step, interval: step });
    return id;
  };
  const clearIntervalStub = (id) => timers.delete(id);

  const advanceTime = (ms) => {
    const target = currentMs + ms;
    while (true) {
      let earliest = null;
      for (const [id, t] of timers.entries()) {
        if (t.runAt <= target && (!earliest || t.runAt < earliest.t.runAt)) {
          earliest = { id, t };
        }
      }
      if (!earliest) break;
      currentMs = Math.max(currentMs, earliest.t.runAt);
      if (earliest.t.interval !== null) {
        earliest.t.runAt = Math.max(earliest.t.runAt + earliest.t.interval, currentMs + earliest.t.interval);
      } else {
        timers.delete(earliest.id);
      }
      earliest.t.fn();
    }
    currentMs = target;
  };

  const fireNextTimer = () => {
    let earliest = null;
    for (const [id, t] of timers.entries()) {
      if (!earliest || t.runAt < earliest.t.runAt) {
        earliest = { id, t };
      }
    }
    if (!earliest) return false;
    if (earliest.t.interval !== null) {
      earliest.t.runAt = Math.max(earliest.t.runAt + earliest.t.interval, currentMs + earliest.t.interval);
    } else {
      timers.delete(earliest.id);
    }
    earliest.t.fn();
    return true;
  };

  const oscillatorLog = [];
  let lastAudioCtxOptions;
  class FakeAudioContext {
    constructor(opts) {
      lastAudioCtxOptions = opts;
      this.state = 'running';
      this.currentTime = 0;
      this.sampleRate = 48000;
      this.destination = {};
    }
    resume() { return Promise.resolve(); }
    createOscillator() {
      const osc = {
        type: 'sine',
        frequency: { setValueAtTime: (f, t) => { osc._freq = f; osc._at = t; } },
        connect: () => {},
        start: (t) => oscillatorLog.push({ type: osc.type, freq: osc._freq, start: t }),
        stop: () => {}
      };
      return osc;
    }
    createGain() {
      return {
        gain: {
          value: 1,
          setValueAtTime: () => {},
          linearRampToValueAtTime: () => {},
          exponentialRampToValueAtTime: () => {},
          cancelScheduledValues: () => {},
          setTargetAtTime: () => {}
        },
        connect: () => {}
      };
    }
  }

  class FakeDate extends Date {
    constructor(...args) {
      if (args.length === 0) super(currentMs);
      else super(...args);
    }
    static now() { return currentMs; }
  }

  const document = {
    hidden: false,
    body: makeEl('body'),
    documentElement: makeEl('html'),
    getElementById: (id) => {
      if (!elements.has(id)) elements.set(id, makeEl(id));
      return elements.get(id);
    },
    createElement: (tag) => makeEl(tag),
    addEventListener: () => {}
  };

  const windowObj = {
    document,
    localStorage,
    sessionStorage,
    location: { protocol: 'https:', href: 'https://example.com/', search: '', hash: '', replace: () => {} },
    history: { replaceState: () => {} },
    navigator: {},
    innerHeight: 800,
    innerWidth: 1200,
    AudioContext: FakeAudioContext,
    Date: FakeDate,
    performance: { now: () => currentMs },
    setTimeout: setTimeoutStub,
    clearTimeout: clearTimeoutStub,
    setInterval: setIntervalStub,
    clearInterval: clearIntervalStub,
    requestAnimationFrame: () => {
      if (rafThrows) throw new Error('requestAnimationFrame must not be used here');
      return 1;
    },
    cancelAnimationFrame: () => {},
    addEventListener: () => {},
    btoa: (s) => Buffer.from(s, 'binary').toString('base64'),
    atob: (s) => Buffer.from(s, 'base64').toString('binary'),
    TextEncoder,
    TextDecoder,
    Intl,
    URL,
    Blob,
    CustomEvent: class CustomEvent { constructor(t, o) { this.type = t; this.detail = o?.detail; } }
  };
  windowObj.window = windowObj;
  windowObj.self = windowObj;
  windowObj.globalThis = windowObj;

  const ctx = vm.createContext(windowObj);
  for (const pre of preScripts) {
    vm.runInContext(pre.src, ctx, { filename: pre.filename });
  }
  vm.runInContext(instrumented, ctx, { filename: relPath });

  return {
    api: windowObj.__TAPE_EXPORTS__,
    window: windowObj,
    elements,
    oscillatorLog,
    getAudioCtxOptions: () => lastAudioCtxOptions,
    advanceTime,
    fireNextTimer,
    setNowMs: (ms) => { currentMs = ms; },
    getNowMs: () => currentMs
  };
}

export function registerCorePlayerTests(testFn, variant) {
  testFn(`[${variant}] formatting, clamping, hashing, and random position helpers`, () => {
    const { api } = loadPlayerModule(variant);

    assert.equal(api.clamp(5, 0, 10), 5);
    assert.equal(api.clamp(-3, 0, 10), 0);
    assert.equal(api.clamp(99, 0, 10), 10);

    assert.equal(api.stripExtension('chill_mix.opus'), 'chill_mix');
    assert.equal(api.stripExtension('my.long.mix.mp3'), 'my.long.mix');
    assert.equal(api.stripExtension('noext'), 'noext');

    const h1 = api.hashTrackName('mix_a.opus');
    const h2 = api.hashTrackName('mix_b.opus');
    assert.equal(h1, api.hashTrackName('mix_a.opus'));
    assert.notEqual(h1, h2);
    assert.ok(h1.length > 0);

    assert.equal(api.formatTime(0), '00:00');
    assert.equal(api.formatTime(65), '01:05');
    assert.equal(api.formatTime(3661), '01:01:01');
    assert.equal(api.formatTime(NaN), '00:00');

    assert.equal(api.formatCompactDuration(45), '1m');
    assert.equal(api.formatCompactDuration(720), '12m');
    assert.equal(api.formatCompactDuration(4800), '1h20m');

    assert.equal(api.clampPlaybackPos(150, 100, false), 99.5);
    assert.equal(api.clampPlaybackPos(-10, 100, false), 0);
    assert.equal(api.clampPlaybackPos(125, 100, true), 25);
    assert.equal(api.clampPlaybackPos(-15, 100, true), 85);

    for (let i = 0; i < 30; i++) {
      const p = api.computeRandomPos(1000);
      assert.ok(p >= 1 && p <= 700, `Random+ pos ${p} out of [1, 700]`);
    }
    const shortPos = api.computeRandomPos(120);
    assert.ok(shortPos >= 0 && shortPos <= 120);
  });

  testFn(`[${variant}] session Base64URL round-trip, URL extraction, and base36 inactive mask`, () => {
    const { api } = loadPlayerModule(variant);

    const unicode = 'Привет, кассета 📼 #1';
    assert.equal(api.decodeBase64Url(api.encodeBase64Url(unicode)), unicode);

    const snap = {
      ts: 1_700_000_000_000,
      active_track: 'abc123',
      tracks: { abc123: 42, def456: 1200 },
      m: '1z',
      f: 'k3x9q1'
    };
    const b64 = api.encodeInitSnapshotB64(snap);
    assert.doesNotMatch(b64, /[+/=]/, 'Base64URL must be URL-safe');

    const fromUrl = api.parseRawStateBase64(`https://albi-art.github.io/offline-tape-player/#s=${b64}`);
    assert.ok(fromUrl);
    assert.equal(fromUrl.ts, snap.ts);
    assert.equal(fromUrl.active_track, 'abc123');
    assert.deepEqual({ ...fromUrl.tracks }, { abc123: 42, def456: 1200 });
    assert.equal(fromUrl.m, '1z');
    assert.equal(fromUrl.f, 'k3x9q1');
    assert.equal(api.normalizeSnapshotObj({ t: {}, ts: 1 }).f, undefined);

    assert.equal(api.parseRawStateBase64('not-valid-base64!!!'), null);
    assert.equal(api.normalizeSnapshotObj(null), null);
    assert.equal(api.normalizeSnapshotObj('bad'), null);
    const emptyNorm = api.normalizeSnapshotObj({});
    assert.equal(emptyNorm.ts, 0);
    assert.equal(emptyNorm.active_track, null);
    assert.deepEqual({ ...emptyNorm.tracks }, {});

    const zeroFiltered = api.normalizeSnapshotObj({
      ts: 1_700_000_000_000,
      a: 'z0',
      t: { z0: 0, neg: -5, tiny: 0.0001, keep: 12.3456 }
    });
    assert.equal(zeroFiltered.active_track, 'z0');
    assert.deepEqual({ ...zeroFiltered.tracks }, { keep: 12.346 });
    const zeroB64 = api.encodeInitSnapshotB64({
      ts: 1_700_000_000_000,
      active_track: 'z0',
      tracks: { z0: 0, neg: -1, tiny: 0.0004, keep: 7.5 }
    });
    const decodedZero = JSON.parse(api.decodeBase64Url(zeroB64));
    assert.equal(decodedZero.a, 'z0');
    assert.deepEqual(decodedZero.t, { keep: 7.5 });

    assert.equal(api.parseBase36BigInt('0'), 0n);
    assert.equal(api.parseBase36BigInt('1z'), 71n);
    assert.equal(api.parseBase36BigInt('zzzzzzzzzz'), BigInt(parseInt('zzzzzzzzzz', 36)));
    assert.equal(api.parseBase36BigInt('invalid!'), 0n);
  });

  testFn(`[${variant}] Radio mode drift calculation`, () => {
    const startMs = 1_700_000_000_000;
    const { api, setNowMs } = loadPlayerModule(variant, { nowMs: startMs });

    api.setState({ radioOn: false });
    setNowMs(startMs + 50_000);
    assert.equal(api.resolveEffectivePos(10, 100, startMs), 10);

    api.setState({ radioOn: true });
    assert.equal(api.resolveEffectivePos(10, 100, startMs), 60);
    setNowMs(startMs + 250_000);
    assert.equal(api.resolveEffectivePos(10, 100, startMs), 60);
  });

  testFn(`[${variant}] _about.md markdown rendering, timestamps, and XSS href sanitization`, () => {
    const { api } = loadPlayerModule(variant);

    assert.equal(api.parseTimestampSec('0:00'), 0);
    assert.equal(api.parseTimestampSec('2:05'), 125);
    assert.equal(api.parseTimestampSec('1:02:56'), 3776);
    assert.equal(api.parseTimestampSec('bad'), null);

    assert.equal(api.sanitizeHref('https://example.com/a'), 'https://example.com/a');
    assert.equal(api.sanitizeHref('javascript:alert(1)'), null);

    const html = api.renderMarkdown('# acoustic_chill\n0:00 Hollow Coves\n1:02:56 Moon Song\n[bad](javascript:alert(1))');
    assert.match(html, /acoustic_chill/);
    assert.match(html, /data-sec="0"/);
    assert.match(html, /data-sec="3776"/);
    assert.doesNotMatch(html, /javascript:/i);
  });

  testFn(`[${variant}] clock formatting omits AM/PM and chime ducks audio without rAF (background-tab safe)`, () => {
    const { api, advanceTime, oscillatorLog, getAudioCtxOptions } = loadPlayerModule(variant, { rafThrows: true });

    const parts = api.formatLocalClockParts(new Date(2026, 11, 11, 21, 5, 0));
    assert.match(parts.hh, /^\d{1,2}$/);
    assert.equal(parts.mm, '05');
    assert.equal('period' in parts, false, 'Clock parts must not include AM/PM period');

    api.el.audio.src = 'blob:fake';
    api.el.audio.paused = false;
    api.el.audio.volume = 0.8;
    api.setState({ curVolume: 0.8 });

    api.runChimeAudioSequence(true);
    advanceTime(700);
    assert.ok(api.el.audio.volume < 0.7 && api.el.audio.volume > 0.1, `Expected mid-fade volume, got ${api.el.audio.volume}`);

    advanceTime(800);
    assert.equal(api.el.audio.volume, 0);
    assert.equal(oscillatorLog.length, 10, 'Full-hour chime should play 5 notes (10 oscillators)');
    assert.equal(getAudioCtxOptions()?.latencyHint, 'playback');

    advanceTime(6000);
    assert.ok(Math.abs(api.el.audio.volume - 0.8) < 0.01, `Expected restored volume 0.8, got ${api.el.audio.volume}`);

    api.runChimeAudioSequence(false);
    advanceTime(500);
    api.cancelAudioDuck();
    assert.equal(api.el.audio.volume, 0.8);
  });

  testFn(`[${variant}] scheduleHalfHourChime plays 5 notes on :00 and 3 notes on :30 even with timer drift`, () => {
    const t1745 = new Date(2026, 11, 11, 17, 45, 0, 0).getTime();
    const { api, advanceTime, oscillatorLog } = loadPlayerModule(variant, { nowMs: t1745 });

    api.el.launcher.classList.add('hidden');
    api.setState({ chimeOn: true });
    api.scheduleHalfHourChime();

    advanceTime(15 * 60 * 1000 + 200);
    assert.equal(oscillatorLog.length, 10, '18:00 chime must play 5 notes (10 oscillators)');

    oscillatorLog.length = 0;
    advanceTime(30 * 60 * 1000 + 200);
    assert.equal(oscillatorLog.length, 6, '18:30 chime must play 3 notes (6 oscillators)');
  });

  testFn(`[${variant}] scheduleHalfHourChime skips stale wakeups and handles early wakeups without double-chime`, () => {
    const t0015 = new Date(2026, 11, 23, 0, 15, 0, 0).getTime();
    const { api, setNowMs, advanceTime, fireNextTimer, oscillatorLog } = loadPlayerModule(variant, { nowMs: t0015 });

    api.el.launcher.classList.add('hidden');
    api.setState({ chimeOn: true });
    api.scheduleHalfHourChime();

    // 1. OS sleep jump from 00:15 to 12:48: overdue 00:30 timer must NOT chime or show 12:30
    setNowMs(new Date(2026, 11, 23, 12, 48, 0, 0).getTime());
    advanceTime(1);
    assert.equal(oscillatorLog.length, 0, 'Stale overdue chime must be skipped after sleep jump');
    assert.equal(api.el.sheetBtn.classList.contains('chime'), false, 'Bottom button must not show stale 12:30');

    // 2. Advancing 12m to 13:00:00.200 chimes 13:00 full hour and displays 13:00
    advanceTime(12 * 60 * 1000 + 200);
    assert.equal(oscillatorLog.length, 10, 'Next real 13:00 chime must play 5 notes (10 oscillators)');
    assert.equal(api.el.sheetBtn.classList.contains('chime'), true);
    const clockNode = api.el.chevron.children[0];
    const clockText = clockNode?.children?.map((c) => c.textContent).join('') || '';
    assert.match(clockText, /^(13|01):00$/, `Expected 13:00 (or 01:00 in 12h locale) on bottom button, got "${clockText}"`);

    // 3. Slightly early wakeup (-100ms before 18:00:00) chimes 18:00 once and does not double-chime 1s later
    advanceTime(9000);
    oscillatorLog.length = 0;
    const t1745 = new Date(2026, 11, 23, 17, 45, 0, 0).getTime();
    const t1800 = new Date(2026, 11, 23, 18, 0, 0, 0).getTime();
    setNowMs(t1745);
    api.scheduleHalfHourChime();
    setNowMs(t1800 - 100);
    assert.equal(fireNextTimer(), true);
    advanceTime(80);
    assert.equal(oscillatorLog.length, 10, 'Slightly early wakeup (-100ms) should chime 18:00');
    const earlyClockNode = api.el.chevron.children[0];
    const earlyClockText = earlyClockNode?.children?.map((c) => c.textContent).join('') || '';
    assert.match(earlyClockText, /^(18|06):00$/, `Expected 18:00 (or 06:00 in 12h locale) on early wakeup, got "${earlyClockText}"`);
    oscillatorLog.length = 0;
    advanceTime(1200);
    assert.equal(oscillatorLog.length, 0, 'Must not double-chime 1s after slightly early wakeup');
    advanceTime(8000);

    // 4. Severely early wakeup (-10s before 18:30:00) must NOT chime early, then chimes on time at 18:30:00
    oscillatorLog.length = 0;
    const t1830 = new Date(2026, 11, 23, 18, 30, 0, 0).getTime();
    setNowMs(t1830 - 10_000);
    assert.equal(fireNextTimer(), true);
    advanceTime(80);
    assert.equal(oscillatorLog.length, 0, 'Severely early wakeup (-10s) must not chime');
    advanceTime(10_200);
    assert.equal(oscillatorLog.length, 6, 'Rescheduled chime must fire on time at 18:30:00');
  });
}
