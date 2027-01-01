import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readRepoFile, extractInlineScripts, checkHtmlAssets, loadPlayerModule, registerCorePlayerTests } from '../../tests/harness.mjs';

test('[beta/index.html] assets and syntax integrity', () => {
  checkHtmlAssets('beta/index.html');
  const swSource = readRepoFile('sw.js');
  assert.doesNotMatch(swSource, /assets\/ambient\/(purr|fireplace)\.mp3/);
  const betaHtml = readRepoFile('beta/index.html');
  assert.doesNotMatch(betaHtml, /ambient(Purr|Fire)/);
});

test('root router follows saved version and preserves query and hash', () => {
  const html = readRepoFile('index.html');
  const [redirectScript] = extractInlineScripts(html);

  const runRouter = ({ protocol = 'https:', search = '', hash = '', prefs = null } = {}) => {
    let redirectedTo = null;
    const ctx = vm.createContext({
      console: { error: () => {} },
      localStorage: { getItem: () => prefs },
      location: { protocol, search, hash, replace: (url) => { redirectedTo = url; } }
    });
    vm.runInContext(redirectScript, ctx);
    return redirectedTo;
  };
  assert.equal(runRouter({ search: '?x=1', hash: '#s=abc', prefs: '{"beta":true}' }), './beta/?x=1#s=abc');
  assert.equal(runRouter({ protocol: 'file:', hash: '#s=xyz', prefs: '{"beta":true}' }), './beta/index.html#s=xyz');
  assert.equal(runRouter({ prefs: '{"beta":false}' }), './stable/');
  assert.equal(runRouter({ protocol: 'file:' }), './stable/index.html');
  assert.equal(runRouter({ prefs: '{corrupt json' }), './stable/');
});

test('[beta/index.html] Ether library reports empty or incomplete storage and closes the database', async () => {
  const { window } = loadPlayerModule('beta/index.html');
  window.console = { ...console, error() {} };
  window.IDBKeyRange = { bound: (lower, upper) => ({ lower, upper }) };
  let records = [];
  let closeCount = 0;
  window.indexedDB = {
    open() {
      const request = {};
      queueMicrotask(() => {
        request.result = {
          close() { closeCount++; },
          transaction() {
            const tx = {
              abort() { this.aborted = true; queueMicrotask(() => this.onabort()); },
              objectStore(name) {
                return {
                  getAll() {
                    const req = {};
                    queueMicrotask(() => {
                      req.result = name === 'recordings' ? records : [];
                      req.onsuccess();
                      if (name === 'recordings') queueMicrotask(() => { if (!tx.aborted) tx.oncomplete(); });
                    });
                    return req;
                  }
                };
              }
            };
            return tx;
          }
        };
        request.onsuccess();
      });
      return request;
    }
  };
  assert.equal(await window.TapeBeta.openEtherLibrary(), false);
  records = [{ id: 'one', name: 'Incomplete', bytes: 3, chunks: 1 }];
  assert.equal(await window.TapeBeta.openEtherLibrary(), false);
  assert.equal(closeCount, 2);
});

test('[beta/index.html] opening Ether enables Radio before selecting a track without downloading state', async () => {
  for (const previousMode of [0, 1, 2]) {
    const { api, window } = loadPlayerModule('beta/index.html');
    window.File = class extends Blob {
      constructor(parts, name, options) { super(parts, options); this.name = name; }
    };
    window.Audio = class { constructor() { this.src = ''; this.preload = ''; } };
    window.IDBKeyRange = { bound: (lower, upper) => ({ lower, upper }) };
    const record = { id: 'one', name: 'Station', bitrate: 128, started: 1, bytes: 3, chunks: 1 };
    window.indexedDB = {
      open() {
        const request = {};
        queueMicrotask(() => {
          request.result = {
            close() {},
            transaction() {
              const tx = {
                objectStore(name) {
                  return { getAll() {
                    const req = {};
                    queueMicrotask(() => {
                      req.result = name === 'recordings' ? [record] : [{ data: new Blob(['abc']) }];
                      req.onsuccess();
                      if (name === 'chunks') queueMicrotask(() => tx.oncomplete());
                    });
                    return req;
                  } };
                }
              };
              return tx;
            }
          };
          request.onsuccess();
        });
        return request;
      }
    };
    const noop = () => {};
    const state = {
      tracks: [], trackIndexById: {}, curIdx: -1, progressCache: {},
      activeTrackId: null, activeTrackOffset: 0, initSnapshot: null,
      mode: previousMode, radioOn: previousMode === 2, serverClockOffsetMs: 0,
      bgNoiseOn: false, ambient: { purr: { on: false }, fire: { on: false } }
    };
    let modeCalls = 0, selectedInRadio = false;
    const toasts = [];
    const library = window.TapeBeta.library.createLibraryController({
      el: api.el,
      KEYS: { last: 'tape_last', prefs: 'tape_prefs', init: 'tape_init', clockOffset: 'tape_clock_offset' },
      ALLOWED_EXTS: new Set(['mp3']),
      MODES: { MODE_NORMAL: 0, MODE_RANDOM_PLUS: 1, MODE_RADIO: 2 },
      state,
      ui: { setTip: noop, showToast: message => toasts.push(message) },
      modes: { setMode(mode) { modeCalls++; state.mode = mode; state.radioOn = mode === 2; } },
      playlist: { isTrackActive: () => true, renderPlaylist: noop },
      player: {
        setAudioFile: noop, syncLayout: noop, getNextTrackIndex: () => 0,
        selectTrack(index) { state.curIdx = index; selectedInRadio = state.radioOn; }
      },
      setSheets: noop
    });
    assert.equal(await library.openEtherLibrary(), true);
    assert.equal(state.mode, 2);
    assert.equal(modeCalls, previousMode === 2 ? 0 : 1);
    assert.equal(selectedInRadio, true);
    assert.ok(state.initSnapshot);
    assert.equal(toasts.some(message => message.includes('_state.b64')), false);
  }
});

test('[beta/index.html] Ether selection keeps all files but activates only selected recordings', async () => {
  const { api, window } = loadPlayerModule('beta/index.html');
  window.File = class extends Blob {
    constructor(parts, name, options) { super(parts, options); this.name = name; }
  };
  window.Audio = class { constructor() { this.src = ''; this.preload = ''; } };
  const noop = () => {};
  const state = {
    tracks: [], trackIndexById: {}, curIdx: -1, progressCache: {},
    activeTrackId: null, activeTrackOffset: 0, initSnapshot: null,
    mode: 0, radioOn: false, serverClockOffsetMs: 0,
    bgNoiseOn: false, ambient: { purr: { on: false }, fire: { on: false } }
  };
  let selected = -1;
  const library = window.TapeBeta.library.createLibraryController({
    el: api.el,
    KEYS: { last: 'tape_last', prefs: 'tape_prefs', init: 'tape_init', clockOffset: 'tape_clock_offset' },
    ALLOWED_EXTS: new Set(['mp3']),
    MODES: { MODE_NORMAL: 0, MODE_RANDOM_PLUS: 1, MODE_RADIO: 2 },
    state, ui: { setTip: noop, showToast: noop },
    modes: { setMode(mode) { state.mode = mode; state.radioOn = mode === 2; } },
    playlist: { isTrackActive: track => state.progressCache[track.id]?.a !== false, renderPlaylist: noop },
    player: {
      setAudioFile: noop, syncLayout: noop,
      getNextTrackIndex: () => state.tracks.findIndex(track => state.progressCache[track.id]?.a !== false),
      selectTrack(index) { selected = index; state.curIdx = index; }
    },
    setSheets: noop
  });
  const files = [new window.File(['a'], 'A.mp3'), new window.File(['b'], 'B.mp3')];
  const firstId = window.TapeBeta.utils.hashTrackName('A.mp3');
  window.TapeBeta.utils.storage.setJson('tape_last', [firstId, 17]);
  assert.equal(await library.openEtherLibrary(files, [], '', ['B.mp3']), true);
  assert.equal(state.tracks.length, 2);
  assert.equal(state.progressCache[state.tracks[0].id].a, false);
  assert.equal(state.progressCache[firstId].t, 17);
  assert.equal(state.progressCache[state.tracks[1].id].a, true);
  assert.equal(state.tracks[selected].name, 'B.mp3');
  assert.ok(state.initSnapshot.m);
  assert.equal(await library.openEtherLibrary(files, [], '', []), false);

  const token = '01234567-89ab-4cde-8fab-0123456789ab';
  const selections = new Map([[`playerSelection:${token}`, ['two']]]);
  const records = [
    { id: 'one', name: 'Same', started: 1, bytes: 1, chunks: 1 },
    { id: 'two', name: 'Same', started: 2, bytes: 1, chunks: 1 }
  ];
  window.IDBKeyRange = { bound: (lower, upper) => ({ lower, upper }) };
  window.indexedDB = {
    open() {
      const request = {};
      queueMicrotask(() => {
        request.result = {
          close() {},
          transaction(stores) {
            let pending = 0;
            const tx = {
              objectStore(name) {
                if (name === 'history') return {
                  get(key) {
                    const req = {};
                    queueMicrotask(() => { req.result = selections.get(key); req.onsuccess(); queueMicrotask(() => tx.oncomplete()); });
                    return req;
                  },
                  delete(key) { selections.delete(key); }
                };
                return {
                  getAll() {
                    const req = {};
                    pending++;
                    queueMicrotask(() => {
                      req.result = name === 'recordings' ? records : [{ data: new Blob(['a']) }];
                      req.onsuccess();
                      if (--pending === 0) queueMicrotask(() => tx.oncomplete());
                    });
                    return req;
                  }
                };
              }
            };
            return tx;
          }
        };
        request.onsuccess();
      });
      return request;
    }
  };
  assert.equal(await library.openEtherLibrary(undefined, undefined, undefined, undefined, token), true);
  const names = window.TapeBeta.utils.etherFileNames(records);
  assert.equal(state.tracks.length, 2);
  assert.equal(state.tracks[selected].name, names.get('two'));
  assert.equal(state.progressCache[state.tracks.find(track => track.name === names.get('one')).id].a, false);
  assert.equal(selections.size, 0);
  assert.equal(await library.openEtherLibrary(), true);
  assert.equal(state.progressCache[state.tracks.find(track => track.name === names.get('one')).id].a, false);
  assert.equal(state.tracks[selected].name, names.get('two'));
  assert.equal(await library.openEtherLibrary(undefined, undefined, undefined, undefined, token), false);
});

registerCorePlayerTests(test, 'beta/index.html');

test('[beta/index.html] cassette reel winding preserves total tape area and moves playhead', () => {
  const { api } = loadPlayerModule('beta/index.html');
  const { rMin, rMax, span } = api.CASSETTE;

  api.renderCassetteTape(0);
  assert.equal(Number(api.el.reelPackL.getAttribute('r')), rMax);
  assert.equal(Number(api.el.reelPackR.getAttribute('r')), rMin);
  assert.equal(Number(api.el.tapePlayed.getAttribute('width')), 0);

  api.renderCassetteTape(0.5);
  const rL50 = Number(api.el.reelPackL.getAttribute('r'));
  const rR50 = Number(api.el.reelPackR.getAttribute('r'));
  assert.ok(Math.abs(rL50 - rR50) < 0.05, 'Reels should have equal radius at 50%');
  const totalArea = rMax * rMax + rMin * rMin;
  assert.ok(Math.abs((rL50 * rL50 + rR50 * rR50) - totalArea) < 0.5, 'Total wound tape area must stay constant');

  api.renderCassetteTape(1);
  assert.equal(Number(api.el.reelPackL.getAttribute('r')), rMin);
  assert.equal(Number(api.el.reelPackR.getAttribute('r')), rMax);
  assert.equal(Number(api.el.tapePlayed.getAttribute('width')), span);
});

test('[beta/index.html] cassette spool animation handles wrap, forward seek, paused track switch, cancel, and snap stop', () => {
  const { api, window, advanceTime, setNowMs, getNowMs } = loadPlayerModule('beta/index.html');
  const { rMin, rMax, span } = api.CASSETTE;
  const totalArea = rMax * rMax + rMin * rMin;

  let nextRafId = 1;
  const rafQueue = new Map();
  window.requestAnimationFrame = (cb) => {
    const id = nextRafId++;
    rafQueue.set(id, cb);
    return id;
  };
  window.cancelAnimationFrame = (id) => {
    rafQueue.delete(id);
  };
  const stepFrame = (dtMs) => {
    const now = getNowMs() + dtMs;
    setNowMs(now);
    const pending = [...rafQueue.values()];
    rafQueue.clear();
    for (const cb of pending) cb(now);
  };
  const parseAngle = (transform) => Number(/rotate\(([-0-9.]+)\)/.exec(transform || '')?.[1] || 0);

  window.matchMedia = (q) => ({ matches: q === '(prefers-reduced-motion: reduce)' });
  api.el.audio.paused = false;

  // 1) Wraparound works regardless of loop flag
  api.renderCassetteTape(0.98);
  assert.ok(Math.abs(Number(api.el.tapePlayed.getAttribute('width')) - 0.98 * span) < 0.2);

  api.renderCassetteTape(0.01, { animateWrap: true });
  assert.ok(Math.abs(Number(api.el.tapePlayed.getAttribute('width')) - 0.98 * span) < 0.2);
  assert.equal(rafQueue.size, 1);

  stepFrame(0);
  // Distance is 0.97 -> 450 + 0.97 * 4550 = 4863.5ms
  const wrapDur = 450 + 0.97 * 4550;
  stepFrame(wrapDur / 2);
  const midW = Number(api.el.tapePlayed.getAttribute('width'));
  assert.ok(Math.abs(midW - 0.495 * span) < 1.5, `expected midpoint near ${0.495 * span}, got ${midW}`);
  const rLMid = Number(api.el.reelPackL.getAttribute('r'));
  const rRMid = Number(api.el.reelPackR.getAttribute('r'));
  assert.ok(Math.abs((rLMid * rLMid + rRMid * rRMid) - totalArea) < 0.5);
  assert.ok(parseAngle(api.el.reelHubL.getAttribute('transform')) > 0, 'left reel should spin in reverse');
  assert.ok(parseAngle(api.el.reelHubR.getAttribute('transform')) > 0, 'right reel should spin in reverse');
  assert.ok(Number(api.el.tapeMotionLine.style.strokeDashoffset) > 0, 'tape motion line should reverse');

  // Update live target mid-spool and finish
  api.renderCassetteTape(0.04, { animateWrap: true });
  stepFrame(wrapDur / 2);
  const endW = Number(api.el.tapePlayed.getAttribute('width'));
  assert.ok(Math.abs(endW - 0.04 * span) < 0.5, `expected end near ${0.04 * span}, got ${endW}`);

  // 2) Explicit forward seek spools left -> right with forward (negative) hub spin
  api.renderCassetteTape(0.10);
  const angleBeforeFwd = parseAngle(api.el.reelHubL.getAttribute('transform'));
  api.renderCassetteTape(0.80, { animate: true });
  assert.ok(Math.abs(Number(api.el.tapePlayed.getAttribute('width')) - 0.10 * span) < 0.2);
  stepFrame(0);
  const fwdDur = 450 + 0.70 * 4550;
  stepFrame(fwdDur / 2);
  const fwdMidW = Number(api.el.tapePlayed.getAttribute('width'));
  assert.ok(Math.abs(fwdMidW - 0.45 * span) < 1.5, `expected forward midpoint near ${0.45 * span}, got ${fwdMidW}`);
  assert.ok(parseAngle(api.el.reelHubL.getAttribute('transform')) !== angleBeforeFwd);
  stepFrame(fwdDur / 2);
  assert.ok(Math.abs(Number(api.el.tapePlayed.getAttribute('width')) - 0.80 * span) < 0.5);

  // 3) Track switch / seek while paused still spools and stops rAF on completion
  api.el.audio.paused = true;
  api.renderCassetteTape(0.90);
  api.renderCassetteTape(0.05, { animate: true });
  assert.equal(rafQueue.size, 1);
  stepFrame(0);
  const pausedDur = 450 + 0.85 * 4550;
  stepFrame(pausedDur / 2);
  assert.ok(Math.abs(Number(api.el.tapePlayed.getAttribute('width')) - 0.475 * span) < 1.5);
  stepFrame(pausedDur / 2);
  assert.ok(Math.abs(Number(api.el.tapePlayed.getAttribute('width')) - 0.05 * span) < 0.5);
  assert.equal(rafQueue.size, 0, 'rAF loop should stop once paused spool completes');

  // 4) Manual render without opts cancels active spool and snaps immediately
  api.el.audio.paused = false;
  api.renderCassetteTape(0.95);
  api.renderCassetteTape(0.02, { animate: true });
  stepFrame(0);
  stepFrame(100);
  api.renderCassetteTape(0.5);
  assert.ok(Math.abs(Number(api.el.tapePlayed.getAttribute('width')) - 0.5 * span) < 0.2);

  // 5) stopReelLoop(true) snaps to target (minimal/hidden/hidden tab), whereas stopReelLoop() lets spool finish
  api.renderCassetteTape(0.96);
  api.renderCassetteTape(0.03, { animate: true });
  stepFrame(0);
  stepFrame(120);
  api.el.audio.paused = true;
  api.stopReelLoop?.();
  api.stopReelLoop?.(true);
  // Also verify via direct paused step when hidden:
  api.el.audio.paused = false;
  api.renderCassetteTape(0.96);
  api.renderCassetteTape(0.03, { animate: true });
  stepFrame(0);
  stepFrame(120);
  window.document.hidden = true;
  stepFrame(50);
  assert.ok(Math.abs(Number(api.el.tapePlayed.getAttribute('width')) - 0.03 * span) < 0.2);

  // 6) selectTrack skips spool animation on initial load / applyingFolder (including async onloadedmetadata),
  //    but animates subsequent track switches
  window.document.hidden = false;
  const makeNode = () => {
    const attrs = new Map();
    const cls = new Set();
    return {
      style: {},
      value: '0',
      textContent: '',
      classList: { add: (k) => cls.add(k), remove: (k) => cls.delete(k), toggle: (k, f) => (f ? cls.add(k) : cls.delete(k)), contains: (k) => cls.has(k) },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => attrs.get(k) ?? null,
      getBoundingClientRect: () => ({ height: 0 }),
      querySelectorAll: () => []
    };
  };
  const tapePlayed = makeNode();
  const cassetteWindow = makeNode();
  const audioEl = {
    paused: true,
    duration: 100,
    currentTime: 0,
    playbackRate: 1,
    volume: 1,
    src: '',
    removeAttribute() { this.src = ''; },
    play: () => Promise.resolve(),
    pause() { this.paused = true; },
    onloadedmetadata: null
  };
  const st = {
    tracks: [
      { id: 't1', name: 'One.mp3', duration: 100, file: null },
      { id: 't2', name: 'Two.mp3', duration: 100, file: null }
    ],
    curIdx: -1,
    progressCache: { t1: { t: 60 }, t2: { t: 10 } },
    applyingFolder: true,
    radioOn: false,
    shuffleOn: false,
    mode: 0,
    curSpeed: 1,
    curVolume: 1,
    minimalView: false,
    uiHidden: false,
    seeking: false,
    appClean: false,
    minimalPinned: false,
    lastCurLabel: ''
  };
  const noop = () => {};
  const titleNode = makeNode();
  const playerCtrl = window.TapeBeta.player.createPlayerController({
    el: {
      audio: audioEl, seekBar: makeNode(), seekFill: makeNode(), cassetteWindow,
      reelPackL: makeNode(), reelPackR: makeNode(), reelHubL: makeNode(), reelHubR: makeNode(),
      tapeStrandL: makeNode(), tapeStrandR: makeNode(), tapePlayed, tapePlayhead: makeNode(),
      tapeMotionLine: makeNode(), title: titleNode, curTime: makeNode(), durTime: makeNode(),
      playerCard: makeNode(), app: makeNode()
    },
    ICONS: { play: '', pause: '' },
    MODES: { MODE_RANDOM_PLUS: 1 },
    state: st,
    ui: { setTip: noop, showToast: noop, hideTooltip: noop },
    sound: { markLocalMainPause: noop, beginTrackSwitchAmbientFade: noop, endTrackSwitchAmbientFade: noop },
    modes: { syncAudioLoopToRadio: noop },
    playlist: { updateCountUI: noop, updatePlaylistItem: noop, renderTapeArc: noop, isTrackActive: () => true },
    library: {
      getRadioRefTs: () => null, getInitTrackOffset: () => 0,
      resolveEffectivePos: (t) => t, saveLastTrack: noop, savePrefs: noop
    },
    clock: { getState: () => ({}) },
    timers: { isStopwatchRunning: () => false }
  });
  rafQueue.clear();
  // Opening folder: applyingFolder=true, async onloadedmetadata fires AFTER applyingFolder becomes false
  playerCtrl.selectTrack(0, false, false);
  st.applyingFolder = false;
  audioEl.onloadedmetadata();
  assert.equal(rafQueue.size, 0, 'opening folder must not trigger spool animation');
  assert.equal(cassetteWindow.classList.contains('cassette-swapping'), false, 'opening folder must not trigger swap fade');
  assert.equal(titleNode.textContent, 'One');
  assert.ok(Math.abs(Number(tapePlayed.getAttribute('width')) - 0.60 * span) < 0.5);

  // Subsequent track switch (prevIdx >= 0, prevIdx !== index, applyingFolder=false) uses cassette swap fade
  playerCtrl.selectTrack(1, false, false);
  assert.equal(rafQueue.size, 0, 'switching tracks should use swap fade instead of spool');
  assert.equal(cassetteWindow.classList.contains('cassette-swapping'), true);
  assert.equal(titleNode.textContent, 'One', 'old title stays during fade-out');
  assert.ok(Math.abs(Number(tapePlayed.getAttribute('width')) - 0.60 * span) < 0.5, 'old tape geometry stays during fade-out');

  // Async metadata update during fade-out updates target without restarting a second swap
  advanceTime(100);
  audioEl.currentTime = 10;
  audioEl.onloadedmetadata();
  assert.equal(cassetteWindow.classList.contains('cassette-swapping'), true);
  assert.equal(titleNode.textContent, 'One');

  // After remaining 200ms, new cassette geometry + title apply and fade back in
  advanceTime(200);
  assert.equal(cassetteWindow.classList.contains('cassette-swapping'), false);
  assert.equal(titleNode.textContent, 'Two');
  assert.ok(Math.abs(Number(tapePlayed.getAttribute('width')) - 0.10 * span) < 0.5);
});

test('[beta/index.html] minimal view toggles cassette visibility smoothly and persists in tape_prefs', () => {
  const html = readRepoFile('beta/index.html');
  assert.match(html, /<div class="cassette-deck">\s*<div class="cassette-deck-inner">/);
  const playerCss = readRepoFile('beta/css/player.css');
  assert.match(playerCss, /\.cassette-deck\s*\{[^}]*grid-template-rows:\s*1fr;/);
  assert.match(playerCss, /\.cassette-window\.minimal\s+\.cassette-deck\s*\{[^}]*grid-template-rows:\s*0fr;/);
  assert.match(playerCss, /\.player-card\.app-clean\s+\.track-title\s*\{\s*opacity:\s*0;/);
  assert.match(playerCss, /\.cassette-window\.minimal\s+\.track-title\s*\{\s*opacity:\s*0;/);
  assert.doesNotMatch(playerCss, /\.cassette-window\.minimal\s+\.cassette-svg/);
  const baseCss = readRepoFile('beta/css/base.css');
  assert.match(baseCss, /\.app\.ui-hidden\s+\.player-sheet\s*\{[^}]*scale\(0\.985\)/);
  const sheetsCss = readRepoFile('beta/css/sheets.css');
  assert.match(sheetsCss, /\.bottom-pill\.sheet-toggle-bar\s*\{[^}]*transition:\s*opacity 0\.28s ease/);
  assert.match(sheetsCss, /\.app\.ui-hidden \.sheet-toggle-bar:hover\s*\{\s*opacity: 0\.35;\s*\}/);

  const { api, window, advanceTime } = loadPlayerModule('beta/index.html');

  assert.equal(api.getMinimalView(), false);
  assert.equal(api.el.cassetteWindow.classList.contains('minimal'), false);

  api.setMinimalView(true, true);
  assert.equal(api.getMinimalView(), true);
  assert.equal(api.el.cassetteWindow.classList.contains('minimal'), true);
  assert.equal(api.el.playerCard.classList.contains('minimal-morphing'), true);
  assert.equal(JSON.parse(window.localStorage.getItem('tape_prefs')).view.mode, 1);
  advanceTime(440);
  assert.equal(api.el.playerCard.classList.contains('minimal-morphing'), false);

  api.setMinimalView(false, true);
  assert.equal(api.getMinimalView(), false);
  assert.equal(api.el.cassetteWindow.classList.contains('minimal'), false);
  assert.equal(api.el.playerCard.classList.contains('minimal-morphing'), true);
  assert.equal(JSON.parse(window.localStorage.getItem('tape_prefs') || '{}').view?.mode, undefined);
  advanceTime(440);
  assert.equal(api.el.playerCard.classList.contains('minimal-morphing'), false);
});

test('[beta/index.html] track loop toggles audio.loop, shows indicator, persists in tape_prefs, and yields to End-of-track sleep', () => {
  const { api, window } = loadPlayerModule('beta/index.html');

  assert.equal(api.getLoopOn(), false);
  assert.equal(api.el.audio.loop, false);

  api.setLoop(true, true);
  assert.equal(api.getLoopOn(), true);
  assert.equal(api.el.audio.loop, true);
  assert.ok(api.el.durTime.textContent.startsWith('↻ '));
  assert.equal(JSON.parse(window.localStorage.getItem('tape_prefs')).playback.loop, true);

  // End-of-track sleep timer temporarily disables audio.loop so track can finish
  api.setSleepTimer('end');
  assert.equal(api.el.audio.loop, false);
  api.clearSleepTimer();
  assert.equal(api.el.audio.loop, true);

  api.setLoop(false, true);
  assert.equal(api.el.audio.loop, false);
  assert.equal(JSON.parse(window.localStorage.getItem('tape_prefs') || '{}').playback?.loop, undefined);
});

test('[beta/index.html] Radio base offset always uses tape_init (0 if missing) and never double-drifts from live progress', () => {
  const { api } = loadPlayerModule('beta/index.html');

  api.setInitSnapshot({ ts: 1_700_000_000_000, active_track: 't1', tracks: { t1: 42 } });
  // Simulate live playback saving drifted currentTime into progressCache for both known and unknown tracks
  api.saveLastTrack('t1', 120);
  api.saveLastTrack('t2', 95);

  assert.equal(api.getInitTrackOffset({ id: 't1' }), 42);
  assert.equal(api.getInitTrackOffset({ id: 't2' }), 0);
});

test('[beta/index.html] right reel Obsidian note arms on unset first click, opens app on second click, persists config, and builds URI', () => {
  const { api, window } = loadPlayerModule('beta/index.html');

  assert.equal(api.buildObsidianOpenUrl(''), 'obsidian://open');
  assert.equal(api.buildObsidianOpenUrl('Inbox'), 'obsidian://open?file=Inbox');
  assert.equal(api.buildObsidianOpenUrl('Daily/2026', '## Notes'), 'obsidian://open?file=Daily%2F2026%23Notes');

  // Unset: first click arms with toast, second click opens Obsidian directly
  assert.equal(api.openObsidianNote(), '');
  assert.equal(api.el.obsPopup.classList.contains('open'), false);
  assert.equal(api.openObsidianNote(), 'obsidian://open');

  // Hold opens inline config sheet
  api.openObsidianModal();
  assert.equal(api.el.obsPopup.classList.contains('open'), true);

  // Save persists to tape_prefs.obsidian and opens URI on single click
  api.saveObsidianConfig('Podcasts', '# Quotes');
  assert.deepEqual(JSON.parse(window.localStorage.getItem('tape_prefs')).obsidian, { note: 'Podcasts', heading: 'Quotes' });
  assert.equal(window.localStorage.getItem('tape_obsidian'), null);
  assert.equal(api.openObsidianNote(), 'obsidian://open?file=Podcasts%23Quotes');

  // Clearing removes obsidian from tape_prefs
  api.saveObsidianConfig('', '');
  assert.equal(JSON.parse(window.localStorage.getItem('tape_prefs') || '{}').obsidian, undefined);
  assert.equal(window.localStorage.getItem('tape_obsidian'), null);

  // Markdown allows obsidian:// links
  const mdHtml = api.renderMarkdown('[Note](obsidian://open?file=Inbox) and obsidian://open?file=Log');
  assert.ok(mdHtml.includes('href="obsidian://open?file=Inbox"'));
  assert.ok(mdHtml.includes('href="obsidian://open?file=Log"'));

  // Right reel gestures: double-click -> Obsidian settings, single click -> open note, hold (400ms) -> Jam Mode
  const { window: win2, advanceTime } = loadPlayerModule('beta/index.html');
  win2.Element = class Element {};
  const reelListeners = new Map();
  const openedUrls = [];
  let jamOpens = 0;
  const origCreateEl = win2.document.createElement.bind(win2.document);
  win2.document.createElement = (tag) => {
    const node = origCreateEl(tag);
    if (tag === 'a') node.click = () => openedUrls.push(node.href);
    return node;
  };
  const makeCls = () => {
    const set = new Set();
    return {
      add: (...cs) => cs.forEach((c) => set.add(c)),
      remove: (...cs) => cs.forEach((c) => set.delete(c)),
      contains: (c) => set.has(c)
    };
  };
  const obsPopup = { classList: makeCls() };
  const reelR = {
    setAttribute() {},
    addEventListener: (t, fn) => {
      if (!reelListeners.has(t)) reelListeners.set(t, []);
      reelListeners.get(t).push(fn);
    }
  };
  const toasts = [];
  const obsState = { appClean: false };
  const obsCtrl = win2.TapeBeta.obsidian.createObsidianController({
    el: { reelR, obsPopup, plSheet: { classList: makeCls() }, aboutSheet: { classList: makeCls() }, playerSheet: { classList: makeCls() } },
    state: obsState,
    KEYS: { obsidian: 'tape_obsidian' },
    ui: { setTip() {}, showToast: (msg) => toasts.push(msg) },
    setSheets() {},
    jam: { open: () => { jamOpens += 1; } }
  });
  obsCtrl.bindEvents();
  // Unset & not Clean Mode -> arms and shows toast
  assert.equal(obsCtrl.openObsidianNote(), '');
  assert.equal(toasts.length, 1);
  advanceTime(2600);
  // Clean Mode -> opens obsidian:// immediately on first click with no toast
  toasts.length = 0;
  obsState.appClean = true;
  assert.equal(obsCtrl.openObsidianNote(), 'obsidian://open');
  assert.equal(toasts.length, 0);
  // Explicitly saved empty fields -> persists flag and opens immediately even outside Clean Mode
  obsState.appClean = false;
  obsCtrl.saveObsidianConfig('', '', { explicit: true });
  assert.deepEqual(JSON.parse(win2.localStorage.getItem('tape_obsidian')), { empty: true });
  obsCtrl.loadObsidianConfig();
  assert.equal(obsCtrl.openObsidianNote(), 'obsidian://open');
  assert.equal(toasts.length, 0);

  openedUrls.length = 0;
  obsCtrl.saveObsidianConfig('Inbox', '');
  // Double-click (<=300ms) opens settings without opening obsidian://
  reelListeners.get('click')[0]({});
  advanceTime(150);
  reelListeners.get('click')[0]({});
  assert.equal(obsPopup.classList.contains('open'), true);
  assert.equal(openedUrls.length, 0);
  obsCtrl.closeObsidianModal();
  // Single click waits 300ms then opens obsidian://
  reelListeners.get('click')[0]({});
  assert.equal(openedUrls.length, 0);
  advanceTime(320);
  assert.deepEqual(openedUrls, ['obsidian://open?file=Inbox']);
  // Hold (400ms) opens Jam Mode without opening obsidian:// or settings
  reelListeners.get('pointerdown')[0]({ pointerType: 'touch', button: 0 });
  advanceTime(420);
  assert.equal(jamOpens, 1);
  assert.equal(obsPopup.classList.contains('open'), false);
  assert.equal(openedUrls.length, 1);
});

test('[beta/index.html] session QR copy button closes dialog and second Cmd/Ctrl+C copies and closes', async () => {
  const { api, window } = loadPlayerModule('beta/index.html');
  window.Element = class Element {};
  window.HTMLElement = class HTMLElement extends window.Element {};
  const listeners = new Map();
  window.addEventListener = (type, fn) => {
    if (!listeners.has(type)) listeners.set(type, []);
    listeners.get(type).push(fn);
  };
  let copiedText = '';
  window.navigator.clipboard = {
    writeText: async (text) => { copiedText = text; }
  };

  let qrLink = '';
  const qrPopup = api.el.qrPopup;
  const qrCopyListeners = [];
  api.el.qrCopyBtn.addEventListener = (type, fn) => {
    if (type === 'click') qrCopyListeners.push(fn);
  };

  const noop = () => {};
  const ctx = {
    el: api.el,
    ICONS: { prev: '', rew: '', next: '', ffwd: '' },
    MODES: { MODE_NORMAL: 0, MODE_RANDOM_PLUS: 1, MODE_RADIO: 2 },
    state: { curVolume: 1, shuffleOn: false, loopOn: false, bgNoiseOn: false, bgNoiseVol: 0.5, tracks: [], curIdx: -1, mode: 0 },
    ui: {
      showToast: noop,
      setTip: noop,
      bindTooltips: noop,
      renderQrPopup: (link) => { qrLink = link; qrPopup.classList.add('open'); },
      closeQrPopup: () => { qrPopup.classList.remove('open'); },
      getCurrentQrLink: () => qrLink
    },
    gestures: { bindVolumeControl: noop, bindPlaySpeedMenu: noop, bindSheetSleepBar: noop, bindStepSeek: noop },
    library: { buildRawStateBase64: () => 'abc123', getSyncedNowMs: () => 1000, persistCurrentProgress: noop },
    clock: { bindEvents: noop, getState: () => ({ analogClockOn: false, calendarOn: false, breathOn: false }), syncCompactClockSlot: noop },
    obsidian: { bindEvents: noop, closeObsidianModal: noop, openObsidianNote: noop },
    player: { renderCurTime: noop, renderDuration: noop, syncLayout: noop },
    playlist: { updateHideInactiveUI: noop, updatePlaylistItem: noop },
    modes: { setMode: noop, setShuffle: noop, setLoop: noop },
    timers: { updateSleepBarUI: noop },
    sound: { setBgNoise: noop, setBgNoiseVolume: noop },
    setSheets: noop
  };

  window.TapeBeta.events.bindEvents(ctx);
  const dispatchKey = (ev) => {
    for (const fn of listeners.get('keydown') || []) fn({ preventDefault: noop, ...ev });
  };

  // 1st Cmd+C opens QR popup without copying yet
  dispatchKey({ code: 'KeyC', metaKey: true, ctrlKey: false, altKey: false, shiftKey: false, repeat: false });
  assert.equal(qrPopup.classList.contains('open'), true);
  assert.equal(copiedText, '');

  // Key repeat does not accidentally copy & close
  dispatchKey({ code: 'KeyC', metaKey: true, ctrlKey: false, altKey: false, shiftKey: false, repeat: true });
  assert.equal(qrPopup.classList.contains('open'), true);
  assert.equal(copiedText, '');

  // 2nd Cmd+C copies link and closes QR popup
  dispatchKey({ code: 'KeyC', metaKey: true, ctrlKey: false, altKey: false, shiftKey: false, repeat: false });
  await new Promise((r) => setImmediate(r));
  assert.equal(copiedText, 'https://example.com/#s=abc123');
  assert.equal(qrPopup.classList.contains('open'), false);

  // Clicking Copy button copies link and closes QR popup
  copiedText = '';
  dispatchKey({ code: 'KeyC', metaKey: false, ctrlKey: true, altKey: false, shiftKey: false, repeat: false });
  assert.equal(qrPopup.classList.contains('open'), true);
  assert.equal(qrCopyListeners.length, 1);
  await qrCopyListeners[0]();
  assert.equal(copiedText, 'https://example.com/#s=abc123');
  assert.equal(qrPopup.classList.contains('open'), false);
});

test('[beta/index.html] Radio sync preserves ms precision, ignores <2s HTTP Date noise, and reports drift without altering playbackRate', async () => {
  const startMs = 1_700_000_000_000;
  const { api, window, setNowMs, advanceTime } = loadPlayerModule('beta/index.html', { nowMs: startMs });

  // 1. Millisecond precision in snapshot normalization & saveLastTrack
  const norm = api.normalizeSnapshotObj({ ts: startMs, a: 't1', t: { t1: 12.3456 } });
  assert.equal(norm.tracks.t1, 12.346);
  api.saveLastTrack('t1', 7.8914);
  assert.deepEqual(JSON.parse(window.localStorage.getItem('tape_last')), ['t1', 7.891]);

  // 2. Clock offset deadzone: stale noisy offset (< 2s) is discarded, genuine skew (>= 2s) is kept
  const noop = () => {};
  const libState = { serverClockOffsetMs: 0, radioOffsetMs: 0, radioOn: true, initSnapshot: { ts: startMs, active_track: 't1', tracks: { t1: 10 } }, progressCache: {}, tracks: [{ id: 't1', duration: 100 }], curIdx: 0 };
  const lib = window.TapeBeta.library.createLibraryController({
    el: api.el,
    KEYS: { last: 'tape_last', prefs: 'tape_prefs', init: 'tape_init', clockOffset: 'tape_clock_offset' },
    ALLOWED_EXTS: new Set(['mp3']),
    MODES: { MODE_NORMAL: 0, MODE_RANDOM_PLUS: 1, MODE_RADIO: 2 },
    state: libState,
    ui: { setTip: noop, showToast: noop },
    clock: { getState: () => ({ analogClockOn: false, calendarOn: false }) }
  });
  window.localStorage.setItem('tape_clock_offset', '-840');
  lib.loadServerClockOffset();
  assert.equal(libState.serverClockOffsetMs, 0);
  assert.equal(window.localStorage.getItem('tape_clock_offset'), null);

  window.fetch = async () => ({ headers: { get: (k) => (k === 'Date' ? new Date(startMs - 500).toUTCString() : null) } });
  await lib.syncServerClockOffset();
  assert.equal(libState.serverClockOffsetMs, 0);

  window.fetch = async () => ({ headers: { get: (k) => (k === 'Date' ? new Date(startMs + 5000).toUTCString() : null) } });
  await lib.syncServerClockOffset();
  assert.ok(libState.serverClockOffsetMs >= 4500 && libState.serverClockOffsetMs <= 6000);

  // 3. Circular drift math (including loop wrap-around seam)
  const { computeCircularErrorSec, createModesController } = window.TapeBeta.modes;
  assert.ok(Math.abs(computeCircularErrorSec(0.05, 99.95, 100) - 0.1) < 1e-9);
  assert.ok(Math.abs(computeCircularErrorSec(99.95, 0.05, 100) - (-0.1)) < 1e-9);

  // 4. Read-only drift report shows signed ms toast and never mutates playbackRate or currentTime
  libState.serverClockOffsetMs = 0;
  const toasts = [];
  api.el.audio.src = 'blob:fake';
  api.el.audio.paused = false;
  api.el.audio.duration = 100;
  api.el.audio.playbackRate = 1;
  const modes = createModesController({
    el: api.el,
    ICONS: { dice: '', radio: '' },
    state: { ...libState, mode: 2, curSpeed: 1, seeking: false, fadingToPause: false },
    ui: { setTip: noop, showToast: (msg) => toasts.push(msg) },
    library: lib,
    player: {
      getTrackDuration: () => 100,
      applySeekSec: () => { throw new Error('must not auto-seek during drift report'); },
      renderDuration: noop,
      setSpeed: noop
    },
    playlist: { updateHideInactiveUI: noop }
  });

  // 4. Per-device radio offset adjusts, persists, updates #radioOffsetThumb, applies to live sync, and resets to 0ms.
  let lastSeek = null;
  setNowMs(startMs + 10_000); // raw target = 20.000s
  const stepModes = createModesController({
    el: api.el,
    ICONS: { dice: '', radio: '' },
    state: libState,
    ui: { setTip: noop, showToast: (msg) => toasts.push(msg) },
    library: lib,
    player: {
      getTrackDuration: () => 100,
      applySeekSec: (sec) => { lastSeek = sec; api.el.audio.currentTime = sec; },
      renderDuration: noop,
      setSpeed: noop
    },
    playlist: { updateHideInactiveUI: noop }
  });
  stepModes.updateRadioOffsetUI();
  assert.equal(api.el.radioOffsetThumb.style.left, 'calc(50% - 2px)');
  assert.equal(api.el.radioOffsetThumb.style.width, '4px');

  stepModes.nudgeRadioOffset(-50); // 0 -> -50ms
  assert.equal(libState.radioOffsetMs, -50);
  assert.equal(JSON.parse(window.localStorage.getItem('tape_prefs')).playback.radioOffset, -50);
  assert.ok(Math.abs(lastSeek - 19.95) < 0.005);
  assert.equal(stepModes.formatRadioOffsetLabel(), 'Radio · -50ms');
  assert.equal(api.el.radioOffsetThumb.style.left, '48.8%');
  assert.equal(api.el.radioOffsetThumb.style.width, '1.3%');

  stepModes.setRadioOffset(420, false); // snaps to +400ms without persisting
  assert.equal(libState.radioOffsetMs, 400);
  assert.equal(JSON.parse(window.localStorage.getItem('tape_prefs')).playback.radioOffset, -50);
  assert.ok(Math.abs(lastSeek - 20.40) < 0.005);
  assert.equal(stepModes.formatRadioOffsetLabel(), 'Radio · +400ms');
  assert.equal(api.el.radioOffsetThumb.style.left, '50%');
  assert.equal(api.el.radioOffsetThumb.style.width, '10.0%');

  stepModes.setRadioOffset(-50, true);
  stepModes.nudgeRadioOffset(-50); // -50 -> -100ms
  assert.equal(libState.radioOffsetMs, -100);
  assert.ok(Math.abs(lastSeek - 19.90) < 0.005);
  assert.equal(stepModes.formatRadioOffsetLabel(), 'Radio · -100ms');

  stepModes.nudgeRadioOffset(50); // -100 -> -50ms
  assert.equal(libState.radioOffsetMs, -50);
  assert.equal(stepModes.formatRadioOffsetLabel(), 'Radio · -50ms');

  stepModes.resetRadioOffset(); // 0ms
  assert.equal(libState.radioOffsetMs, 0);
  assert.equal(JSON.parse(window.localStorage.getItem('tape_prefs') || '{}').playback?.radioOffset, undefined);
  assert.ok(Math.abs(lastSeek - 20.00) < 0.005);
  assert.equal(stepModes.formatRadioOffsetLabel(), 'Radio · 0ms');
  assert.equal(api.el.radioOffsetThumb.style.left, 'calc(50% - 2px)');
  assert.equal(api.el.radioOffsetThumb.style.width, '4px');

  assert.equal(stepModes.scheduleRadioDriftReport, undefined);
  assert.equal(stepModes.reportRadioDrift, undefined);

  // 6. persistCurrentProgress does not clobber Normal-mode saved position while in Radio mode
  libState.radioOn = false;
  api.el.audio.currentTime = 42.5;
  lib.persistCurrentProgress();
  assert.equal(libState.progressCache.t1.t, 42.5);
  libState.radioOn = true;
  api.el.audio.currentTime = 88.9;
  lib.persistCurrentProgress();
  assert.equal(libState.progressCache.t1.t, 42.5);
});

test('[beta/index.html] registerOfflineServiceWorker detects updates and triggers SKIP_WAITING + reload on user click', async () => {
  const { window } = loadPlayerModule('beta/index.html');
  let reloaded = 0;
  window.location.reload = () => { reloaded++; };

  const swListeners = new Map();
  const regListeners = new Map();
  const posted = [];
  const waitingSw = {
    state: 'installed',
    postMessage: (msg) => posted.push(msg),
    addEventListener: () => {}
  };
  const fakeReg = {
    waiting: null,
    installing: null,
    update: () => Promise.resolve(),
    addEventListener: (type, fn) => {
      if (!regListeners.has(type)) regListeners.set(type, []);
      regListeners.get(type).push(fn);
    }
  };
  window.navigator.serviceWorker = {
    controller: {},
    register: async () => fakeReg,
    addEventListener: (type, fn) => {
      if (!swListeners.has(type)) swListeners.set(type, []);
      swListeners.get(type).push(fn);
    }
  };

  let applyFn = null;
  window.TapeBeta.utils.registerOfflineServiceWorker({
    onUpdateReady: (fn) => { applyFn = fn; }
  });
  await new Promise((r) => setImmediate(r));
  assert.equal(applyFn, null);

  // Simulate new SW installing -> installed
  let stateChangeCb = null;
  fakeReg.installing = {
    state: 'installing',
    postMessage: (msg) => posted.push(msg),
    addEventListener: (type, fn) => { if (type === 'statechange') stateChangeCb = fn; }
  };
  for (const fn of regListeners.get('updatefound') || []) fn();
  fakeReg.installing.state = 'installed';
  fakeReg.waiting = waitingSw;
  stateChangeCb();
  assert.equal(typeof applyFn, 'function');

  // Unprompted controllerchange does not force-reload mid-playback
  for (const fn of swListeners.get('controllerchange') || []) fn();
  assert.equal(reloaded, 0);

  // User clicks Update -> posts SKIP_WAITING, then controllerchange reloads page once
  applyFn();
  assert.equal(posted.length, 1);
  assert.equal(posted[0].type, 'SKIP_WAITING');
  for (const fn of swListeners.get('controllerchange') || []) fn();
  assert.equal(reloaded, 1);
});

test('[beta/index.html] registerOfflineServiceWorker ignores beta-only SW bumps on stable channel', async () => {
  const { window } = loadPlayerModule('beta/index.html');
  window.MessageChannel = globalThis.MessageChannel;
  const makeMockSw = (versions) => ({
    state: 'installed',
    postMessage: (msg, ports) => {
      if (msg?.type === 'GET_VERSIONS' && ports?.[0]) ports[0].postMessage(versions);
    },
    addEventListener: () => {}
  });

  // Case 1: only beta bumped (1/38 -> 1/39), channel='stable' -> no update prompt
  let stableNotified = 0;
  window.navigator.serviceWorker = {
    controller: makeMockSw({ stable: 1, beta: 38 }),
    register: async () => ({
      waiting: makeMockSw({ stable: 1, beta: 39 }),
      installing: null,
      update: () => Promise.resolve(),
      addEventListener: () => {}
    }),
    addEventListener: () => {}
  };
  window.TapeBeta.utils.registerOfflineServiceWorker({
    channel: 'stable',
    onUpdateReady: () => { stableNotified++; }
  });
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(stableNotified, 0);

  // Case 2: stable bumped (1/38 -> 2/39), channel='stable' -> prompts update
  window.navigator.serviceWorker = {
    controller: makeMockSw({ stable: 1, beta: 38 }),
    register: async () => ({
      waiting: makeMockSw({ stable: 2, beta: 39 }),
      installing: null,
      update: () => Promise.resolve(),
      addEventListener: () => {}
    }),
    addEventListener: () => {}
  };
  window.TapeBeta.utils.registerOfflineServiceWorker({
    channel: 'stable',
    onUpdateReady: () => { stableNotified++; }
  });
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(stableNotified, 1);
});

test('[beta/index.html] buildStoreZip builds a valid PKZIP STORE archive with UTF-8 names and CRC32', async () => {
  const { window } = loadPlayerModule('beta/index.html');
  const enc = new TextEncoder();
  const payload = enc.encode('hello tape state');
  const blob = window.TapeBeta.utils.buildStoreZip([
    { name: 'mix/_state.b64', data: payload }
  ]);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const dv = new DataView(bytes.buffer);
  // Local file header signature PK\x03\x04
  assert.equal(dv.getUint32(0, true), 0x04034b50);
  // UTF-8 flag + STORE method (0)
  assert.equal(dv.getUint16(6, true), 0x0800);
  assert.equal(dv.getUint16(8, true), 0);
  assert.equal(dv.getUint32(18, true), payload.length);
  // End of Central Directory signature PK\x05\x06 at tail - 22
  assert.equal(dv.getUint32(bytes.length - 22, true), 0x06054b50);
  assert.equal(dv.getUint16(bytes.length - 12, true), 1);
});

test('[beta/index.html] active-only ZIP rebuilds state for included tracks and clears the inactive mask', async () => {
  const { window } = loadPlayerModule('beta/index.html');
  const activeTrack = { id: 'active', name: '01.opus', file: new Blob(['active audio']), duration: 0 };
  const inactiveTrack = { id: 'inactive', name: '02.opus', file: new Blob(['inactive audio']), duration: 0 };
  const state = {
    tracks: [activeTrack, inactiveTrack],
    progressCache: { active: { t: 12, a: true }, inactive: { t: 34, a: false } },
    activeTrackId: 'active',
    activeTrackOffset: 12,
    curIdx: 0,
    radioOn: false,
    serverClockOffsetMs: 0,
    initSnapshot: null
  };
  const library = window.TapeBeta.library.createLibraryController({
    el: {
      folderLbl: { textContent: 'mix' },
      audio: { src: 'blob:active', currentTime: 14.5 }
    },
    KEYS: { last: 'tape_last', prefs: 'tape_prefs', init: 'tape_init', clockOffset: 'tape_clock_offset' },
    ALLOWED_EXTS: new Set(),
    MODES: {},
    state,
    playlist: { isTrackActive: (track) => state.progressCache[track.id]?.a !== false },
    ui: { setTip: () => {}, showToast: () => {} }
  });
  const prepared = await library.prepareFolderZip({ activeOnly: true });
  assert.ok(prepared);

  const bytes = new Uint8Array(await prepared.blob.arrayBuffer());
  const view = new DataView(bytes.buffer);
  const entries = new Map();
  const decoder = new TextDecoder();
  for (let offset = 0; view.getUint32(offset, true) === 0x04034b50;) {
    const size = view.getUint32(offset + 18, true);
    const nameLength = view.getUint16(offset + 26, true);
    const extraLength = view.getUint16(offset + 28, true);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLength + extraLength;
    const name = decoder.decode(bytes.subarray(nameStart, nameStart + nameLength));
    entries.set(name, decoder.decode(bytes.subarray(dataStart, dataStart + size)));
    offset = dataStart + size;
  }

  assert.ok(entries.has('mix/01.opus'));
  assert.ok(!entries.has('mix/02.opus'));
  const snapshot = window.TapeBeta.session.parseRawStateBase64(entries.get('mix/_state.b64'));
  assert.deepEqual({ ...snapshot.tracks }, { active: 14.5 });
  assert.equal(snapshot.active_track, 'active');
  assert.equal(snapshot.m, undefined);
  assert.ok(snapshot.ts > 0);
});

test('[beta/index.html] Ether archive state uses live progress only for selected names', () => {
  const { window } = loadPlayerModule('beta/index.html');
  const { hashTrackName } = window.TapeBeta.utils;
  const alpha = hashTrackName('Alpha - h.mp3');
  const beta = hashTrackName('Beta - h.mp3');
  const state = {
    tracks: [{ id: alpha, name: 'Alpha - h.mp3' }, { id: beta, name: 'Beta - h.mp3' }],
    progressCache: { [alpha]: { t: 12, a: true }, [beta]: { t: 34, a: true } },
    activeTrackId: alpha,
    activeTrackOffset: 12,
    curIdx: 0,
    radioOn: false,
    serverClockOffsetMs: 0,
    initSnapshot: null
  };
  const library = window.TapeBeta.library.createLibraryController({
    el: { audio: { src: 'blob:alpha', currentTime: 14.5 } },
    KEYS: { last: 'tape_last', prefs: 'tape_prefs', init: 'tape_init', clockOffset: 'tape_clock_offset' },
    ALLOWED_EXTS: new Set(),
    MODES: {},
    state,
    playlist: { isTrackActive: () => true },
    ui: { setTip: () => {}, showToast: () => {} }
  });
  const snapshot = window.TapeBeta.session.parseRawStateBase64(library.buildEtherArchiveState(['Alpha - h.mp3']));
  assert.deepEqual({ ...snapshot.tracks }, { [alpha]: 14.5 });
  assert.equal(snapshot.active_track, alpha);
  assert.equal(snapshot.f, hashTrackName('Alpha - h.mp3'));
  assert.equal(snapshot.m, undefined);
});

test('[beta/index.html] opening a folder with _state.b64 replaces stale local state and mask', async () => {
  const { api, window } = loadPlayerModule('beta/index.html');
  window.Audio = class {
    constructor() { this.src = ''; this.preload = ''; }
  };
  const trackId = window.TapeBeta.utils.hashTrackName('01.opus');
  const archiveTs = 1_800_000_000_000;
  const archiveState = window.TapeBeta.utils.encodeBase64Url(JSON.stringify({
    t: { [trackId]: 55 },
    ts: archiveTs,
    a: trackId
  }));
  const oldInit = {
    t: { [trackId]: 3, previousTrack: 90 },
    ts: 1_700_000_000_000,
    a: 'previousTrack',
    m: '1'
  };
  window.localStorage.setItem('tape_init', JSON.stringify(oldInit));

  const audioFile = new Blob(['audio']);
  Object.defineProperties(audioFile, {
    name: { value: '01.opus' },
    webkitRelativePath: { value: 'mix/01.opus' }
  });
  const stateFile = new Blob([archiveState]);
  Object.defineProperties(stateFile, {
    name: { value: '_state.b64' },
    webkitRelativePath: { value: 'mix/_state.b64' }
  });
  const state = {
    tracks: [],
    trackIndexById: {},
    curIdx: -1,
    progressCache: { [trackId]: { t: 3, a: false } },
    activeTrackId: null,
    activeTrackOffset: 0,
    initSnapshot: { ...window.TapeBeta.session.normalizeSnapshotObj(oldInit) },
    mode: 0,
    radioOn: false,
    bgNoiseOn: false,
    ambient: { purr: { on: false, vol: 0.35 }, fire: { on: false, vol: 0.35 } },
    applyingFolder: false
  };
  const noop = () => {};
  const library = window.TapeBeta.library.createLibraryController({
    el: api.el,
    KEYS: { last: 'tape_last', prefs: 'tape_prefs', init: 'tape_init', clockOffset: 'tape_clock_offset' },
    ALLOWED_EXTS: new Set(['opus']),
    MODES: { MODE_NORMAL: 0, MODE_RANDOM_PLUS: 1, MODE_RADIO: 2 },
    state,
    ui: { setTip: noop, showToast: noop },
    playlist: {
      isTrackActive: (track) => state.progressCache[track.id]?.a !== false,
      renderPlaylist: noop
    },
    player: {
      setAudioFile: noop,
      syncLayout: noop,
      getNextTrackIndex: () => 0,
      selectTrack: (index) => { state.curIdx = index; }
    },
    setSheets: noop
  });

  await library.applyFiles([audioFile, stateFile]);

  const stored = JSON.parse(window.localStorage.getItem('tape_init'));
  assert.deepEqual({ ...stored.t }, { [trackId]: 55 });
  assert.equal(stored.ts, archiveTs);
  assert.equal(stored.a, trackId);
  assert.equal(stored.m, undefined);
  assert.equal(state.progressCache[trackId].a, true);
});

test('[beta/index.html] background horizontal swipe changes session color, left edge resets, and meditation reverts to black', () => {
  const { api, window } = loadPlayerModule('beta/index.html');
  window.Element = class {};
  window.document.body.hasPointerCapture = () => false;
  window.document.body.releasePointerCapture = () => {};
  window.document.body.setPointerCapture = () => {};
  window.document.querySelector = () => null;
  window.document.querySelectorAll = () => [];
  window.matchMedia = () => ({ matches: false, addEventListener() {} });

  const makeEmitter = (target) => {
    const map = new Map();
    target.addEventListener = (type, fn) => {
      if (!map.has(type)) map.set(type, []);
      map.get(type).push(fn);
    };
    return (type, event = {}) => {
      for (const fn of map.get(type) || []) fn({ target, preventDefault() {}, stopPropagation() {}, ...event });
    };
  };
  const emitDoc = makeEmitter(window.document);
  const emitWin = makeEmitter(window);

  const toasts = [];
  const ambientCalls = [];
  const noop = () => {};
  const state = {
    tracks: [],
    curIdx: -1,
    curVolume: 0.5,
    mode: 0,
    shuffleOn: false,
    loopOn: false,
    radioOn: false,
    bgNoiseOn: false,
    bgNoiseVol: 0.35,
    ambient: { purr: { on: false, vol: 0.35 }, fire: { on: false, vol: 0.35 } },
    fadingToPause: false,
    minimalView: false,
    sleepPreset: '0',
    pickingFolder: false,
    bgColorHue: null,
    bgLastColorHue: null,
    bgMode: 'color',
    bgCustomImageUrl: null,
    bgFolderImageUrl: null
  };

  api.el.launcher.classList.add('hidden');
  api.el.bgColorPop.offsetWidth = 204;

  const ctx = {
    el: api.el,
    ICONS: {},
    KEYS: { prefs: 'tape_prefs', bgColor: 'tape_bg_color' },
    ALLOWED_EXTS: new Set(),
    MODES: { MODE_NORMAL: 0, MODE_RANDOM_PLUS: 1, MODE_RADIO: 2 },
    state,
    ui: {
      showToast: (msg) => toasts.push(msg),
      setTip: noop,
      hideTooltip: noop,
      bindTooltips: noop,
      renderQrPopup: noop,
      closeQrPopup: noop,
      getCurrentQrLink: () => '',
      syncBgColor() {
        const hasCustom = window.TapeBeta.utils.parseGrayLevel(state.bgColorHue) !== null || (typeof state.bgColorHue === 'number' && Number.isFinite(state.bgColorHue));
        const isBlack = state.bgMode === 'black';
        const isLamp = state.bgMode === 'lamp';
        const activeImgUrl = state.bgMode === 'custom' ? state.bgCustomImageUrl : (state.bgMode === 'folder' ? state.bgFolderImageUrl : null);
        const meditating = Boolean(ctx.clock.getState().breathOn);
        const showImg = Boolean(activeImgUrl && !meditating);
        const showLamp = Boolean(isLamp && !meditating);
        const hasActiveBg = hasCustom || isBlack || isLamp || Boolean(activeImgUrl);
        window.document.body.classList.toggle('has-custom-bg', hasCustom || isBlack);
        window.document.body.classList.toggle('has-folder-bg', showImg);
        window.document.body.classList.toggle('has-lamp-bg', showLamp);
        window.document.body.classList.toggle('meditation-bg', hasActiveBg && meditating);
        const rootStyle = window.document.documentElement.style;
        const themeVars = [
          '--bg', '--bg-rgb', '--bg-deep', '--surface', '--surface-rgb', '--surface-2',
          '--surface-2-hover', '--surface-3', '--border-sub', '--border', '--border-hi',
          '--text-hi', '--text', '--text-rgb', '--text-2', '--text-dim', '--muted-hi',
          '--muted', '--muted-dim', '--accent', '--accent-rgb', '--accent-hi',
          '--accent-hi-rgb', '--accent-mid', '--accent-soft', '--accent-hover'
        ];
        const palette = window.TapeBeta.utils.buildThemePalette(state.bgColorHue);
        if (palette) {
          for (const prop of themeVars) rootStyle.setProperty(prop, palette[prop]);
        } else {
          for (const prop of themeVars) rootStyle.removeProperty(prop);
        }
        if (isBlack) {
          rootStyle.setProperty('--bg', '#000000');
          rootStyle.setProperty('--bg-rgb', '0, 0, 0');
        }
        window.document.body.style.backgroundColor = isBlack
          ? '#000000'
          : (hasActiveBg && meditating ? '#000000' : (showLamp ? '#140803' : (hasCustom && palette ? palette['--bg'] : '')));
      },
      syncBgImageUI() {
        const hasCustomImg = Boolean(state.bgCustomImageUrl);
        api.el.bgColorPop.classList.toggle('has-custom-bg-image', hasCustomImg);
        if (api.el.bgColorCustomImg) {
          api.el.bgColorCustomImg.style.backgroundImage = hasCustomImg ? `url("${state.bgCustomImageUrl}")` : '';
        }
        const hasFolderImg = Boolean(state.bgFolderImageUrl);
        api.el.bgColorPop.classList.toggle('has-bg-image', hasFolderImg);
        if (api.el.bgColorImg) {
          api.el.bgColorImg.style.backgroundImage = hasFolderImg ? `url("${state.bgFolderImageUrl}")` : '';
        }
      },
      syncBgLastColorUI() {
        const hasLast = typeof state.bgLastColorHue === 'number' && Number.isFinite(state.bgLastColorHue);
        api.el.bgColorPop.classList.toggle('has-last-color', hasLast);
        if (api.el.bgColorLast) {
          api.el.bgColorLast.style.backgroundColor = hasLast ? `hsl(${state.bgLastColorHue}, 43%, 16%)` : '';
        }
      },
      setBgColor(hue, persist = true) {
        const grayLevel = window.TapeBeta.utils.parseGrayLevel(hue);
        if (grayLevel !== null) {
          state.bgColorHue = grayLevel === 0 ? 'gray' : `gray:${grayLevel}`;
        } else if (hue === null || hue === undefined || hue === '' || !Number.isFinite(Number(hue))) {
          state.bgColorHue = null;
        } else {
          state.bgColorHue = ((Math.round(Number(hue)) % 360) + 360) % 360;
        }
        ctx.ui.syncBgColor();
        if (persist) {
          if (state.bgColorHue === null) window.sessionStorage.removeItem('tape_bg_color');
          else window.sessionStorage.setItem('tape_bg_color', String(state.bgColorHue));
          if (typeof state.bgColorHue === 'number' && Number.isFinite(state.bgColorHue)) {
            state.bgLastColorHue = state.bgColorHue;
            ctx.library.savePrefs();
            ctx.ui.syncBgLastColorUI();
          }
        }
      },
      setBgMode(mode, persist = true) {
        state.bgMode = (mode === 'black' || mode === 'custom' || mode === 'folder' || mode === 'lamp') ? mode : 'color';
        ctx.ui.syncBgColor();
        if (persist) ctx.library.savePrefs();
      },
      loadBgColor() {
        ctx.ui.syncBgLastColorUI();
        const raw = window.sessionStorage.getItem('tape_bg_color');
        if (window.TapeBeta.utils.parseGrayLevel(raw) !== null) {
          ctx.ui.setBgColor(raw, false);
          return;
        }
        if (raw !== null && raw !== '' && Number.isFinite(Number(raw))) {
          ctx.ui.setBgColor(Number(raw), false);
          return;
        }
        ctx.ui.syncBgColor();
      }
    },
    setSheets: noop,
    toggleAboutHeading: noop,
    sound: {
      setBgNoise: (v) => ambientCalls.push(['noise', v]),
      setBgNoiseVolume: noop,
      syncBgNoiseVolume: noop,
      setAmbient: (k, v) => ambientCalls.push([k, v]),
      setAmbientVolume: noop,
      rampAudioVolume: noop,
      getSharedAudioCtx: () => null,
      resetPulseTaps: noop,
      handleBgTap: noop,
      scheduleHalfHourChime: noop,
      clearSheetChime: noop,
      showSheetPulse: noop
    },
    timers: { bindEvents: noop, updateSleepBarUI: noop, formatStopwatch: (sec) => `${sec}s` },
    playlist: { bindEvents: noop, updatePlaylistExpandUI: noop },
    modes: { bindEvents: noop, setShuffle: noop, setLoop: noop },
    player: {
      bindEvents: noop,
      getTargetAudioVolume: () => state.curVolume,
      setMinimalView: (v) => { state.minimalView = v; },
      syncLayout: noop,
      stopReelLoop: noop,
      startReelLoop: noop
    },
    gestures: {
      bindVolumeControl: noop,
      bindPlaySpeedMenu: noop,
      bindStepSeek: noop,
      bindSheetSleepBar: noop
    },
    library: { savePrefs: noop, persistCurrentProgress: noop, handleFileDrop: noop },
    obsidian: { bindEvents: noop, openObsidianNote: noop }
  };
  ctx.clock = window.TapeBeta.clock.createClockController(ctx);
  ctx.library = window.TapeBeta.library.createLibraryController(ctx);
  window.TapeBeta.events.bindEvents(ctx);

  // Horizontal swipe sets session background color without toggling ambient audio
  emitDoc('pointerdown', { pointerId: 1, pointerType: 'touch', button: 0, clientX: 400, clientY: 300, target: window.document.body });
  emitWin('pointermove', { pointerId: 1, clientX: 500, clientY: 302 });
  assert.equal(api.el.bgColorPop.classList.contains('open'), true);
  assert.equal(window.document.body.classList.contains('color-dragging'), true);
  emitWin('pointerup', { pointerId: 1, clientX: 500, clientY: 302 });
  assert.equal(api.el.bgColorPop.classList.contains('open'), false);
  assert.equal(window.document.body.classList.contains('color-dragging'), false);
  assert.match(window.document.body.style.backgroundColor, /^rgb\(\d+, \d+, \d+\)$/);
  const savedColor = window.document.body.style.backgroundColor;
  const savedHue = window.sessionStorage.getItem('tape_bg_color');
  assert.ok(savedHue !== null && Number.isFinite(Number(savedHue)));
  assert.equal(JSON.parse(window.localStorage.getItem('tape_prefs')).view.bgHue, Number(savedHue));
  assert.equal(window.localStorage.getItem('tape_bg_last_color'), null);
  assert.equal(state.bgLastColorHue, Number(savedHue));
  assert.equal(api.el.bgColorPop.classList.contains('has-last-color'), true);
  assert.equal(api.el.bgColorLast.style.backgroundColor, `hsl(${savedHue}, 43%, 16%)`);
  const rootStyle = window.document.documentElement.style;
  for (const prop of ['--bg', '--surface', '--surface-2', '--text', '--muted', '--accent', '--accent-hi']) {
    assert.ok(rootStyle.getPropertyValue(prop), `Expected ${prop} to be set`);
  }
  const savedAccent = rootStyle.getPropertyValue('--accent');
  assert.deepEqual(ambientCalls, []);

  // Reloading from sessionStorage restores custom background color
  ctx.ui.setBgColor(null, false);
  assert.equal(window.document.body.style.backgroundColor, '');
  ctx.ui.loadBgColor();
  assert.equal(window.document.body.style.backgroundColor, savedColor);

  // Meditation reverts custom color to black while preserving sessionStorage
  ctx.clock.setAnalogClock(true, false);
  ctx.clock.setClockBreath(true);
  assert.equal(window.document.body.style.backgroundColor, '#000000');
  assert.equal(window.document.body.classList.contains('meditation-bg'), true);
  assert.equal(window.sessionStorage.getItem('tape_bg_color'), savedHue);
  assert.equal(rootStyle.getPropertyValue('--accent'), savedAccent);

  // Ending meditation restores custom session color
  ctx.clock.setClockBreath(false);
  assert.equal(window.document.body.style.backgroundColor, savedColor);
  assert.equal(window.document.body.classList.contains('meditation-bg'), false);

  // Switching to Black while a colored theme is active turns off only the background color
  emitDoc('pointerdown', { pointerId: 30, pointerType: 'touch', button: 0, clientX: 400, clientY: 300, target: window.document.body });
  emitWin('pointermove', { pointerId: 30, clientX: 420, clientY: 300 });
  const blackStripLeft = parseFloat(api.el.bgColorPop.style.left);
  emitWin('pointermove', { pointerId: 30, clientX: blackStripLeft + 204 * 0.965, clientY: 300 });
  assert.equal(api.el.bgColorPop.classList.contains('blacking'), true);
  emitWin('pointerup', { pointerId: 30, clientX: blackStripLeft + 204 * 0.965, clientY: 300 });
  assert.equal(api.el.bgColorPop.classList.contains('blacking'), false);
  assert.equal(state.bgMode, 'black');
  assert.equal(JSON.parse(window.localStorage.getItem('tape_prefs')).view.bg, 'black');
  assert.equal(window.document.body.style.backgroundColor, '#000000');
  assert.equal(rootStyle.getPropertyValue('--bg'), '#000000');
  assert.equal(state.bgColorHue, Number(savedHue));
  assert.equal(rootStyle.getPropertyValue('--accent'), savedAccent);

  // Dragging to the left edge resets both theme color and bgMode
  emitDoc('pointerdown', { pointerId: 2, pointerType: 'touch', button: 0, clientX: 500, clientY: 300, target: window.document.body });
  emitWin('pointermove', { pointerId: 2, clientX: 200, clientY: 300 });
  assert.equal(api.el.bgColorPop.classList.contains('resetting'), true);
  emitWin('pointerup', { pointerId: 2, clientX: 200, clientY: 300 });
  assert.equal(window.document.body.style.backgroundColor, '');
  assert.equal(state.bgColorHue, null);
  assert.equal(state.bgMode, 'color');
  assert.equal(JSON.parse(window.localStorage.getItem('tape_prefs') || '{}').view?.bg, undefined);
  for (const prop of ['--bg', '--surface', '--surface-2', '--text', '--muted', '--accent', '--accent-hi']) {
    assert.equal(rootStyle.getPropertyValue(prop), '', `Expected ${prop} to be cleared on reset`);
  }
  assert.equal(window.sessionStorage.getItem('tape_bg_color'), null);
  assert.equal(JSON.parse(window.localStorage.getItem('tape_prefs')).view.bgHue, Number(savedHue));
  assert.equal(window.localStorage.getItem('tape_bg_last_color'), null);
  assert.ok(toasts.includes('Background: Default'));

  // Legacy bgBlack: true migrates to bgMode: 'black' on loadPrefs
  const legacyPrefs = JSON.parse(window.localStorage.getItem('tape_prefs') || '{}');
  if (legacyPrefs.view) delete legacyPrefs.view.bg;
  legacyPrefs.bgBlack = true;
  window.localStorage.setItem('tape_prefs', JSON.stringify(legacyPrefs));
  state.bgMode = 'color';
  ctx.library.loadPrefs();
  assert.equal(state.bgMode, 'black');
  ctx.ui.setBgMode('color', true);

  // Switching to Black on default theme keeps :root accent untouched and persists across sessions
  emitDoc('pointerdown', { pointerId: 31, pointerType: 'touch', button: 0, clientX: 400, clientY: 300, target: window.document.body });
  emitWin('pointermove', { pointerId: 31, clientX: 420, clientY: 300 });
  const defaultBlackLeft = parseFloat(api.el.bgColorPop.style.left);
  emitWin('pointermove', { pointerId: 31, clientX: defaultBlackLeft + 204 * 0.965, clientY: 300 });
  assert.equal(api.el.bgColorPop.classList.contains('blacking'), true);
  emitWin('pointerup', { pointerId: 31, clientX: defaultBlackLeft + 204 * 0.965, clientY: 300 });
  assert.equal(state.bgMode, 'black');
  assert.equal(state.bgColorHue, null);
  assert.equal(window.document.body.style.backgroundColor, '#000000');
  assert.equal(rootStyle.getPropertyValue('--bg'), '#000000');
  assert.equal(rootStyle.getPropertyValue('--accent'), '');
  state.bgMode = 'color';
  ctx.library.loadPrefs();
  ctx.ui.loadBgColor();
  assert.equal(state.bgMode, 'black');
  assert.equal(window.document.body.style.backgroundColor, '#000000');

  // Dragging from Black into left edge of gray scale keeps bgMode 'black' and picks bright neutral gray
  emitDoc('pointerdown', { pointerId: 3, pointerType: 'touch', button: 0, clientX: 400, clientY: 300, target: window.document.body });
  emitWin('pointermove', { pointerId: 3, clientX: 420, clientY: 300 });
  const stripLeft = parseFloat(api.el.bgColorPop.style.left);
  emitWin('pointermove', { pointerId: 3, clientX: stripLeft + 204 * 0.794, clientY: 300 });
  assert.equal(api.el.bgColorPop.classList.contains('graying'), true);
  emitWin('pointerup', { pointerId: 3, clientX: stripLeft + 204 * 0.794, clientY: 300 });
  assert.equal(state.bgMode, 'black');
  assert.equal(JSON.parse(window.localStorage.getItem('tape_prefs')).view.bg, 'black');
  const brightGrayLevel = window.TapeBeta.utils.parseGrayLevel(state.bgColorHue);
  assert.ok(brightGrayLevel !== null && brightGrayLevel <= 5, `Expected bright gray level, got ${state.bgColorHue}`);
  assert.equal(window.document.body.style.backgroundColor, '#000000');
  for (const prop of ['--surface', '--text', '--muted', '--accent', '--accent-hi']) {
    const gm = rootStyle.getPropertyValue(prop).match(/^rgba?\((\d+), (\d+), (\d+)(?:, [\d.]+)?\)$/);
    assert.ok(gm && gm[1] === gm[2] && gm[2] === gm[3], `Expected neutral gray for ${prop}`);
  }
  // Reset turns bgMode back to 'color' so gray background renders normally
  ctx.ui.setBgMode('color', true);
  assert.equal(JSON.parse(window.localStorage.getItem('tape_prefs') || '{}').view?.bg, undefined);
  assert.equal(window.document.body.style.backgroundColor, 'rgb(8, 8, 8)');
  assert.equal(window.sessionStorage.getItem('tape_bg_color'), state.bgColorHue);
  assert.equal(JSON.parse(window.localStorage.getItem('tape_prefs')).view.bgHue, Number(savedHue));
  assert.equal(window.localStorage.getItem('tape_bg_last_color'), null);
  ctx.ui.setBgColor(null, false);
  ctx.ui.loadBgColor();
  assert.equal(window.document.body.style.backgroundColor, 'rgb(8, 8, 8)');

  // Dragging to right end of gray scale selects a dimmed monochrome level and persists in sessionStorage
  emitDoc('pointerdown', { pointerId: 32, pointerType: 'touch', button: 0, clientX: 400, clientY: 300, target: window.document.body });
  emitWin('pointermove', { pointerId: 32, clientX: 420, clientY: 300 });
  const dimGrayLeft = parseFloat(api.el.bgColorPop.style.left);
  emitWin('pointermove', { pointerId: 32, clientX: dimGrayLeft + 204 * 0.92, clientY: 300 });
  assert.equal(api.el.bgColorPop.classList.contains('graying'), true);
  emitWin('pointerup', { pointerId: 32, clientX: dimGrayLeft + 204 * 0.92, clientY: 300 });
  assert.match(String(state.bgColorHue), /^gray:\d+$/);
  assert.equal(window.sessionStorage.getItem('tape_bg_color'), state.bgColorHue);
  const dimBgMatch = window.document.body.style.backgroundColor.match(/^rgb\((\d+), \1, \1\)$/);
  assert.ok(dimBgMatch && Number(dimBgMatch[1]) < 8, `Expected dimmed gray bg, got ${window.document.body.style.backgroundColor}`);
  const dimTextMatch = rootStyle.getPropertyValue('--text').match(/^rgb\((\d+), \1, \1\)$/);
  assert.ok(dimTextMatch && Number(dimTextMatch[1]) < 229, `Expected dimmed gray text, got ${rootStyle.getPropertyValue('--text')}`);
  const savedDimGray = state.bgColorHue;
  ctx.ui.setBgColor(null, false);
  ctx.ui.loadBgColor();
  assert.equal(state.bgColorHue, savedDimGray);

  // New session starts dark while keeping the persisted last color swatch available
  window.sessionStorage.removeItem('tape_bg_color');
  state.bgLastColorHue = null;
  ctx.library.loadPrefs();
  ctx.ui.setBgColor(null, false);
  ctx.ui.loadBgColor();
  assert.equal(window.document.body.style.backgroundColor, '');
  assert.equal(api.el.bgColorPop.classList.contains('has-last-color'), true);
  assert.equal(state.bgLastColorHue, Number(savedHue));

  // Dragging onto last color swatch restores the remembered hue
  emitDoc('pointerdown', { pointerId: 4, pointerType: 'touch', button: 0, clientX: 400, clientY: 300, target: window.document.body });
  emitWin('pointermove', { pointerId: 4, clientX: 420, clientY: 300 });
  const newStripLeft = parseFloat(api.el.bgColorPop.style.left);
  emitWin('pointermove', { pointerId: 4, clientX: newStripLeft + 204 * 0.0875, clientY: 300 });
  assert.equal(api.el.bgColorPop.classList.contains('lasting'), true);
  emitWin('pointerup', { pointerId: 4, clientX: newStripLeft + 204 * 0.0875, clientY: 300 });
  assert.equal(api.el.bgColorPop.classList.contains('lasting'), false);
  assert.equal(state.bgColorHue, Number(savedHue));
  assert.equal(window.document.body.style.backgroundColor, savedColor);
  assert.equal(window.sessionStorage.getItem('tape_bg_color'), savedHue);

  // Folder background image populates the far-right swatch without auto-enabling, and keeps accents independent
  state.bgFolderImageUrl = 'blob:folder-bg';
  state.bgMode = 'color';
  ctx.ui.syncBgImageUI();
  ctx.ui.syncBgColor();
  assert.equal(api.el.bgColorPop.classList.contains('has-bg-image'), true);
  assert.equal(window.document.body.classList.contains('has-folder-bg'), false);

  // Swiping to far-right image swatch enables bgMode 'folder' and preserves the active accent
  emitDoc('pointerdown', { pointerId: 40, pointerType: 'touch', button: 0, clientX: 400, clientY: 300, target: window.document.body });
  emitWin('pointermove', { pointerId: 40, clientX: 420, clientY: 300 });
  const imgStripLeft = parseFloat(api.el.bgColorPop.style.left);
  emitWin('pointermove', { pointerId: 40, clientX: imgStripLeft + 204 * 0.965, clientY: 300 });
  assert.equal(api.el.bgColorPop.classList.contains('imaging'), true);
  emitWin('pointerup', { pointerId: 40, clientX: imgStripLeft + 204 * 0.965, clientY: 300 });
  assert.equal(api.el.bgColorPop.classList.contains('imaging'), false);
  assert.equal(state.bgMode, 'folder');
  assert.equal(JSON.parse(window.localStorage.getItem('tape_prefs')).view.bg, 'folder');
  assert.equal(window.document.body.classList.contains('has-folder-bg'), true);
  assert.equal(rootStyle.getPropertyValue('--accent'), savedAccent);

  // While folder image is active, swiping on spectrum changes only accent and keeps folder image on
  emitDoc('pointerdown', { pointerId: 41, pointerType: 'touch', button: 0, clientX: 400, clientY: 300, target: window.document.body });
  emitWin('pointermove', { pointerId: 41, clientX: 420, clientY: 300 });
  const imgSpecLeft = parseFloat(api.el.bgColorPop.style.left);
  emitWin('pointermove', { pointerId: 41, clientX: imgSpecLeft + 204 * 0.5, clientY: 300 });
  emitWin('pointerup', { pointerId: 41, clientX: imgSpecLeft + 204 * 0.5, clientY: 300 });
  assert.equal(state.bgMode, 'folder');
  assert.equal(window.document.body.classList.contains('has-folder-bg'), true);

  // Meditation temporarily hides folder image and shows pure black, then restores it
  ctx.clock.setClockBreath(true);
  assert.equal(window.document.body.classList.contains('has-folder-bg'), false);
  assert.equal(window.document.body.style.backgroundColor, '#000000');
  ctx.clock.setClockBreath(false);
  assert.equal(window.document.body.classList.contains('has-folder-bg'), true);

  // Swiping to Black switches bgMode from 'folder' to 'black' while keeping accent
  const accentBeforeBlack = rootStyle.getPropertyValue('--accent');
  emitDoc('pointerdown', { pointerId: 42, pointerType: 'touch', button: 0, clientX: 400, clientY: 300, target: window.document.body });
  emitWin('pointermove', { pointerId: 42, clientX: 420, clientY: 300 });
  const imgBlackLeft = parseFloat(api.el.bgColorPop.style.left);
  emitWin('pointermove', { pointerId: 42, clientX: imgBlackLeft + 204 * 0.9125, clientY: 300 });
  assert.equal(api.el.bgColorPop.classList.contains('blacking'), true);
  emitWin('pointerup', { pointerId: 42, clientX: imgBlackLeft + 204 * 0.9125, clientY: 300 });
  assert.equal(state.bgMode, 'black');
  assert.equal(JSON.parse(window.localStorage.getItem('tape_prefs')).view.bg, 'black');
  assert.equal(window.document.body.classList.contains('has-folder-bg'), false);
  assert.equal(rootStyle.getPropertyValue('--accent'), accentBeforeBlack);

  // Custom IDB image appears next to Last Color and stays available after Reset
  state.bgCustomImageUrl = 'blob:custom-bg';
  ctx.ui.syncBgImageUI();
  assert.equal(api.el.bgColorPop.classList.contains('has-custom-bg-image'), true);
  emitDoc('pointerdown', { pointerId: 43, pointerType: 'touch', button: 0, clientX: 500, clientY: 300, target: window.document.body });
  emitWin('pointermove', { pointerId: 43, clientX: 100, clientY: 300 });
  assert.equal(api.el.bgColorPop.classList.contains('resetting'), true);
  emitWin('pointerup', { pointerId: 43, clientX: 100, clientY: 300 });
  assert.equal(state.bgMode, 'color');
  assert.equal(JSON.parse(window.localStorage.getItem('tape_prefs') || '{}').view?.bg, undefined);
  assert.equal(state.bgColorHue, null);
  assert.equal(window.document.body.classList.contains('has-folder-bg'), false);
  assert.equal(api.el.bgColorPop.classList.contains('has-custom-bg-image'), true);

  // Swiping onto custom IDB swatch next to Last Color activates bgMode 'custom'
  emitDoc('pointerdown', { pointerId: 44, pointerType: 'touch', button: 0, clientX: 400, clientY: 300, target: window.document.body });
  emitWin('pointermove', { pointerId: 44, clientX: 420, clientY: 300 });
  const customStripLeft = parseFloat(api.el.bgColorPop.style.left);
  emitWin('pointermove', { pointerId: 44, clientX: customStripLeft + 204 * 0.1225, clientY: 300 });
  assert.equal(api.el.bgColorPop.classList.contains('custom-imaging'), true);
  emitWin('pointerup', { pointerId: 44, clientX: customStripLeft + 204 * 0.1225, clientY: 300 });
  assert.equal(api.el.bgColorPop.classList.contains('custom-imaging'), false);
  assert.equal(state.bgMode, 'custom');
  assert.equal(JSON.parse(window.localStorage.getItem('tape_prefs')).view.bg, 'custom');
  assert.equal(window.document.body.classList.contains('has-folder-bg'), true);

  // Overscrolling >= 22px past right edge of strip reveals hidden Warm Lamp mode
  emitDoc('pointerdown', { pointerId: 50, pointerType: 'touch', button: 0, clientX: 400, clientY: 300, target: window.document.body });
  emitWin('pointermove', { pointerId: 50, clientX: 420, clientY: 300 });
  const lampStripLeft = parseFloat(api.el.bgColorPop.style.left);
  emitWin('pointermove', { pointerId: 50, clientX: lampStripLeft + 204 + 26, clientY: 300 });
  assert.equal(api.el.bgColorPop.classList.contains('lamping'), true);
  emitWin('pointerup', { pointerId: 50, clientX: lampStripLeft + 204 + 26, clientY: 300 });
  assert.equal(api.el.bgColorPop.classList.contains('lamping'), false);
  assert.equal(state.bgMode, 'lamp');
  assert.equal(JSON.parse(window.localStorage.getItem('tape_prefs')).view.bg, 'lamp');
  assert.equal(window.document.body.classList.contains('has-lamp-bg'), true);
  assert.equal(window.document.body.style.backgroundColor, '#140803');
  assert.ok(toasts.includes('Background: Warm Lamp'));

  // Meditation temporarily hides Warm Lamp and reverts to pure black, then restores it
  ctx.clock.setClockBreath(true);
  assert.equal(window.document.body.classList.contains('has-lamp-bg'), false);
  assert.equal(window.document.body.style.backgroundColor, '#000000');
  ctx.clock.setClockBreath(false);
  assert.equal(window.document.body.classList.contains('has-lamp-bg'), true);

  // Starting from Warm Lamp and dragging left into spectrum changes only accent and keeps Warm Lamp active
  emitDoc('pointerdown', { pointerId: 51, pointerType: 'touch', button: 0, clientX: 400, clientY: 300, target: window.document.body });
  emitWin('pointermove', { pointerId: 51, clientX: 380, clientY: 300 });
  const fromLampLeft = parseFloat(api.el.bgColorPop.style.left);
  emitWin('pointermove', { pointerId: 51, clientX: fromLampLeft + 204 * 0.5, clientY: 300 });
  assert.equal(api.el.bgColorPop.classList.contains('lamping'), false);
  emitWin('pointerup', { pointerId: 51, clientX: fromLampLeft + 204 * 0.5, clientY: 300 });
  assert.equal(state.bgMode, 'lamp');
  assert.equal(window.document.body.classList.contains('has-lamp-bg'), true);
  assert.equal(window.document.body.style.backgroundColor, '#140803');
  assert.equal(typeof state.bgColorHue, 'number');

  // Dragging from Warm Lamp to the left edge resets both accent and bgMode back to 'color'
  emitDoc('pointerdown', { pointerId: 52, pointerType: 'touch', button: 0, clientX: 500, clientY: 300, target: window.document.body });
  emitWin('pointermove', { pointerId: 52, clientX: 100, clientY: 300 });
  assert.equal(api.el.bgColorPop.classList.contains('resetting'), true);
  emitWin('pointerup', { pointerId: 52, clientX: 100, clientY: 300 });
  assert.equal(state.bgMode, 'color');
  assert.equal(window.document.body.classList.contains('has-lamp-bg'), false);
  assert.equal(state.bgColorHue, null);

  // loadPrefs restores view.bg 'lamp'
  const lampPrefs = JSON.parse(window.localStorage.getItem('tape_prefs') || '{}');
  lampPrefs.view = { ...(lampPrefs.view || {}), bg: 'lamp' };
  window.localStorage.setItem('tape_prefs', JSON.stringify(lampPrefs));
  ctx.library.loadPrefs();
  assert.equal(state.bgMode, 'lamp');
  ctx.ui.setBgMode('color', true);

  state.bgFolderImageUrl = null;
  state.bgCustomImageUrl = null;
  ctx.ui.syncBgImageUI();

  // Hue 0 is falsy and must still round-trip through tape_prefs
  state.bgLastColorHue = 0;
  ctx.library.savePrefs();
  state.bgLastColorHue = null;
  ctx.library.loadPrefs();
  assert.equal(state.bgLastColorHue, 0);

  // buildThemePalette preserves surface separation and perceptual luminance across hues and neutral gray
  assert.equal(window.TapeBeta.utils.buildThemePalette(null), null);
  const parseRgbLum = (val) => {
    const m = val.match(/^rgba?\((\d+), (\d+), (\d+)(?:, [\d.]+)?\)$/);
    assert.ok(m, `Expected rgb() string, got ${val}`);
    const lin = (c) => {
      const n = Number(c) / 255;
      return n <= 0.03928 ? n / 12.92 : Math.pow((n + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * lin(m[1]) + 0.7152 * lin(m[2]) + 0.0722 * lin(m[3]);
  };
  for (const hue of [0, 23, 60, 120, 140, 180, 240, 300, 'gray']) {
    const p = window.TapeBeta.utils.buildThemePalette(hue);
    assert.ok(p);
    const bgLum = parseRgbLum(p['--bg']);
    assert.ok(Math.abs(bgLum - 0.00249) <= 0.0002, `bg luminance mismatch for ${hue}: ${bgLum}`);
    assert.match(p['--surface'], /^rgba\(\d+, \d+, \d+, 0\.96\)$/);
    const surfLum = parseRgbLum(p['--surface']);
    const surf2Lum = parseRgbLum(p['--surface-2']);
    const surf3Lum = parseRgbLum(p['--surface-3']);
    assert.ok(surfLum > bgLum, `surface must be brighter than bg for ${hue}`);
    assert.ok(surf2Lum > surfLum, `surface-2 must be brighter than surface for ${hue}`);
    assert.ok(surf3Lum > surf2Lum, `surface-3 must be brighter than surface-2 for ${hue}`);
    assert.ok(Math.abs(parseRgbLum(p['--text']) - 0.7837) <= 0.012, `text luminance mismatch for ${hue}`);
    assert.ok(Math.abs(parseRgbLum(p['--muted']) - 0.2206) <= 0.010, `muted luminance mismatch for ${hue}`);
    assert.ok(Math.abs(parseRgbLum(p['--accent']) - 0.0952) <= 0.008, `accent luminance mismatch for ${hue}`);
    assert.ok(Math.abs(parseRgbLum(p['--accent-hi']) - 0.5070) <= 0.008, `accent-hi luminance mismatch for ${hue}`);
    if (hue === 'gray') {
      for (const prop of ['--surface', '--text', '--muted', '--accent', '--accent-hi']) {
        const gm = p[prop].match(/^rgba?\((\d+), (\d+), (\d+)(?:, [\d.]+)?\)$/);
        assert.ok(gm && gm[1] === gm[2] && gm[2] === gm[3], `Expected neutral gray for ${prop}`);
      }
    }
  }

  assert.equal(window.TapeBeta.utils.buildThemePalette(140)['--bg'], 'rgb(4, 10, 6)');
  const g0 = window.TapeBeta.utils.buildThemePalette('gray');
  const g50 = window.TapeBeta.utils.buildThemePalette('gray:50');
  const g100 = window.TapeBeta.utils.buildThemePalette('gray:100');
  assert.ok(parseRgbLum(g100['--text']) < parseRgbLum(g50['--text']));
  assert.ok(parseRgbLum(g50['--text']) < parseRgbLum(g0['--text']));
  assert.ok(parseRgbLum(g100['--surface-3']) > parseRgbLum(g100['--surface-2']));
  assert.ok(parseRgbLum(g100['--surface-2']) > parseRgbLum(g100['--surface']));
  assert.ok(parseRgbLum(g100['--surface']) > parseRgbLum(g100['--bg']));

  // Horizontal swipe on start screen changes full theme and suppresses accidental folder open
  let openFolderCalls = 0;
  ctx.library.openFolder = () => { openFolderCalls++; };
  api.el.launcher.classList.remove('hidden');
  ctx.ui.setBgMode('color', false);
  ctx.ui.setBgColor(null, false);
  emitDoc('pointerdown', { pointerId: 5, pointerType: 'touch', button: 0, clientX: 300, clientY: 300, target: api.el.openBtn });
  emitWin('pointermove', { pointerId: 5, clientX: 460, clientY: 302 });
  assert.equal(api.el.bgColorPop.classList.contains('open'), true);
  assert.equal(window.document.body.classList.contains('color-dragging'), true);
  emitWin('pointerup', { pointerId: 5, clientX: 460, clientY: 302 });
  assert.equal(api.el.bgColorPop.classList.contains('open'), false);
  assert.ok(rootStyle.getPropertyValue('--surface'), 'launcher swipe should update --surface');
  api.el.openBtn.onclick();
  assert.equal(openFolderCalls, 0);
  assert.deepEqual(ambientCalls, []);
});

test('[beta/index.html] pasted or dropped image persists in IndexedDB and enables bgMode custom', async () => {
  const { api, window } = loadPlayerModule('beta/index.html');
  const idbData = new Map();
  let urlSeq = 0;
  window.Blob = Blob;
  window.indexedDB = {
    open() {
      const req = {
        result: {
          objectStoreNames: { contains: () => true },
          createObjectStore() {},
          transaction() {
            const tx = {
              objectStore() {
                return {
                  get(key) {
                    const r = { result: idbData.get(key) };
                    queueMicrotask(() => r.onsuccess?.());
                    return r;
                  },
                  put(val, key) {
                    idbData.set(key, val);
                    queueMicrotask(() => tx.oncomplete?.());
                  },
                  delete(key) {
                    idbData.delete(key);
                    queueMicrotask(() => tx.oncomplete?.());
                  }
                };
              }
            };
            return tx;
          }
        }
      };
      queueMicrotask(() => { req.onupgradeneeded?.(); req.onsuccess?.(); });
      return req;
    }
  };
  window.URL = { createObjectURL: () => `blob:bg-${++urlSeq}`, revokeObjectURL() {} };
  window.Image = class {
    constructor() { this.naturalWidth = 800; this.naturalHeight = 600; }
    set src(_v) { queueMicrotask(() => this.onload?.()); }
  };
  const makeCtrl = (state) => {
    const modesSet = [];
    const library = window.TapeBeta.library.createLibraryController({
      el: api.el,
      KEYS: { prefs: 'tape_prefs' },
      ALLOWED_EXTS: new Set(),
      MODES: { MODE_NORMAL: 0, MODE_RANDOM_PLUS: 1, MODE_RADIO: 2 },
      state,
      ui: {
        setTip() {},
        showToast() {},
        syncBgImageUI() {},
        syncBgColor() {},
        setBgMode(mode, persist) {
          modesSet.push([mode, persist]);
          state.bgMode = mode;
          if (persist) library.savePrefs();
        }
      },
      clock: { getState: () => ({ analogClockOn: false, calendarOn: false }) }
    });
    return { library, modesSet };
  };

  const state1 = { bgMode: 'color', bgCustomImageUrl: null, bgFolderImageUrl: null, bgColorHue: null, bgLastColorHue: null, ambient: { purr: { on: false, vol: 0.35 }, fire: { on: false, vol: 0.35 } } };
  const first = makeCtrl(state1);
  const pastedBlob = new Blob(['png-bytes'], { type: 'image/png' });
  pastedBlob.name = 'bg.png';
  assert.equal(first.library.setPastedBackground(pastedBlob), true);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(state1.bgCustomImageUrl, 'blob:bg-1');
  assert.equal(state1.bgMode, 'custom');
  assert.deepEqual(first.modesSet, [['custom', true]]);
  assert.equal(JSON.parse(window.localStorage.getItem('tape_prefs')).view.bg, 'custom');
  assert.ok(idbData.get('custom_bg') instanceof Blob);

  // Fresh controller restores custom image from IndexedDB and keeps priority over folder _bg.*
  const state2 = { bgMode: 'color', bgCustomImageUrl: null, bgFolderImageUrl: 'blob:folder', bgColorHue: null, bgLastColorHue: null, ambient: { purr: { on: false, vol: 0.35 }, fire: { on: false, vol: 0.35 } } };
  const second = makeCtrl(state2);
  second.library.loadPrefs();
  assert.equal(state2.bgMode, 'custom');
  await second.library.loadCustomBackground();
  assert.equal(state2.bgCustomImageUrl, 'blob:bg-2');
  assert.equal(state2.bgMode, 'custom');
});

test('[beta/index.html] Player Info and launcher TTS and player-card playlist swipe', async () => {
  const { api, window, advanceTime } = loadPlayerModule('beta/index.html');
  window.Element = class Element {};
  window.Event = class Event { constructor(type) { this.type = type; } };
  window.document.dispatchEvent = () => true;
  const ttsListeners = new Map();
  const originalWindowAddEventListener = window.addEventListener;
  window.addEventListener = (type, fn, options) => {
    if (type === 'keydown' && options === true) ttsListeners.set('window:keydown', fn);
    originalWindowAddEventListener.call(window, type, fn, options);
  };
  for (const [key, node] of [['button', api.el.infoTtsBtn], ['launcher', api.el.launcherTtsBtn], ['form', api.el.ttsForm], ['dialog', api.el.ttsDialog]]) {
    node.addEventListener = (type, fn) => ttsListeners.set(`${key}:${type}`, fn);
  }
  api.el.ttsDialog.open = false;
  api.el.ttsDialog.showModal = () => { api.el.ttsDialog.open = true; };
  api.el.ttsDialog.close = () => { api.el.ttsDialog.open = false; };
  api.el.ttsTextInput.focus = () => {};
  let restoredFocus = false;
  api.el.infoTtsBtn.focus = () => { restoredFocus = true; };
  let launcherRestoredFocus = false;
  api.el.launcherTtsBtn.focus = () => { launcherRestoredFocus = true; };
  window.navigator.clipboard = { readText: async () => 'Clipboard text' };
  const spoken = [];
  const listeners = new Map();
  const sheetListeners = new Map();
  for (const [name, node] of [['hotkeys', api.el.hotkeysSheet], ['expand', api.el.hotkeysExpandBtn], ['playlist', api.el.plSheet], ['plExpand', api.el.plExpandBtn]]) {
    node.addEventListener = (type, fn) => sheetListeners.set(`${name}:${type}`, fn);
  }
  const captured = new Set();
  const origAdd = api.el.playerCard.addEventListener;
  api.el.playerCard.addEventListener = (type, fn) => {
    if (!listeners.has(type)) listeners.set(type, []);
    listeners.get(type).push(fn);
    return origAdd?.(type, fn);
  };
  api.el.playerCard.setPointerCapture = (pid) => captured.add(pid);
  api.el.playerCard.hasPointerCapture = (pid) => captured.has(pid);
  api.el.playerCard.releasePointerCapture = (pid) => captured.delete(pid);
  api.el.playerCard.getBoundingClientRect = () => ({ left: 100, top: 400, width: 400, height: 100, right: 500, bottom: 500 });
  const dispatchCard = (type, evt) => {
    for (const fn of listeners.get(type) || []) fn({ type, target: api.el.playerCard, preventDefault() {}, ...evt });
  };

  const state = {
    minimalView: false,
    plExpanded: false,
    curVolume: 1,
    shuffleOn: false,
    loopOn: false,
    bgNoiseOn: false,
    tracks: [],
    curIdx: -1,
    mode: 0
  };
  const clockState = { analogClockOn: false, purrCatVisible: false, calendarOn: false, breathOn: false };
  const clockCalls = [];
  let playlistOpens = 0;
  const noop = () => {};

  window.TapeBeta.events.bindEvents({
    el: api.el,
    ICONS: { prev: '', rew: '', next: '', ffwd: '' },
    MODES: { MODE_NORMAL: 0, MODE_RANDOM_PLUS: 1, MODE_RADIO: 2 },
    state,
    ui: { showToast: noop, bindTooltips: noop, setTip: noop, closeQrPopup: noop, renderQrPopup: noop, getCurrentQrLink: () => '' },
    gestures: { bindVolumeControl: noop, bindPlaySpeedMenu: noop, bindSheetSleepBar: noop, bindStepSeek: noop },
    sound: { setBgNoise: noop, toggleAllAmbient: noop, cycleSpatialMode: noop, toggleEqBypass: noop },
    player: { renderCurTime: noop, renderDuration: noop, syncLayout: noop, setMinimalView: noop, toggleMinimalPin: noop, toggleDeckInfo: noop },
    playlist: { updatePlaylistExpandUI: noop, updateHideInactiveUI: noop, updatePlaylistItem: noop },
    clock: {
      bindEvents: noop,
      getState: () => clockState,
      syncCompactClockSlot: noop,
      setAnalogClock: (next, persist) => {
        clockCalls.push({ next, persist });
        clockState.analogClockOn = Boolean(next);
        clockState.purrCatVisible = false;
      }
    },
    obsidian: { bindEvents: noop },
    tts: { speakText: (text) => { spoken.push(text); return Boolean(text.trim()); } },
    library: { savePrefs: noop, persistCurrentProgress: noop },
    setSheets: (plOpen, abOpen, hkOpen, infoOpen) => {
      if (plOpen) playlistOpens++;
      else api.setSheets(plOpen, abOpen, hkOpen, infoOpen);
    }
  });

  const expandTarget = new window.Element();
  expandTarget.closest = (selector) => ['.sheet-modal-header', '#hotkeysExpandBtn'].includes(selector) ? expandTarget : null;
  const headerTarget = new window.Element();
  headerTarget.closest = (selector) => selector === '.sheet-modal-header' ? headerTarget : null;
  const playlistHeader = new window.Element();
  playlistHeader.closest = (selector) => selector === '.sheet-header-row' ? playlistHeader : null;
  const closeTarget = new window.Element();
  closeTarget.closest = (selector) => selector === '#hotkeysCloseBtn' || selector === '.sheet-modal-header' ? closeTarget : null;
  const pointer = (target, y) => ({ target, pointerId: 7, pointerType: 'touch', clientY: y });
  sheetListeners.get('playlist:pointerdown')(pointer(playlistHeader, 100));
  sheetListeners.get('playlist:pointermove')(pointer(playlistHeader, 65));
  assert.equal(state.plExpanded, true);
  state.plExpanded = false;
  sheetListeners.get('plExpand:click')();
  sheetListeners.get('plExpand:click')();
  assert.equal(state.plExpanded, true);
  state.plExpanded = false;
  api.setSheets(false, false, true);
  sheetListeners.get('hotkeys:pointerdown')(pointer(closeTarget, 100));
  sheetListeners.get('hotkeys:pointermove')(pointer(closeTarget, 65));
  assert.equal(api.el.hotkeysSheet.classList.contains('expanded'), false);
  sheetListeners.get('expand:click')();
  assert.equal(api.el.hotkeysSheet.classList.contains('expanded'), true);
  assert.equal(api.el.hotkeysExpandBtn.getAttribute('aria-expanded'), 'true');
  api.setSheets(false, false, false);
  assert.equal(api.el.hotkeysSheet.classList.contains('expanded'), false);
  assert.equal(api.el.hotkeysExpandBtn.getAttribute('aria-expanded'), 'false');
  api.setSheets(false, false, true);
  sheetListeners.get('hotkeys:pointerdown')(pointer(headerTarget, 100));
  sheetListeners.get('hotkeys:pointermove')(pointer(headerTarget, 65));
  assert.equal(api.el.hotkeysSheet.classList.contains('expanded'), true);
  sheetListeners.get('hotkeys:pointerdown')(pointer(headerTarget, 65));
  sheetListeners.get('hotkeys:pointermove')(pointer(headerTarget, 100));
  assert.equal(api.el.hotkeysSheet.classList.contains('open'), false);
  api.setSheets(false, false, true);
  sheetListeners.get('hotkeys:pointerdown')(pointer(expandTarget, 100));
  advanceTime(280);
  assert.equal(api.el.hotkeysSheet.classList.contains('open'), false);
  sheetListeners.get('expand:click')();
  assert.equal(api.el.hotkeysSheet.classList.contains('expanded'), false);

  ttsListeners.get('button:click')({ button: 0 });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(spoken, ['Clipboard text']);
  ttsListeners.get('button:pointerdown')({ button: 0 });
  advanceTime(300);
  assert.equal(api.el.ttsDialog.open, true);
  ttsListeners.get('button:pointerup')({});
  ttsListeners.get('button:click')({ button: 0 });
  assert.deepEqual(spoken, ['Clipboard text'], 'Hold must not read the clipboard');
  api.el.ttsTextInput.value = '';
  ttsListeners.get('form:submit')({ preventDefault: noop });
  assert.equal(api.el.ttsDialog.open, true);
  assert.match(api.el.ttsDialogError.textContent, /Unable to read/);
  api.el.ttsTextInput.value = 'Manual text';
  ttsListeners.get('form:submit')({ preventDefault: noop });
  assert.equal(api.el.ttsDialog.open, false);
  assert.equal(spoken.at(-1), 'Manual text');
  assert.equal(restoredFocus, true);

  ttsListeners.get('button:keydown')({ shiftKey: true, key: 'Enter', preventDefault: noop });
  const inside = { target: api.el.ttsDialog, clientX: 200, clientY: 100 };
  const outside = { target: api.el.ttsDialog, clientX: 500, clientY: 200 };
  ttsListeners.get('dialog:pointerdown')(inside);
  ttsListeners.get('dialog:click')(inside);
  assert.equal(api.el.ttsDialog.open, true);
  ttsListeners.get('dialog:pointerdown')(inside);
  ttsListeners.get('dialog:click')(outside);
  assert.equal(api.el.ttsDialog.open, true);
  ttsListeners.get('dialog:pointerdown')(outside);
  ttsListeners.get('dialog:click')(outside);
  assert.equal(api.el.ttsDialog.open, false);
  ttsListeners.get('button:keydown')({ shiftKey: true, key: 'Enter', preventDefault: noop });
  let cancelPrevented = false;
  ttsListeners.get('dialog:cancel')({ preventDefault: () => { cancelPrevented = true; } });
  assert.equal(cancelPrevented, true);
  assert.equal(api.el.ttsDialog.open, false);

  ttsListeners.get('launcher:click')({ button: 0 });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(spoken.at(-1), 'Clipboard text');
  const spokenCount = spoken.length;
  ttsListeners.get('launcher:pointerdown')({ button: 0 });
  advanceTime(300);
  assert.equal(api.el.ttsDialog.open, true);
  ttsListeners.get('launcher:pointerup')({});
  ttsListeners.get('launcher:click')({ button: 0 });
  assert.equal(spoken.length, spokenCount, 'Launcher hold must not read the clipboard');
  ttsListeners.get('dialog:cancel')({ preventDefault: noop });
  assert.equal(launcherRestoredFocus, true);
  launcherRestoredFocus = false;
  ttsListeners.get('launcher:keydown')({ shiftKey: true, key: ' ', preventDefault: noop });
  assert.equal(api.el.ttsDialog.open, true);
  ttsListeners.get('dialog:pointerdown')(outside);
  ttsListeners.get('dialog:click')(outside);
  assert.equal(api.el.ttsDialog.open, false);
  assert.equal(launcherRestoredFocus, true);

  ttsListeners.get('launcher:keydown')({ shiftKey: true, key: 'Enter', preventDefault: noop });
  let prevented = false;
  let stopped = false;
  const keyEvent = {
    target: api.el.ttsTextInput, key: 'Enter', shiftKey: false,
    preventDefault: () => { prevented = true; },
    stopImmediatePropagation: () => { stopped = true; }
  };
  ttsListeners.get('window:keydown')(keyEvent);
  assert.equal(prevented, false, 'Enter must insert a newline');
  assert.equal(stopped, true);
  api.el.ttsTextInput.value = '';
  ttsListeners.get('window:keydown')({ ...keyEvent, shiftKey: true });
  assert.equal(prevented, true);
  assert.equal(api.el.ttsDialog.open, true);
  assert.match(api.el.ttsDialogError.textContent, /Unable to read/);
  api.el.ttsTextInput.value = 'Shortcut text';
  ttsListeners.get('window:keydown')({ ...keyEvent, shiftKey: true, isComposing: true });
  assert.equal(api.el.ttsDialog.open, true, 'IME composition must not submit');
  launcherRestoredFocus = false;
  ttsListeners.get('window:keydown')({ ...keyEvent, shiftKey: true });
  assert.equal(api.el.ttsDialog.open, false);
  assert.equal(spoken.at(-1), 'Shortcut text');
  assert.equal(launcherRestoredFocus, true);

  const swipeUp = (pointerId, clientX) => {
    dispatchCard('pointerdown', { pointerId, pointerType: 'touch', button: 0, clientX, clientY: 460 });
    dispatchCard('pointermove', { pointerId, pointerType: 'touch', button: 0, clientX, clientY: 410 });
    dispatchCard('pointerup', { pointerId, pointerType: 'touch', button: 0, clientX, clientY: 410 });
  };

  // 1. Non-minimal view: swipe up on left half opens playlist
  swipeUp(1, 200);
  assert.equal(playlistOpens, 1);
  assert.equal(clockCalls.length, 0);

  // 2. Minimal view: swipe up on left and right halves both open playlist without toggling clock
  state.minimalView = true;
  swipeUp(2, 200);
  assert.equal(playlistOpens, 2);
  assert.equal(clockCalls.length, 0);

  swipeUp(3, 350);
  assert.equal(playlistOpens, 3);
  assert.equal(clockCalls.length, 0);

  // 3. Holding #curTime (e.g. to open QR popup) must not arm card swipe
  const curTimeTarget = Object.assign(new window.Element(), {
    closest: (sel) => (sel.includes('#curTime') ? curTimeTarget : null)
  });
  dispatchCard('pointerdown', { target: curTimeTarget, pointerId: 4, pointerType: 'mouse', button: 0, clientX: 140, clientY: 460 });
  dispatchCard('pointermove', { target: api.el.playerCard, pointerId: 4, pointerType: 'mouse', buttons: 1, clientX: 140, clientY: 400 });
  assert.equal(playlistOpens, 3);

  // 3b. Swiping up on #reelL or #reelR must not open playlist
  const reelLTarget = Object.assign(new window.Element(), {
    closest: (sel) => (sel.includes('#reelL') ? reelLTarget : null)
  });
  dispatchCard('pointerdown', { target: reelLTarget, pointerId: 6, pointerType: 'touch', button: 0, clientX: 160, clientY: 460 });
  dispatchCard('pointermove', { target: api.el.playerCard, pointerId: 6, pointerType: 'touch', button: 0, clientX: 160, clientY: 400 });
  assert.equal(playlistOpens, 3);
  const reelRTarget = Object.assign(new window.Element(), {
    closest: (sel) => (sel.includes('#reelR') ? reelRTarget : null)
  });
  dispatchCard('pointerdown', { target: reelRTarget, pointerId: 7, pointerType: 'touch', button: 0, clientX: 380, clientY: 460 });
  dispatchCard('pointermove', { target: api.el.playerCard, pointerId: 7, pointerType: 'touch', button: 0, clientX: 380, clientY: 400 });
  assert.equal(playlistOpens, 3);

  // 4. Lost pointerup on an overlay must not trigger swipe on subsequent mouse hover (buttons: 0)
  dispatchCard('pointerdown', { pointerId: 5, pointerType: 'mouse', button: 0, clientX: 220, clientY: 460 });
  dispatchCard('pointermove', { pointerId: 5, pointerType: 'mouse', buttons: 0, clientX: 220, clientY: 400 });
  assert.equal(playlistOpens, 3);
});

test('[beta/index.html] tape arc shows track title tooltip in Clean Mode while other tooltips stay hidden', () => {
  const { window, advanceTime } = loadPlayerModule('beta/index.html');
  window.Element = class Element {};
  const makeTarget = (attrs) => {
    const map = new Map(Object.entries(attrs));
    const el = Object.assign(new window.Element(), {
      isConnected: true,
      getAttribute: (k) => (map.has(k) ? map.get(k) : null),
      setAttribute: (k, v) => map.set(k, String(v)),
      removeAttribute: (k) => map.delete(k),
      closest: (sel) => (sel === '[data-tip]' && map.has('data-tip') ? el : null),
      getBoundingClientRect: () => ({ left: 100, top: 200, width: 80, height: 10, right: 180, bottom: 210 })
    });
    return el;
  };
  const normalBtn = makeTarget({ 'data-tip': 'Play / Pause' });
  const arcSeg = makeTarget({ 'data-tip': 'Ambient Mix (1h) · 2 tr · 2:00:00 · Hold: Compact Playlist', 'data-clean-tip': 'Ambient Mix' });

  const classes = new Set();
  const tooltipEl = {
    textContent: '',
    offsetWidth: 100,
    offsetHeight: 24,
    style: {},
    classList: {
      add: (c) => classes.add(c),
      remove: (c) => classes.delete(c),
      contains: (c) => classes.has(c)
    }
  };
  const docListeners = new Map();
  const doc = window.document;
  doc.addEventListener = (type, fn) => {
    if (!docListeners.has(type)) docListeners.set(type, []);
    docListeners.get(type).push(fn);
  };
  const dispatchDoc = (type, evt) => {
    for (const fn of docListeners.get(type) || []) fn(evt);
  };

  let suppressed = true;
  const tooltips = window.TapeBeta.ui.createTooltips(tooltipEl, () => suppressed);
  tooltips.bindTooltips();

  // 1. In Clean Mode, normal tooltip stays hidden
  dispatchDoc('pointerover', { pointerType: 'mouse', target: normalBtn });
  advanceTime(800);
  assert.equal(tooltipEl.classList.contains('show'), false);

  // 2. In Clean Mode, tape arc shows only data-clean-tip (track title)
  dispatchDoc('pointerover', { pointerType: 'mouse', target: arcSeg });
  advanceTime(800);
  assert.equal(tooltipEl.classList.contains('show'), true);
  assert.equal(tooltipEl.textContent, 'Ambient Mix');

  // 3. Outside Clean Mode, tape arc shows full data-tip
  suppressed = false;
  dispatchDoc('pointerout', { relatedTarget: null });
  dispatchDoc('pointerover', { pointerType: 'mouse', target: arcSeg });
  advanceTime(800);
  assert.equal(tooltipEl.classList.contains('show'), true);
  assert.equal(tooltipEl.textContent, 'Ambient Mix (1h) · 2 tr · 2:00:00 · Hold: Compact Playlist');

  // 4. renderTapeArc emits data-clean-tip with stripped extension on .tape-arc-hit
  const makeSegNode = () => {
    const cls = new Set();
    return {
      classList: {
        add: (k) => cls.add(k),
        remove: (k) => cls.delete(k),
        toggle: (k, f) => (f ? cls.add(k) : cls.delete(k)),
        contains: (k) => cls.has(k)
      }
    };
  };
  const segNodes = [makeSegNode(), makeSegNode()];
  segNodes[0].classList.add('current');
  let innerHtmlWrites = 0;
  let storedHtml = '';
  const svg = {
    get innerHTML() { return storedHtml; },
    set innerHTML(v) { innerHtmlWrites++; storedHtml = v; },
    setAttribute: () => {},
    querySelectorAll: (sel) => (sel === '.tape-arc-seg' ? segNodes : [])
  };
  const playerCard = { getBoundingClientRect: () => ({ width: 360, height: 140 }) };
  const arcState = {
    tracks: [{ id: 't1', name: 'Evening Tape.opus', active: true }, { id: 't2', name: 'Night Loop.mp3', active: true }],
    progressCache: {},
    curIdx: 0,
    plExpanded: false,
    hideInactive: false
  };
  const playlist = window.TapeBeta.playlist.createPlaylistController({
    el: { tapeArcSvg: svg, playerCard, plSheet: {}, plEl: {}, plExpandBtn: {}, countBtn: {}, hideInactiveBtn: {} },
    state: arcState,
    ICONS: { eye: '', eyeOff: '' },
    ui: { setTip: () => {} },
    player: { getTrackDuration: () => 180 }
  });
  playlist.renderTapeArc();
  assert.match(svg.innerHTML, /class="tape-arc-hit"[^>]*data-clean-tip="Evening Tape"/);
  assert.match(svg.innerHTML, /class="tape-arc-hit"[^>]*data-clean-tip="Night Loop"/);
  assert.equal(innerHtmlWrites, 1);

  // Switching curIdx with unchanged geometry toggles .current in-place without rewriting SVG innerHTML
  arcState.curIdx = 1;
  playlist.renderTapeArc();
  assert.equal(innerHtmlWrites, 1, 'should reuse existing .tape-arc-seg nodes so CSS transitions animate');
  assert.equal(segNodes[0].classList.contains('current'), false);
  assert.equal(segNodes[1].classList.contains('current'), true);
});

test('[beta/index.html] double-clicking bottom bar hides and shows player UI and vertical swipes control clock', () => {
  const { window, advanceTime } = loadPlayerModule('beta/index.html');
  const makeNode = () => {
    const listeners = new Map();
    const classes = new Set();
    const captured = new Set();
    const attrs = new Map();
    return {
      innerHTML: '',
      style: {},
      classList: {
        add: (...cs) => cs.forEach((c) => classes.add(c)),
        remove: (...cs) => cs.forEach((c) => classes.delete(c)),
        toggle: (c, f) => (f === undefined ? (classes.has(c) ? classes.delete(c) : classes.add(c)) : (f ? classes.add(c) : classes.delete(c))),
        contains: (c) => classes.has(c)
      },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
      setPointerCapture: (pid) => captured.add(pid),
      hasPointerCapture: (pid) => captured.has(pid),
      releasePointerCapture: (pid) => captured.delete(pid),
      getBoundingClientRect: () => ({ left: 0, width: 200 }),
      addEventListener: (type, fn) => {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      dispatch(type, evt = {}) {
        for (const fn of listeners.get(type) || []) fn({ type, preventDefault() {}, stopPropagation() {}, ...evt });
      }
    };
  };

  const sheetBtn = makeNode();
  const sheetSleepFill = makeNode();
  const chevron = makeNode();
  const app = makeNode();
  const plSheet = makeNode();
  const aboutSheet = makeNode();
  const hotkeysSheet = makeNode();
  const obsPopup = makeNode();
  const state = { minimalView: false, uiHidden: false, chimeOn: false, sleepEndOfTrack: false, sleepEndMs: 0, sleepPreset: '0' };
  const minimalCalls = [];
  const hiddenCalls = [];
  const clockCalls = [];
  const calCalls = [];
  const catShowCalls = [];
  const sleepCalls = [];
  const clockState = { analogClockOn: false, purrCatVisible: false, purrCatResume: false, calendarOn: false };
  let chimeTriggered = 0;
  let tipsUpdated = 0;
  const noop = () => {};

  const ctx = {
    el: { sheetBtn, sheetSleepFill, chevron, app, plSheet, aboutSheet, hotkeysSheet, obsPopup },
    ICONS: { up: 'UP', down: 'DOWN' },
    state,
    ui: { showToast: noop, setTip: noop, hideTooltip: noop },
    timers: {
      isStopwatchRunning: () => false,
      renderStopwatchRunning: noop,
      updateSleepBarUI: () => { tipsUpdated++; },
      setSleepTimer: (k) => { sleepCalls.push(k); },
      toggleStopwatch: noop
    },
    clock: {
      getState: () => clockState,
      setAnalogClock: (next, persist) => {
        clockCalls.push({ next, persist });
        clockState.analogClockOn = Boolean(next);
        clockState.purrCatVisible = false;
        clockState.purrCatResume = false;
      },
      hideClockSlot: (persist) => {
        const wasCat = clockState.purrCatVisible;
        clockCalls.push({ next: false, persist });
        clockState.analogClockOn = false;
        clockState.purrCatVisible = false;
        clockState.purrCatResume = wasCat;
      },
      showPurrCat: () => {
        catShowCalls.push(true);
        clockState.purrCatVisible = true;
        clockState.purrCatResume = false;
      },
      setCalendarScale: (next, persist) => {
        calCalls.push({ next, persist });
        clockState.calendarOn = Boolean(next);
      }
    },
    sound: {
      onChimeChange: noop,
      triggerHalfHourChime: () => { chimeTriggered++; },
      clearSheetChime: noop,
      cancelAudioDuck: noop
    },
    library: { savePrefs: noop },
    setSheets: noop,
    player: {
      setMinimalView: (next) => { minimalCalls.push(next); state.minimalView = next; },
      setUiHidden: (next) => {
        hiddenCalls.push(next);
        state.uiHidden = Boolean(next);
        app.classList.toggle('ui-hidden', state.uiHidden);
        sheetBtn.setAttribute('aria-label', state.uiHidden ? 'Show Player' : 'Toggle Minimal View');
        ctx.timers.updateSleepBarUI();
      }
    }
  };

  const gestures = window.TapeBeta.gestures.createGesturesController(ctx);
  gestures.bindSheetSleepBar();

  const tap = (pid, x = 100) => {
    sheetBtn.dispatch('pointerdown', { pointerId: pid, pointerType: 'touch', button: 0, clientX: x });
    advanceTime(60);
    sheetBtn.dispatch('pointerup', { pointerId: pid, pointerType: 'touch', button: 0, clientX: x });
  };

  // 1. Single tap waits 280ms then toggles minimalView
  tap(1);
  assert.equal(minimalCalls.length, 0);
  advanceTime(280);
  assert.deepEqual(minimalCalls, [true]);
  assert.equal(state.uiHidden, false);

  // 2. Double tap hides UI without toggling minimalView
  tap(2);
  advanceTime(120);
  tap(3);
  advanceTime(300);
  assert.deepEqual(minimalCalls, [true], 'double tap must not toggle minimalView');
  assert.deepEqual(hiddenCalls, [true]);
  assert.equal(app.classList.contains('ui-hidden'), true);
  assert.equal(sheetBtn.getAttribute('aria-label'), 'Show Player');

  // 3. Hold center while hidden still toggles Chime
  sheetBtn.dispatch('pointerdown', { pointerId: 5, pointerType: 'touch', button: 0, clientX: 100 });
  advanceTime(320);
  sheetBtn.dispatch('pointerup', { pointerId: 5, pointerType: 'touch', button: 0, clientX: 100 });
  assert.equal(state.chimeOn, true);
  assert.equal(chimeTriggered, 1);
  assert.equal(state.uiHidden, true);

  // 4. Single tap while hidden restores UI immediately; reflexive 2nd tap within 280ms is ignored
  tap(6);
  assert.deepEqual(hiddenCalls, [true, false]);
  assert.equal(app.classList.contains('ui-hidden'), false);
  assert.equal(sheetBtn.getAttribute('aria-label'), 'Toggle Minimal View');
  advanceTime(120);
  tap(7);
  advanceTime(300);
  assert.deepEqual(minimalCalls, [true], 'reflexive 2nd tap after reveal must not toggle minimalView');
  assert.deepEqual(hiddenCalls, [true, false], 'reflexive 2nd tap must not re-hide UI');
  assert.ok(tipsUpdated >= 2);

  // 6. Vertical swipe on bottom bar shows clock (up) and hides clock (down) in any mode
  const swipeY = (pid, dy) => {
    sheetBtn.dispatch('pointerdown', { pointerId: pid, pointerType: 'touch', button: 0, clientX: 100, clientY: 500 });
    sheetBtn.dispatch('pointermove', { pointerId: pid, pointerType: 'touch', button: 0, clientX: 100, clientY: 500 + dy });
    sheetBtn.dispatch('pointerup', { pointerId: pid, pointerType: 'touch', button: 0, clientX: 100, clientY: 500 + dy });
  };
  // Normal mode (minimalView = true here): swipe up shows clock
  swipeY(8, -32);
  assert.deepEqual(clockCalls, [{ next: true, persist: true }]);
  assert.equal(sleepCalls.length, 0);
  assert.deepEqual(minimalCalls, [true]);

  // Swipe up while clock is already visible toggles calendar ON then OFF
  swipeY(14, -32);
  assert.deepEqual(calCalls, [{ next: true, persist: true }]);
  swipeY(15, -32);
  assert.deepEqual(calCalls, [
    { next: true, persist: true },
    { next: false, persist: true }
  ]);
  assert.equal(clockCalls.length, 1);

  // Swipe up while purr cat is visible switches back to clock without toggling calendar
  clockState.purrCatVisible = true;
  swipeY(9, -32);
  assert.deepEqual(clockCalls[1], { next: true, persist: true });
  assert.equal(clockState.purrCatVisible, false);
  assert.equal(calCalls.length, 2);

  // Cassette mode: swipe down hides clock
  state.minimalView = false;
  swipeY(10, 32);
  assert.deepEqual(clockCalls[2], { next: false, persist: true });

  // Hidden UI mode: swipe up shows clock, swipe down hides clock
  state.uiHidden = true;
  swipeY(11, -32);
  assert.deepEqual(clockCalls[3], { next: true, persist: true });
  swipeY(12, 32);
  assert.deepEqual(clockCalls[4], { next: false, persist: true });

  // Swipe down while only purr cat is visible hides it and remembers to resume cat
  clockState.analogClockOn = false;
  clockState.purrCatVisible = true;
  clockState.calendarOn = false;
  calCalls.length = 0;
  swipeY(16, 32);
  assert.deepEqual(clockCalls[5], { next: false, persist: true });
  assert.equal(clockState.purrCatVisible, false);
  assert.equal(clockState.purrCatResume, true);
  // Swipe up #1 restores cat, #2 shows clock, #3 toggles calendar
  swipeY(17, -32);
  assert.equal(catShowCalls.length, 1);
  assert.equal(clockState.purrCatVisible, true);
  assert.equal(clockState.analogClockOn, false);
  swipeY(18, -32);
  assert.deepEqual(clockCalls[6], { next: true, persist: true });
  assert.equal(clockState.analogClockOn, true);
  assert.equal(clockState.purrCatVisible, false);
  assert.equal(calCalls.length, 0);
  swipeY(19, -32);
  assert.deepEqual(calCalls, [{ next: true, persist: true }]);
  assert.equal(sleepCalls.length, 0);

  // 7. Horizontal drag still sets sleep timer without toggling clock
  sheetBtn.dispatch('pointerdown', { pointerId: 13, pointerType: 'touch', button: 0, clientX: 20, clientY: 500 });
  sheetBtn.dispatch('pointermove', { pointerId: 13, pointerType: 'touch', button: 0, clientX: 100, clientY: 500 });
  sheetBtn.dispatch('pointerup', { pointerId: 13, pointerType: 'touch', button: 0, clientX: 100, clientY: 500 });
  assert.equal(sleepCalls.length, 1);
  assert.equal(clockCalls.length, 7);
});

test('[beta/index.html] H, V, and Esc hotkeys toggle hidden UI and minimal view', () => {
  const { window } = loadPlayerModule('beta/index.html');
  window.HTMLElement = class HTMLElement {};
  const winListeners = new Map();
  window.addEventListener = (type, fn) => {
    if (!winListeners.has(type)) winListeners.set(type, []);
    winListeners.get(type).push(fn);
  };
  const dispatchKey = (code, key = '') => {
    for (const fn of winListeners.get('keydown') || []) {
      fn({ code, key, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, preventDefault() {} });
    }
  };
  const closed = { classList: { contains: () => false } };
  const hidden = { classList: { contains: () => true } };
  const state = { uiHidden: false, minimalView: false };
  const minimalCalls = [];
  window.TapeBeta.hotkeys.bindHotkeys({
    el: { launcher: hidden, plSheet: closed, aboutSheet: closed, hotkeysSheet: closed, obsPopup: closed, qrPopup: closed, pastePrompt: closed },
    getState: () => state,
    actions: {
      setUiHidden: (v) => { state.uiHidden = Boolean(v); },
      setMinimalView: (v, p) => { state.minimalView = Boolean(v); minimalCalls.push({ v: state.minimalView, p }); }
    }
  });

  // H hides and shows UI
  dispatchKey('KeyH', 'h');
  assert.equal(state.uiHidden, true);
  dispatchKey('KeyH', 'h');
  assert.equal(state.uiHidden, false);

  // V toggles minimal view
  dispatchKey('KeyV', 'v');
  assert.equal(state.minimalView, true);
  assert.deepEqual(minimalCalls[0], { v: true, p: true });

  // V while hidden unhides UI and toggles minimal view
  state.uiHidden = true;
  dispatchKey('KeyV', 'v');
  assert.equal(state.uiHidden, false);
  assert.equal(state.minimalView, false);

  // Esc reveals hidden UI when no sheets/popups are open
  state.uiHidden = true;
  dispatchKey('Escape', 'Escape');
  assert.equal(state.uiHidden, false);
});

test('[beta/index.html] Shift+1/2/3 open mini-app actions without interrupting editing or modal modes', () => {
  const { window } = loadPlayerModule('beta/index.html');
  window.HTMLElement = class HTMLElement {};
  const listeners = new Map();
  window.addEventListener = (type, fn) => {
    if (!listeners.has(type)) listeners.set(type, []);
    listeners.get(type).push(fn);
  };
  const closed = { classList: { contains: () => false } };
  let launcherHidden = false;
  let jamOpen = false;
  let tapperOpen = false;
  const el = {
    launcher: { classList: { contains: () => launcherHidden } },
    jamOverlay: { classList: { contains: () => jamOpen } },
    tapperOverlay: { classList: { contains: () => tapperOpen } },
    plSheet: closed, aboutSheet: closed, hotkeysSheet: closed, obsPopup: closed, qrPopup: closed, pastePrompt: closed,
    ttsDialog: { open: false }
  };
  const calls = [];
  window.TapeBeta.hotkeys.bindHotkeys({
    el, getState: () => ({ clock: {} }),
    actions: {
      readClipboardToTts: () => calls.push('tts'),
      openPlusminus: () => calls.push('plusminus'),
      openEther: () => calls.push('ether')
    }
  });
  const dispatch = (code, extra = {}) => {
    const event = { code, key: '!', shiftKey: true, ctrlKey: false, metaKey: false, altKey: false,
      preventDefault() { this.prevented = true; }, ...extra };
    for (const fn of listeners.get('keydown') || []) fn(event);
    return event;
  };
  assert.equal(dispatch('Digit1').prevented, true);
  assert.equal(dispatch('Digit2').prevented, true);
  launcherHidden = true;
  assert.equal(dispatch('Digit3').prevented, true);
  assert.deepEqual(calls, ['tts', 'plusminus', 'ether']);
  assert.equal(dispatch('Digit1', { repeat: true }).prevented, true);
  dispatch('Digit2', { ctrlKey: true });
  dispatch('Digit2', { altKey: true });
  dispatch('Digit2', { metaKey: true });
  dispatch('Digit2', { isComposing: true });
  const input = new window.HTMLElement();
  input.tagName = 'INPUT';
  window.document.activeElement = input;
  assert.equal(dispatch('Digit2').prevented, undefined);
  window.document.activeElement = null;
  el.ttsDialog.open = true;
  dispatch('Digit3');
  el.ttsDialog.open = false;
  jamOpen = true;
  dispatch('Digit3');
  jamOpen = false;
  tapperOpen = true;
  dispatch('Digit3');
  assert.deepEqual(calls, ['tts', 'plusminus', 'ether']);
});

test('[beta/index.html] openFolder tries readwrite first, falls back to read, and writeStateB64File handles denied writes', async () => {
  const { api, window } = loadPlayerModule('beta/index.html');
  window.Audio = class {
    constructor() { this.src = ''; this.preload = ''; }
  };
  const pickerCalls = [];
  const permCalls = [];
  let written = null;
  let downloaded = false;
  let nextPerm = 'granted';
  let queryPerm = 'granted';
  let rwReject = null;
  let readReject = null;

  const makeHandle = () => ({
    kind: 'directory',
    name: 'TestFolder',
    values: async function* () {
      yield {
        kind: 'file',
        name: 'track.mp3',
        getFile: async () => ({ name: 'track.mp3', size: 1, type: 'audio/mpeg', webkitRelativePath: 'TestFolder/track.mp3' })
      };
    },
    queryPermission: async (opts) => { permCalls.push({ fn: 'query', mode: opts?.mode }); return queryPerm; },
    requestPermission: async (opts) => {
      permCalls.push({ fn: 'request', mode: opts?.mode });
      if (nextPerm === 'throw') throw new Error('denied');
      return nextPerm;
    },
    getFileHandle: async (name) => ({
      createWritable: async () => ({
        write: async (data) => { written = { name, data }; },
        close: async () => {}
      })
    })
  });

  window.showDirectoryPicker = async (opts) => {
    pickerCalls.push({ mode: opts?.mode });
    if (opts?.mode === 'readwrite' && rwReject) throw rwReject;
    if (opts?.mode === 'read' && readReject) throw readReject;
    return makeHandle();
  };
  const origCreate = window.document.createElement.bind(window.document);
  window.document.createElement = (tag) => {
    const node = origCreate(tag);
    if (tag === 'a') {
      node.click = () => { downloaded = true; };
    }
    return node;
  };
  window.URL.createObjectURL = () => 'blob:mock';
  window.URL.revokeObjectURL = () => {};

  const noop = () => {};
  const state = {
    tracks: [],
    trackIndexById: {},
    progressCache: {},
    curIdx: -1,
    mode: 0,
    pickingFolder: false,
    applyingFolder: false,
    folderName: '',
    bgFolderImageUrl: null,
    initSnapshot: null,
    aboutMdText: null,
    radioOn: false,
    bgNoiseOn: false,
    ambient: { purr: { on: false, vol: 0.35 }, fire: { on: false, vol: 0.35 } }
  };
  const lib = window.TapeBeta.library.createLibraryController({
    el: api.el,
    KEYS: { last: 'tape_last', prefs: 'tape_prefs', init: 'tape_init', clockOffset: 'tape_clock_offset' },
    ALLOWED_EXTS: new Set(['mp3']),
    MODES: { MODE_NORMAL: 0, MODE_RANDOM_PLUS: 1, MODE_RADIO: 2 },
    state,
    ui: { showToast: noop, setTip: noop, syncBgColor: noop, syncBgImageUI: noop },
    player: { renderCassetteTape: noop, renderCurTime: noop, renderDuration: noop, setAudioFile: noop, selectTrack: noop, updatePlayUI: noop, syncLayout: noop, getNextTrackIndex: () => 0 },
    playlist: { isTrackActive: (track) => state.progressCache[track.id]?.a !== false, updateCountUI: noop, renderPlaylist: noop, renderTapeArc: noop, updateHideInactiveUI: noop },
    modes: { updateModeAndShuffleUI: noop, syncAudioLoopToRadio: noop },
    timers: { updateSleepBarUI: noop },
    clock: { onTabVisible: noop, syncCompactClockSlot: noop },
    setSheets: noop
  });

  // 1. openFolder tries readwrite first and writes directly without re-prompting when granted
  await lib.openFolder();
  assert.deepEqual(pickerCalls, [{ mode: 'readwrite' }]);
  assert.equal(permCalls.length, 0);

  const savedDirect = await lib.writeStateB64File('abc123');
  assert.equal(savedDirect, true);
  assert.deepEqual(permCalls, [{ fn: 'query', mode: 'readwrite' }]);
  assert.deepEqual(written, { name: '_state.b64', data: 'abc123' });
  assert.equal(downloaded, false);

  // 2. If readwrite picker fails with NotAllowedError, falls back to read mode
  pickerCalls.length = 0;
  permCalls.length = 0;
  written = null;
  queryPerm = 'prompt';
  const notAllowed = new Error('write denied');
  notAllowed.name = 'NotAllowedError';
  rwReject = notAllowed;
  await lib.openFolder();
  assert.deepEqual(pickerCalls, [{ mode: 'readwrite' }, { mode: 'read' }]);

  // 3. On read-only handle, denied/throwing requestPermission falls back cleanly to download
  nextPerm = 'denied';
  const savedDenied = await lib.writeStateB64File('def456');
  assert.equal(savedDenied, false);
  assert.equal(written, null);
  assert.equal(downloaded, true);

  downloaded = false;
  nextPerm = 'throw';
  const savedThrow = await lib.writeStateB64File('ghi789');
  assert.equal(savedThrow, false);
  assert.equal(written, null);
  assert.equal(downloaded, true);

  // 4. AbortError on readwrite stops immediately, shows hint, and arms a 10s read-only retry
  pickerCalls.length = 0;
  let folderInputClicked = false;
  api.el.folderIn.click = () => { folderInputClicked = true; };
  api.el.launcher.classList.remove('hidden');
  api.el.sub.textContent = '';
  const abortErr = new Error('aborted');
  abortErr.name = 'AbortError';
  rwReject = abortErr;
  await lib.openFolder();
  assert.deepEqual(pickerCalls, [{ mode: 'readwrite' }]);
  assert.equal(folderInputClicked, false);
  assert.equal(api.el.sub.textContent, 'Tap again for read-only');

  // Retrying within 10s opens in read-only mode directly and clears the hint
  pickerCalls.length = 0;
  await lib.openFolder();
  assert.deepEqual(pickerCalls, [{ mode: 'read' }]);
  assert.equal(api.el.sub.textContent, '');

  // 5. Aborting the read-only retry resets back to readwrite on the next tap
  pickerCalls.length = 0;
  api.el.launcher.classList.remove('hidden');
  await lib.openFolder();
  assert.deepEqual(pickerCalls, [{ mode: 'readwrite' }]);
  assert.equal(api.el.sub.textContent, 'Tap again for read-only');

  pickerCalls.length = 0;
  readReject = abortErr;
  await lib.openFolder();
  assert.deepEqual(pickerCalls, [{ mode: 'read' }]);
  assert.equal(api.el.sub.textContent, '');

  pickerCalls.length = 0;
  rwReject = null;
  readReject = null;
  await lib.openFolder();
  assert.deepEqual(pickerCalls, [{ mode: 'readwrite' }]);
});

test('[beta/index.html] ALLOWED_EXTS accepts audio-only video containers (.mp4, .m4v, .mov, .webm) and ignores .avi', async () => {
  const { api, window } = loadPlayerModule('beta/index.html');
  window.Audio = class {
    constructor() { this.src = ''; this.preload = ''; }
  };
  const allowed = window.TapeBeta.ALLOWED_EXTS;
  assert.ok(allowed && typeof allowed.has === 'function');
  for (const ext of ['mp4', 'm4v', 'mov', 'webm']) {
    assert.equal(allowed.has(ext), true, `Expected ALLOWED_EXTS to include .${ext}`);
  }
  assert.equal(allowed.has('avi'), false, 'Expected ALLOWED_EXTS to exclude .avi');
  assert.equal(window.TapeBeta.utils.stripExtension('01 lecture.mp4'), '01 lecture');

  const state = {
    tracks: [],
    trackIndexById: {},
    curIdx: -1,
    aboutMdText: null,
    progressCache: {},
    activeTrackId: null,
    activeTrackOffset: 0,
    initSnapshot: null,
    initRaw: '',
    mode: 0,
    shuffleOn: false,
    radioOn: false,
    bgNoiseOn: false,
    ambient: { purr: { on: false, vol: 0.35 }, fire: { on: false, vol: 0.35 } },
    applyingFolder: false
  };
  const noop = () => {};
  const library = window.TapeBeta.library.createLibraryController({
    el: api.el,
    KEYS: { last: 'tape_last', prefs: 'tape_prefs', init: 'tape_init', clockOffset: 'tape_clock_offset' },
    ALLOWED_EXTS: allowed,
    MODES: { MODE_NORMAL: 0, MODE_RANDOM_PLUS: 1, MODE_RADIO: 2 },
    state,
    ui: { setTip: noop, showToast: noop },
    playlist: {
      isTrackActive: (track) => state.progressCache[track.id]?.a !== false,
      renderPlaylist: noop
    },
    player: {
      setAudioFile: noop,
      syncLayout: noop,
      getNextTrackIndex: () => 0,
      selectTrack: (index) => { state.curIdx = index; }
    },
    setSheets: noop
  });

  const makeMockFile = (name) => Object.defineProperties(new Blob(['media']), {
    name: { value: name },
    webkitRelativePath: { value: `mix/${name}` }
  });
  await library.applyFiles([
    makeMockFile('01 lecture.mp4'),
    makeMockFile('02 clip.m4v'),
    makeMockFile('03 talk.mov'),
    makeMockFile('04 podcast.webm'),
    makeMockFile('05 legacy.avi'),
    makeMockFile('notes.txt')
  ]);

  assert.deepEqual(
    Array.from(state.tracks.map((t) => t.name)),
    ['01 lecture.mp4', '02 clip.m4v', '03 talk.mov', '04 podcast.webm']
  );
});

test('[beta/index.html] Player Info modal opens on hold of i / Shift+I and branches Hotkeys vs Gestures + Read Clipboard by pointer: coarse', () => {
  const { api, window, advanceTime } = loadPlayerModule('beta/index.html');
  window.HTMLElement = class HTMLElement {};
  let coarse = false;
  window.matchMedia = (q) => ({ matches: q === '(pointer: coarse)' ? coarse : false });

  const makeEl = () => {
    const classes = new Set();
    const attrs = new Map();
    const listeners = new Map();
    return {
      textContent: '',
      innerHTML: '',
      hidden: false,
      classList: {
        add: (...cs) => cs.forEach((c) => classes.add(c)),
        remove: (...cs) => cs.forEach((c) => classes.delete(c)),
        toggle: (c, f) => (f === undefined ? (classes.has(c) ? classes.delete(c) : classes.add(c)) : (f ? classes.add(c) : classes.delete(c))),
        contains: (c) => classes.has(c)
      },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => attrs.get(k) ?? null,
      addEventListener: (t, fn) => {
        if (!listeners.has(t)) listeners.set(t, []);
        listeners.get(t).push(fn);
      },
      emit: (t, ev = {}) => {
        const e = { stopPropagation: () => {}, preventDefault: () => {}, button: 0, ...ev };
        for (const fn of listeners.get(t) || []) fn(e);
      }
    };
  };

  // Verify markup contains Player Info controls without an embedded QR code
  const html = readRepoFile('beta/index.html');
  const infoSectionMatch = html.match(/id="infoSheet"[\s\S]*?<\/div>\s*<\/div>\s*<\/div>/);
  assert.ok(infoSectionMatch, 'Expected #infoSheet in beta/index.html');
  const infoHtml = infoSectionMatch[0];
  assert.doesNotMatch(infoHtml, /qrCanvas|Session QR/i, 'Player Info modal must not include QR code');
  assert.doesNotMatch(infoHtml, /id="infoClipboardBtn"/, 'Mobile TTS button must be removed');
  assert.match(infoHtml, /github\.com\/albi-art\/offline-tape-player/);
  const idxGuide = infoHtml.indexOf('id="infoGuideBtn"');
  const idxShare = infoHtml.indexOf('id="infoShareBtn"');
  const idxFooterLeft = infoHtml.indexOf('class="info-footer-left"');
  const idxJam = infoHtml.indexOf('id="infoJamBtn"');
  const idxMed = infoHtml.indexOf('id="infoMeditationBtn"');
  const idxTapper = infoHtml.indexOf('id="infoTapperBtn"');
  const idxTts = infoHtml.indexOf('id="infoTtsBtn"');
  const idxCalc = infoHtml.indexOf('id="infoCalculatorBtn"');
  const idxGh = infoHtml.indexOf('class="info-gh-link"');
  assert.ok(idxGuide > 0 && idxGuide < idxShare && idxShare < idxFooterLeft, 'Expected top actions: Hotkeys/Gestures -> Share QR');
  assert.ok(idxFooterLeft < idxJam && idxJam < idxMed && idxMed < idxTapper && idxTapper < idxTts && idxTts < idxCalc && idxCalc < idxGh, 'Expected rooms followed by TTS and calculator');
  assert.match(infoHtml, /class="info-rooms"[\s\S]*id="infoJamBtn"[\s\S]*id="infoMeditationBtn"[\s\S]*id="infoTapperBtn"[\s\S]*<\/div>\s*<div class="info-tools">[\s\S]*id="infoTtsBtn"[\s\S]*id="infoCalculatorBtn"/);
  assert.doesNotMatch(html, /instrumentsMenu|Swipe ↑: Instruments/);
  assert.match(infoHtml, /id="infoGuideKeysIco"><svg/);
  assert.match(infoHtml, /id="infoGuideTouchIco" hidden><svg/);
  const sheetsCss = readRepoFile('beta/css/sheets.css');
  assert.match(sheetsCss, /grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(sheetsCss, /\.info-sheet\s*\{\s*height:\s*max\(var\(--player-h\),\s*220px\);/);
  assert.match(sheetsCss, /\.info-body\s*\{[^}]*grid-template-rows:\s*42px 42px 24px;/);
  assert.match(sheetsCss, /\.info-actions\s*\{[^}]*grid-column:\s*2;\s*grid-row:\s*1;[^}]*justify-self:\s*center;/);
  assert.match(sheetsCss, /\.info-rooms\s*\{\s*grid-column:\s*2;\s*grid-row:\s*2;\s*justify-self:\s*end;/);
  assert.match(sheetsCss, /\.info-tools\s*\{\s*grid-column:\s*1;\s*grid-row:\s*2;\s*justify-self:\s*start;/);
  assert.match(sheetsCss, /\.info-act-btn\s*\{\s*width:\s*42px;\s*height:\s*42px;/);
  assert.match(sheetsCss, /\.info-footer-right\s*\{[^}]*grid-column:\s*1\s*\/\s*-1;[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s+auto\s+minmax\(0,\s*1fr\)/);
  assert.match(sheetsCss, /\.info-ver-btn\s*\{\s*grid-column:\s*2;/);
  assert.match(sheetsCss, /\.info-body\s*\{[^}]*scrollbar-width:\s*none;/);
  assert.match(sheetsCss, /\.info-body::-webkit-scrollbar\s*\{\s*display:\s*none;/);

  // Desktop branch: hotkeys icon visible
  assert.equal(window.TapeBeta.utils.isMobileDevice(), false);
  api.setSheets(false, false, false, true);
  assert.equal(api.el.infoSheet.classList.contains('open'), true);
  assert.equal(api.el.infoGuideBtn.getAttribute('aria-label'), 'Hotkeys');
  assert.equal(api.el.infoGuideBtn.getAttribute('data-tip'), 'Hotkeys');
  assert.equal(api.el.infoMeditationBtn.getAttribute('aria-label'), 'Meditation');
  assert.equal(api.el.infoMeditationBtn.getAttribute('aria-pressed'), 'false');
  assert.equal(api.el.infoGuideKeysIco.hidden, false);
  assert.equal(api.el.infoGuideTouchIco.hidden, true);
  api.setSheets(false, false, true, false);
  assert.equal(api.el.hotkeysSheet.classList.contains('open'), true);
  assert.equal(api.el.hotkeysTitle.textContent, 'Hotkeys');
  assert.match(api.el.hotkeysGrid.innerHTML, /Shift\+I/);
  assert.match(api.el.hotkeysGrid.innerHTML, /Shift\+1 \/ 2 \/ 3/);
  assert.match(api.el.hotkeysGrid.innerHTML, /Player Info/);
  assert.match(api.el.hotkeysGrid.innerHTML, /Mouse & Gestures/);
  assert.match(api.el.hotkeysGrid.innerHTML, /RMB \/ bg ↔/);

  // Mobile branch: gestures icon visible, no TTS / Read Clipboard entries
  coarse = true;
  assert.equal(window.TapeBeta.utils.isMobileDevice(), true);
  api.setSheets(false, false, false, true);
  assert.equal(api.el.infoGuideBtn.getAttribute('aria-label'), 'Gestures');
  assert.equal(api.el.infoGuideBtn.getAttribute('data-tip'), 'Gestures');
  assert.equal(api.el.infoGuideKeysIco.hidden, true);
  assert.equal(api.el.infoGuideTouchIco.hidden, false);
  api.setSheets(false, false, true, false);
  assert.equal(api.el.hotkeysTitle.textContent, 'Gestures');
  assert.match(api.el.hotkeysGrid.innerHTML, /Hold i/);
  assert.doesNotMatch(api.el.hotkeysGrid.innerHTML, /Read Clipboard|TTS/i);
  assert.match(api.el.hotkeysGrid.innerHTML, /Jam: X\/Y pad/);
  assert.match(api.el.hotkeysGrid.innerHTML, /Right reel/);
  assert.match(api.el.hotkeysGrid.innerHTML, /Obsidian · 2× Edit · Hold Jam/);

  // Shift+I toggles Player Info, Escape closes it
  const sheetCalls = [];
  const winListeners = new Map();
  const origAddWin = window.addEventListener.bind(window);
  window.addEventListener = (t, fn, opts) => {
    if (!winListeners.has(t)) winListeners.set(t, []);
    winListeners.get(t).push(fn);
    return origAddWin(t, fn, opts);
  };
  const infoSheetStub = makeEl();
  const closed = makeEl();
  const hidden = makeEl();
  hidden.classList.add('hidden');
  window.TapeBeta.hotkeys.bindHotkeys({
    el: { launcher: hidden, plSheet: closed, aboutSheet: closed, hotkeysSheet: closed, infoSheet: infoSheetStub, obsPopup: closed, qrPopup: closed, pastePrompt: closed },
    getState: () => ({ uiHidden: false, clock: {} }),
    actions: { setSheets: (...args) => sheetCalls.push(args) }
  });
  for (const fn of winListeners.get('keydown') || []) {
    fn({ key: 'I', code: 'KeyI', shiftKey: true, metaKey: false, ctrlKey: false, altKey: false, preventDefault: () => {} });
  }
  assert.deepEqual(sheetCalls[0], [false, false, false, true]);
  infoSheetStub.classList.add('open');
  for (const fn of winListeners.get('keydown') || []) {
    fn({ key: 'Escape', code: 'Escape', shiftKey: false, metaKey: false, ctrlKey: false, altKey: false, preventDefault: () => {} });
  }
  assert.deepEqual(sheetCalls[1], [false, false, false, false]);

  // App QR opens bare URL (no #s=) with Share session button that transitions to Session QR
  const qrLinks = [];
  const qrPopupStub = makeEl();
  const qrTitleStub = makeEl();
  const qrActiveWrapStub = makeEl();
  const qrZipStub = makeEl();
  const qrSessionStub = makeEl();
  const qrActionsStub = makeEl();
  qrActiveWrapStub.style = { display: '' };
  qrZipStub.style = { display: '' };
  qrSessionStub.style = { display: 'none' };
  qrActionsStub.style = { display: '' };
  window.location.href = 'https://example.com/beta/?foo=1#s=OLD';
  const shareIoQr = window.TapeBeta.shareIo.bindShareAndLifecycleEvents({
    el: {
      ...api.el,
      launcher: hidden,
      qrPopup: qrPopupStub,
      qrPopupTitle: qrTitleStub,
      qrActiveOnlyWrap: qrActiveWrapStub,
      qrShareZipBtn: qrZipStub,
      qrShareSessionBtn: qrSessionStub,
      qrActionsRow: qrActionsStub
    },
    state: { tracks: [{ id: '1', name: 'track.mp3' }] },
    ui: {
      showToast: () => {},
      renderQrPopup: (link) => qrLinks.push(link),
      closeQrPopup: () => {},
      getCurrentQrLink: () => qrLinks[qrLinks.length - 1] || ''
    },
    library: {
      buildRawStateBase64: () => 'SESSION_B64',
      getSyncedNowMs: () => 0,
      getShareableTracks: () => [{ id: '1', name: 'track.mp3' }],
      getShareableTotalBytes: () => 1024 * 1024
    }
  });
  shareIoQr.openAppQrPopup();
  assert.equal(qrTitleStub.textContent, 'App QR');
  assert.equal(qrLinks[0], 'https://example.com/beta/');
  assert.equal(qrSessionStub.style.display, '');
  assert.equal(qrZipStub.style.display, 'none');
  assert.equal(qrActiveWrapStub.style.display, 'none');
  assert.equal(qrActionsStub.style.display, '');
  qrSessionStub.emit('click');
  assert.equal(qrTitleStub.textContent, 'Session QR');
  assert.equal(qrLinks[1], 'https://example.com/beta/?foo=1#s=SESSION_B64');
  assert.equal(qrSessionStub.style.display, 'none');
  assert.equal(qrZipStub.style.display, '');
  void advanceTime;
});

test('[beta/index.html] Launcher quick bar places Meditation right of Jam and supports launcher Meditation state + hotkeys', () => {
  const html = readRepoFile('beta/index.html');
  const quickMatch = html.match(/id="launcherQuickBar"[\s\S]*?<\/div>/);
  assert.ok(quickMatch, 'Expected #launcherQuickBar in beta/index.html');
  const quickHtml = quickMatch[0];
  const idxJam = quickHtml.indexOf('id="launcherJamBtn"');
  const idxMed = quickHtml.indexOf('id="launcherMeditationBtn"');
  assert.ok(idxJam > 0 && idxMed > idxJam, 'Expected #launcherMeditationBtn immediately to the right of #launcherJamBtn');
  const idxTapper = quickHtml.indexOf('id="launcherTapperBtn"');
  assert.ok(idxTapper > idxMed, 'Expected #launcherTapperBtn after #launcherMeditationBtn');
  assert.doesNotMatch(quickHtml, /launcher-calculator-btn/);
  assert.match(html, /class="launcher-tool-btn launcher-calculator-btn"[^>]*href="\.\.\/mini-apps\/plusminus\.html"/);
  assert.match(html, /class="launcher-tool-btn launcher-tts-btn" id="launcherTtsBtn"/);
  assert.ok(html.indexOf('class="launcher-tool-btn launcher-calculator-btn"') > html.indexOf('class="launcher-brand"'), 'Expected Calculator above the launcher brand');
  const calculatorHtml = readRepoFile('mini-apps/plusminus.html');
  assert.match(calculatorHtml, /id="calculatorExit" href="\.\.\/index\.html"/);
  assert.match(calculatorHtml, /document\.referrer && history\.length > 1/);
  assert.match(calculatorHtml, /history\.back\(\)/);
  assert.match(quickHtml, /stroke-dasharray="2\.5 2\.5"/);

  const baseCss = readRepoFile('beta/css/base.css');
  assert.match(baseCss, /\.launcher-quick-bar\s*\{[^}]*flex-direction:\s*column;/);
  assert.match(baseCss, /\.launcher-quick-bar\s*\{[^}]*bottom:\s*calc\(82px/);
  assert.match(baseCss, /\.launcher-tool-btn\s*\{[^}]*right:\s*36px;[^}]*bottom:\s*calc\(82px/);
  assert.match(baseCss, /@media \(max-width: 600px\)[\s\S]*\.launcher-tool-btn \{ right: 28px; bottom: calc\(100px/);
  assert.match(baseCss, /@media \(max-width: 600px\)[\s\S]*\.launcher-quick-bar \{ left: 24px; bottom: calc\(100px/);
  assert.match(baseCss, /@media \(max-width: 600px\)[\s\S]*\.launcher-tts-btn \{ bottom: calc\(142px/);
  assert.match(baseCss, /body\.launcher-meditation\s+\.fullscreen-open-btn/);
  assert.match(baseCss, /body\.launcher-meditation\s+\.launcher-quick-bar/);
  assert.match(baseCss, /body\.meditation-bg\s+\.fullscreen-launcher\s*\{\s*background-color:\s*#000000;/);
  assert.match(html, /id="launcherMeditationExitBtn"/);

  const clockCss = readRepoFile('beta/css/clock.css');
  const idxMaxH = clockCss.indexOf('@media (max-height: 290px)');
  const idxLauncherMed = clockCss.indexOf('body.launcher-meditation .ambient-widgets');
  assert.ok(idxMaxH >= 0 && idxLauncherMed > idxMaxH, 'body.launcher-meditation .ambient-widgets must follow @media (max-height: 290px)');

  const { api, window } = loadPlayerModule('beta/index.html');
  window.HTMLElement = class HTMLElement {};
  const makeStub = () => {
    const classes = new Set();
    const attrs = new Map();
    const listeners = new Map();
    return {
      style: {},
      classList: {
        add: (...cs) => cs.forEach((c) => classes.add(c)),
        remove: (...cs) => cs.forEach((c) => classes.delete(c)),
        toggle: (c, f) => (f === undefined ? (classes.has(c) ? classes.delete(c) : classes.add(c)) : (f ? classes.add(c) : classes.delete(c))),
        contains: (c) => classes.has(c)
      },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => attrs.get(k) ?? null,
      addEventListener: (t, fn) => {
        if (!listeners.has(t)) listeners.set(t, []);
        listeners.get(t).push(fn);
      },
      emit: (t, ev = {}) => {
        for (const fn of listeners.get(t) || []) fn({ preventDefault: () => {}, stopPropagation: () => {}, ...ev });
      }
    };
  };

  const launcher = makeStub();
  const medBtn = makeStub();
  api.el.launcher = launcher;
  api.el.launcherMeditationBtn = medBtn;
  api.el.openBtn = { click: () => { openClicked += 1; } };
  let openClicked = 0;

  const state = {
    curVolume: 0.5,
    bgNoiseOn: false,
    bgNoiseVol: 0.35,
    fadingToPause: false,
    minimalView: false,
    uiHidden: false,
    ambient: { purr: { on: false, vol: 0.35 }, fire: { on: false, vol: 0.35 } }
  };
  const noop = () => {};
  const ctx = {
    el: api.el,
    ICONS: {},
    state,
    ui: { showToast: noop },
    library: { savePrefs: noop },
    timers: { formatStopwatch: (sec) => `${sec}s` },
    player: {
      getTargetAudioVolume: () => state.curVolume,
      setMinimalView: (v) => { state.minimalView = v; },
      setUiHidden: (v) => { state.uiHidden = Boolean(v); }
    }
  };
  ctx.sound = window.TapeBeta.sound.createSoundController(ctx);
  ctx.clock = window.TapeBeta.clock.createClockController(ctx);

  // Start Meditation while launcher is visible
  ctx.clock.setAnalogClock(true, false);
  ctx.clock.setClockBreath(true, false);
  assert.equal(window.document.body.classList.contains('launcher-meditation'), true);
  assert.equal(state.uiHidden, false, 'Launcher meditation must not hide player UI');
  assert.equal(medBtn.classList.contains('active'), true);
  assert.equal(medBtn.getAttribute('aria-pressed'), 'true');
  assert.equal(medBtn.getAttribute('aria-label'), 'Stop Meditation (Shift+M)');
  assert.equal(medBtn.getAttribute('data-tip'), 'Stop Meditation (Shift+M)');

  // Hotkeys on launcher: Enter is ignored during Meditation, Escape exits, Shift+M toggles
  const winListeners = new Map();
  const prevAdd = window.addEventListener;
  window.addEventListener = (t, fn) => {
    if (!winListeners.has(t)) winListeners.set(t, []);
    winListeners.get(t).push(fn);
  };
  const fireKey = (ev) => {
    for (const fn of winListeners.get('keydown') || []) fn({ preventDefault: () => {}, ...ev });
  };
  window.TapeBeta.hotkeys.bindHotkeys({
    el: api.el,
    getState: () => ({ ...state, clock: ctx.clock.getState() }),
    actions: {
      setAnalogClock: (v, p) => ctx.clock.setAnalogClock(v, p),
      setClockBreath: (v, p) => ctx.clock.setClockBreath(v, p),
      setUiHidden: (v) => { state.uiHidden = Boolean(v); },
      setSheets: noop
    }
  });
  window.addEventListener = prevAdd;

  fireKey({ key: 'Enter', code: 'Enter' });
  assert.equal(openClicked, 0, 'Enter on launcher must be ignored during Meditation');

  fireKey({ key: 'Escape', code: 'Escape' });
  assert.equal(ctx.clock.getState().breathOn, false);
  assert.equal(window.document.body.classList.contains('launcher-meditation'), false);
  assert.equal(medBtn.classList.contains('active'), false);
  assert.equal(medBtn.getAttribute('aria-pressed'), 'false');

  fireKey({ key: 'M', code: 'KeyM', shiftKey: true });
  assert.equal(ctx.clock.getState().breathOn, true);
  assert.equal(window.document.body.classList.contains('launcher-meditation'), true);

  fireKey({ key: 'M', code: 'KeyM', shiftKey: true });
  assert.equal(ctx.clock.getState().breathOn, false);
  assert.equal(window.document.body.classList.contains('launcher-meditation'), false);

  // Hiding launcher clears launcher-meditation class on syncAmbientClockShell
  ctx.clock.setClockBreath(true, false);
  assert.equal(window.document.body.classList.contains('launcher-meditation'), true);
  launcher.classList.add('hidden');
  ctx.clock.syncAmbientClockShell();
  assert.equal(window.document.body.classList.contains('launcher-meditation'), false);
});

test('[beta/index.html] toast recall dot and T hotkey replay only important notices with age prefix', () => {
  const { window, advanceTime } = loadPlayerModule('beta/index.html');
  window.HTMLElement = class HTMLElement {};
  const makeEl = () => {
    const cls = new Set();
    const attrs = new Map();
    const listeners = new Map();
    return {
      textContent: '',
      onclick: null,
      children: [],
      classList: {
        add: (...ks) => ks.forEach((k) => cls.add(k)),
        remove: (...ks) => ks.forEach((k) => cls.delete(k)),
        toggle: (k, f) => (f === undefined ? (cls.has(k) ? (cls.delete(k), false) : (cls.add(k), true)) : (f ? cls.add(k) : cls.delete(k), Boolean(f))),
        contains: (k) => cls.has(k)
      },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => attrs.get(k) ?? null,
      addEventListener: (t, fn) => { if (!listeners.has(t)) listeners.set(t, []); listeners.get(t).push(fn); },
      emit: (t) => { for (const fn of listeners.get(t) || []) fn({ stopPropagation() {}, preventDefault() {} }); }
    };
  };

  const toastEl = makeEl();
  const recallDotEl = makeEl();
  let allowDot = true;
  const toastApi = window.TapeBeta.ui.createToast(toastEl, {
    recallDotEl,
    canShowRecallDot: () => allowDot
  });

  // 1. Ephemeral toasts do NOT show the recall dot or become recallable
  toastApi.showToast('Volume: 80%', 1000);
  advanceTime(1000);
  assert.equal(recallDotEl.classList.contains('show'), false);
  assert.equal(toastApi.replayLastToast(), false);

  // 2. Missed reminder firing while tab is hidden shows the dot on return
  window.document.hidden = true;
  toastApi.showToast('Drink water', 2000, { recallable: true });
  advanceTime(2000);
  assert.equal(recallDotEl.classList.contains('show'), false);
  window.document.hidden = false;
  toastApi.onToastHostVisible();
  assert.equal(recallDotEl.classList.contains('show'), true);
  assert.equal(recallDotEl.getAttribute('aria-hidden'), 'false');

  // 3. Recallable Away notice shows dot for 30s; ephemeral toast does not clobber it
  toastApi.showToast('Away · 25m', 1500, { recallable: true });
  assert.equal(recallDotEl.classList.contains('show'), false);
  advanceTime(1500);
  assert.equal(recallDotEl.classList.contains('show'), true);
  toastApi.showToast('Timer: Off', 1000);
  assert.equal(recallDotEl.classList.contains('show'), false);
  advanceTime(1000);
  assert.equal(recallDotEl.classList.contains('show'), true, 'Ephemeral toast must restore pending recall dot');
  advanceTime(29000);
  assert.equal(recallDotEl.classList.contains('show'), false, 'Recall dot expires after 30s window');

  // 4. Replaying 10m later shows relative age prefix and ignores ephemeral toasts
  advanceTime(10 * 60 * 1000 - 30000);
  recallDotEl.emit('click');
  assert.equal(toastEl.classList.contains('show'), true);
  assert.equal(toastEl.textContent, '10m ago: Away · 25m');

  // 5. Pressing replay again while replay toast is showing steps to earlier important notice
  assert.equal(toastApi.replayLastToast(), true);
  assert.match(toastEl.textContent, /^\d+m ago: Drink water$/);
  advanceTime(3300);
  assert.equal(toastEl.classList.contains('show'), false);
  assert.equal(recallDotEl.classList.contains('show'), false);

  // 6. Suppressed in Meditation / Zen Mode
  allowDot = false;
  toastApi.showToast('Session skipped: folder changed', 1000, { recallable: true });
  advanceTime(1000);
  assert.equal(recallDotEl.classList.contains('show'), false);
  allowDot = true;

  // 7. Does not clobber an active interactive toast
  toastEl.classList.add('interactive', 'show');
  assert.equal(toastApi.replayLastToast(), false);
  toastEl.classList.remove('interactive', 'show');

  // 8. Hotkey T replays in both Player Mode and Jam Mode; Shift+T still toggles Chime
  const keyListeners = [];
  const origAdd = window.addEventListener;
  window.addEventListener = (t, fn) => { if (t === 'keydown') keyListeners.push(fn); return origAdd?.(t, fn); };
  const clsStub = () => ({ contains: (k) => k === 'open' && isJamOpen, add() {}, remove() {} });
  let isJamOpen = false;
  let replays = 0;
  let chimes = 0;
  const hidden = { classList: { contains: () => true } };
  const closed = { classList: { contains: () => false } };
  window.TapeBeta.hotkeys.bindHotkeys({
    el: { launcher: hidden, jamOverlay: { classList: clsStub() }, obsPopup: closed, qrPopup: closed, pastePrompt: closed, plSheet: closed, aboutSheet: closed, hotkeysSheet: closed, infoSheet: closed },
    getState: () => ({ clock: {} }),
    actions: {
      replayLastToast: () => { replays++; },
      toggleChimeMode: () => { chimes++; }
    }
  });
  const fireKey = (shiftKey) => {
    for (const fn of keyListeners) {
      fn({ code: 'KeyT', key: shiftKey ? 'T' : 't', metaKey: false, ctrlKey: false, altKey: false, shiftKey, repeat: false, preventDefault() {} });
    }
  };
  fireKey(false);
  assert.equal(replays, 1);
  assert.equal(chimes, 0);
  fireKey(true);
  assert.equal(chimes, 1);
  isJamOpen = true;
  fireKey(false);
  assert.equal(replays, 2);
});

test('[beta/index.html] modeBtn hold-and-drag opens #radioOffsetPop in Radio mode and adjusts offset in 50ms steps', async () => {
  const { api, window, advanceTime } = loadPlayerModule('beta/index.html');
  window.Element = class Element {};
  window.HTMLElement = class HTMLElement extends window.Element {};
  const noop = () => {};
  const toasts = [];
  const savedOffsets = [];
  let lastSeek = null;

  const modeBtnListeners = new Map();
  const origAdd = api.el.modeBtn.addEventListener?.bind(api.el.modeBtn);
  api.el.modeBtn.addEventListener = (t, fn) => {
    if (!modeBtnListeners.has(t)) modeBtnListeners.set(t, []);
    modeBtnListeners.get(t).push(fn);
    return origAdd?.(t, fn);
  };
  api.el.modeBtn.getBoundingClientRect = () => ({ left: 300, width: 40, top: 500, bottom: 540, right: 340, height: 40 });
  api.el.modeBtn.setPointerCapture = noop;
  api.el.modeBtn.releasePointerCapture = noop;
  const emitModeBtn = async (t, ev = {}) => {
    const e = { pointerId: 1, button: 0, clientX: 320, clientY: 520, type: t, preventDefault() {}, stopPropagation() {}, ...ev };
    for (const fn of modeBtnListeners.get(t) || []) await fn(e);
  };

  const state = {
    mode: 0,
    radioOn: false,
    loopOn: false,
    shuffleOn: false,
    curSpeed: 1,
    curIdx: 0,
    seeking: false,
    radioOffsetMs: 0,
    progressCache: { t1: { t: 10 } },
    tracks: [{ id: 't1', duration: 100 }],
    trackIndexById: { t1: 0 },
    initSnapshot: { ts: 1000, active_track: 't1', tracks: { t1: 10 } }
  };
  api.el.audio.src = 'blob:t1';
  api.el.audio.paused = false;

  const toastApi = window.TapeBeta.ui.createToast(api.el.toast);
  assert.equal(toastApi.showSliderToast, undefined);

  const lib = {
    savePrefs: noop,
    persistCurrentProgress: noop,
    getRadioRefTs: () => 1000,
    getInitTrackOffset: () => 10,
    resolveEffectivePos: (baseT, dur, _ts, opts) => {
      const off = (opts && opts.useDeviceOffset === false) ? 0 : (state.radioOffsetMs / 1000);
      return ((baseT + off) % dur + dur) % dur;
    },
    saveRadioOffset: (val) => {
      const next = Math.max(-2000, Math.min(2000, Math.round(val)));
      state.radioOffsetMs = next;
      savedOffsets.push(next);
    }
  };
  const ctx = {
    el: api.el,
    ICONS: { prev: '', rew: '', next: '', ffwd: '', dice: '', radio: '' },
    MODES: { MODE_NORMAL: 0, MODE_RANDOM_PLUS: 1, MODE_RADIO: 2 },
    state,
    ui: {
      setTip: noop,
      bindTooltips: noop,
      closeQrPopup: noop,
      renderQrPopup: noop,
      getCurrentQrLink: () => '',
      showToast: (msg, ms) => { toasts.push(msg); toastApi.showToast(msg, ms); }
    },
    gestures: { bindVolumeControl: noop, bindPlaySpeedMenu: noop, bindSheetSleepBar: noop, bindStepSeek: noop },
    sound: { setBgNoise: noop, toggleAllAmbient: noop, cycleSpatialMode: noop, toggleEqBypass: noop, resumeSpatialIfActive: noop, onMainAudioPlay: noop, onMainAudioPause: noop },
    player: {
      getTrackDuration: () => 100,
      applySeekSec: (sec) => { lastSeek = sec; api.el.audio.currentTime = sec; },
      renderCurTime: noop,
      renderDuration: noop,
      syncLayout: noop,
      setMinimalView: noop,
      toggleMinimalPin: noop,
      toggleDeckInfo: noop,
      setSpeed: noop,
      updatePlayUI: noop,
      syncMediaPosition: noop,
      pickRandomTrackAndPos: noop
    },
    playlist: { updatePlaylistExpandUI: noop, updateHideInactiveUI: noop, updatePlaylistItem: noop },
    clock: { bindEvents: noop, getState: () => ({ analogClockOn: false, purrCatVisible: false, calendarOn: false, breathOn: false }), syncCompactClockSlot: noop },
    obsidian: { bindEvents: noop },
    library: lib,
    setSheets: noop
  };
  ctx.modes = window.TapeBeta.modes.createModesController(ctx);
  window.TapeBeta.events.bindEvents(ctx);
  window.TapeBeta.mediaEvents?.bindMediaEvents?.(ctx);

  // 1. Turning Radio ON shows a plain non-interactive toast; onplay does not trigger a slider toast
  await emitModeBtn('click');
  assert.equal(state.mode, 2);
  assert.equal(state.radioOn, true);
  assert.equal(toasts.at(-1), 'Radio · 0ms');
  assert.equal(api.el.toast.classList.contains('interactive'), false);
  api.el.audio.onplay?.();
  advanceTime(1000);
  assert.equal(api.el.toast.classList.contains('interactive'), false);

  // 2. Holding #modeBtn (380ms) in Radio mode opens #radioOffsetPop; dragging adjusts offset in 50ms steps and persists on release
  await emitModeBtn('pointerdown', { clientX: 320, clientY: 520 });
  advanceTime(380);
  assert.equal(api.el.radioOffsetPop.classList.contains('open'), true);
  assert.equal(api.el.radioOffsetPop.style.left, '320px');
  assert.equal(api.el.radioOffsetPop.style.top, '486px');

  // dx = +28 -> adjDx = +20 -> round(20 / 4) * 50 = +250ms
  await emitModeBtn('pointermove', { clientX: 348, clientY: 520 });
  assert.equal(state.radioOffsetMs, 250);
  assert.equal(savedOffsets.length, 0);
  assert.ok(Math.abs(lastSeek - 10.25) < 0.005);
  assert.equal(api.el.radioOffsetThumb.style.left, '50%');
  assert.equal(toasts.at(-1), 'Radio · +250ms');

  await emitModeBtn('pointerup', { clientX: 348, clientY: 520 });
  assert.equal(api.el.radioOffsetPop.classList.contains('open'), false);
  assert.equal(state.mode, 2);
  assert.equal(savedOffsets.at(-1), 250);
  advanceTime(0);

  // 3. Holding #modeBtn in Radio mode and releasing without dragging closes #radioOffsetPop and stays in Radio mode
  await emitModeBtn('pointerdown', { clientX: 320, clientY: 520 });
  advanceTime(380);
  assert.equal(api.el.radioOffsetPop.classList.contains('open'), true);
  await emitModeBtn('pointerup', { clientX: 320, clientY: 520 });
  assert.equal(api.el.radioOffsetPop.classList.contains('open'), false);
  assert.equal(state.mode, 2);
  advanceTime(0);

  // 4. Clicking #modeBtn exits Radio; holding #modeBtn in Normal mode switches directly to Random+ without opening #radioOffsetPop
  await emitModeBtn('click'); // Radio -> Normal
  assert.equal(state.mode, 0);
  await emitModeBtn('pointerdown', { clientX: 320, clientY: 520 });
  advanceTime(380);
  assert.equal(api.el.radioOffsetPop.classList.contains('open'), false);
  assert.equal(state.mode, 1);
  await emitModeBtn('pointerup', { clientX: 320, clientY: 520 });
  assert.equal(state.mode, 1);
});

test('[beta/index.html] v3 tape_prefs migrates v2.1 flat prefs + legacy keys and round-trips #p= URL sharing', () => {
  const { api, window } = loadPlayerModule('beta/index.html');
  window.Element = class Element {};
  const noop = () => {};
  const toasts = [];
  let ttsCalls = 0;
  let pastePromptCalls = 0;
  let qrRenderedLink = '';

  // 1. Legacy v2.1 flat tape_prefs + tape_obsidian + tape_timer_notes migrate cleanly on loadPrefs()
  window.localStorage.setItem('tape_prefs', JSON.stringify({
    beta: true,
    vol: 0.65,
    mode: 2,
    shuffle: true,
    loop: true,
    chime: true,
    noise: true,
    noiseVol: 0.45,
    ambient: { purr: { on: true, vol: 0.6 }, fire: { on: false, vol: 0.25 } },
    spatial: 2,
    balance: -0.25,
    eq: [0.3, -0.4],
    minimal: true,
    minimalPinned: true,
    appClean: true,
    clock: true,
    cal: true,
    oneHand: true,
    radioOffset: -150,
    bgLastColor: 28,
    bgMode: 'lamp'
  }));
  window.localStorage.setItem('tape_obsidian', JSON.stringify({ note: 'Inbox', heading: 'Audio' }));
  window.localStorage.setItem('tape_timer_notes', JSON.stringify(['Tea', 'Stretch']));

  const state = {
    curVolume: 1,
    isMuted: false,
    preMuteVol: 1,
    mode: 0,
    radioOn: false,
    shuffleOn: false,
    loopOn: false,
    chimeOn: false,
    bgNoiseOn: false,
    bgNoiseVol: 0.35,
    ambient: { purr: { on: false, vol: 0.35 }, fire: { on: false, vol: 0.35 } },
    spatialMode: 0,
    audioBalance: 0,
    eqX: 0,
    eqY: 0,
    minimalView: false,
    minimalPinned: false,
    appClean: false,
    initClockPref: false,
    initCalPref: false,
    initOneHandPref: false,
    radioOffsetMs: 0,
    bgLastColorHue: null,
    bgMode: 'color',
    obsidian: null,
    savedTimerNotes: [],
    tracks: []
  };
  const clockState = { analogClockOn: false, calendarOn: false, oneHandOn: false };
  const ctx = {
    el: api.el,
    KEYS: { prefs: 'tape_prefs', obsidian: 'tape_obsidian', timerNotes: 'tape_timer_notes' },
    ALLOWED_EXTS: new Set(['mp3']),
    MODES: { MODE_NORMAL: 0, MODE_RANDOM_PLUS: 1, MODE_RADIO: 2 },
    state,
    ui: {
      setTip: noop,
      showToast: (m) => toasts.push(m),
      syncBgColor: noop,
      renderQrPopup: (link) => { qrRenderedLink = link; },
      closeQrPopup: noop,
      getCurrentQrLink: () => qrRenderedLink
    },
    clock: {
      getState: () => clockState,
      getSavedTimerNotes: () => state.savedTimerNotes,
      setAnalogClock: (v) => { clockState.analogClockOn = Boolean(v); },
      setCalendarScale: (v) => { clockState.calendarOn = Boolean(v); },
      setOneHandClock: (v) => { clockState.oneHandOn = Boolean(v); }
    },
    obsidian: {
      getObsidianConfig: () => state.obsidian,
      loadObsidianConfig: noop
    },
    sound: {
      setSpatialMode: (m) => { state.spatialMode = m; },
      setAudioBalance: (b) => { state.audioBalance = b; },
      setEq: (x, y) => { state.eqX = x; state.eqY = y; },
      syncBgNoiseVolume: noop,
      scheduleHalfHourChime: noop
    },
    player: {
      setVolume: (v) => { state.curVolume = v; },
      setMinimalView: (v) => { state.minimalView = Boolean(v); },
      renderDuration: noop
    },
    modes: {
      syncAudioLoopToRadio: noop,
      updateModeAndShuffleUI: noop
    },
    tts: {
      looksLikeSessionHash: () => false,
      speakText: () => { ttsCalls++; return true; }
    }
  };
  ctx.library = window.TapeBeta.library.createLibraryController(ctx);
  ctx.library.openPastePrompt = () => { pastePromptCalls++; return true; };

  ctx.library.loadPrefs();
  assert.equal(state.curVolume, 0.65);
  assert.equal(state.mode, 2);
  assert.equal(state.shuffleOn, true);
  assert.equal(state.loopOn, true);
  assert.equal(state.chimeOn, true);
  assert.equal(state.bgNoiseOn, true);
  assert.equal(state.bgNoiseVol, 0.45);
  assert.equal(state.ambient.purr.on, true);
  assert.equal(state.ambient.purr.vol, 0.6);
  assert.equal(state.spatialMode, 2);
  assert.equal(state.audioBalance, -0.25);
  assert.equal(state.eqX, 0.3);
  assert.equal(state.eqY, -0.4);
  assert.equal(state.minimalView, true);
  assert.equal(state.minimalPinned, true);
  assert.equal(state.appClean, true);
  assert.equal(state.initClockPref, true);
  assert.equal(state.initCalPref, true);
  assert.equal(state.initOneHandPref, true);
  assert.equal(state.radioOffsetMs, -150);
  assert.equal(state.bgLastColorHue, 28);
  assert.equal(state.bgMode, 'lamp');
  assert.equal(state.obsidian?.note, 'Inbox');
  assert.equal(state.obsidian?.heading, 'Audio');
  assert.equal(state.savedTimerNotes.join(','), 'Tea,Stretch');

  // Saving writes v3 nested schema, keeps top-level beta, and deletes legacy obsidian/timer_notes keys
  clockState.analogClockOn = true;
  clockState.calendarOn = true;
  clockState.oneHandOn = true;
  ctx.library.savePrefs();
  const savedV3 = JSON.parse(window.localStorage.getItem('tape_prefs'));
  assert.equal(savedV3.beta, true);
  assert.equal(savedV3.view?.mode, 0);
  assert.equal(savedV3.view?.clean, true);
  assert.equal(savedV3.view?.bg, 'lamp');
  assert.equal(savedV3.view?.bgHue, 28);
  assert.equal(savedV3.clock?.on, true);
  assert.equal(savedV3.clock?.cal, true);
  assert.equal(savedV3.clock?.oneHand, true);
  assert.equal(savedV3.clock?.chime, true);
  assert.deepEqual(savedV3.clock?.notes, ['Tea', 'Stretch']);
  assert.equal(savedV3.ambient?.noise?.on, true);
  assert.equal(savedV3.ambient?.noise?.vol, 0.45);
  assert.equal(savedV3.ambient?.purr?.on, true);
  assert.equal(savedV3.obsidian?.note, 'Inbox');
  assert.equal(savedV3.obsidian?.heading, 'Audio');
  assert.equal(savedV3.audio?.vol, 0.65);
  assert.deepEqual(savedV3.audio?.eq, [0.3, -0.4]);
  assert.equal(savedV3.playback?.radioOffset, -150);
  assert.equal(window.localStorage.getItem('tape_obsidian'), null);
  assert.equal(window.localStorage.getItem('tape_timer_notes'), null);

  // 2. buildPrefsBase64() uses compact 1-char keys, 1/0 booleans, and ambient tuples (excluding beta),
  //    while parseRawPrefsBase64() unpacks to full v3 JSON, accepts readable v3 JSON, and rejects #s= hashes
  const prefsB64 = ctx.library.buildPrefsBase64();
  const rawCompactJson = api.decodeBase64Url(prefsB64);
  const rawCompactObj = JSON.parse(rawCompactJson);
  assert.doesNotMatch(rawCompactJson, /\b(true|false)\b/);
  assert.equal('beta' in rawCompactObj, false);
  assert.equal(rawCompactObj.v?.m, 0);
  assert.equal(rawCompactObj.v?.c, 1);
  assert.equal(rawCompactObj.c?.o, 1);
  assert.equal(rawCompactObj.c?.['1'], 1);
  assert.deepEqual(rawCompactObj.m?.n, [1, 0.45]);
  assert.deepEqual(rawCompactObj.m?.f, [0, 0.25]);
  assert.equal(rawCompactObj.o?.n, 'Inbox');
  assert.equal(rawCompactObj.a?.v, 0.65);
  assert.equal(rawCompactObj.p?.r, -150);

  const decoded = window.TapeBeta.prefs.parseRawPrefsBase64(`https://example.com/beta/#p=${prefsB64}`);
  assert.ok(decoded);
  assert.equal('beta' in decoded, false);
  assert.equal(decoded.view?.mode, 0);
  assert.equal(decoded.clock?.on, true);
  assert.equal(decoded.ambient?.noise?.on, true);
  assert.equal(decoded.ambient?.fire?.on, undefined);
  assert.equal(decoded.ambient?.fire?.vol, 0.25);
  assert.equal(decoded.obsidian?.note, 'Inbox');
  assert.equal(decoded.audio?.eq?.join(','), '0.3,-0.4');
  assert.equal(decoded.playback?.radioOffset, -150);

  // Readable unminified v3 JSON in #p= is still accepted
  const readableB64 = api.encodeBase64Url(JSON.stringify({ view: { mode: 1, clean: true } }));
  const decodedReadable = window.TapeBeta.prefs.parseRawPrefsBase64(`https://example.com/beta/#p=${readableB64}`);
  assert.equal(decodedReadable?.view?.mode, 1);
  assert.equal(decodedReadable?.view?.clean, true);

  const sessionB64 = window.TapeBeta.session.encodeInitSnapshotB64({ ts: 1000, active_track: 't1', tracks: { t1: 12 } });
  assert.equal(window.TapeBeta.prefs.parseRawPrefsBase64(`https://example.com/beta/#s=${sessionB64}`), null);

  // 3. consumeUrlHashPrefs() merges clock.notes without duplicates, preserves #s=..., and keeps localStorage human-readable
  state.savedTimerNotes = ['Local', 'tea'];
  state.minimalView = false;
  state.minimalPinned = false;
  state.appClean = false;
  state.bgMode = 'color';
  const origReplace = window.history.replaceState;
  let replacedUrl = '';
  window.history.replaceState = (_s, _t, u) => { replacedUrl = u; window.location.hash = u.includes('#') ? u.slice(u.indexOf('#')) : ''; };
  window.location.hash = `#s=${sessionB64}&p=${prefsB64}`;
  assert.equal(ctx.library.consumeUrlHashPrefs({ applyRuntime: true, persist: true }), true);
  assert.equal(state.minimalView, true);
  assert.equal(state.minimalPinned, true);
  assert.equal(state.appClean, true);
  assert.equal(state.bgMode, 'lamp');
  assert.equal(state.savedTimerNotes.join(','), 'Local,tea,Stretch');
  const storedAfterImport = JSON.parse(window.localStorage.getItem('tape_prefs'));
  assert.equal(storedAfterImport.view?.clean, true);
  assert.equal(storedAfterImport.clock?.on, true);
  assert.equal(storedAfterImport.ambient?.noise?.on, true);
  assert.equal(replacedUrl.includes(`#s=${sessionB64}`), true);
  assert.equal(replacedUrl.includes('p='), false);
  window.history.replaceState = origReplace;

  // 4. App QR shows Share prefs button and opens Prefs QR with #p=... link;
  //    handlePastedText & takeUrlHashPrefs open #prefsPrompt with per-section checkboxes
  const secItems = ['view', 'clock', 'ambient', 'obsidian', 'audio', 'playback'].map((sec) => {
    const chk = { checked: true, value: sec };
    return {
      sec,
      chk,
      style: { display: '' },
      getAttribute: (k) => (k === 'data-pref-sec' ? sec : null),
      querySelector: (sel) => (sel === 'input[type="checkbox"]' ? chk : null)
    };
  });
  api.el.prefsCheckGrid.querySelectorAll = (sel) => (sel === '[data-pref-sec]' ? secItems : []);

  const shareIo = window.TapeBeta.shareIo.bindShareAndLifecycleEvents(ctx);
  const etherSources = [];
  window.TapeBeta.openEtherSource = (url) => { etherSources.push(url); return true; };
  assert.equal(shareIo.handlePastedText('https://radio.example/live'), true);
  assert.deepEqual(etherSources, ['https://radio.example/live']);
  assert.equal(shareIo.handlePastedText(`https://example.com/beta/#s=${sessionB64}`), true);
  assert.equal(pastePromptCalls, 1);
  assert.equal(shareIo.handlePastedText('A short passage to read aloud.'), true);
  assert.equal(ttsCalls, 1);
  assert.equal(etherSources.length, 1);
  pastePromptCalls = 0;
  ttsCalls = 0;
  shareIo.openAppQrPopup();
  assert.equal(api.el.qrSharePrefsBtn.style.display, '');
  shareIo.openPrefsQrPopup();
  assert.equal(api.el.qrPopupTitle.textContent, 'Prefs QR');
  assert.equal(qrRenderedLink.includes('#p='), true);
  assert.equal(api.el.qrActionsRow.style.display, 'none');

  // Paste opens #prefsPrompt without mutating prefs or calling TTS/session prompt
  state.appClean = false;
  state.curVolume = 0.22;
  state.radioOffsetMs = 500;
  assert.equal(shareIo.handlePastedText(qrRenderedLink), true);
  assert.equal(api.el.prefsPrompt.classList.contains('open'), true);
  assert.equal(state.appClean, false);
  assert.equal(ttsCalls, 0);
  assert.equal(pastePromptCalls, 0);
  assert.equal(etherSources.length, 1);

  // Cancel leaves local prefs untouched
  shareIo.closePrefsPrompt();
  assert.equal(api.el.prefsPrompt.classList.contains('open'), false);
  assert.equal(state.appClean, false);

  // Re-open with a partial link (only view + obsidian): only those checkboxes are visible
  const partialB64 = api.encodeBase64Url(JSON.stringify({ v: { c: 1 }, o: { n: 'Daily' } }));
  assert.equal(shareIo.handlePastedText(`https://example.com/beta/#p=${partialB64}`), true);
  const visSecs = secItems.filter((it) => it.style.display !== 'none').map((it) => it.sec);
  assert.deepEqual(visSecs, ['view', 'obsidian']);
  shareIo.closePrefsPrompt();

  // Apply full link with audio & playback unchecked -> imports view/clock/ambient/obsidian, preserves local audio/playback
  assert.equal(shareIo.handlePastedText(qrRenderedLink), true);
  for (const it of secItems) {
    if (it.sec === 'audio' || it.sec === 'playback') it.chk.checked = false;
  }
  assert.equal(shareIo.applyPendingPrefsPrompt(), true);
  assert.equal(api.el.prefsPrompt.classList.contains('open'), false);
  assert.equal(state.appClean, true);
  assert.equal(state.obsidian?.note, 'Inbox');
  assert.equal(state.curVolume, 0.22);
  assert.equal(state.radioOffsetMs, 500);
  assert.equal(toasts.at(-1), 'Prefs applied');

  // takeUrlHashPrefs extracts #p= while preserving #s= for launcher prompt
  window.history.replaceState = (_s, _t, u) => { replacedUrl = u; window.location.hash = u.includes('#') ? u.slice(u.indexOf('#')) : ''; };
  window.location.hash = `#s=${sessionB64}&p=${prefsB64}`;
  const hashPrefs = ctx.library.takeUrlHashPrefs();
  assert.ok(hashPrefs);
  assert.equal(replacedUrl.includes(`#s=${sessionB64}`), true);
  assert.equal(replacedUrl.includes('p='), false);
  shareIo.openPrefsPrompt(hashPrefs);
  assert.equal(api.el.prefsPrompt.classList.contains('open'), true);
  shareIo.closePrefsPrompt();
  window.history.replaceState = origReplace;

  // 5. All-default prefs omit every group (deleting tape_prefs when beta is absent),
  //    and scalar ambient flag m.p = 1 round-trips as purr ON at default vol 0.35 while resetting omitted layers
  window.localStorage.removeItem('tape_prefs');
  Object.assign(state, {
    curVolume: 1,
    isMuted: false,
    preMuteVol: 1,
    mode: 0,
    radioOn: false,
    shuffleOn: false,
    loopOn: false,
    chimeOn: false,
    bgNoiseOn: false,
    bgNoiseVol: 0.35,
    spatialMode: 0,
    audioBalance: 0,
    eqX: 0,
    eqY: 0,
    minimalView: false,
    minimalPinned: false,
    appClean: false,
    radioOffsetMs: 0,
    bgLastColorHue: null,
    bgMode: 'color',
    obsidian: null,
    savedTimerNotes: []
  });
  state.ambient.purr = { on: false, vol: 0.35 };
  state.ambient.fire = { on: false, vol: 0.35 };
  clockState.analogClockOn = false;
  clockState.calendarOn = false;
  clockState.oneHandOn = false;
  assert.equal(Object.keys(ctx.library.buildPrefsObject({ includeBeta: true })).length, 0);
  ctx.library.savePrefs();
  assert.equal(window.localStorage.getItem('tape_prefs'), null);

  const emptyPrefs = window.TapeBeta.prefs.parseRawPrefsBase64(`#p=${api.encodeBase64Url('{}')}`);
  assert.equal(Object.keys(emptyPrefs).length, 0);

  state.ambient.purr = { on: true, vol: 0.35 };
  state.ambient.fire = { on: true, vol: 0.8 };
  const sparseB64 = ctx.library.buildPrefsBase64();
  const sparseRaw = JSON.parse(api.decodeBase64Url(sparseB64));
  assert.equal(sparseRaw.m?.p, 1);
  assert.equal(sparseRaw.v, undefined);
  assert.equal(sparseRaw.a, undefined);
  state.ambient.purr = { on: false, vol: 0.9 };
  state.bgNoiseOn = true;
  state.bgNoiseVol = 0.7;
  ctx.library.applyImportedPrefs(window.TapeBeta.prefs.parseRawPrefsBase64(`#p=${sparseB64}`));
  assert.equal(state.ambient.purr.on, true);
  assert.equal(state.ambient.purr.vol, 0.35);
  assert.equal(state.bgNoiseOn, false);
  assert.equal(state.bgNoiseVol, 0.35);

  // 6. All three view.mode values (0 = minimalPinned, 1 = minimal, 2 = cassette default/omitted) round-trip cleanly
  state.minimalView = true;
  state.minimalPinned = false;
  const minB64 = ctx.library.buildPrefsBase64();
  assert.equal(JSON.parse(api.decodeBase64Url(minB64)).v?.m, 1);
  ctx.library.applyImportedPrefs(window.TapeBeta.prefs.parseRawPrefsBase64(`#p=${minB64}`));
  assert.equal(state.minimalView, true);
  assert.equal(state.minimalPinned, false);

  state.minimalView = true;
  state.minimalPinned = true;
  const pinB64 = ctx.library.buildPrefsBase64();
  assert.equal(JSON.parse(api.decodeBase64Url(pinB64)).v?.m, 0);
  ctx.library.applyImportedPrefs(window.TapeBeta.prefs.parseRawPrefsBase64(`#p=${pinB64}`));
  assert.equal(state.minimalView, true);
  assert.equal(state.minimalPinned, true);

  state.minimalView = false;
  state.minimalPinned = false;
  const casB64 = ctx.library.buildPrefsBase64();
  assert.equal(JSON.parse(api.decodeBase64Url(casB64)).v?.m, undefined);
  state.minimalView = true;
  state.minimalPinned = true;
  ctx.library.applyImportedPrefs(window.TapeBeta.prefs.parseRawPrefsBase64(`#p=${casB64}`));
  assert.equal(state.minimalView, false);
  assert.equal(state.minimalPinned, false);
});

test('[beta/index.html] findActiveTimestampEl selects largest timestamp <= curSec + 0.5 and sheets.css styles active-ts', () => {
  const { window } = loadPlayerModule('beta/index.html');
  const { findActiveTimestampEl } = window.TapeBeta.markdown;
  const makeBtn = (sec, label) => ({
    label,
    getAttribute: (k) => (k === 'data-sec' ? String(sec) : null)
  });
  const btns = [
    makeBtn(120, '2:00'),
    makeBtn(0, '0:00'),
    makeBtn(60, '1:00-a'),
    makeBtn(60, '1:00-b'),
    makeBtn(300, '5:00')
  ];
  const container = { querySelectorAll: (sel) => (sel === '.md-ts-btn' ? btns : []) };

  assert.equal(findActiveTimestampEl(container, 0)?.label, '0:00');
  assert.equal(findActiveTimestampEl(container, 59.6)?.label, '1:00-a', 'respects +0.5s tolerance and keeps first on tie');
  assert.equal(findActiveTimestampEl(container, 119)?.label, '1:00-a');
  assert.equal(findActiveTimestampEl(container, 120)?.label, '2:00');
  assert.equal(findActiveTimestampEl(container, 400)?.label, '5:00');
  assert.equal(findActiveTimestampEl(container, -1), null);
  assert.equal(findActiveTimestampEl({ querySelectorAll: () => [makeBtn(30, '0:30')] }, 10), null);
  assert.equal(findActiveTimestampEl(null, 10), null);

  const sheetsCss = readRepoFile('beta/css/sheets.css');
  assert.match(sheetsCss, /\.md-ts-btn\.active-ts\s*\{/);
  assert.match(sheetsCss, /\.md-ts-btn\.clean-idx\s*\{/);

  // applyAboutCleanTimestamps numbers independently per .about-sec and restores on false
  const { applyAboutCleanTimestamps } = window.TapeBeta.markdown;
  const makeSec = () => ({ classList: { contains: (k) => k === 'about-sec' }, parentElement: null });
  const makeTs = (sec, text, parent) => {
    const attrs = new Map([['data-sec', String(sec)]]);
    const cls = new Set();
    return {
      textContent: text,
      parentElement: parent,
      getAttribute: (k) => attrs.get(k) ?? null,
      setAttribute: (k, v) => attrs.set(k, String(v)),
      removeAttribute: (k) => attrs.delete(k),
      classList: { add: (k) => cls.add(k), remove: (k) => cls.delete(k), contains: (k) => cls.has(k) }
    };
  };
  const secA = makeSec();
  const secB = makeSec();
  const smallBtns = [makeTs(0, '00:00', secA), makeTs(60, '01:00', secA), makeTs(120, '02:00', secA)];
  const largeBtns = Array.from({ length: 10 }, (_, i) => makeTs(i * 60, `0${i}:00`, secB));
  const root = { querySelectorAll: (sel) => (sel === '.md-ts-btn' ? [...smallBtns, ...largeBtns] : []) };
  secA.parentElement = root;
  secB.parentElement = root;

  applyAboutCleanTimestamps(root, true);
  assert.deepEqual(smallBtns.map((b) => b.textContent), ['1', '2', '3']);
  assert.deepEqual(largeBtns.map((b) => b.textContent), ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10']);
  assert.equal(smallBtns[1].classList.contains('clean-idx'), true);
  assert.equal(smallBtns[1].getAttribute('aria-label'), '01:00');
  assert.equal(smallBtns[1].getAttribute('data-sec'), '60');

  applyAboutCleanTimestamps(root, false);
  assert.deepEqual(smallBtns.map((b) => b.textContent), ['00:00', '01:00', '02:00']);
  assert.equal(largeBtns[9].textContent, '09:00');
  assert.equal(smallBtns[1].classList.contains('clean-idx'), false);
  assert.equal(smallBtns[1].getAttribute('aria-label'), null);
});

test('[beta/index.html] tapper overlay uses mod-10 pentatonic, vertical decimal abacus columns, /m /h /d rates, approx avg, tape_tapper persistence, two-tap reset, and mobile hint', () => {
  const html = readRepoFile('beta/index.html');
  const quickMatch = html.match(/id="launcherQuickBar"[\s\S]*?<\/div>/);
  assert.ok(quickMatch);
  const qh = quickMatch[0];
  assert.ok(qh.indexOf('id="launcherMeditationBtn"') < qh.indexOf('id="launcherTapperBtn"'), 'Expected #launcherTapperBtn after #launcherMeditationBtn');
  const infoMatch = html.match(/class="info-footer-left"[\s\S]*?<\/div>/);
  assert.ok(infoMatch);
  const ih = infoMatch[0];
  assert.ok(ih.indexOf('id="infoMeditationBtn"') < ih.indexOf('id="infoTapperBtn"'), 'Expected #infoTapperBtn after #infoMeditationBtn');
  assert.match(html, /id="tapperOverlay"/);

  const tapperSource = readRepoFile('beta/js/player/tapper.js');
  assert.doesNotMatch(tapperSource, /\bsetInterval\s*\(/, 'tapper.js must not use setInterval');
  assert.doesNotMatch(tapperSource, /\brequestAnimationFrame\s*\(/, 'tapper.js must not use requestAnimationFrame');

  const overlaysCss = readRepoFile('beta/css/overlays.css');
  assert.match(overlaysCss, /\.tapper-overlay\s*\{/);
  assert.match(overlaysCss, /\.tapper-exit-btn\s*\{\s*left:\s*36px;\s*\}/);
  assert.doesNotMatch(overlaysCss, /\.tapper-stats-btn\b/);
  assert.match(overlaysCss, /\.tapper-reset-btn\s*\{\s*right:\s*36px;\s*\}/);
  assert.match(overlaysCss, /\.tapper-reset-btn\.armed\s*\{/);
  assert.match(overlaysCss, /\.tapper-stats\s*\{/);
  assert.doesNotMatch(overlaysCss, /\.tapper-count\b/);
  assert.match(overlaysCss, /\.tapper-abacus\s*\{[^}]*flex-direction:\s*row-reverse;/);
  assert.match(overlaysCss, /\.tapper-col\s*\{[^}]*flex-direction:\s*column-reverse;/);
  assert.match(overlaysCss, /\.tapper-col-ones\s+\.tapper-unit\s*\{[^}]*border-radius:\s*999px;/);
  assert.match(overlaysCss, /\.tapper-unit\s*\{[^}]*var\(--place/);
  assert.match(overlaysCss, /body\.tapper-open\s+\.toast/);
  assert.ok(overlaysCss.includes('body.tapper-open .toast.show'));
  assert.ok(overlaysCss.includes(':not(.tapper-open):not(.launcher-meditation):has(.fullscreen-launcher:not(.hidden)) .toast'));
  assert.ok(overlaysCss.includes('body.tapper-open .toast-recall-dot'));
  assert.match(overlaysCss, /\.tapper-interval\s*\{/);
  assert.match(overlaysCss, /prefers-reduced-motion:\s*reduce/);

  const { window, advanceTime } = loadPlayerModule('beta/index.html');
  window.Element = class Element {};
  window.HTMLElement = class HTMLElement {};
  let coarse = false;
  window.matchMedia = (q) => ({ matches: q.includes('pointer: coarse') ? coarse : false });

  const {
    TAPPER_CYCLE,
    noteFreqForStep,
    computeAvgIntervalMs,
    formatTapperInterval,
    formatTapperElapsed,
    isTapperExpired,
    getVisibleTapperUnits,
    computeLiveRatePerSec,
    formatTapperRate,
    createTapperController
  } = window.TapeBeta.tapper;
  assert.equal(TAPPER_CYCLE, 10);

  // 1. 2-octave pentatonic scale ascends monotonically over 10 notes (C4 -> A5) and wraps mod 10
  const freqs = Array.from({ length: 10 }, (_, i) => noteFreqForStep(i));
  for (let i = 1; i < freqs.length; i++) {
    assert.ok(freqs[i] > freqs[i - 1], `note ${i} must be higher than note ${i - 1}`);
  }
  assert.ok(Math.abs(freqs[0] - 261.6256) < 0.05, 'step 0 is C4');
  assert.ok(Math.abs(freqs[5] - freqs[0] * 2) < 0.05, 'step 5 is C5 (half-ten octave jump)');
  assert.ok(Math.abs(noteFreqForStep(10) - freqs[0]) < 0.001, 'step 10 wraps to step 0');

  // 2. Tap rate: <2 taps => 0, computed strictly across taps with zero idle decay
  assert.equal(computeLiveRatePerSec(0, 0, 0), 0);
  assert.equal(computeLiveRatePerSec(1, 1000, 1000), 0);
  assert.ok(Math.abs(computeLiveRatePerSec(4, 0, 1500) - 2) < 0.001);
  assert.ok(Math.abs(computeLiveRatePerSec(3, 1000, 5000) - 0.5) < 0.001);

  // 3. Floored /m /h /d formatting: exact up to 100, then >100..>900, >1k..>900k, >1m..>900m
  assert.deepEqual({ ...formatTapperRate(0) }, { perMin: '0', perHour: '0', perDay: '0', activeUnit: 'd' });
  assert.deepEqual({ ...formatTapperRate(2) }, { perMin: '>100', perHour: '>7k', perDay: '>100k', activeUnit: 'm' });
  assert.deepEqual({ ...formatTapperRate(0.01) }, { perMin: '0', perHour: '36', perDay: '>800', activeUnit: 'h' });
  assert.deepEqual({ ...formatTapperRate(1 / 7200) }, { perMin: '0', perHour: '0', perDay: '12', activeUnit: 'd' });
  assert.equal(formatTapperRate(100 / 60).perMin, '100');
  assert.equal(formatTapperRate(101 / 60).perMin, '>100');
  assert.equal(formatTapperRate(250 / 60).perMin, '>200');
  assert.equal(formatTapperRate(999 / 60).perMin, '>900');
  assert.equal(formatTapperRate(1000 / 60).perMin, '>1k');
  assert.equal(formatTapperRate(10000 / 60).perMin, '>10k');
  assert.equal(formatTapperRate(25000 / 60).perMin, '>20k');
  assert.equal(formatTapperRate(150000 / 60).perMin, '>100k');
  assert.equal(formatTapperRate(250000 / 60).perMin, '>200k');
  assert.equal(formatTapperRate(950000 / 60).perMin, '>900k');
  assert.equal(formatTapperRate(1500000 / 60).perMin, '>1m');
  assert.equal(formatTapperRate(25000000 / 60).perMin, '>20m');
  assert.equal(formatTapperRate(250000000 / 60).perMin, '>200m');
  assert.equal(formatTapperRate(950000000 / 60).perMin, '>900m');
  const M = 60000;
  const H = 3600000;
  const D = 86400000;
  assert.equal(formatTapperElapsed(0), '—');
  assert.equal(formatTapperElapsed(5000), '<1m');
  assert.equal(formatTapperElapsed(M), '1m');
  assert.equal(formatTapperElapsed(9 * M + 59000), '9m');
  assert.equal(formatTapperElapsed(14 * M), '10m');
  assert.equal(formatTapperElapsed(25 * M), '20m');
  assert.equal(formatTapperElapsed(59 * M), '50m');
  assert.equal(formatTapperElapsed(60 * M), '1h');
  assert.equal(formatTapperElapsed(89 * M), '1h');
  assert.equal(formatTapperElapsed(90 * M), '1.5h');
  assert.equal(formatTapperElapsed(23 * H + 45 * M), '23.5h');
  assert.equal(isTapperExpired(0, D), false);
  assert.equal(isTapperExpired(1000, 1000 + D - 1), false);
  assert.equal(isTapperExpired(1000, 1000 + D), true);
  assert.equal(isTapperExpired(1000, 1000 + D + 5000), true);
  assert.deepEqual([...getVisibleTapperUnits(0)], ['m']);
  assert.deepEqual([...getVisibleTapperUnits(59 * M)], ['m']);
  assert.deepEqual([...getVisibleTapperUnits(H)], ['h', 'm']);
  assert.deepEqual([...getVisibleTapperUnits(H + 59 * M)], ['h', 'm']);
  assert.deepEqual([...getVisibleTapperUnits(2 * H)], ['h']);
  assert.deepEqual([...getVisibleTapperUnits(5 * H + 59 * M)], ['h']);
  assert.deepEqual([...getVisibleTapperUnits(6 * H)], ['d', 'h']);
  assert.deepEqual([...getVisibleTapperUnits(23 * H + 59 * M)], ['d', 'h']);

  // 4. Average interval human rounding & '~' approximation
  assert.equal(computeAvgIntervalMs(0, 0, 0), 0);
  assert.equal(computeAvgIntervalMs(1, 1000, 1000), 0);
  assert.equal(computeAvgIntervalMs(4, 0, 1500), 500);
  assert.equal(computeAvgIntervalMs(3, 0, 1000), 500);
  assert.equal(formatTapperInterval(0), '—');
  assert.equal(formatTapperInterval(420), '<1s');
  assert.equal(formatTapperInterval(42000), '42s');
  assert.equal(formatTapperInterval(60000), '1m');
  assert.equal(formatTapperInterval(75000), '~1m');
  assert.equal(formatTapperInterval(75 * 60000), '~1h');
  assert.equal(formatTapperInterval(90 * 60000), '1.5h');
  assert.equal(formatTapperInterval(95 * 60000), '~1.5h');

  // 5. Controller DOM, progressive abacus, mod-10 haptics, persistence, two-tap reset, mobile hint
  const makeNode = (tag = 'div') => {
    const cls = new Set();
    const attrs = new Map();
    const styleProps = new Map();
    const listeners = new Map();
    const node = {
      tagName: tag.toUpperCase(),
      className: '',
      id: '',
      textContent: '',
      innerHTML: '',
      children: [],
      style: {
        setProperty: (k, v) => styleProps.set(k, String(v)),
        getPropertyValue: (k) => styleProps.get(k) ?? ''
      },
      classList: {
        add: (...ks) => ks.forEach((k) => k.split(/\s+/).filter(Boolean).forEach((x) => cls.add(x))),
        remove: (...ks) => ks.forEach((k) => k.split(/\s+/).filter(Boolean).forEach((x) => cls.delete(x))),
        toggle: (k, f) => (f === undefined ? (cls.has(k) ? (cls.delete(k), false) : (cls.add(k), true)) : (f ? cls.add(k) : cls.delete(k), Boolean(f))),
        contains: (k) => cls.has(k)
      },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => attrs.get(k) ?? null,
      append: (...els) => { node.children.push(...els); },
      replaceChildren: (...els) => { node.children = [...els]; },
      addEventListener: (t, fn) => { if (!listeners.has(t)) listeners.set(t, []); listeners.get(t).push(fn); },
      emit: (t, ev = {}) => { for (const fn of listeners.get(t) || []) fn({ preventDefault() {}, stopPropagation() {}, ...ev }); }
    };
    return node;
  };
  const prevCreateEl = window.document.createElement;
  window.document.createElement = (tag) => makeNode(tag);

  const oscFreqs = [];
  const haptics = [];
  const toasts = [];
  window.navigator.vibrate = (p) => { haptics.push(p); return true; };
  const fakeAc = {
    state: 'running',
    currentTime: 0,
    destination: {},
    createOscillator: () => ({
      type: 'sine',
      frequency: { setValueAtTime: (f) => { oscFreqs.push(f); } },
      connect() {},
      start() {},
      stop() {}
    }),
    createGain: () => ({
      gain: {
        setValueAtTime() {},
        linearRampToValueAtTime() {},
        exponentialRampToValueAtTime() {}
      },
      connect() {}
    })
  };

  window.localStorage.removeItem('tape_tapper');
  const tapperOverlay = makeNode('div');
  const launcherTapperBtn = makeNode('button');
  const infoTapperBtn = makeNode('button');
  const makeCtrl = () => createTapperController({
    el: { tapperOverlay, launcherTapperBtn, infoTapperBtn, jamOverlay: makeNode('div') },
    KEYS: { tapper: 'tape_tapper' },
    sound: { getSharedAudioCtx: () => fakeAc },
    ui: { hideTooltip() {}, showToast: (m) => toasts.push(m) },
    setSheets() {}
  });
  const ctrl = makeCtrl();
  ctrl.init();
  assert.equal(ctrl.tap(), null, 'ignores taps while closed');

  ctrl.open();
  assert.equal(tapperOverlay.classList.contains('open'), true);
  assert.equal(window.document.body.classList.contains('tapper-open'), true);
  const stage = tapperOverlay.children[0];
  assert.equal(tapperOverlay.children.length, 3, 'overlay has stage, exit, and reset only (no stats button)');
  const hero = stage.children[0];
  const abacus = hero.children[1];
  const statsEl = stage.children[1];
  const statsInner = statsEl.children[0];
  const ratesEl = statsInner.children[0];
  const rateUnitsVisible = (rEl) => rEl.children.filter((c) => !c.classList.contains('hidden')).map((c) => c.getAttribute('data-unit'));
  assert.deepEqual(ratesEl.children.map((c) => c.getAttribute('data-unit')), ['d', 'h', 'm']);
  assert.deepEqual(rateUnitsVisible(ratesEl), ['m'], 'only /m visible before 1h');

  const elapsedNode = statsInner.children[2];
  const hintNode = stage.children[2];
  assert.equal(statsEl.className, 'tapper-stats');
  assert.equal(statsEl.classList.contains('open'), false, 'stats start hidden');
  assert.equal(ctrl.getState().statsOpen, false);
  assert.equal(statsEl.getAttribute('aria-hidden'), 'true');
  assert.equal(abacus.className, 'tapper-abacus');
  assert.equal(abacus.getAttribute('aria-label'), '0');
  const visibleCols = (elA) => elA.children.filter((c) => c.classList.contains('visible')).length;
  assert.equal(visibleCols(abacus), 1, 'starts with ones column visible');
  assert.equal(abacus.children.length, 2, 'keeps one hidden lookahead column for smooth reveal');
  assert.equal(abacus.children[1].getAttribute('aria-hidden'), 'true');
  const onesCol = abacus.children[0];
  assert.equal(onesCol.getAttribute('data-place'), '0');
  assert.equal(onesCol.style.getPropertyValue('--place'), '0');
  assert.equal(onesCol.classList.contains('visible'), true);
  assert.equal(elapsedNode.children[0].textContent, '—');
  assert.equal(hintNode.textContent, 'tap anywhere · space · s stats · enter reset · esc');

  // Swipe up opens stats without tapping; swipe down closes stats without tapping
  tapperOverlay.emit('pointerdown', { pointerId: 1, pointerType: 'touch', clientX: 100, clientY: 300, target: stage });
  tapperOverlay.emit('pointermove', { pointerId: 1, pointerType: 'touch', clientX: 100, clientY: 250 });
  tapperOverlay.emit('pointerup', { pointerId: 1, pointerType: 'touch', clientX: 100, clientY: 250 });
  assert.equal(ctrl.getState().statsOpen, true, 'swipe up opens stats');
  assert.equal(statsEl.classList.contains('open'), true);
  assert.equal(statsEl.getAttribute('aria-hidden'), 'false');
  assert.equal(ctrl.getState().count, 0, 'swipe up must not increment count');

  tapperOverlay.emit('pointerdown', { pointerId: 2, pointerType: 'touch', clientX: 100, clientY: 250, target: stage });
  tapperOverlay.emit('pointermove', { pointerId: 2, pointerType: 'touch', clientX: 100, clientY: 300 });
  tapperOverlay.emit('pointerup', { pointerId: 2, pointerType: 'touch', clientX: 100, clientY: 300 });
  assert.equal(ctrl.getState().statsOpen, false, 'swipe down closes stats');
  assert.equal(statsEl.classList.contains('open'), false);
  assert.equal(statsEl.getAttribute('aria-hidden'), 'true');
  assert.equal(ctrl.getState().count, 0, 'swipe down must not increment count');

  // Normal pointer tap increments count
  tapperOverlay.emit('pointerdown', { pointerId: 3, pointerType: 'touch', clientX: 100, clientY: 300, target: stage });
  tapperOverlay.emit('pointerup', { pointerId: 3, pointerType: 'touch', clientX: 100, clientY: 300 });
  assert.equal(ctrl.getState().count, 1, 'normal pointer tap increments count');
  advanceTime(500);

  // Taps 2..11: 11th wraps back to step 0 (C4) with accent haptic & adds tens column to the left
  for (let i = 1; i < 11; i++) {
    const res = ctrl.tap();
    assert.equal(res.count, i + 1);
    assert.equal(res.stepIdx, i % 10);
    if (i < 10) advanceTime(500);
  }
  const fundFreqs = oscFreqs.filter((_, idx) => idx % 2 === 0);
  assert.equal(fundFreqs.length, 11);
  assert.ok(Math.abs(fundFreqs[10] - fundFreqs[0]) < 0.001, 'tap 11 wraps to C4');
  assert.equal(haptics.filter((v) => v === 6).length, 10, 'normal taps pulse 6ms');
  assert.equal(haptics[haptics.length - 1], 12, 'new ten gets accent haptic');
  assert.equal(visibleCols(abacus), 2, 'tens column appears at 10+');
  assert.equal(abacus.children[2].getAttribute('aria-hidden'), 'true');
  assert.equal(abacus.getAttribute('aria-label'), '11');
  const tensCol = abacus.children[1];
  assert.equal(tensCol.getAttribute('data-place'), '1');
  assert.equal(tensCol.style.getPropertyValue('--place'), '1');
  assert.equal(tensCol.classList.contains('visible'), true);
  assert.equal(tensCol.children[0].children[0].classList.contains('filled'), true);
  assert.equal(onesCol.children[0].children[0].classList.contains('filled'), true);
  const rateBeforeIdle = ctrl.getState().ratePerSec;
  assert.ok(Math.abs(ctrl.getState().avgIntervalMs - 500) < 0.01);
  assert.equal(elapsedNode.children[0].textContent, '<1m');
  advanceTime(60000);
  assert.equal(ctrl.getState().ratePerSec, rateBeforeIdle, 'ratePerSec does not decay while idle');
  assert.ok(Math.abs(ctrl.getState().avgIntervalMs - 500) < 0.01, 'avgIntervalMs does not decay while idle');
  assert.equal(elapsedNode.children[0].textContent, '<1m', 'elapsed duration does not tick while idle');
  advanceTime(9 * 60000);
  assert.equal(elapsedNode.children[0].textContent, '<1m', 'elapsed still unchanged before next tap');
  ctrl.tap();
  assert.equal(elapsedNode.children[0].textContent, '10m', 'elapsed updates strictly on tap');
  assert.deepEqual(rateUnitsVisible(ratesEl), ['m']);
  advanceTime(50 * M);
  ctrl.tap();
  assert.deepEqual(rateUnitsVisible(ratesEl), ['h', 'm'], '1h-2h shows /h and /m');
  advanceTime(H);
  ctrl.tap();
  assert.deepEqual(rateUnitsVisible(ratesEl), ['h'], '2h-6h shows only /h');
  advanceTime(4 * H);
  ctrl.tap();
  assert.deepEqual(rateUnitsVisible(ratesEl), ['d', 'h'], '6h+ shows /d and /h');

  // Tap to 100 adds hundreds column
  for (let i = ctrl.getState().count; i < 100; i++) ctrl.tap();
  assert.equal(visibleCols(abacus), 3, 'hundreds column appears at 100+');
  assert.equal(abacus.children[3].getAttribute('aria-hidden'), 'true');
  const hundredsCol = abacus.children[2];
  assert.equal(hundredsCol.getAttribute('data-place'), '2');
  assert.equal(hundredsCol.style.getPropertyValue('--place'), '2');
  assert.equal(hundredsCol.classList.contains('visible'), true);
  assert.equal(hundredsCol.children[0].children[0].classList.contains('filled'), true);
  const saved = JSON.parse(window.localStorage.getItem('tape_tapper'));
  assert.deepEqual(Object.keys(saved).sort(), ['c', 'f', 'l'], 'tape_tapper stores only { c, f, l }');
  assert.equal(saved.c, 100);
  assert.ok(saved.f > 0 && saved.l >= saved.f);

  // Tap to 1000 adds thousands column (ones/tens/hundreds reset to 0); 1100 lights hundreds slot 0 too
  for (let i = 100; i < 1000; i++) ctrl.tap();
  assert.equal(visibleCols(abacus), 4, 'thousands column appears at 1000+');
  assert.equal(abacus.children[4].getAttribute('aria-hidden'), 'true');
  const thousandsCol = abacus.children[3];
  assert.equal(thousandsCol.getAttribute('data-place'), '3');
  assert.equal(thousandsCol.style.getPropertyValue('--place'), '3');
  assert.equal(thousandsCol.classList.contains('visible'), true);
  assert.equal(thousandsCol.children[0].children[0].classList.contains('filled'), true);
  assert.equal(hundredsCol.children[0].children[0].classList.contains('filled'), false);
  assert.equal(tensCol.children[0].children[0].classList.contains('filled'), false);
  assert.equal(onesCol.children[0].children[0].classList.contains('filled'), false);
  for (let i = 1000; i < 1100; i++) ctrl.tap();
  assert.equal(thousandsCol.children[0].children[0].classList.contains('filled'), true);
  assert.equal(hundredsCol.children[0].children[0].classList.contains('filled'), true);

  // Close preserves localStorage & mobile hint is strictly 'tap anywhere'
  ctrl.close();
  assert.equal(tapperOverlay.classList.contains('open'), false);
  assert.equal(window.document.body.classList.contains('tapper-open'), false);
  coarse = true;
  const restored = makeCtrl();
  restored.init();
  restored.open();
  const restoredStage = tapperOverlay.children[0];
  const restoredAbacus = restoredStage.children[0].children[1];
  const restoredStats = restoredStage.children[1];
  assert.equal(restored.getState().count, 1100, 'reopening restores count from tape_tapper');
  assert.equal(visibleCols(restoredAbacus), 4, 'reopening restores all 4 visible columns');
  assert.equal(restoredAbacus.getAttribute('aria-label'), '1100');
  assert.equal(restoredStage.children[2].textContent, 'tap anywhere');

  // Two-tap reset: 1st arms, 2nd resets and clears localStorage
  toasts.length = 0;
  assert.equal(restored.requestReset(), false);
  assert.equal(restored.getState().resetArmed, true);
  assert.equal(restored.getState().count, 1100);
  assert.deepEqual(toasts, ['Tap again to reset']);
  assert.equal(restored.requestReset(), true);
  assert.equal(restored.getState().count, 0);
  assert.equal(restored.getState().avgIntervalMs, 0);
  assert.equal(restoredAbacus.getAttribute('aria-label'), '0');
  assert.equal(restoredAbacus.children[0].classList.contains('visible'), true);
  assert.equal(restoredAbacus.children[0].children[0].children[0].classList.contains('filled'), false);
  for (let p = 1; p < restoredAbacus.children.length; p++) {
    assert.equal(restoredAbacus.children[p].classList.contains('visible'), false);
  }
  assert.equal(restoredStats.children[0].children[2].children[0].textContent, '—');
  assert.deepEqual(rateUnitsVisible(restoredStats.children[0].children[0]), ['m'], 'reset returns visible rates to /m only');
  assert.equal(window.localStorage.getItem('tape_tapper'), null);

  // Auto-clear 24h after first tap (even with an intermediate tap at 12h)
  restored.tap();
  advanceTime(12 * H);
  restored.tap();
  assert.equal(restored.getState().count, 2);
  advanceTime(12 * H);
  restored.tap();
  assert.equal(restored.getState().count, 1, 'tapping 24h after firstTapMs restarts from 1');
  assert.equal(restored.getState().elapsedMs, 0);
  assert.deepEqual(rateUnitsVisible(restoredStats.children[0].children[0]), ['m']);
  restored.close();
  assert.ok(window.localStorage.getItem('tape_tapper'));
  advanceTime(D);
  const expiredCtrl = makeCtrl();
  expiredCtrl.init();
  expiredCtrl.open();
  assert.equal(expiredCtrl.getState().count, 0, 'reopening 24h after firstTapMs clears saved state');
  assert.equal(window.localStorage.getItem('tape_tapper'), null);

  // 6. Hotkeys: Shift+P toggles from both launcher and player; Space taps, S toggles stats, Enter requests reset (R ignored), Esc closes
  const keys = [];
  const prevAdd = window.addEventListener;
  window.addEventListener = (t, fn) => { if (t === 'keydown') keys.push(fn); };
  const closed = makeNode('div');
  const launcher = makeNode('div');
  let toggles = 0; let closes = 0; let taps = 0; let resets = 0; let statsToggles = 0;
  window.TapeBeta.hotkeys.bindHotkeys({
    el: { launcher, tapperOverlay, jamOverlay: closed, obsPopup: closed, qrPopup: closed, prefsPrompt: closed, pastePrompt: closed, plSheet: closed, aboutSheet: closed, hotkeysSheet: closed, infoSheet: closed },
    getState: () => ({ clock: {} }),
    actions: {
      toggleTapper: () => { toggles++; },
      closeTapper: () => { closes++; },
      tapTapper: () => { taps++; },
      resetTapper: () => { resets++; },
      toggleTapperStats: () => { statsToggles++; }
    }
  });
  window.addEventListener = prevAdd;
  const fire = (ev) => { for (const fn of keys) fn({ metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, repeat: false, preventDefault() {}, ...ev }); };

  fire({ code: 'KeyP', key: 'P', shiftKey: true });
  assert.equal(toggles, 1, 'Shift+P works on launcher');
  launcher.classList.add('hidden');
  fire({ code: 'KeyP', key: 'P', shiftKey: true });
  assert.equal(toggles, 2, 'Shift+P works on player');
  tapperOverlay.classList.add('open');
  fire({ code: 'Space', key: ' ' });
  fire({ code: 'Enter', key: 'Enter' });
  fire({ code: 'KeyS', key: 's' });
  fire({ code: 'KeyR', key: 'r' });
  fire({ code: 'Escape', key: 'Escape' });
  assert.equal(taps, 1);
  assert.equal(statsToggles, 1);
  assert.equal(resets, 1);
  assert.equal(closes, 1);

  window.document.createElement = prevCreateEl;
});

test('[beta/index.html] reel swipe up opens Meditation (left) and compact dial Presence with long-press expand and bg taps (right)', () => {
  const html = readRepoFile('beta/index.html');
  assert.match(html, /id="tapperWidget"/);
  assert.match(html, /id="reelL"[^>]*Swipe ↑: Meditation/);
  assert.match(html, /id="reelR"[^>]*Swipe ↑: Presence/);
  const clockCss = readRepoFile('beta/css/clock.css');
  assert.match(clockCss, /\.tapper-widget\s*\{/);
  assert.doesNotMatch(clockCss, /\.tapper-widget-expand-btn\b/);
  const playerCss = readRepoFile('beta/css/player.css');
  assert.match(playerCss, /#reelL,\s*#reelR\s*\{[^}]*touch-action:\s*none;/);

  const { window, advanceTime } = loadPlayerModule('beta/index.html');
  window.Element = class Element {};
  window.HTMLElement = class HTMLElement {};
  const winListeners = new Map();
  const prevWinAdd = window.addEventListener;
  window.addEventListener = (t, fn) => {
    if (!winListeners.has(t)) winListeners.set(t, []);
    winListeners.get(t).push(fn);
  };
  const emitWin = (t, ev = {}) => {
    for (const fn of winListeners.get(t) || []) fn({ preventDefault() {}, stopPropagation() {}, ...ev });
  };
  const makeNode = (tag = 'div') => {
    const cls = new Set();
    const attrs = new Map();
    const styleProps = new Map();
    const listeners = new Map();
    const node = {
      tagName: tag.toUpperCase(),
      className: '',
      id: '',
      textContent: '',
      innerHTML: '',
      children: [],
      style: {
        setProperty: (k, v) => styleProps.set(k, String(v)),
        getPropertyValue: (k) => styleProps.get(k) ?? ''
      },
      classList: {
        add: (...ks) => ks.forEach((k) => k.split(/\s+/).filter(Boolean).forEach((x) => cls.add(x))),
        remove: (...ks) => ks.forEach((k) => k.split(/\s+/).filter(Boolean).forEach((x) => cls.delete(x))),
        toggle: (k, f) => (f === undefined ? (cls.has(k) ? (cls.delete(k), false) : (cls.add(k), true)) : (f ? cls.add(k) : cls.delete(k), Boolean(f))),
        contains: (k) => cls.has(k)
      },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => attrs.get(k) ?? null,
      append: (...els) => { node.children.push(...els); },
      replaceChildren: (...els) => { node.children = [...els]; },
      addEventListener: (t, fn) => { if (!listeners.has(t)) listeners.set(t, []); listeners.get(t).push(fn); },
      emit: (t, ev = {}) => { for (const fn of listeners.get(t) || []) fn({ preventDefault() {}, stopPropagation() {}, ...ev }); }
    };
    return node;
  };

  // 1. bindHoldAction onSwipeUp suppresses click and hold
  const target = makeNode('div');
  let clicks = 0; let holds = 0; let swipes = 0;
  window.TapeBeta.ui.bindHoldAction(target, {
    delayMs: 300,
    onClick: () => { clicks++; },
    onHold: () => { holds++; },
    onSwipeUp: () => { swipes++; }
  });
  target.emit('pointerdown', { pointerId: 1, button: 0, clientX: 50, clientY: 100 });
  emitWin('pointermove', { pointerId: 1, clientX: 52, clientY: 60 });
  target.emit('pointerup', { pointerId: 1 });
  target.emit('click');
  advanceTime(400);
  assert.equal(swipes, 1);
  assert.equal(clicks, 0);
  assert.equal(holds, 0);

  // 2. Compact dial #tapperWidget shares count, expands on 400ms long-press (no expand button)
  const prevCreateEl = window.document.createElement;
  window.document.createElement = (tag) => makeNode(tag);
  window.localStorage.removeItem('tape_tapper');
  const tapperOverlay = makeNode('div');
  const tapperWidget = makeNode('div');
  let syncCalls = 0;
  let pulseResets = 0;
  const widgetToasts = [];
  const ctrl = window.TapeBeta.tapper.createTapperController({
    el: { tapperOverlay, tapperWidget, jamOverlay: makeNode('div') },
    KEYS: { tapper: 'tape_tapper' },
    sound: { getSharedAudioCtx: () => null, resetPulseTaps: () => { pulseResets++; } },
    ui: { hideTooltip() {}, showToast: (m) => widgetToasts.push(m) },
    clock: { syncAmbientClockShell: () => { syncCalls++; } },
    setSheets() {}
  });
  ctrl.init();
  assert.equal(tapperWidget.children.length, 3, 'widget has ripple, abacus, and swipeable stats panel');
  ctrl.toggleWidget();
  assert.equal(ctrl.isWidgetOpen(), true);
  assert.equal(ctrl.getState().widgetStatsOpen, false);
  assert.equal(ctrl.isOpen(), false);
  assert.equal(syncCalls, 1);
  assert.equal(pulseResets, 1);

  tapperWidget.emit('pointerdown', { pointerId: 1, pointerType: 'touch', button: 0, clientX: 100, clientY: 100 });
  tapperWidget.emit('pointerup', { pointerId: 1 });
  assert.equal(ctrl.getState().count, 1);
  assert.equal(tapperWidget.children[1].getAttribute('aria-label'), '1');

  // Swipe up on dial toggles to stats view without counting or expanding fullscreen
  tapperWidget.emit('pointerdown', { pointerId: 3, pointerType: 'touch', button: 0, clientX: 100, clientY: 120 });
  tapperWidget.emit('pointermove', { pointerId: 3, pointerType: 'touch', clientX: 100, clientY: 80 });
  tapperWidget.emit('pointerup', { pointerId: 3, clientX: 100, clientY: 80 });
  assert.equal(ctrl.getState().widgetStatsOpen, true);
  assert.equal(tapperWidget.classList.contains('stats-mode'), true);
  assert.equal(ctrl.getState().count, 1, 'swipe up on widget must not increment count');
  assert.equal(ctrl.isOpen(), false, 'swipe up on widget must not open fullscreen');

  // Swipe down on dial returns to columns view without counting
  tapperWidget.emit('pointerdown', { pointerId: 4, pointerType: 'touch', button: 0, clientX: 100, clientY: 80 });
  tapperWidget.emit('pointermove', { pointerId: 4, pointerType: 'touch', clientX: 100, clientY: 120 });
  tapperWidget.emit('pointerup', { pointerId: 4, clientX: 100, clientY: 120 });
  assert.equal(ctrl.getState().widgetStatsOpen, false);
  assert.equal(tapperWidget.classList.contains('stats-mode'), false);
  assert.equal(ctrl.getState().count, 1, 'swipe down on widget must not increment count');

  // Swipe down twice on dial columns performs two-step reset without counting
  widgetToasts.length = 0;
  tapperWidget.emit('pointerdown', { pointerId: 5, pointerType: 'touch', button: 0, clientX: 100, clientY: 80 });
  tapperWidget.emit('pointermove', { pointerId: 5, pointerType: 'touch', clientX: 100, clientY: 120 });
  tapperWidget.emit('pointerup', { pointerId: 5, clientX: 100, clientY: 120 });
  assert.equal(ctrl.getState().resetArmed, true);
  assert.equal(ctrl.getState().count, 1, 'first swipe down arms reset without clearing');
  assert.deepEqual(widgetToasts, ['Swipe again to reset']);
  tapperWidget.emit('pointerdown', { pointerId: 6, pointerType: 'touch', button: 0, clientX: 100, clientY: 80 });
  tapperWidget.emit('pointermove', { pointerId: 6, pointerType: 'touch', clientX: 100, clientY: 120 });
  tapperWidget.emit('pointerup', { pointerId: 6, clientX: 100, clientY: 120 });
  assert.equal(ctrl.getState().count, 0, 'second swipe down resets counter');
  assert.equal(window.localStorage.getItem('tape_tapper'), null);

  // Restore count=1 before checking long-press expand
  tapperWidget.emit('pointerdown', { pointerId: 7, pointerType: 'touch', button: 0, clientX: 100, clientY: 100 });
  tapperWidget.emit('pointerup', { pointerId: 7 });
  assert.equal(ctrl.getState().count, 1);

  // Long-press 400ms on dial opens fullscreen overlay without counting
  tapperWidget.emit('pointerdown', { pointerId: 2, pointerType: 'touch', button: 0, clientX: 100, clientY: 100 });
  advanceTime(400);
  tapperWidget.emit('pointerup', { pointerId: 2 });
  assert.equal(ctrl.isOpen(), true, '400ms long-press opens fullscreen overlay');
  assert.equal(ctrl.getState().count, 1, 'long-press does not increment count');
  assert.equal(tapperOverlay.children[0].children[0].children[1].getAttribute('aria-label'), '1');
  ctrl.close();

  // 2b. Empty-background taps route to counter while widget is open, disabling BPM pulse meter
  const docListeners = new Map();
  const prevDocAdd = window.document.addEventListener;
  window.document.addEventListener = (t, fn) => {
    if (!docListeners.has(t)) docListeners.set(t, []);
    docListeners.get(t).push(fn);
  };
  const emitDoc = (t, ev = {}) => {
    for (const fn of docListeners.get(t) || []) fn({ preventDefault() {}, stopPropagation() {}, ...ev });
  };
  let bgBpmTaps = 0;
  let bgCounterTaps = 0;
  const closed = makeNode('div');
  const launcher = makeNode('div');
  launcher.classList.add('hidden');
  window.TapeBeta.bgGestures.bindBgGestures({
    el: { launcher, plSheet: closed, infoSheet: closed, hotkeysSheet: closed, qrPopup: closed, prefsPrompt: closed, obsPopup: closed, pastePrompt: closed, jamOverlay: closed, tapperOverlay },
    state: { bgColorHue: null, bgMode: 'color', ambient: { purr: { on: false, vol: 0.3 }, noise: { on: false, vol: 0.3 }, fire: { on: false, vol: 0.3 } } },
    ui: { showToast() {} },
    sound: {
      resetPulseTaps: () => { pulseResets++; },
      handleBgTap: () => { bgBpmTaps++; },
      setAmbientLayer() {}, setAmbientVol() {}, toggleAllAmbient() {}
    },
    library: { savePrefs() {} },
    setSheets() {},
    tapper: { isWidgetOpen: () => true, tap: () => { bgCounterTaps++; } }
  });
  emitDoc('pointerdown', { pointerId: 11, pointerType: 'touch', button: 0, clientX: 200, clientY: 200, target: window.document.body });
  emitWin('pointerup', { pointerId: 11, pointerType: 'touch', clientX: 200, clientY: 200 });
  assert.equal(bgCounterTaps, 1, 'background tap counts while widget is open');
  assert.equal(bgBpmTaps, 0, 'BPM pulse meter is paused while widget is open');
  window.document.addEventListener = prevDocAdd;

  // 3. Obsidian #reelR swipe up toggles compact widget without opening note or jam
  const reelR = makeNode('g');
  let widgetToggles = 0; let jamOpens = 0;
  const obs = window.TapeBeta.obsidian.createObsidianController({
    el: { reelR, obsPopup: makeNode('div'), playerSheet: makeNode('div') },
    KEYS: { obsidian: 'tape_obsidian' },
    ui: { setTip() {}, showToast() {} },
    setSheets() {},
    jam: { open: () => { jamOpens++; } },
    tapper: { toggleWidget: () => { widgetToggles++; } }
  });
  obs.bindEvents();
  reelR.emit('pointerdown', { pointerId: 9, button: 0, clientX: 300, clientY: 100 });
  emitWin('pointermove', { pointerId: 9, clientX: 300, clientY: 60 });
  reelR.emit('pointerup', { pointerId: 9 });
  reelR.emit('click');
  advanceTime(500);
  assert.equal(widgetToggles, 1);
  assert.equal(jamOpens, 0);

  window.document.createElement = prevCreateEl;
  window.addEventListener = prevWinAdd;
});

test('[beta/index.html] room URL hashes open Jam, Meditation, and Presence and sync from launcher without clobbering #s=/#p=', () => {
  const { window, api } = loadPlayerModule('beta/index.html');
  const { parseRoomHash, isOnlyRoomHash, syncRoomHash, applyRoomHashFromUrl } = window.TapeBeta.rooms;

  assert.equal(parseRoomHash(''), null);
  assert.equal(parseRoomHash('#jam'), 'jam');
  assert.equal(parseRoomHash('#meditation'), 'meditation');
  assert.equal(parseRoomHash('#med'), 'meditation');
  assert.equal(parseRoomHash('#presence'), 'presence');
  assert.equal(parseRoomHash('#pres'), 'presence');
  assert.equal(parseRoomHash('#tapper'), 'presence');
  assert.equal(parseRoomHash('#counter'), 'presence');
  assert.equal(parseRoomHash('#pulse'), null);
  assert.equal(parseRoomHash('#s=abc123'), null);
  assert.equal(parseRoomHash('#p=xyz'), null);
  assert.equal(isOnlyRoomHash(''), true);
  assert.equal(isOnlyRoomHash('#presence'), true);
  assert.equal(isOnlyRoomHash('#s=abc123'), false);
  assert.equal(isOnlyRoomHash('#p=xyz'), false);

  // Stub history.replaceState + location tracking on window
  let curHash = '';
  const origLoc = window.location;
  const loc = {
    pathname: '/beta/index.html',
    search: '',
    get hash() { return curHash; },
    set hash(v) { curHash = v ? (v.startsWith('#') ? v : `#${v}`) : ''; }
  };
  Object.defineProperty(window, 'location', { value: loc, configurable: true });
  window.history.replaceState = (_s, _t, url) => {
    const idx = String(url).indexOf('#');
    curHash = idx >= 0 ? String(url).slice(idx) : '';
  };

  // Ensure launcher is visible
  api.el.launcher?.classList?.remove?.('hidden');

  // Opening #tapper alias opens Presence and normalizes hash to #presence
  loc.hash = '#tapper';
  applyRoomHashFromUrl(false);
  assert.equal(api.el.tapperOverlay?.classList?.contains('open'), true);
  assert.equal(curHash, '#presence');

  // Opening #med alias switches to Meditation and normalizes hash to #meditation
  loc.hash = '#med';
  applyRoomHashFromUrl(false);
  assert.equal(api.el.tapperOverlay?.classList?.contains('open'), false);
  assert.equal(window.document.body.classList.contains('launcher-meditation'), true);
  assert.equal(curHash, '#meditation');

  // Opening #jam closes Meditation and sets #jam
  loc.hash = '#jam';
  applyRoomHashFromUrl(false);
  assert.equal(window.document.body.classList.contains('launcher-meditation'), false);
  assert.equal(api.el.jamOverlay?.classList?.contains('open'), true);
  assert.equal(curHash, '#jam');

  // Clearing hash closes open room on launcher
  loc.hash = '';
  applyRoomHashFromUrl(true);
  assert.equal(api.el.jamOverlay?.classList?.contains('open'), false);
  assert.equal(curHash, '');

  // Opening a room while launcher is hidden (in player) does NOT write a room hash
  api.el.launcher?.classList?.add?.('hidden');
  api.el.tapperOverlay?.classList?.add?.('open');
  syncRoomHash();
  assert.equal(curHash, '');
  api.el.tapperOverlay?.classList?.remove?.('open');
  api.el.launcher?.classList?.remove?.('hidden');

  // Existing #s= session hash is never overwritten
  loc.hash = '#s=abc123';
  syncRoomHash();
  assert.equal(curHash, '#s=abc123');

  Object.defineProperty(window, 'location', { value: origLoc, configurable: true });
});
