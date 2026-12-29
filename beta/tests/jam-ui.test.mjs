import test from 'node:test';
import assert from 'node:assert/strict';
import { readRepoFile, loadPlayerModule } from '../../tests/harness.mjs';

test('[beta/index.html] Jam Mode lifecycle: radio solo motif, 5-min rotation, 1-click accomp cycle, X/Y corrector, no blur/rAF', () => {
  const { api, window, advanceTime } = loadPlayerModule('beta/index.html');
  window.Element = class Element {};
  window.HTMLElement = class HTMLElement extends window.Element {};

  // Static audit: zero requestAnimationFrame / shadowBlur / drop-shadow in Jam files; blur only on .jam-zen-backdrop
  for (const jamFile of ['audio/theory.js', 'audio/patterns.js', 'audio/synth.js', 'audio/engine.js', 'view.js', 'pad.js', 'session.js', 'zen.js', 'events.js', 'main.js']) {
    const src = readRepoFile(`beta/js/jam/${jamFile}`);
    assert.doesNotMatch(src, /requestAnimationFrame|shadowBlur/, `${jamFile} must not use rAF or shadowBlur`);
  }
  const jamCssSrc = readRepoFile('beta/css/jam.css');
  assert.doesNotMatch(jamCssSrc, /filter:\s*drop-shadow/);
  const jamCssWithoutZenBackdrop = jamCssSrc.replace(/\.jam-zen-backdrop\s*\{[^}]*\}/, '');
  assert.doesNotMatch(jamCssWithoutZenBackdrop, /backdrop-filter:\s*blur/);

  const overlayListeners = new Map();
  const canvasListeners = new Map();
  const winListeners = new Map();
  const keyListeners = [];
  const origAddWin = window.addEventListener.bind(window);
  window.addEventListener = (t, fn, opts) => {
    if (t === 'keydown') keyListeners.push(fn);
    if (!winListeners.has(t)) winListeners.set(t, []);
    winListeners.get(t).push(fn);
    return origAddWin(t, fn, opts);
  };
  const makeCls = () => {
    const set = new Set();
    return {
      add: (...cs) => cs.forEach((c) => set.add(c)),
      remove: (...cs) => cs.forEach((c) => set.delete(c)),
      toggle: (c, f) => (f === undefined ? (set.has(c) ? set.delete(c) : set.add(c)) : (f ? set.add(c) : set.delete(c))),
      contains: (c) => set.has(c)
    };
  };
  let canvasDrawCount = 0;
  let soloHitOnCount = 0;
  const canvasCls = makeCls();
  const origCanvasToggle = canvasCls.toggle;
  canvasCls.toggle = (c, f) => {
    const on = origCanvasToggle(c, f);
    if (c === 'solo-hit' && on) soloHitOnCount += 1;
    return on;
  };
  const xyWrapStub = { classList: makeCls() };
  const canvasStub = {
    width: 320,
    height: 320,
    classList: canvasCls,
    getContext: () => ({ clearRect() { canvasDrawCount += 1; }, beginPath() {}, moveTo() {}, lineTo() {}, arc() {}, fill() {}, stroke() {}, save() {}, restore() {}, clip() {}, fillText() {} }),
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 320, height: 320 }),
    addEventListener: (t, fn) => {
      if (!canvasListeners.has(t)) canvasListeners.set(t, []);
      canvasListeners.get(t).push(fn);
    }
  };
  const hkModalStub = { classList: makeCls(), setAttribute() {} };
  const hkBtnStub = { classList: makeCls(), setAttribute() {} };
  const hkGridStub = { innerHTML: '' };
  const makeIconStub = () => {
    const attrs = new Map();
    return {
      innerHTML: '',
      offsetWidth: 0,
      classList: makeCls(),
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => attrs.get(k) ?? null
    };
  };
  const centerStyleVars = new Map();
  const centerStub = {
    classList: makeCls(),
    style: { setProperty: (k, v) => centerStyleVars.set(k, String(v)) },
    setAttribute() {},
    addEventListener() {}
  };
  const motifNextStub = makeIconStub();
  const motifDotAttrs = new Map();
  const motifDotStub = {
    setAttribute: (k, v) => motifDotAttrs.set(k, String(v)),
    getAttribute: (k) => motifDotAttrs.get(k) ?? null
  };
  const motifRingStub = {
    classList: makeCls(),
    querySelector: (sel) => (sel === '#jamMotifDot' ? motifDotStub : null)
  };
  const randTimbreStub = makeIconStub();
  const exitSummaryStub = { classList: makeCls(), setAttribute() {} };
  const exitSummaryTimeStub = { textContent: '' };
  const overlayStub = {
    innerHTML: '',
    classList: makeCls(),
    setAttribute() {},
    addEventListener: (t, fn) => {
      if (!overlayListeners.has(t)) overlayListeners.set(t, []);
      overlayListeners.get(t).push(fn);
    },
    querySelector: (sel) => {
      if (sel === '#jamXyCanvas') return canvasStub;
      if (sel === '#jamXyWrap') return xyWrapStub;
      if (sel === '#jamCenter') return centerStub;
      if (sel === '#jamHotkeysModal') return hkModalStub;
      if (sel === '#jamHotkeysBtn') return hkBtnStub;
      if (sel === '#jamHotkeysGrid') return hkGridStub;
      if (sel === '#jamMotifNextBtn') return motifNextStub;
      if (sel === '#jamMotifRing') return motifRingStub;
      if (sel === '#jamMotifDot') return motifDotStub;
      if (sel === '[data-jam-timbre="random"]') return randTimbreStub;
      if (sel === '#jamExitSummary') return exitSummaryStub;
      if (sel === '#jamExitSummaryTime') return exitSummaryTimeStub;
      return null;
    },
    querySelectorAll: () => []
  };
  api.el.jamOverlay = overlayStub;
  let mainPaused = false;
  let mainPlayCalls = 0;
  let breathOn = false;
  api.el.audio.src = 'blob:track';
  api.el.audio.paused = false;
  api.el.audio.volume = 0.8;
  api.el.audio.pause = () => { mainPaused = true; api.el.audio.paused = true; };
  api.el.audio.play = () => { mainPlayCalls++; api.el.audio.paused = false; return Promise.resolve(); };

  let phasePlaying = false;
  const fakeEngine = {
    setConfig() {},
    setMasterVolume() {},
    setSpatialMode() {},
    syncRunning() {},
    stopAll() {},
    playMelodyNote() {},
    playTapPulse() {},
    getPlaybackPhase: () => ({ playing: phasePlaying, loopStartTime: 0, loopDurSec: 8, currentTime: 0 })
  };
  window.TapeBeta.jamAudio.createJamAudioEngine = () => fakeEngine;

  const ctx = {
    el: api.el,
    state: { curVolume: 0.8, isMuted: false, bgNoiseOn: false, ambient: { purr: { on: false }, fire: { on: false } } },
    ui: { showToast() {}, hideTooltip() {} },
    clock: { getState: () => ({ breathOn }), setClockBreath: (v) => { breathOn = Boolean(v); } },
    sound: { getSharedAudioCtx: () => null, syncJamKeepalive() {} }
  };
  ctx.jam = window.TapeBeta.jam.createJamController(ctx);
  window.TapeBeta.hotkeys.bindHotkeys({
    el: api.el,
    getState: () => ({ curVolume: 0.8, clock: ctx.clock.getState() }),
    actions: {
      closeJamMode: () => ctx.jam.close(),
      isJamHotkeysOpen: () => ctx.jam.isHotkeysOpen(),
      toggleJamHotkeys: () => ctx.jam.toggleHotkeys(),
      closeJamHotkeys: () => ctx.jam.closeHotkeys(),
      toggleJamMode: () => ctx.jam.toggle(),
      toggleJamGroove: () => ctx.jam.toggleGroove(),
      nudgeJamXy: (dx, dy) => ctx.jam.nudgeXy(dx, dy),
      cycleJamKey: () => ctx.jam.cycleKey(),
      cycleJamMelodyTimbre: () => ctx.jam.cycleMelodyTimbre(),
      toggleJamMelodyTimbres: () => ctx.jam.toggleMelodyTimbres(),
      nextJamMotif: () => ctx.jam.nextMotif(true),
      toggleJamRandomMotif: () => ctx.jam.toggleRandomMotifMode(true),
      rerollJamRandomTimbre: () => ctx.jam.rerollRandomTimbre(true),
      randomizeJamMotif: () => ctx.jam.randomizeMotif(true),
      cycleJamDrumPreset: () => ctx.jam.cycleDrumPreset(),
      toggleJamDrums: () => ctx.jam.toggleDrums(),
      cycleJamRhythmPattern: () => ctx.jam.cycleRhythmPattern(),
      cycleJamAccompTimbre: () => ctx.jam.cycleAccompTimbre(),
      toggleJamAccomp: () => ctx.jam.toggleAccomp(),
      toggleJamBass: () => ctx.jam.toggleBass(true),
      cycleJamSpatial: () => ctx.jam.cycleSpatialMode(),
      toggleJamAmbient: () => ctx.jam.toggleAmbientAll(),
      adjustJamVolume: (d) => ctx.jam.adjustMasterVolume(d),
      toggleJamNotes: () => ctx.jam.toggleNotesHidden(),
      toggleJamPadFloat: () => ctx.jam.togglePadFloat(true),
      pressJamSpace: () => ctx.jam.pressSpaceTempo(),
      releaseJamSpace: () => ctx.jam.releaseSpaceTempo()
    }
  });

  // 1. Open Jam via Shift+J: strictly 2 solo buttons, no compositions / wind / ambient / accomp panel
  api.el.launcher.classList.remove('hidden');
  keyListeners[0]({ key: 'J', code: 'KeyJ', shiftKey: true, ctrlKey: false, metaKey: false, altKey: false, preventDefault: () => {} });
  assert.equal(ctx.jam.isOpen(), true);
  assert.equal(ctx.jam.getState().notesHidden, true);
  assert.equal(overlayStub.classList.contains('notes-hidden'), true);
  keyListeners[0]({ key: 'n', code: 'KeyN', shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, preventDefault: () => {} });
  assert.equal(ctx.jam.getState().notesHidden, false);
  assert.equal(overlayStub.classList.contains('notes-hidden'), false);
  keyListeners[0]({ key: 'n', code: 'KeyN', shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, preventDefault: () => {} });
  assert.equal(ctx.jam.getState().notesHidden, true);
  assert.equal(overlayStub.classList.contains('notes-hidden'), true);
  assert.equal(mainPaused, true);
  assert.match(overlayStub.innerHTML, /id="jamMotifNextBtn"/);
  assert.match(overlayStub.innerHTML, /data-jam-timbre="glucophone"/);
  assert.match(overlayStub.innerHTML, /data-jam-timbre="xylophone"/);
  assert.match(overlayStub.innerHTML, /data-jam-timbre="random"/);
  assert.ok(overlayStub.innerHTML.indexOf('id="jamMotifNextBtn"') > overlayStub.innerHTML.indexOf('data-jam-timbre="random"'));
  assert.ok(overlayStub.innerHTML.indexOf('id="jamGrooveToggleBtn"') > overlayStub.innerHTML.indexOf('id="jamAccompWrap"'));
  assert.doesNotMatch(overlayStub.innerHTML, /data-jam-timbre="(flute|trumpet|saxophone)"/);
  assert.doesNotMatch(overlayStub.innerHTML, /jamScenesBtn/);
  assert.match(overlayStub.innerHTML, /id="jamAmbientBtn"/);
  assert.match(overlayStub.innerHTML, /id="jamAmbientPanel"/);
  assert.match(overlayStub.innerHTML, /id="jamAccompWrap"/);
  assert.match(overlayStub.innerHTML, /id="jamAccompPanel"[\s\S]*data-jam-accomp-pattern="pad"[\s\S]*data-jam-accomp-pattern="pulse"[\s\S]*data-jam-accomp-pattern="arp"/);
  assert.doesNotMatch(overlayStub.innerHTML, /id="jamAccompPanel"[\s\S]*data-jam-preset=/);

  // 2. Radio-logic solo (no long-tap on instruments) + Next Motif button (click: next curated, hold 350ms / R: random melody)
  ctx.jam.selectMelodyTimbre('glucophone');
  let st = ctx.jam.getState();
  assert.equal(st.autoSoloActive, true);
  assert.equal(st.melodyTimbre, 'glucophone');
  assert.equal(st.motifMode, 'curated');
  assert.equal(st.curatedMotifIdx, 0);
  const firstMotif = st.soloMotif;
  assert.equal(firstMotif.curated, true);
  assert.ok(firstMotif && firstMotif.events.length > 0);

  // Holding a solo instrument no longer changes motifs
  const glucoBtnStub = Object.assign(new window.Element(), {
    getAttribute: (k) => (k === 'data-jam-timbre' ? 'glucophone' : null),
    closest: (sel) => (sel.includes('[data-jam-timbre]') ? glucoBtnStub : null)
  });
  overlayListeners.get('pointerdown')[0]({ pointerType: 'touch', button: 0, pointerId: 31, target: glucoBtnStub });
  advanceTime(400);
  assert.strictEqual(ctx.jam.getState().soloMotif, firstMotif, 'Solo instrument buttons no longer trigger motif hold');

  // Tap active instrument turns solo off
  ctx.jam.selectMelodyTimbre('glucophone');
  assert.equal(ctx.jam.getState().autoSoloActive, false);
  assert.equal(ctx.jam.getState().melodyTimbre, '');

  // Picking 'random' timbre rolls a fresh guided procedural timbre + triggers dice-roll animation
  ctx.jam.selectMelodyTimbre('random');
  assert.equal(ctx.jam.getState().autoSoloActive, true);
  assert.equal(ctx.jam.getState().melodyTimbre, 'random');
  const firstRandTimbre = ctx.jam.getState().randomTimbre;
  assert.ok(firstRandTimbre && typeof firstRandTimbre.decay === 'number');
  assert.equal(randTimbreStub.classList.contains('dice-rolling'), true);

  // Holding 'random' timbre button (350ms) rerolls timbre with dice animation
  const randBtnDom = Object.assign(new window.Element(), {
    getAttribute: (k) => (k === 'data-jam-timbre' ? 'random' : null),
    closest: (sel) => (sel.includes('[data-jam-timbre="random"]') || sel.includes('[data-jam-timbre]') ? randBtnDom : null)
  });
  overlayListeners.get('pointerdown')[0]({ pointerType: 'touch', button: 0, pointerId: 35, target: randBtnDom });
  advanceTime(360);
  assert.notStrictEqual(ctx.jam.getState().randomTimbre, firstRandTimbre, 'Holding random timbre rerolls a new patch');
  assert.equal(randTimbreStub.classList.contains('dice-rolling'), true);

  // Clicking #jamMotifNextBtn in curated mode advances to next curated motif (#1) and shows nextMotif icon
  const nextBtnStub = Object.assign(new window.Element(), {
    id: 'jamMotifNextBtn',
    closest: (sel) => (sel.includes('#jamMotifNextBtn') ? nextBtnStub : null)
  });
  overlayListeners.get('click')[0]({ target: nextBtnStub });
  assert.equal(ctx.jam.getState().motifMode, 'curated');
  assert.equal(ctx.jam.getState().curatedMotifIdx, 1);
  assert.equal(motifNextStub.getAttribute('data-icon'), 'nextMotif');
  assert.equal(motifNextStub.classList.contains('active'), false);
  assert.notStrictEqual(ctx.jam.getState().soloMotif, firstMotif);
  const secondMotif = ctx.jam.getState().soloMotif;

  // Holding #jamMotifNextBtn (350ms) toggles to random melody mode and swaps icon to shuffle + active
  overlayListeners.get('pointerdown')[0]({ pointerType: 'touch', button: 0, pointerId: 33, target: nextBtnStub });
  advanceTime(360);
  assert.equal(ctx.jam.getState().motifMode, 'random');
  assert.equal(motifNextStub.getAttribute('data-icon'), 'shuffle');
  assert.equal(motifNextStub.classList.contains('active'), true);
  assert.equal(ctx.jam.getState().soloMotif.curated, false);
  assert.notStrictEqual(ctx.jam.getState().soloMotif, secondMotif);
  const randMotif = ctx.jam.getState().soloMotif;

  // Short click in random mode generates another random melody
  overlayListeners.get('click')[0]({ target: nextBtnStub }); // suppressed post-hold click
  overlayListeners.get('click')[0]({ target: nextBtnStub });
  assert.equal(ctx.jam.getState().motifMode, 'random');
  assert.notStrictEqual(ctx.jam.getState().soloMotif, randMotif);
  const randMotif2 = ctx.jam.getState().soloMotif;

  // Holding #jamMotifNextBtn again toggles back to curated mode and restores nextMotif icon
  overlayListeners.get('pointerdown')[0]({ pointerType: 'touch', button: 0, pointerId: 34, target: nextBtnStub });
  advanceTime(360);
  assert.equal(ctx.jam.getState().motifMode, 'curated');
  assert.equal(motifNextStub.getAttribute('data-icon'), 'nextMotif');
  assert.equal(motifNextStub.classList.contains('active'), false);
  assert.notStrictEqual(ctx.jam.getState().soloMotif, randMotif2);

  // Per-note pad pulse uses GPU CSS .solo-hit (zero canvas redraws) in foreground and stops when hidden
  const jamCss = readRepoFile('beta/css/jam.css');
  assert.match(jamCss, /\.jam-xy-canvas\.solo-hit\s*\{/);
  assert.match(jamCss, /\.jam-strip-cell\.playing\s+\.jam-strip-seg\s*\{[^}]*transition:/);
  phasePlaying = true;
  ctx.jam.onVisibilityChange(false);
  const drawsBefore = canvasDrawCount;
  const hitsBefore = soloHitOnCount;
  advanceTime(2500);
  assert.ok(soloHitOnCount > hitsBefore, 'Pad pulses via CSS .solo-hit on solo motif notes while visible');
  assert.equal(canvasDrawCount, drawsBefore, 'Per-note pad pulse does not redraw Canvas 2D');
  ctx.jam.onVisibilityChange(true);
  assert.equal(canvasStub.classList.contains('solo-hit'), false);
  assert.equal(xyWrapStub.classList.contains('solo-hit'), false);
  const hitsHidden = soloHitOnCount;
  advanceTime(2500);
  assert.equal(soloHitOnCount, hitsHidden, 'No pad pulse timers fire while hidden');
  phasePlaying = false;
  ctx.jam.onVisibilityChange(false);

  // R hotkey toggles random melody mode ON/OFF; M switches motif in active mode; Shift+R rerolls random timbre
  keyListeners[0]({ key: 'r', code: 'KeyR', shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, preventDefault: () => {} });
  assert.equal(ctx.jam.getState().motifMode, 'random');
  assert.equal(motifNextStub.getAttribute('data-icon'), 'shuffle');
  const rMotif1 = ctx.jam.getState().soloMotif;
  keyListeners[0]({ key: 'm', code: 'KeyM', shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, preventDefault: () => {} });
  assert.equal(ctx.jam.getState().motifMode, 'random');
  assert.notStrictEqual(ctx.jam.getState().soloMotif, rMotif1, 'M rolls another random motif when random mode is active');
  keyListeners[0]({ key: 'r', code: 'KeyR', shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, preventDefault: () => {} });
  assert.equal(ctx.jam.getState().motifMode, 'curated');
  assert.equal(motifNextStub.getAttribute('data-icon'), 'nextMotif');
  const curIdxBeforeM = ctx.jam.getState().curatedMotifIdx;
  keyListeners[0]({ key: 'm', code: 'KeyM', shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, preventDefault: () => {} });
  assert.equal(ctx.jam.getState().curatedMotifIdx, (curIdxBeforeM + 1) % 12, 'M cycles curated motif');
  const prevRandTimbre = ctx.jam.getState().randomTimbre;
  randTimbreStub.classList.remove('dice-rolling');
  keyListeners[0]({ key: 'R', code: 'KeyR', shiftKey: true, ctrlKey: false, metaKey: false, altKey: false, preventDefault: () => {} });
  assert.equal(ctx.jam.getState().melodyTimbre, 'random');
  assert.notStrictEqual(ctx.jam.getState().randomTimbre, prevRandTimbre, 'Shift+R rerolls random timbre');
  assert.equal(randTimbreStub.classList.contains('dice-rolling'), true);

  // Returning to curated via nextCuratedMotif() restores curated mode
  ctx.jam.nextCuratedMotif(false);
  assert.equal(ctx.jam.getState().motifMode, 'curated');
  assert.equal(ctx.jam.getState().soloMotif.curated, true);
  const curatedAgain = ctx.jam.getState().soloMotif;

  ctx.jam.selectMelodyTimbre('xylophone');
  assert.equal(ctx.jam.getState().melodyTimbre, 'xylophone');
  assert.strictEqual(ctx.jam.getState().soloMotif, curatedAgain, 'Switching instrument keeps current motif');

  // Auto-rotate motif after 5 minutes
  advanceTime(5 * 60 * 1000 + 50);
  assert.notStrictEqual(ctx.jam.getState().soloMotif, curatedAgain, 'Motif auto-rotates every 5 minutes');

  // Shift+I mutes solo
  keyListeners[0]({ key: 'I', code: 'KeyI', shiftKey: true, ctrlKey: false, metaKey: false, altKey: false, preventDefault: () => {} });
  assert.equal(ctx.jam.getState().autoSoloActive, false);
  assert.equal(ctx.jam.getState().melodyTimbre, '');

  // 3. 1-click geometric chord preset cycle preserves Hammond playing style (pad / pulse / arp)
  assert.equal(ctx.jam.getState().accompEnabled, false);
  assert.equal(ctx.jam.getState().accompPattern, 'pad');
  ctx.jam.setAccompPattern('arp');
  assert.equal(ctx.jam.getState().accompEnabled, true);
  assert.equal(ctx.jam.getState().accompPattern, 'arp');
  assert.equal(ctx.jam.getState().accompPresetIdx, 0);
  assert.deepEqual(Array.from(ctx.jam.getState().grid), ['III', 'i', 'VI', 'VII']);

  ctx.jam.cycleAccompPreset();
  assert.equal(ctx.jam.getState().accompEnabled, true);
  assert.equal(ctx.jam.getState().accompPresetIdx, 1);
  assert.equal(ctx.jam.getState().accompPattern, 'arp');
  assert.deepEqual(Array.from(ctx.jam.getState().grid), ['III', 'VII', 'i', 'VI']);

  ctx.jam.cycleAccompPreset();
  assert.equal(ctx.jam.getState().accompEnabled, true);
  assert.equal(ctx.jam.getState().accompPresetIdx, 2);
  assert.equal(ctx.jam.getState().accompPattern, 'arp');
  assert.deepEqual(Array.from(ctx.jam.getState().grid), ['VI', 'V7', 'i', 'IV7']);

  ctx.jam.cycleAccompPreset();
  assert.equal(ctx.jam.getState().accompEnabled, true);
  assert.equal(ctx.jam.getState().accompPresetIdx, 3);
  assert.equal(ctx.jam.getState().accompPattern, 'arp');
  assert.deepEqual(Array.from(ctx.jam.getState().grid), ['VI', 'VII', 'i', 'i']);

  ctx.jam.cycleAccompPreset();
  assert.equal(ctx.jam.getState().accompEnabled, false);
  assert.equal(ctx.jam.getState().accompPresetIdx, -1);
  assert.equal(ctx.jam.getState().accompPattern, 'arp');

  // Calling #jamAccompBtn click cycles back to circle while keeping selected style
  const accompBtnDom = Object.assign(new window.Element(), {
    id: 'jamAccompBtn',
    closest: (sel) => (sel.includes('#jamAccompBtn') ? accompBtnDom : null)
  });
  overlayListeners.get('click')[0]({ target: accompBtnDom });
  assert.equal(ctx.jam.getState().accompEnabled, true);
  assert.equal(ctx.jam.getState().accompPresetIdx, 0);
  assert.equal(ctx.jam.getState().accompPattern, 'arp');

  // Style flyout opens on 'accomp' and clicking a pattern switches style without resetting preset
  ctx.jam.openPanel('accomp');
  assert.equal(ctx.jam.getState().activePanel, 'accomp');
  ctx.jam.cycleAccompPreset();
  assert.equal(ctx.jam.getState().accompPresetIdx, 1);
  const pulsePatDom = Object.assign(new window.Element(), {
    getAttribute: (k) => (k === 'data-jam-accomp-pattern' ? 'pulse' : null),
    closest: (sel) => (sel.includes('[data-jam-accomp-pattern]') ? pulsePatDom : null)
  });
  overlayListeners.get('click')[0]({ target: pulsePatDom });
  assert.equal(ctx.jam.getState().accompPattern, 'pulse');
  assert.equal(ctx.jam.getState().accompPresetIdx, 1);
  ctx.jam.openPanel(null);

  // 4. First X/Y pad tap starts shaker drums and keeps last shaping coords on release
  assert.equal(ctx.jam.getState().drumPreset, 'off');
  assert.equal(centerStub.classList.contains('swinging'), false, 'Metronome stays still without drums/bass');
  canvasListeners.get('pointerdown')[0]({ pointerType: 'touch', button: 0, pointerId: 1, clientX: 64, clientY: 256, preventDefault: () => {} });
  for (const fn of winListeners.get('pointerup') || []) fn({ pointerId: 1, clientX: 64, clientY: 256 });
  assert.equal(ctx.jam.getState().drumPreset, 'shaker');
  assert.equal(centerStub.classList.contains('swinging'), true, 'Metronome swings when drums are active');
  assert.equal(centerStyleVars.get('--jam-beat-dur'), '1.000s');
  ctx.jam.setDrumPreset('off');
  assert.equal(centerStub.classList.contains('swinging'), false);
  ctx.jam.toggleBass(false);
  assert.equal(centerStub.classList.contains('swinging'), true, 'Metronome swings when bass is active');
  ctx.jam.setBpm(120);
  assert.equal(centerStyleVars.get('--jam-beat-dur'), '0.500s');
  ctx.jam.toggleGroove();
  assert.equal(centerStub.classList.contains('swinging'), false, 'Metronome stops while paused');
  ctx.jam.toggleGroove();
  assert.equal(centerStub.classList.contains('swinging'), true);
  ctx.jam.setBpm(60);
  ctx.jam.toggleBass(false);
  ctx.jam.setDrumPreset('shaker');
  assert.equal(ctx.jam.getState().autoSoloActive, true);
  assert.ok(Math.abs(ctx.jam.getState().xyX - 0.2) < 0.01);
  assert.ok(Math.abs(ctx.jam.getState().xyY - 0.2) < 0.01);

  // Arrow keys nudge X/Y register & density
  keyListeners[0]({ key: 'ArrowRight', code: 'ArrowRight', shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, preventDefault: () => {} });
  keyListeners[0]({ key: 'ArrowUp', code: 'ArrowUp', shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, preventDefault: () => {} });
  assert.ok(Math.abs(ctx.jam.getState().xyX - 0.3) < 0.01);
  assert.ok(Math.abs(ctx.jam.getState().xyY - 0.3) < 0.01);

  // 4b. Pad Float: right-click on pad toggles on/off, background contextmenu still toggles Clean Mode
  const padTargetStub = Object.assign(new window.Element(), {
    id: 'jamXyCanvas',
    closest: (sel) => (sel.includes('#jamXyCanvas') ? padTargetStub : null)
  });
  const bgTargetStub = Object.assign(new window.Element(), {
    closest: () => null
  });
  assert.equal(ctx.jam.getState().padFloatActive, false);
  overlayListeners.get('contextmenu')[0]({ target: padTargetStub, preventDefault: () => {} });
  assert.equal(ctx.jam.getState().padFloatActive, true);
  overlayListeners.get('contextmenu')[0]({ target: padTargetStub, preventDefault: () => {} });
  assert.equal(ctx.jam.getState().padFloatActive, false);
  const cleanBefore = ctx.jam.getState().notesHidden;
  overlayListeners.get('contextmenu')[0]({ target: bgTargetStub, preventDefault: () => {} });
  assert.equal(ctx.jam.getState().notesHidden, !cleanBefore);
  overlayListeners.get('contextmenu')[0]({ target: bgTargetStub, preventDefault: () => {} });
  assert.equal(ctx.jam.getState().notesHidden, cleanBefore);

  // Two-finger touch tap on pad toggles Pad Float ON without permanently shifting coords from finger #1
  const xBefore2f = ctx.jam.getState().xyX;
  const yBefore2f = ctx.jam.getState().xyY;
  canvasListeners.get('pointerdown')[0]({ pointerType: 'touch', button: 0, pointerId: 10, clientX: 280, clientY: 40, preventDefault: () => {} });
  canvasListeners.get('pointerdown')[0]({ pointerType: 'touch', button: 0, pointerId: 11, clientX: 260, clientY: 60, preventDefault: () => {} });
  for (const fn of winListeners.get('pointerup') || []) fn({ pointerId: 10, clientX: 280, clientY: 40 });
  for (const fn of winListeners.get('pointerup') || []) fn({ pointerId: 11, clientX: 260, clientY: 60 });
  assert.equal(ctx.jam.getState().padFloatActive, true);
  assert.ok(Math.abs(ctx.jam.getState().xyX - xBefore2f) < 0.001);
  assert.ok(Math.abs(ctx.jam.getState().xyY - yBefore2f) < 0.001);

  // Visual glide redraws smoothly (~60ms cadence) while floating, and pauses completely when hidden
  const drawsFloatStart = canvasDrawCount;
  advanceTime(250);
  assert.ok(canvasDrawCount >= drawsFloatStart + 3, 'Pad Float glides smoothly between bar waypoints');

  // Advancing time drifts (xyX, xyY) smoothly within [0.14, 0.86]; hidden tab pauses canvas glide while continuing gentle audio drift
  advanceTime(5000);
  const floatedX = ctx.jam.getState().xyX;
  const floatedY = ctx.jam.getState().xyY;
  assert.ok(floatedX !== xBefore2f || floatedY !== yBefore2f, 'Pad Float moves cursor smoothly over time');
  assert.ok(floatedX >= 0.14 && floatedX <= 0.86 && floatedY >= 0.14 && floatedY <= 0.86);
  ctx.jam.onVisibilityChange(true);
  const drawsFloatHidden = canvasDrawCount;
  advanceTime(13000);
  assert.equal(canvasDrawCount, drawsFloatHidden, 'Pad Float stops visual glide timers while hidden');
  const bgFloatedX = ctx.jam.getState().xyX;
  const bgFloatedY = ctx.jam.getState().xyY;
  assert.ok(bgFloatedX !== floatedX || bgFloatedY !== floatedY, 'Pad Float continues gentle audio drift while hidden');
  assert.ok(bgFloatedX >= 0.14 && bgFloatedX <= 0.86 && bgFloatedY >= 0.14 && bgFloatedY <= 0.86);
  ctx.jam.onVisibilityChange(false);

  // F hotkey toggles Pad Float OFF
  keyListeners[0]({ key: 'f', code: 'KeyF', shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, preventDefault: () => {} });
  assert.equal(ctx.jam.getState().padFloatActive, false);

  // 5. Hotkeys modal (.) closes before Escape exits Jam
  keyListeners[0]({ key: '.', code: 'Period', shiftKey: false, metaKey: false, ctrlKey: false, altKey: false, preventDefault: () => {} });
  assert.equal(ctx.jam.isHotkeysOpen(), true);
  keyListeners[0]({ key: 'Escape', code: 'Escape', shiftKey: false, metaKey: false, ctrlKey: false, altKey: false, preventDefault: () => {} });
  assert.equal(ctx.jam.isHotkeysOpen(), false);
  assert.equal(ctx.jam.isOpen(), true);

  // 6. Exiting Jam stops solo and resumes main audio
  keyListeners[0]({ key: 'Escape', code: 'Escape', shiftKey: false, metaKey: false, ctrlKey: false, altKey: false, preventDefault: () => {} });
  assert.equal(ctx.jam.isOpen(), false);
  assert.equal(centerStub.classList.contains('swinging'), false, 'Metronome stops on close');
  assert.equal(ctx.jam.getState().autoSoloActive, false);
  assert.equal(mainPlayCalls, 1);

  // 7. #jamExitBtn shows full-screen compact session duration (~1.8s), then fades out smoothly (without returning to Meditation)
  // Motif lamp dot orbits inside Next button on curated switches, fades out gently, and hides in random motif mode
  ctx.jam.open();
  assert.match(overlayStub.innerHTML, /id="jamMotifRing"/);
  assert.match(overlayStub.innerHTML, /id="jamMotifDot"/);
  ctx.jam.setMelodyTimbre('glucophone');
  const ringIdx0 = ctx.jam.getState().curatedMotifIdx;
  const cx0 = motifDotStub.getAttribute('cx');
  const cy0 = motifDotStub.getAttribute('cy');
  ctx.jam.nextMotif(false);
  const ringIdx1 = ctx.jam.getState().curatedMotifIdx;
  assert.notEqual(ringIdx1, ringIdx0);
  assert.equal(motifRingStub.classList.contains('lit'), true, 'Motif lamp lights up on curated switch');
  assert.equal(motifDotStub.getAttribute('data-motif-idx'), String(ringIdx1));
  assert.ok(motifDotStub.getAttribute('cx') !== cx0 || motifDotStub.getAttribute('cy') !== cy0, 'Motif dot orbits to next clock position');
  advanceTime(1700);
  assert.equal(motifRingStub.classList.contains('lit'), false, 'Motif lamp fades out after timeout');
  ctx.jam.nextMotif(false);
  assert.equal(motifRingStub.classList.contains('lit'), true);
  ctx.jam.toggleRandomMotifMode(false);
  assert.equal(ctx.jam.getState().motifMode, 'random');
  assert.equal(motifRingStub.classList.contains('lit'), false, 'Motif lamp cancels immediately in random motif mode');
  ctx.jam.toggleRandomMotifMode(false);
  assert.equal(ctx.jam.getState().motifMode, 'curated');
  assert.equal(motifRingStub.classList.contains('lit'), true, 'Motif lamp lights back up when returning to curated mode');
  assert.equal(motifDotStub.getAttribute('data-motif-idx'), String(ctx.jam.getState().curatedMotifIdx));
  ctx.jam.close();

  breathOn = true;
  ctx.jam.open();
  assert.equal(breathOn, false);
  advanceTime(125000);
  const exitBtnStub = Object.assign(new window.Element(), { id: 'jamExitBtn', closest: (sel) => (sel.includes('#jamExitBtn') ? exitBtnStub : null) });
  overlayListeners.get('click')[0]({ target: exitBtnStub });
  assert.equal(ctx.jam.isOpen(), true, 'Exit curtain stays open before smooth fade-out');
  assert.equal(exitSummaryStub.classList.contains('open'), true);
  assert.equal(exitSummaryTimeStub.textContent, '2m');
  advanceTime(1800);
  assert.equal(ctx.jam.isOpen(), false);
  assert.equal(breathOn, false, 'Exiting Jam does not restore Meditation');
  assert.equal(overlayStub.classList.contains('exiting-slow'), true);
  advanceTime(750);
  assert.equal(overlayStub.classList.contains('exiting-slow'), false);
  assert.equal(exitSummaryStub.classList.contains('open'), false);

  // Clicking the exit curtain early closes smoothly right away and formats hours compactly (1h20m)
  ctx.jam.open();
  advanceTime(4800000);
  overlayListeners.get('click')[0]({ target: exitBtnStub });
  assert.equal(exitSummaryTimeStub.textContent, '1h20m');
  assert.equal(ctx.jam.isOpen(), true);
  const exitSummaryClickStub = Object.assign(new window.Element(), { id: 'jamExitSummary', closest: (sel) => (sel.includes('#jamExitSummary') ? exitSummaryClickStub : null) });
  overlayListeners.get('click')[0]({ target: exitSummaryClickStub });
  assert.equal(ctx.jam.isOpen(), false);
  advanceTime(750);
  assert.equal(exitSummaryStub.classList.contains('open'), false);
});

test('[beta/index.html] Jam Mode reality anchors: Sleep Timer fade-out, 45m session flash, and event-driven dot clock', () => {
  const startMs = new Date(2026, 11, 28, 9, 15, 0, 0).getTime();
  const { api, window, advanceTime } = loadPlayerModule('beta/index.html', { nowMs: startMs });
  window.Element = class Element {};
  const makeCls = () => {
    const set = new Set();
    return {
      add: (...cs) => cs.forEach((c) => set.add(c)),
      remove: (...cs) => cs.forEach((c) => set.delete(c)),
      toggle: (c, f) => (f === undefined ? (set.has(c) ? set.delete(c) : set.add(c)) : (f ? set.add(c) : set.delete(c))),
      contains: (c) => set.has(c)
    };
  };
  let canvasDraws = 0;
  const overlayListeners = new Map();
  const canvasStub = {
    width: 320,
    height: 320,
    classList: makeCls(),
    getContext: () => ({ clearRect() { canvasDraws += 1; }, beginPath() {}, moveTo() {}, lineTo() {}, arc() {}, fill() {}, stroke() {}, save() {}, restore() {}, clip() {}, fillText() {} }),
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 320, height: 320 }),
    addEventListener() {}
  };
  const makeStubWithEvents = () => {
    const listeners = new Map();
    const attrs = new Map();
    return {
      textContent: '',
      style: {},
      classList: makeCls(),
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => attrs.get(k) ?? null,
      addEventListener: (t, fn) => {
        if (!listeners.has(t)) listeners.set(t, []);
        listeners.get(t).push(fn);
      },
      getBoundingClientRect: () => ({ left: 0, width: 210 }),
      listeners
    };
  };
  const winListeners = new Map();
  const origAddWin = window.addEventListener.bind(window);
  window.addEventListener = (t, fn, opts) => {
    if (!winListeners.has(t)) winListeners.set(t, []);
    winListeners.get(t).push(fn);
    return origAddWin(t, fn, opts);
  };
  const bpmFlashStub = { textContent: '', classList: makeCls() };
  const sandGrainStubs = Array.from({ length: 45 }, () => ({ classList: makeCls() }));
  const sandRingStub = {
    classList: makeCls(),
    querySelectorAll: (sel) => (sel === '.jam-sand-grain' ? sandGrainStubs : [])
  };
  const stopWrapStub = makeStubWithEvents();
  const stopBtnStub = makeStubWithEvents();
  const stopRingFillStub = makeStubWithEvents();
  const stopTimerReadoutStub = makeStubWithEvents();
  const stopCordStub = makeStubWithEvents();
  const stopCordLineStub = makeStubWithEvents();
  const stopCordValStub = makeStubWithEvents();
  const spatialWrapStub = makeStubWithEvents();
  const spatialBtnStub = makeStubWithEvents();
  const masterVolPopStub = makeStubWithEvents();
  masterVolPopStub.getBoundingClientRect = () => ({ top: 100, height: 100 });
  const volFillStub = makeStubWithEvents();
  const overlayStub = {
    innerHTML: '',
    classList: makeCls(),
    setAttribute() {},
    addEventListener: (t, fn) => {
      if (!overlayListeners.has(t)) overlayListeners.set(t, []);
      overlayListeners.get(t).push(fn);
    },
    querySelector: (sel) => {
      if (sel === '#jamXyCanvas') return canvasStub;
      if (sel === '#jamBpmFlash') return bpmFlashStub;
      if (sel === '#jamSandRing') return sandRingStub;
      if (sel === '#jamGrooveToggleWrap') return stopWrapStub;
      if (sel === '#jamGrooveToggleBtn') return stopBtnStub;
      if (sel === '#jamStopRingFill') return stopRingFillStub;
      if (sel === '#jamStopTimerReadout') return stopTimerReadoutStub;
      if (sel === '#jamStopCord') return stopCordStub;
      if (sel === '#jamStopCordLine') return stopCordLineStub;
      if (sel === '#jamStopCordVal') return stopCordValStub;
      if (sel === '#jamSpatialWrap') return spatialWrapStub;
      if (sel === '#jamSpatialBtn') return spatialBtnStub;
      if (sel === '#jamMasterVolPop') return masterVolPopStub;
      if (sel === '#jamVolFill') return volFillStub;
      return null;
    },
    querySelectorAll: () => []
  };
  api.el.jamOverlay = overlayStub;
  // Keep launcher visible to confirm Chime still fires when Jam Mode is open
  api.el.launcher.classList.remove('hidden');
  let mainPlayCalls = 0;
  api.el.audio.src = 'blob:track';
  api.el.audio.paused = false;
  api.el.audio.pause = () => { api.el.audio.paused = true; };
  api.el.audio.play = () => { mainPlayCalls += 1; api.el.audio.paused = false; return Promise.resolve(); };
  const stopArgs = [];
  const duckCalls = [];
  window.TapeBeta.jamAudio.createJamAudioEngine = () => ({
    setConfig() {},
    setMasterVolume() {},
    setDuckGain(scale, rampMs) { duckCalls.push({ scale, rampMs }); },
    setSpatialMode() {},
    syncRunning() {},
    stopAll(opts) { stopArgs.push(opts); },
    getPlaybackPhase: () => ({ playing: false, loopStartTime: 0, loopDurSec: 8, currentTime: 0 })
  });
  const state = {
    curVolume: 0.8,
    isMuted: false,
    chimeOn: true,
    bgNoiseOn: false,
    ambient: { purr: { on: false }, fire: { on: false } },
    sleepEndMs: 0,
    sleepTotalMs: 0,
    sleepPreset: '0',
    sleepEndOfTrack: false,
    sleepWaitReturn: false
  };
  const ctx = {
    el: api.el,
    KEYS: { sleepTs: 'sleepTs' },
    ICONS: { up: '', down: '' },
    state,
    ui: { showToast() {}, hideTooltip() {}, setTip() {} },
    modes: { syncAudioLoopToRadio() {}, exitRadioIfActive() {} },
    player: { getTrackDuration: () => 0 },
    library: { savePrefs() {} },
    clock: { getState: () => ({ breathOn: false }), setClockBreath() {} }
  };
  ctx.sound = window.TapeBeta.sound.createSoundController(ctx);
  ctx.jam = window.TapeBeta.jam.createJamController(ctx);
  const timers = window.TapeBeta.timers.createTimersController(ctx);
  ctx.timers = timers;

  // Open Jam Mode: bottom sleep bar is removed; Stop button houses pull-cord Sleep Timer + ring
  ctx.jam.open();
  ctx.jam.setDrumPreset('shaker');
  assert.doesNotMatch(overlayStub.innerHTML, /id="jamSleepRail"/);
  assert.match(overlayStub.innerHTML, /id="jamGrooveToggleWrap"/);
  assert.match(overlayStub.innerHTML, /id="jamStopRingFill"/);
  assert.match(overlayStub.innerHTML, /id="jamStopTimerReadout"/);
  assert.match(overlayStub.innerHTML, /id="jamStopCord"/);
  assert.match(overlayStub.innerHTML, /id="jamMasterVolPop"/);

  // Pull down on Stop button like a cord -> preview & start 45m sleep timer -> ring & minutes-only readout
  const jamCss = readRepoFile('beta/css/jam.css');
  assert.match(jamCss, /\.jam-stop-ring\s*\{[^}]*rotate\(90deg\)/);
  stopBtnStub.listeners.get('pointerdown')[0]({ pointerType: 'touch', button: 0, pointerId: 91, clientY: 200 });
  advanceTime(240);
  assert.equal(stopWrapStub.classList.contains('pulling'), true);
  winListeners.get('pointermove')[0]({ pointerId: 91, clientY: 340 });
  assert.equal(stopCordValStub.textContent, '45m');
  winListeners.get('pointerup')[0]({ pointerId: 91 });
  assert.equal(stopWrapStub.classList.contains('pulling'), false);
  assert.equal(state.sleepPreset, '45');
  assert.equal(stopWrapStub.classList.contains('sleep-active'), true);
  assert.equal(stopTimerReadoutStub.textContent, '45m');
  assert.equal(stopRingFillStub.style.strokeDashoffset, '0.00');

  // Pull back up to top cancels active sleep timer
  stopBtnStub.listeners.get('pointerdown')[0]({ pointerType: 'touch', button: 0, pointerId: 93, clientY: 200 });
  advanceTime(240);
  winListeners.get('pointermove')[0]({ pointerId: 93, clientY: 200 });
  assert.equal(stopCordValStub.textContent, 'Off');
  winListeners.get('pointerup')[0]({ pointerId: 93 });
  assert.equal(state.sleepPreset, '0');
  assert.equal(stopWrapStub.classList.contains('sleep-active'), false);
  assert.equal(stopTimerReadoutStub.textContent, '');

  // Proportional 45m spool ring: 15m sits at 1/3 clockwise and shrinks cleanly as time passes
  advanceTime(10);
  timers.setSleepTimer('15');
  assert.equal(state.sleepPreset, '15');
  assert.equal(stopTimerReadoutStub.textContent, '15m');
  assert.equal(stopRingFillStub.style.strokeDashoffset, (2 * Math.PI * 29.5 * (1 - 15 / 45)).toFixed(2));
  advanceTime(5 * 60 * 1000);
  ctx.jam.syncSleepBarUI();
  assert.equal(stopTimerReadoutStub.textContent, '10m');
  assert.equal(stopRingFillStub.style.strokeDashoffset, (2 * Math.PI * 29.5 * (1 - 10 / 45)).toFixed(2));

  // Normal tap on Stop button stops groove AND clears active Sleep Timer
  const stopClickStub = Object.assign(new window.Element(), { id: 'jamGrooveToggleBtn', closest: (sel) => (sel.includes('#jamGrooveToggleBtn') ? stopClickStub : null) });
  overlayListeners.get('click')[0]({ target: stopClickStub });
  assert.equal(state.sleepPreset, '0');
  assert.equal(ctx.jam.isPlaying(), false);

  // Desktop hover on Spatial wrap opens vertical master volume bar and allows direct dragging
  spatialWrapStub.listeners.get('pointerenter')[0]({ pointerType: 'mouse' });
  advanceTime(150);
  assert.equal(masterVolPopStub.classList.contains('open'), true);
  masterVolPopStub.listeners.get('pointerdown')[0]({ pointerType: 'mouse', button: 0, pointerId: 94, clientY: 160, preventDefault() {}, stopPropagation() {} });
  assert.equal(volFillStub.style.height, '40%');
  winListeners.get('pointerup')[0]({ pointerId: 94 });
  spatialWrapStub.listeners.get('pointerleave')[0]({ pointerType: 'mouse' });
  advanceTime(200);
  assert.equal(masterVolPopStub.classList.contains('open'), false);

  // Mobile long-press on Spatial opens vertical volume bar and KEEPS it open until dragged/released
  assert.equal(ctx.jam.getState().spatialMode, 0);
  spatialBtnStub.listeners.get('pointerdown')[0]({ pointerType: 'touch', button: 0, pointerId: 92, clientY: 300 });
  advanceTime(280);
  assert.equal(masterVolPopStub.classList.contains('open'), true);
  winListeners.get('pointerup')[0]({ pointerId: 92 });
  assert.equal(masterVolPopStub.classList.contains('open'), true, 'Long-tap keeps volume bar open on mobile');
  const spatialClickStub = Object.assign(new window.Element(), { id: 'jamSpatialBtn', closest: (sel) => (sel.includes('#jamSpatialBtn') ? spatialClickStub : null) });
  overlayListeners.get('click')[0]({ target: spatialClickStub });
  assert.equal(ctx.jam.getState().spatialMode, 0, 'Post-hold click must not cycle Spatial mode');
  masterVolPopStub.listeners.get('pointerdown')[0]({ pointerType: 'touch', button: 0, pointerId: 95, clientY: 130, preventDefault() {}, stopPropagation() {} });
  assert.equal(volFillStub.style.height, '70%');
  winListeners.get('pointerup')[0]({ pointerId: 95 });
  assert.equal(masterVolPopStub.classList.contains('open'), false, 'Releasing touch drag on volume bar closes it');

  // Dot-clock is hidden at rest (no idle minute redraws)
  ctx.jam.setDrumPreset('shaker');
  assert.equal(ctx.jam.isPlaying(), true);
  assert.equal(ctx.jam.getState().clockPeekActive, false);
  const drawsAtRest = canvasDraws;
  advanceTime(61 * 1000);
  assert.equal(canvasDraws, drawsAtRest, 'No idle clock redraws while pad is clean at rest');

  // Single background tap shows dot-clock + current session duration for 3.5s, then clears cleanly
  const bgTarget = Object.assign(new window.Element(), { closest: () => null });
  overlayListeners.get('click')[0]({ target: bgTarget, clientX: 20, clientY: 20 });
  assert.equal(ctx.jam.getState().clockPeekActive, true);
  assert.equal(bpmFlashStub.classList.contains('show'), true);
  assert.equal(bpmFlashStub.classList.contains('session-flash'), true);
  assert.match(bpmFlashStub.textContent, /^\d+m$/);
  advanceTime(3600);
  assert.equal(ctx.jam.getState().clockPeekActive, false);
  assert.equal(bpmFlashStub.classList.contains('show'), false);

  // Double-tap on background toggles Clean Mode and dismisses clock peek + session flash
  overlayListeners.get('click')[0]({ target: bgTarget, clientX: 20, clientY: 20 });
  assert.equal(ctx.jam.getState().clockPeekActive, true);
  assert.equal(bpmFlashStub.classList.contains('show'), true);
  const cleanBefore = ctx.jam.getState().notesHidden;
  overlayListeners.get('click')[0]({ target: bgTarget, clientX: 22, clientY: 22 });
  assert.equal(ctx.jam.getState().notesHidden, !cleanBefore);
  assert.equal(ctx.jam.getState().clockPeekActive, false);
  assert.equal(bpmFlashStub.classList.contains('show'), false);

  // Half-hour Chime shows dot-clock, ducks Jam smoothly (1400ms), restores after tail (2500ms), and clears clock after 7s
  duckCalls.length = 0;
  ctx.sound.triggerHalfHourChime(true, false, new Date(2026, 11, 28, 9, 30, 0, 0));
  assert.equal(ctx.jam.getState().clockPeekActive, true);
  assert.deepEqual(duckCalls, [{ scale: 0, rampMs: 1400 }]);
  advanceTime(3800);
  assert.equal(duckCalls.length, 1, 'Jam stays ducked until chime tail ends');
  advanceTime(200);
  assert.deepEqual(duckCalls, [
    { scale: 0, rampMs: 1400 },
    { scale: 1, rampMs: 1500 }
  ]);
  advanceTime(3100);
  assert.equal(ctx.jam.getState().clockPeekActive, false);

  // Sleep Timer fades out Jam Mode smoothly and prevents resuming main audio on exit
  timers.finishSleepTimer();
  assert.equal(ctx.jam.isPlaying(), false);
  assert.equal(stopArgs[stopArgs.length - 1]?.fadeSec, 6);
  ctx.jam.close();
  assert.equal(mainPlayCalls, 0, 'Exiting after Sleep Timer must not resume main audio');

  // Re-open Jam Mode: 45-minute sand-grain ring fills from 12 o'clock (1/min) and resets with "45m" flash
  ctx.jam.open();
  assert.match(overlayStub.innerHTML, /id="jamSandRing"/);
  assert.equal((overlayStub.innerHTML.match(/class="jam-sand-grain"/g) || []).length, 45);
  assert.equal(ctx.jam.getState().sandGrainsLit, 0);
  const drawsBeforeSand = canvasDraws;
  advanceTime(60 * 1000 + 100);
  assert.equal(ctx.jam.getState().sandGrainsLit, 1);
  assert.equal(sandGrainStubs[0].classList.contains('lit'), true);
  assert.equal(sandGrainStubs[1].classList.contains('lit'), false);
  assert.equal(canvasDraws, drawsBeforeSand, 'Sand grains update via CSS classes without redrawing Canvas');
  advanceTime(44 * 60 * 1000 + 100);
  assert.equal(ctx.jam.getState().sandGrainsLit, 45);
  assert.equal(sandRingStub.classList.contains('complete'), true);
  assert.equal(sandGrainStubs[44].classList.contains('lit'), true);
  assert.equal(bpmFlashStub.textContent, '45m');
  assert.equal(bpmFlashStub.classList.contains('session-flash'), true);
  assert.equal(bpmFlashStub.classList.contains('show'), true);
  assert.equal(ctx.jam.getState().clockPeekActive, true);
  advanceTime(3600);
  assert.equal(bpmFlashStub.classList.contains('show'), false);
  assert.equal(ctx.jam.getState().clockPeekActive, false);
  assert.equal(sandRingStub.classList.contains('complete'), false);
  assert.equal(ctx.jam.getState().sandGrainsLit, 0);
  advanceTime(60 * 1000);
  assert.equal(ctx.jam.getState().sandGrainsLit, 1, 'New 45m cycle restarts cleanly from 12 o\'clock');

  // Hidden tab stops clock peek, sand-grain ring, and session anchor timers
  ctx.jam.onVisibilityChange(true);
  const drawsHidden = canvasDraws;
  const grainsHidden = ctx.jam.getState().sandGrainsLit;
  advanceTime(50 * 60 * 1000);
  assert.equal(canvasDraws, drawsHidden, 'No clock redraws while hidden');
  assert.equal(ctx.jam.getState().sandGrainsLit, grainsHidden, 'Sand grain timers pause while hidden');
  assert.equal(bpmFlashStub.classList.contains('show'), false, 'Session anchor flash stays stopped while hidden');
  assert.equal(ctx.jam.getState().clockPeekActive, false);
  ctx.jam.close();
});

test('[beta/index.html] Jam Mode fades main music out smoothly on enter and fades back in on exit (ending Meditation cleanly)', async () => {
  const { api, window, advanceTime } = loadPlayerModule('beta/index.html');
  const ramps = [];
  let cancelDuckCalls = 0;
  let markLocalPauseCalls = 0;
  let breathOn = true;
  let pauseCalls = 0;
  let playCalls = 0;

  api.el.audio.src = 'blob:mix';
  api.el.audio.paused = false;
  api.el.audio.volume = 0.2;
  api.el.audio.pause = () => { pauseCalls++; api.el.audio.paused = true; };
  api.el.audio.play = () => { playCalls++; api.el.audio.paused = false; return Promise.resolve(); };

  const ctx = {
    el: api.el,
    state: { curVolume: 0.8, radioOn: false },
    ui: { showToast: () => {}, hideTooltip: () => {} },
    sound: {
      getSharedAudioCtx: () => null,
      rampAudioVolume: (from, to, ms) => { ramps.push([from, to, ms]); api.el.audio.volume = to; },
      cancelAudioDuck: () => { cancelDuckCalls++; },
      markLocalMainPause: () => { markLocalPauseCalls++; }
    },
    player: {
      getTargetAudioVolume: () => (breathOn ? 0.2 : 0.8)
    },
    clock: {
      getState: () => ({ analogClockOn: true, calendarOn: false, breathOn }),
      setClockBreath: (v) => { breathOn = Boolean(v); }
    }
  };
  const jam = window.TapeBeta.jam.createJamController(ctx);
  jam.init();

  // 1. Open while Meditation is active: ends Meditation and ramps music down over 450ms
  jam.open();
  assert.equal(breathOn, false);
  assert.equal(pauseCalls, 0);
  assert.deepEqual(ramps[ramps.length - 1], [0.2, 0, 450]);
  advanceTime(470);
  assert.equal(pauseCalls, 1);
  assert.equal(markLocalPauseCalls, 1);
  assert.equal(api.el.audio.paused, true);

  // 2. Close does NOT restore Meditation and fades music back in smoothly to normal target (0.8)
  const cancelsBeforeClose = cancelDuckCalls;
  jam.close();
  await new Promise(setImmediate);
  assert.equal(breathOn, false);
  assert.equal(playCalls, 1);
  assert.ok(cancelDuckCalls > cancelsBeforeClose);
  assert.deepEqual(ramps[ramps.length - 1], [0, 0.8, 650]);

  // 3. Closing mid-fade-out cancels pending pause and ramps smoothly back up
  pauseCalls = 0;
  ramps.length = 0;
  api.el.audio.paused = false;
  api.el.audio.volume = 0.8;
  jam.open();
  assert.deepEqual(ramps[0], [0.8, 0, 450]);
  advanceTime(200);
  assert.equal(pauseCalls, 0);
  jam.close();
  advanceTime(500);
  assert.equal(pauseCalls, 0, 'Pending fade-out pause must be canceled when closing mid-fade');
  assert.equal(ramps[1][1], 0.8);
  assert.equal(ramps[1][2], 650);

  // 4. When music was already paused before entering Jam Mode, closing never starts playback
  playCalls = 0;
  api.el.audio.paused = true;
  jam.open();
  jam.close();
  await new Promise(setImmediate);
  assert.equal(playCalls, 0);
});

test('[beta/index.html] Gestures help icon uses monochrome ? SVG and Jam Mode restores ambient button while keeping layers and loop alive in background', () => {
  const html = readRepoFile('beta/index.html');
  assert.match(html, /id="infoGuideTouchIco" hidden><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9\.1 8\.8a3 3 0 0 1 5\.83 1c0 2-2\.93 2\.7-2\.93 4\.4"\/><circle cx="12" cy="18" r="0\.95" fill="currentColor" stroke="none"\/><\/svg><\/span>/);
  const jamViewSrc = readRepoFile('beta/js/jam/view.js');
  assert.match(jamViewSrc, /touch:\s*'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9\.1 8\.8a3 3 0 0 1 5\.83 1c0 2-2\.93 2\.7-2\.93 4\.4"\/><circle cx="12" cy="18" r="0\.95" fill="currentColor" stroke="none"\/><\/svg>'/);
  const keepaliveSrc = readRepoFile('beta/js/core/audio/keepalive.js');
  assert.match(keepaliveSrc, /Boolean\(isJamActive\?\.\(\)\)/);

  const { api, window, advanceTime } = loadPlayerModule('beta/index.html');
  window.Element = class Element {};
  let coarse = true;
  window.matchMedia = (q) => ({ matches: q === '(pointer: coarse)' ? coarse : false });

  const makeStub = () => {
    const classes = new Set();
    const attrs = new Map();
    const listeners = new Map();
    return {
      hidden: false,
      style: {},
      textContent: '',
      listeners,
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
      }
    };
  };

  const winListeners = new Map();
  const origAddWin = window.addEventListener.bind(window);
  window.addEventListener = (t, fn, opts) => {
    if (!winListeners.has(t)) winListeners.set(t, []);
    winListeners.get(t).push(fn);
    return origAddWin(t, fn, opts);
  };

  const fireVolFillStub = makeStub();
  const fireVolPopStub = makeStub();
  fireVolPopStub.querySelector = (sel) => (sel === '.jam-amb-vol-fill' ? fireVolFillStub : null);

  const overlayStub = makeStub();
  overlayStub.innerHTML = '';
  overlayStub.querySelector = (sel) => (sel === '[data-jam-ambient-vol="fire"]' ? fireVolPopStub : null);
  overlayStub.querySelectorAll = () => [];
  api.el.jamOverlay = overlayStub;

  const ambientEvents = [];
  const ambientVolEvents = [];
  let stopCalls = 0;
  let keepaliveCalls = [];
  const fakeEngine = {
    stopAll: () => { stopCalls += 1; },
    syncRunning: () => {},
    setConfig: () => {},
    setMasterVolume: () => {},
    setSpatialMode: () => {},
    getPlaybackPhase: () => ({ playing: true, loopStartTime: 0, loopDurSec: 8, currentTime: 0 })
  };
  const state = {
    curVolume: 0.7,
    bgNoiseOn: true,
    bgNoiseVol: 0.35,
    ambient: { purr: { on: true, vol: 0.4 }, fire: { on: false, vol: 0.4 } }
  };
  const ctx = {
    el: api.el,
    state,
    ui: { showToast: () => {}, hideTooltip: () => {} },
    sound: {
      getSharedAudioCtx: () => null,
      syncJamKeepalive: (on) => keepaliveCalls.push(on),
      setBgNoise: (on, opts) => { state.bgNoiseOn = Boolean(on); ambientEvents.push(['noise', on, opts]); },
      setBgNoiseVolume: (vol, persist) => { state.bgNoiseVol = vol; ambientVolEvents.push(['noise', vol, persist]); },
      setAmbient: (kind, on, opts) => { state.ambient[kind].on = Boolean(on); ambientEvents.push([kind, on, opts]); },
      setAmbientVolume: (kind, vol, persist) => { state.ambient[kind].vol = vol; ambientVolEvents.push([kind, vol, persist]); },
      toggleAllAmbient: (opts) => {
        const any = Boolean(state.bgNoiseOn || state.ambient.purr.on || state.ambient.fire.on);
        if (any) {
          state.bgNoiseOn = false;
          state.ambient.purr.on = false;
          state.ambient.fire.on = false;
        } else {
          state.bgNoiseOn = true;
          state.ambient.purr.on = true;
        }
        ambientEvents.push(['all', !any, opts]);
      }
    }
  };
  window.TapeBeta.jamAudio.createJamAudioEngine = () => fakeEngine;
  const jam = window.TapeBeta.jam.createJamController(ctx);
  jam.init();
  assert.match(overlayStub.innerHTML, /id="jamHotkeysTouchIco" hidden><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9\.1 8\.8a3 3 0 0 1 5\.83 1c0 2-2\.93 2\.7-2\.93 4\.4"\/><circle cx="12" cy="18" r="0\.95" fill="currentColor" stroke="none"\/><\/svg><\/span>/);
  assert.doesNotMatch(overlayStub.innerHTML, /jamScenesBtn/);
  assert.match(overlayStub.innerHTML, /id="jamAmbientWrap"/);
  assert.match(overlayStub.innerHTML, /id="jamAmbientBtn"/);
  assert.match(overlayStub.innerHTML, /id="jamAmbientPanel"/);
  assert.match(overlayStub.innerHTML, /data-jam-ambient-vol="purr"/);
  assert.match(overlayStub.innerHTML, /data-jam-ambient-vol="noise"/);
  assert.match(overlayStub.innerHTML, /data-jam-ambient-vol="fire"/);
  assert.match(overlayStub.innerHTML, /id="jamAccompPanel"/);

  // Mobile: opening Jam keeps active ambient layers playing, and backgrounding does NOT stop baked loop
  jam.open();
  assert.equal(state.bgNoiseOn, true);
  assert.equal(state.ambient.purr.on, true);
  assert.equal(ambientEvents.length, 0);
  stopCalls = 0;
  jam.onVisibilityChange(true);
  assert.equal(stopCalls, 0, 'OfflineAudioContext-baked loop keeps playing when backgrounded');
  jam.onVisibilityChange(false);

  // Holding an ambient layer icon opens its vertical volume slider, auto-enables layer, drags smoothly, and persists on release
  const fireBtnDom = Object.assign(new window.Element(), {
    classList: makeStub().classList,
    getAttribute: (k) => (k === 'data-jam-ambient' ? 'fire' : null),
    closest: (sel) => (sel.includes('[data-jam-ambient]') ? fireBtnDom : null)
  });
  overlayStub.listeners.get('pointerdown')[0]({ pointerType: 'touch', button: 0, pointerId: 77, clientY: 300, target: fireBtnDom });
  advanceTime(280);
  assert.equal(state.ambient.fire.on, true, 'Holding off ambient layer turns it on for audible volume adjustment');
  assert.equal(fireVolPopStub.classList.contains('open'), true);
  assert.equal(fireVolFillStub.style.height, '40%');
  winListeners.get('pointermove')[0]({ pointerId: 77, clientY: 272 });
  assert.equal(fireVolFillStub.style.height, '65%');
  assert.deepEqual(JSON.parse(JSON.stringify(ambientVolEvents)), [['fire', 0.65, false]]);
  winListeners.get('pointerup')[0]({ pointerId: 77 });
  assert.equal(fireVolPopStub.classList.contains('open'), false);
  assert.deepEqual(JSON.parse(JSON.stringify(ambientVolEvents)), [['fire', 0.65, false], ['fire', 0.65, true]]);
  // Post-hold click is suppressed and does not turn fire off
  overlayStub.listeners.get('click')[0]({ target: fireBtnDom });
  assert.equal(state.ambient.fire.on, true);
  jam.toggleAmbientLayer('fire');
  assert.equal(state.ambient.fire.on, false);

  // Ambient layer and global toggles work inside Jam Mode
  jam.toggleAmbientLayer('fire');
  assert.equal(state.ambient.fire.on, true);
  jam.toggleAmbientAll();
  assert.equal(state.bgNoiseOn, false);
  assert.equal(state.ambient.purr.on, false);
  assert.equal(state.ambient.fire.on, false);
  jam.toggleAmbientAll();
  assert.equal(state.bgNoiseOn, true);
  assert.equal(state.ambient.purr.on, true);

  // Closing Jam leaves active ambient layers unchanged
  ambientEvents.length = 0;
  jam.close();
  assert.equal(state.bgNoiseOn, true);
  assert.equal(state.ambient.purr.on, true);
  assert.equal(state.ambient.fire.on, false);
  assert.equal(ambientEvents.length, 0);

  // Desktop also keeps active ambient playing during Jam and on exit
  coarse = false;
  ambientEvents.length = 0;
  jam.open();
  assert.equal(state.bgNoiseOn, true);
  assert.equal(state.ambient.purr.on, true);
  jam.close();
  assert.equal(state.bgNoiseOn, true);
  assert.equal(state.ambient.purr.on, true);
  assert.equal(ambientEvents.length, 0);
  assert.ok(keepaliveCalls.includes(false));
});

test('[beta/index.html] launcher-to-Jam stashes unstarted ambient prefs, keeps button off, and restores set on 1st click', () => {
  const { api, window } = loadPlayerModule('beta/index.html');
  window.Element = class Element {};
  const makeAudioBuffer = (channels, length, sampleRate) => {
    const chData = Array.from({ length: channels }, () => new Float32Array(length));
    return { numberOfChannels: channels, length, sampleRate, getChannelData: (c) => chData[c] };
  };
  const makeParam = (val = 0) => ({
    value: val,
    setValueAtTime(v) { this.value = v; },
    linearRampToValueAtTime(v) { this.value = v; },
    setTargetAtTime(v) { this.value = v; },
    cancelScheduledValues() {}
  });
  window.AudioContext = class {
    constructor() { this.state = 'running'; this.currentTime = 0; this.sampleRate = 8000; this.destination = {}; }
    createBuffer(c, l, sr) { return makeAudioBuffer(c, l, sr); }
    createGain() { return { gain: makeParam(0), connect() {}, disconnect() {} }; }
    createBiquadFilter() { return { type: 'lowpass', frequency: { value: 1100 }, connect() {}, disconnect() {} }; }
    createBufferSource() { return { buffer: null, loop: false, connect() {}, disconnect() {}, start() {}, stop() {} }; }
    resume() { return Promise.resolve(); }
  };

  const makeCls = () => {
    const set = new Set();
    return {
      add: (...cs) => cs.forEach((c) => set.add(c)),
      remove: (...cs) => cs.forEach((c) => set.delete(c)),
      toggle: (c, f) => (f === undefined ? (set.has(c) ? set.delete(c) : set.add(c)) : (f ? set.add(c) : set.delete(c))),
      contains: (c) => set.has(c)
    };
  };
  const makeBtnStub = () => {
    const attrs = new Map();
    return {
      classList: makeCls(),
      style: {},
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => attrs.get(k) ?? null,
      addEventListener() {}
    };
  };
  const ambBtnStub = makeBtnStub();
  const overlayStub = makeBtnStub();
  overlayStub.innerHTML = '';
  overlayStub.querySelector = (sel) => (sel === '#jamAmbientBtn' ? ambBtnStub : null);
  overlayStub.querySelectorAll = () => [];
  api.el.jamOverlay = overlayStub;

  const state = {
    curVolume: 0.7,
    preMuteVol: 0.7,
    isMuted: false,
    mode: 0,
    shuffleOn: false,
    loopOn: false,
    chimeOn: false,
    bgNoiseOn: false,
    bgNoiseVol: 0.35,
    ambient: {
      purr: { on: true, vol: 0.4 },
      fire: { on: true, vol: 0.3 }
    },
    spatialMode: 0,
    audioBalance: 0,
    eqX: 0,
    eqY: 0,
    minimalView: false,
    appClean: false,
    minimalPinned: false,
    radioOffsetMs: 0,
    bgMode: 'black'
  };
  const ctx = {
    el: api.el,
    KEYS: { prefs: 'tape_prefs', bgColor: 'bgColor', init: 'tape_init', last: 'tape_last' },
    MODES: { MODE_NORMAL: 0, MODE_RANDOM_PLUS: 1, MODE_RADIO: 2 },
    state,
    ui: { showToast() {}, hideTooltip() {}, setTip() {} },
    clock: { getState: () => ({ analogClockOn: false, calendarOn: false, breathOn: false }), onPurrChange() {} }
  };
  ctx.sound = window.TapeBeta.sound.createSoundController(ctx);
  ctx.library = window.TapeBeta.library.createLibraryController(ctx);
  ctx.jam = window.TapeBeta.jam.createJamController(ctx);

  // 1. Opening Jam from launcher with saved-but-unstarted prefs stays silent and keeps button OFF
  ctx.jam.open();
  assert.equal(state.ambient.purr.on, false);
  assert.equal(state.ambient.fire.on, false);
  assert.equal(ctx.sound.hasRunningAmbient(), false);
  assert.equal(ambBtnStub.classList.contains('active'), false);
  assert.equal(ambBtnStub.getAttribute('aria-pressed'), 'false');

  // Saving unrelated prefs while stashed does NOT wipe saved ambient prefs on disk
  ctx.library.savePrefs();
  const savedPrefs = JSON.parse(window.localStorage.getItem('tape_prefs') || '{}');
  assert.equal(savedPrefs.ambient.purr.on, true);
  assert.equal(savedPrefs.ambient.fire.on, true);

  // Closing without touching ambient restores unstarted prefs for later folder open
  ctx.jam.close();
  assert.equal(state.ambient.purr.on, true);
  assert.equal(state.ambient.fire.on, true);
  assert.equal(ctx.sound.hasRunningAmbient(), false);

  // 2. Re-opening from launcher and clicking Ambient once immediately starts saved purr + fire
  ctx.jam.open();
  assert.equal(ambBtnStub.classList.contains('active'), false);
  ctx.jam.toggleAmbientAll();
  assert.equal(state.ambient.purr.on, true);
  assert.equal(state.ambient.fire.on, true);
  assert.equal(ctx.sound.hasRunningAmbient(), true);
  assert.equal(ambBtnStub.classList.contains('active'), true);
  assert.equal(ambBtnStub.getAttribute('aria-pressed'), 'true');
  ctx.jam.close();

  // 3. Opening Jam when ambient is ALREADY running keeps it playing and button active
  assert.equal(ctx.sound.hasRunningAmbient(), true);
  ctx.jam.open();
  assert.equal(state.ambient.purr.on, true);
  assert.equal(state.ambient.fire.on, true);
  assert.equal(ambBtnStub.classList.contains('active'), true);
  ctx.jam.close();
});

test('[beta/index.html] Zen Mode: meditative audio profile, breathing LP filter, button placement, wakeLock, and long-press exit', async () => {
  const { api, window, advanceTime } = loadPlayerModule('beta/index.html');
  window.Element = class Element {};
  const ja = window.TapeBeta.jamAudio;

  // 1. Zen motif resolution adds organic rests & gentle rubato while keeping anchor notes
  const motif = ja.buildCuratedMotif(1, { stepsPerBar: 16, loopBars: 4, beatsPerCell: 2, rhythmPattern: 'straight' });
  const regularEvs = ja.resolveMotifEvents(motif, { keyId: 'Am', x: 1.0, y: 0.5 });
  const zenEvs = ja.resolveMotifEvents(motif, { keyId: 'Am', x: 1.0, y: 0.5, zenMode: true, zenSeed: 42 });
  assert.ok(zenEvs.length >= 3 && zenEvs.length < regularEvs.length, 'Zen mode drops non-anchor notes for organic silence');
  assert.ok(zenEvs.some((e) => (e.rubatoSec || 0) > 0), 'Zen mode adds gentle positive rubato drift');

  // 2. Live 28s breathing low-pass filter (AudioContext LFO, zero rAF) and Zen OfflineAudioContext render
  const makeAudioBuffer = (channels, length, sampleRate) => {
    const chData = Array.from({ length: channels }, () => new Float32Array(length));
    return { numberOfChannels: channels, length, sampleRate, getChannelData: (c) => chData[c] };
  };
  const makeParam = (val = 0) => ({
    value: val,
    setValueAtTime(v) { this.value = v; },
    linearRampToValueAtTime(v) { this.value = v; },
    exponentialRampToValueAtTime(v) { this.value = v; },
    cancelScheduledValues() {}
  });
  const makeNode = () => ({ connect() {}, disconnect() {}, start() {}, stop() {} });
  window.OfflineAudioContext = class FakeOfflineCtx {
    constructor(channels, length, sampleRate) {
      this.channels = channels;
      this.length = length;
      this.sampleRate = sampleRate;
      this.currentTime = 0;
      this.destination = {};
    }
    createBuffer(c, l, sr) { return makeAudioBuffer(c, l, sr); }
    createGain() { return { ...makeNode(), gain: makeParam(1) }; }
    createOscillator() { return { ...makeNode(), type: 'sine', frequency: makeParam(440) }; }
    createBiquadFilter() { return { ...makeNode(), type: 'lowpass', frequency: makeParam(1200), Q: makeParam(1) }; }
    createStereoPanner() { return { ...makeNode(), pan: makeParam(0) }; }
    createDelay() { return { ...makeNode(), delayTime: makeParam(0.38) }; }
    createConvolver() { return { ...makeNode(), buffer: null }; }
    createDynamicsCompressor() { return { ...makeNode(), threshold: makeParam(-10), knee: makeParam(18), ratio: makeParam(4) }; }
    createBufferSource() { return { ...makeNode(), buffer: null, loop: false }; }
    async startRendering() { return makeAudioBuffer(2, this.length, this.sampleRate); }
  };
  const liveAc = {
    sampleRate: 8000,
    currentTime: 0,
    destination: {},
    createBuffer: (c, l, sr) => makeAudioBuffer(c, l, sr),
    createGain: () => ({ ...makeNode(), gain: makeParam(1) }),
    createOscillator: () => ({ ...makeNode(), type: 'sine', frequency: makeParam(440) }),
    createBiquadFilter: () => ({ ...makeNode(), type: 'lowpass', frequency: makeParam(18000), Q: makeParam(0.7) }),
    createStereoPanner: () => ({ ...makeNode(), pan: makeParam(0) }),
    createDynamicsCompressor: () => ({ ...makeNode(), threshold: makeParam(-10), knee: makeParam(18), ratio: makeParam(4) }),
    createBufferSource: () => ({ ...makeNode(), buffer: null, loop: false })
  };
  const eng = ja.createJamAudioEngine(() => liveAc);
  eng.setConfig({ bpm: 44, keyId: 'Am', beatsPerCell: 4, loopBars: 4, drumPreset: 'off', bassEnabled: true, bassPattern: 'drone', accompEnabled: true, accompPattern: 'pad', grid: ['i', 'VI', 'III', 'VII'], autoSoloEnabled: true, melodyTimbre: 'glucophone', soloMotif: motif, zenMode: true, zenSeed: 7 });
  const renderedZen = await eng.renderLoopBuffer(eng.getConfig());
  assert.ok(renderedZen && renderedZen.buffer, 'Zen OfflineAudioContext render completes cleanly');
  const zOn = eng.getZenFilterState();
  assert.equal(zOn.enabled, true);
  assert.ok(zOn.frequency < 3000, 'Zen engages warm low-pass filter');
  assert.ok(zOn.lfoFrequency > 0.025 && zOn.lfoFrequency < 0.05, 'Zen LFO breathes with ~20-40s period');
  assert.ok(zOn.lfoDepth > 0, 'Zen LFO depth is active');
  eng.setConfig({ zenMode: false });
  const zOff = eng.getZenFilterState();
  assert.equal(zOff.enabled, false);
  assert.equal(zOff.frequency, 18000);
  assert.equal(zOff.lfoDepth, 0);

  // 3. UI placement, WakeLock, accidental tap immunity, gentle swipe, 1.65s long-press exit, and Escape exit
  let wlRequested = 0;
  let wlReleased = 0;
  Object.defineProperty(window.navigator, 'wakeLock', {
    configurable: true,
    value: {
      request: async () => {
        wlRequested += 1;
        return { addEventListener() {}, release: async () => { wlReleased += 1; } };
      }
    }
  });
  const makeCls = () => {
    const set = new Set();
    return {
      add: (...cs) => cs.forEach((c) => set.add(c)),
      remove: (...cs) => cs.forEach((c) => set.delete(c)),
      toggle: (c, f) => (f === undefined ? (set.has(c) ? set.delete(c) : set.add(c)) : (f ? set.add(c) : set.delete(c))),
      contains: (c) => set.has(c)
    };
  };
  const makeStub = () => {
    const attrs = new Map();
    const listeners = new Map();
    return {
      width: 320,
      height: 320,
      style: {},
      classList: makeCls(),
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => attrs.get(k) ?? null,
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 320, height: 320 }),
      getContext: () => ({ clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, arc() {}, fill() {}, stroke() {}, save() {}, restore() {}, clip() {}, fillText() {} }),
      addEventListener: (t, fn) => {
        if (!listeners.has(t)) listeners.set(t, []);
        listeners.get(t).push(fn);
      },
      listeners
    };
  };
  const winListeners = new Map();
  const origAddWin = window.addEventListener.bind(window);
  window.addEventListener = (t, fn, opts) => {
    if (!winListeners.has(t)) winListeners.set(t, []);
    winListeners.get(t).push(fn);
    return origAddWin(t, fn, opts);
  };
  const xyWrapStub = makeStub();
  const canvasStub = makeStub();
  const zenBtnStub = makeStub();
  const overlayStub = makeStub();
  overlayStub.innerHTML = '';
  overlayStub.querySelector = (sel) => {
    if (sel === '#jamXyWrap') return xyWrapStub;
    if (sel === '#jamXyCanvas') return canvasStub;
    if (sel === '#jamZenBtn') return zenBtnStub;
    return null;
  };
  overlayStub.querySelectorAll = () => [];
  api.el.jamOverlay = overlayStub;

  const ctx = {
    el: api.el,
    state: { curVolume: 0.8, isMuted: false, bgNoiseOn: false, ambient: { purr: { on: false }, fire: { on: false } } },
    ui: { showToast() {}, hideTooltip() {} },
    sound: { getSharedAudioCtx: () => null, syncJamKeepalive() {} }
  };
  const jam = ja ? window.TapeBeta.jam.createJamController(ctx) : null;
  assert.ok(jam);
  jam.open();

  // Button sits strictly between #jamAmbientWrap and #jamSpatialWrap with English aria-label
  const ambIdx = overlayStub.innerHTML.indexOf('id="jamAmbientWrap"');
  const zenIdx = overlayStub.innerHTML.indexOf('id="jamZenBtn"');
  const spIdx = overlayStub.innerHTML.indexOf('id="jamSpatialWrap"');
  assert.ok(ambIdx > 0 && zenIdx > ambIdx && spIdx > zenIdx, '#jamZenBtn sits between Ambient and Spatial');
  assert.match(overlayStub.innerHTML, /id="jamZenBtn"[^>]*aria-label="Zen Mode \(Z\)"/);
  assert.match(overlayStub.innerHTML, /id="jamZenBackdrop"/);
  assert.match(overlayStub.innerHTML, /id="jamZenExitRing"/);

  // Verify KeyZ hotkey toggles Zen Mode
  let keyZCalls = 0;
  window.TapeBeta.hotkeys.bindHotkeys({
    el: { jamOverlay: overlayStub, obsPopup: null, qrPopup: null, pastePrompt: null, plSheet: { classList: makeCls() }, aboutSheet: { classList: makeCls() }, launcher: { classList: makeCls() } },
    getState: () => ({}),
    actions: { toggleJamZenMode: () => { keyZCalls++; } }
  });
  for (const fn of winListeners.get('keydown') || []) {
    fn({ code: 'KeyZ', key: 'z', metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, repeat: false, preventDefault() {} });
  }
  assert.equal(keyZCalls, 1, 'Pressing Z toggles Zen Mode in Jam');

  // Set upbeat starting state, then enter Zen Mode via button click
  jam.setBpm(72);
  jam.setDrumPreset('beat');
  jam.setBassEnabled(true);
  jam.setBassPattern('octave');
  jam.setAccompPattern('arp');
  jam.setPadFloat(false);
  const zenClickTarget = Object.assign(new window.Element(), { closest: (sel) => (sel.includes('#jamZenBtn') ? zenClickTarget : null) });
  overlayStub.listeners.get('click')[0]({ target: zenClickTarget });
  await Promise.resolve();
  assert.equal(jam.isZenMode(), true);
  assert.equal(overlayStub.classList.contains('zen-mode'), true);
  assert.equal(jam.getState().padFloatActive, true);
  assert.equal(jam.getState().bpm, 46);
  assert.equal(jam.getState().drumPreset, 'off');
  assert.equal(jam.getState().bassPattern, 'drone');
  assert.equal(jam.getState().accompPattern, 'pad');
  assert.equal(wlRequested, 1, 'Requests Wake Lock on Zen entry');

  // Background tap and short pad tap do NOT exit Zen Mode
  const bgTarget = Object.assign(new window.Element(), { closest: () => null });
  overlayStub.listeners.get('click')[0]({ target: bgTarget, clientX: 20, clientY: 20 });
  assert.equal(jam.isZenMode(), true);
  canvasStub.listeners.get('pointerdown')[0]({ pointerType: 'touch', button: 0, pointerId: 1, clientX: 160, clientY: 160, preventDefault() {} });
  advanceTime(400);
  assert.equal(xyWrapStub.classList.contains('zen-holding'), true, 'Hold shows progress ring');
  for (const fn of winListeners.get('pointerup') || []) fn({ pointerId: 1 });
  assert.equal(xyWrapStub.classList.contains('zen-holding'), false, 'Early release cancels progress ring');
  assert.equal(jam.isZenMode(), true, 'Short hold does not exit Zen Mode');

  // Gentle swipe on pad adjusts (xyX, xyY) softly without exiting Zen or stopping autopilot
  canvasStub.listeners.get('pointerdown')[0]({ pointerType: 'touch', button: 0, pointerId: 2, clientX: 160, clientY: 160, preventDefault() {} });
  for (const fn of winListeners.get('pointermove') || []) fn({ pointerId: 2, clientX: 240, clientY: 100 });
  assert.equal(xyWrapStub.classList.contains('zen-holding'), false);
  for (const fn of winListeners.get('pointerup') || []) fn({ pointerId: 2 });
  assert.equal(jam.isZenMode(), true);
  assert.equal(jam.getState().padFloatActive, true);
  assert.ok(jam.getState().xyX > 0.65 && jam.getState().xyY > 0.6);

  // Full 1.65s long-press exits Zen Mode, releases Wake Lock, and restores previous Jam state
  canvasStub.listeners.get('pointerdown')[0]({ pointerType: 'touch', button: 0, pointerId: 3, clientX: 160, clientY: 160, preventDefault() {} });
  advanceTime(1700);
  assert.equal(jam.isZenMode(), false);
  assert.equal(overlayStub.classList.contains('zen-mode'), false);
  assert.equal(wlReleased, 1, 'Releases Wake Lock on Zen exit');
  assert.equal(jam.getState().bpm, 72);
  assert.equal(jam.getState().drumPreset, 'beat');
  assert.equal(jam.getState().bassPattern, 'octave');
  assert.equal(jam.getState().accompPattern, 'arp');
  assert.equal(jam.getState().padFloatActive, false);
  jam.close();
});

test('[beta/index.html] Jam Mode background gestures: hold toggles Chime, 2-finger toggles Clean Mode, Shift+T works, mobile contextmenu ignored', () => {
  const { api, window, advanceTime } = loadPlayerModule('beta/index.html');
  window.Element = class Element {};
  window.matchMedia = (q) => ({ matches: q === '(pointer: coarse)' });

  const makeCls = () => {
    const set = new Set();
    return {
      add: (...cs) => cs.forEach((c) => set.add(c)),
      remove: (...cs) => cs.forEach((c) => set.delete(c)),
      toggle: (c, f) => (f === undefined ? (set.has(c) ? set.delete(c) : set.add(c)) : (f ? set.add(c) : set.delete(c))),
      contains: (c) => set.has(c)
    };
  };
  const overlayListeners = new Map();
  const winListeners = new Map();
  const origAddWin = window.addEventListener.bind(window);
  window.addEventListener = (t, fn, opts) => {
    if (!winListeners.has(t)) winListeners.set(t, []);
    winListeners.get(t).push(fn);
    return origAddWin(t, fn, opts);
  };
  const overlayStub = {
    innerHTML: '',
    classList: makeCls(),
    setAttribute() {},
    addEventListener: (t, fn) => {
      if (!overlayListeners.has(t)) overlayListeners.set(t, []);
      overlayListeners.get(t).push(fn);
    },
    querySelector: () => null,
    querySelectorAll: () => []
  };
  api.el.jamOverlay = overlayStub;

  const state = { chimeOn: false, curVolume: 0.8, isMuted: false, bgNoiseOn: false, ambient: { purr: { on: false }, fire: { on: false } } };
  let chimeTriggered = 0;
  let chimeCleared = 0;
  let prefsSaved = 0;
  const ctx = {
    el: api.el,
    state,
    ui: { showToast() {}, hideTooltip() {} },
    library: { savePrefs() { prefsSaved += 1; } },
    timers: { updateSleepBarUI() {} },
    sound: {
      getSharedAudioCtx: () => null,
      syncJamKeepalive() {},
      onChimeChange() {},
      triggerHalfHourChime(force) { if (force) chimeTriggered += 1; },
      clearSheetChime() { chimeCleared += 1; },
      cancelAudioDuck() {}
    }
  };
  const jam = window.TapeBeta.jam.createJamController(ctx);
  jam.open();
  const bgTarget = Object.assign(new window.Element(), { closest: () => null });

  // 1. Mobile contextmenu on background must NOT toggle Clean Mode
  const notesBefore = jam.getState().notesHidden;
  overlayListeners.get('contextmenu')[0]({ target: bgTarget, preventDefault() {} });
  assert.equal(jam.getState().notesHidden, notesBefore, 'Mobile contextmenu does not toggle Clean Mode');

  // 2. Long-press on background (450ms) toggles Chime ON, suppresses post-hold click; second hold turns OFF
  overlayListeners.get('pointerdown')[0]({ pointerType: 'touch', button: 0, pointerId: 10, target: bgTarget, clientX: 20, clientY: 20 });
  advanceTime(460);
  assert.equal(state.chimeOn, true);
  assert.equal(chimeTriggered, 1);
  assert.equal(prefsSaved, 1);
  for (const fn of winListeners.get('pointerup') || []) fn({ pointerId: 10 });
  overlayListeners.get('click')[0]({ target: bgTarget, clientX: 20, clientY: 20 });
  assert.equal(jam.getState().clockPeekActive, false, 'Post-hold synthetic click is suppressed');

  overlayListeners.get('pointerdown')[0]({ pointerType: 'touch', button: 0, pointerId: 11, target: bgTarget, clientX: 20, clientY: 20 });
  advanceTime(460);
  assert.equal(state.chimeOn, false);
  assert.equal(chimeCleared, 1);
  for (const fn of winListeners.get('pointerup') || []) fn({ pointerId: 11 });

  // 3. Two-finger touch tap on background toggles Clean Mode without toggling Chime
  overlayListeners.get('pointerdown')[0]({ pointerType: 'touch', button: 0, pointerId: 20, target: bgTarget, clientX: 20, clientY: 20 });
  overlayListeners.get('pointerdown')[0]({ pointerType: 'touch', button: 0, pointerId: 21, target: bgTarget, clientX: 60, clientY: 25 });
  for (const fn of winListeners.get('pointerup') || []) fn({ pointerId: 20 });
  for (const fn of winListeners.get('pointerup') || []) fn({ pointerId: 21 });
  assert.equal(jam.getState().notesHidden, !notesBefore, 'Two-finger tap on background toggles Clean Mode');
  assert.equal(state.chimeOn, false, 'Two-finger tap does not toggle Chime');

  // 4. Zen Mode ignores background hold and two-finger tap
  jam.enterZenMode();
  const notesZen = jam.getState().notesHidden;
  overlayListeners.get('pointerdown')[0]({ pointerType: 'touch', button: 0, pointerId: 30, target: bgTarget, clientX: 20, clientY: 20 });
  advanceTime(600);
  assert.equal(state.chimeOn, false, 'Background hold ignored in Zen Mode');
  assert.equal(jam.getState().notesHidden, notesZen);
  jam.exitZenMode(false);

  // 5. Shift+T hotkey inside Jam Mode calls toggleChimeMode
  let hotkeyChimeCalls = 0;
  let capturedKeydown = null;
  const origAdd2 = window.addEventListener.bind(window);
  window.addEventListener = (t, fn, opts) => {
    if (t === 'keydown') capturedKeydown = fn;
    return origAdd2(t, fn, opts);
  };
  window.TapeBeta.hotkeys.bindHotkeys({
    el: api.el,
    getState: () => ({}),
    actions: { toggleChimeMode: () => { hotkeyChimeCalls += 1; } }
  });
  assert.ok(capturedKeydown);
  capturedKeydown({ code: 'KeyT', key: 'T', shiftKey: true, ctrlKey: false, metaKey: false, altKey: false, preventDefault() {} });
  assert.equal(hotkeyChimeCalls, 1, 'Shift+T toggles Chime inside Jam Mode');
  jam.close();
});
