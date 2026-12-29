// @ts-check
(() => {
  'use strict';

  const ns = /** @type {any} */ (window).TapeBeta = /** @type {any} */ (window).TapeBeta || {};
  const { isMobileDevice } = ns.utils;
  const jamAudio = ns.jamAudio;
  const jamView = ns.jamView;
  const jamPad = ns.jamPad;
  const jamSession = ns.jamSession;
  const jamZen = ns.jamZen;
  const jamEvents = ns.jamEvents;
  const { CONST, clamp01, getAccentHiRgb } = jamView;

  /**
   * @param {any} ctx
   */
  function createJamController(ctx) {
    const { el, ui: { showToast, hideTooltip } } = ctx;

    const engine = jamAudio?.createJamAudioEngine
      ? jamAudio.createJamAudioEngine(() => ctx.sound?.getSharedAudioCtx?.() || null)
      : null;
    engine?.setPendingChangeListener?.(() => {
      syncTopControlsUI();
      renderGridAndStrip();
    });

    let openFlag = false;
    let tabHidden = false;
    const isTabHidden = () => Boolean(tabHidden || document?.hidden);
    let hotkeysOpen = false;
    let wasMainPlaying = false;
    /** @type {number | undefined} */
    let mainFadeTimer;
    /** @type {number | undefined} */
    let renderDebounceTimer;
    /** @type {number | undefined} */
    let motifRotateTimer;
    /** @type {number | undefined} */
    let motifDotTimer;
    /** @type {number | undefined} */
    let barUiTimer;
    /** @type {number | undefined} */
    let diceAnimTimer;
    /** @type {number | undefined} */
    let spaceHoldTimer;
    /** @type {any} */
    let spaceTempoSnap = null;
    const isJamMobile = () => Boolean(isMobileDevice ? isMobileDevice() : window.matchMedia?.('(pointer: coarse)')?.matches);

    let keyId = 'Am';
    // Radio-logic solo: strictly one active instrument ('glucophone' | 'xylophone') or '' (off)
    let melodyTimbre = 'glucophone';
    let lastMelodyTimbre = 'glucophone';
    /** @type {any} */
    let randomTimbre = null;
    /** @type {any} */
    let soloMotif = null;
    let curatedMotifIdx = 0;
    /** @type {'curated' | 'random'} */
    let motifMode = 'curated';
    let motifCreatedAtMs = 0;
    let toolsUnlocked = true;
    /** @type {null | 'drums' | 'bass' | 'accomp' | 'ambient' | 'spatial'} */
    let activePanel = null;

    let drumPreset = 'off';
    let lastActiveDrumPreset = 'shaker';
    let rhythmPattern = 'straight';

    // 1-click cyclic geometric chord presets: -1 (off) -> 0 (circle) -> 1 (square) -> 2 (diamond) -> 3 (oval) -> -1
    let accompPresetIdx = -1;
    let accompEnabled = false;
    let accompPattern = 'pad';
    let bassEnabled = false;
    let bassPattern = 'groove';
    /** @type {2 | 4} */
    let beatsPerCell = 2;
    /** @type {Array<string | null>} */
    let grid = [null, null, null, null];
    const stripRenderCache = { lastRenderKey: '' };

    // X/Y pad acts as a gentle corrector for the active solo motif
    let xyX = 0.5;
    let xyY = 0.5;
    let autoSoloActive = false;
    let cachedAccentRgb = '';

    let bpm = 60;
    let bpmRevealed = false;
    let tempoAutoStarted = false;
    let padDrumsAutoStarted = false;
    let masterVolume = 0.85;
    let spatialMode = 0;
    /** @type {number[]} */
    let tapTimes = [];

    let groovePaused = false;
    let savedDrumPreset = 'off';
    let savedBassEnabled = false;
    let savedAccompEnabled = false;
    let savedAccompPresetIdx = -1;
    let savedAutoSoloActive = false;
    let notesHidden = true;
    let currentBar = -1;
    let popoverCellIdx = -1;
    let domReady = false;
    /** @type {any} */
    let dom = {};

    function hasActiveAutoSolo() {
      return Boolean(autoSoloActive && melodyTimbre);
    }

    function hasActiveGroove() {
      if (hasActiveAutoSolo() || drumPreset !== 'off' || bassEnabled) return true;
      return Boolean(accompEnabled && grid.some(Boolean));
    }

    function isPlaying() {
      return Boolean(openFlag && hasActiveGroove() && !groovePaused);
    }

    function getAmbientFlags() {
      const st = ctx.state;
      const purr = Boolean(st?.ambient?.purr?.on);
      const noise = Boolean(st?.bgNoiseOn);
      const fire = Boolean(st?.ambient?.fire?.on);
      return { purr, noise, fire, any: purr || noise || fire };
    }

    /** @param {'purr' | 'noise' | 'fire'} kind */
    function getAmbientLayerVolume(kind) {
      const raw = kind === 'noise' ? ctx.state?.bgNoiseVol : ctx.state?.ambient?.[kind]?.vol;
      const num = Number(raw);
      return Number.isFinite(num) ? Math.max(0.05, Math.min(1, num)) : 0.35;
    }

    function clearMotifRotateTimer() {
      if (motifRotateTimer !== undefined) {
        clearTimeout(motifRotateTimer);
        motifRotateTimer = undefined;
      }
    }

    function scheduleMotifRotate() {
      clearMotifRotateTimer();
      if (!openFlag || !hasActiveAutoSolo()) return;
      motifRotateTimer = window.setTimeout(() => {
        motifRotateTimer = undefined;
        if (openFlag && hasActiveAutoSolo()) {
          nextMotif(true);
        }
      }, CONST.MOTIF_ROTATE_MS);
    }

    function ensureMotifMatchesGrid() {
      const stepsPerBar = jamAudio?.getStepsPerBar?.(rhythmPattern) || 16;
      const barsInLoop = beatsPerCell === 4 ? CONST.LOOP_BARS : Math.max(2, Math.round(CONST.LOOP_BARS / 2));
      const expectedTotal = barsInLoop * stepsPerBar;
      if (
        !soloMotif ||
        soloMotif.stepsPerBar !== stepsPerBar ||
        soloMotif.totalSteps !== expectedTotal ||
        soloMotif.rhythmPattern !== rhythmPattern
      ) {
        if (motifMode === 'curated' && typeof jamAudio?.buildCuratedMotif === 'function') {
          soloMotif = jamAudio.buildCuratedMotif(curatedMotifIdx, {
            stepsPerBar,
            loopBars: CONST.LOOP_BARS,
            beatsPerCell,
            rhythmPattern
          });
        } else {
          soloMotif = jamAudio?.generateSoloMotif?.({
            stepsPerBar,
            loopBars: CONST.LOOP_BARS,
            beatsPerCell,
            rhythmPattern
          }) || null;
        }
        motifCreatedAtMs = Date.now();
      }
    }

    function clearRenderDebounce() {
      if (renderDebounceTimer !== undefined) {
        clearTimeout(renderDebounceTimer);
        renderDebounceTimer = undefined;
      }
    }

    function clearBarUiTimer() {
      if (barUiTimer !== undefined) {
        clearTimeout(barUiTimer);
        barUiTimer = undefined;
      }
    }

    function drawXyCanvas() {
      const vis = padCtrl.getVisXy();
      const accentRgb = cachedAccentRgb || (cachedAccentRgb = getAccentHiRgb());
      jamPad.drawXyCanvas(dom.xyCanvasEl || null, {
        xyX,
        xyY,
        visX: vis.visX,
        visY: vis.visY,
        padFloatActive: padCtrl.isFloatActive(),
        xyPointerDown: eventsCtrl.isXyPointerDown(),
        soloOn: hasActiveAutoSolo(),
        accentRgb,
        clockPeekDate: sessionCtrl.getClockPeekDate(),
        notesHidden
      });
    }

    function syncPlayingBarUI() {
      jamView.syncPlayingBarUI(el.jamOverlay, currentBar);
    }

    function syncTopControlsUI() {
      jamView.syncTopControlsUI(el.jamOverlay, dom, {
        jamAudio,
        engine,
        state: {
          openFlag,
          notesHidden,
          toolsUnlocked,
          activePanel,
          bpm,
          keyId,
          autoSoloActive,
          hasActiveAutoSolo: hasActiveAutoSolo(),
          hasActiveGroove: hasActiveGroove(),
          melodyTimbre,
          motifMode,
          curatedMotifIdx,
          soloMotif,
          rhythmPattern,
          bassPattern,
          accompPattern,
          beatsPerCell,
          accompEnabled,
          accompPresetIdx,
          grid,
          spatialMode,
          groovePaused,
          drumPreset,
          bassEnabled
        },
        ctxState: ctx.state,
        getAmbientFlags,
        getAmbientLayerVolume,
        syncAmbientVolUI: eventsCtrl.syncAmbientVolUI,
        ambVolActiveKind: eventsCtrl.getAmbVolActiveKind(),
        syncVolStripUI: eventsCtrl.syncVolStripUI,
        masterVolPeeking: eventsCtrl.isMasterVolPeeking()
      });
    }

    function syncChordLabels() {
      jamView.syncChordLabels(el.jamOverlay, jamAudio, keyId, grid, popoverCellIdx);
    }

    function renderGridAndStrip() {
      jamView.renderGridAndStrip(el.jamOverlay, dom, {
        jamAudio,
        engine,
        toolsUnlocked,
        accompEnabled,
        grid,
        keyId,
        popoverCellIdx,
        currentBar,
        renderCache: stripRenderCache
      });
    }

    function renderJamHotkeys() {
      jamView.renderJamHotkeys(el.jamOverlay, isJamMobile());
    }

    const sessionCtrl = jamSession.createSessionController({
      getDom: () => dom,
      getOverlay: () => el.jamOverlay,
      isOpen: () => openFlag,
      isTabHidden,
      drawXyCanvas
    });

    const zenCtrl = jamZen.createZenController({
      getDom: () => dom,
      getOverlay: () => el.jamOverlay,
      isOpen: () => openFlag,
      hideTooltip,
      openPanel: (/** @type {any} */ p) => openPanel(p),
      closeChordPopover: () => closeChordPopover(),
      closeHotkeys: () => closeHotkeys(),
      snapshotZenState: () => ({
        bpm,
        drumPreset,
        bassEnabled,
        bassPattern,
        accompEnabled,
        accompPattern,
        autoSoloActive,
        melodyTimbre,
        padFloatActive: padCtrl.isFloatActive(),
        xyX,
        xyY,
        beatsPerCell
      }),
      applyZenEnter: () => {
        if (!hasActiveAutoSolo()) {
          if (!melodyTimbre) melodyTimbre = lastMelodyTimbre || 'glucophone';
          lastMelodyTimbre = melodyTimbre;
          autoSoloActive = true;
        }
        groovePaused = false;
        padCtrl.setFloatFlag(true);
        bpm = Math.max(CONST.BPM_MIN, Math.min(bpm, 46));
        beatsPerCell = 4;
        if (drumPreset === 'beat' || drumPreset === 'kick-shaker') drumPreset = 'off';
        if (accompEnabled) accompPattern = 'pad';
        if (bassEnabled) bassPattern = 'drone';
        xyX = Math.min(xyX, 0.52);
        padCtrl.syncVisToXy(xyX, xyY);
        ensureMotifMatchesGrid();
        scheduleMotifRotate();
        syncTopControlsUI();
        renderGridAndStrip();
        syncSequencerConfig({ debounceMs: 0 });
        drawXyCanvas();
        padCtrl.schedulePadFloatTick();
      },
      applyZenExit: (/** @type {any} */ prev) => {
        if (prev) {
          bpm = prev.bpm;
          drumPreset = prev.drumPreset;
          bassEnabled = prev.bassEnabled;
          bassPattern = prev.bassPattern;
          accompEnabled = prev.accompEnabled;
          accompPattern = prev.accompPattern;
          autoSoloActive = prev.autoSoloActive;
          melodyTimbre = prev.melodyTimbre;
          if (melodyTimbre) lastMelodyTimbre = melodyTimbre;
          padCtrl.setFloatFlag(prev.padFloatActive);
          beatsPerCell = prev.beatsPerCell;
          xyX = prev.xyX;
          xyY = prev.xyY;
          padCtrl.syncVisToXy(xyX, xyY);
          ensureMotifMatchesGrid();
        }
        if (!padCtrl.isFloatActive()) padCtrl.clearPadFloatTimer();
        else padCtrl.schedulePadFloatTick();
        syncTopControlsUI();
        renderGridAndStrip();
        syncSequencerConfig({ debounceMs: 0 });
        drawXyCanvas();
      },
      setZenDragXy: (/** @type {number} */ nx, /** @type {number} */ ny) => {
        xyX = nx;
        xyY = ny;
        padCtrl.syncVisToXy(xyX, xyY);
        syncSequencerConfig({ debounceMs: CONST.PAD_RENDER_DEBOUNCE_MS });
        drawXyCanvas();
      },
      onZenDragEnd: () => {
        syncSequencerConfig({ debounceMs: 0 });
        if (padCtrl.isFloatActive()) padCtrl.schedulePadFloatTick();
      },
      clearPadFloatAnimTimer: () => padCtrl.clearPadFloatAnimTimer(),
      showToast
    });

    const padCtrl = jamPad.createPadController({
      getDom: () => dom,
      getState: () => ({
        bpm,
        keyId,
        xyX,
        xyY,
        soloMotif,
        zenMode: zenCtrl.isActive(),
        zenSeed: zenCtrl.getSeed()
      }),
      isOpen: () => openFlag,
      isPlaying,
      isTabHidden,
      hasActiveAutoSolo,
      isXyPointerDown: () => eventsCtrl.isXyPointerDown(),
      getEngine: () => engine,
      getJamAudio: () => jamAudio,
      ensureSoloOnForFloat: () => {
        if (!melodyTimbre) melodyTimbre = lastMelodyTimbre || 'glucophone';
        lastMelodyTimbre = melodyTimbre;
        autoSoloActive = true;
        groovePaused = false;
        ensureMotifMatchesGrid();
        scheduleMotifRotate();
      },
      commitFloatXy: (/** @type {number} */ x, /** @type {number} */ y) => {
        xyX = x;
        xyY = y;
      },
      bumpZenSeed: () => zenCtrl.bumpSeed(),
      syncTopControlsUI,
      syncSequencerConfig: (/** @type {any} */ opts) => syncSequencerConfig(opts),
      drawXyCanvas,
      showToast
    });

    const eventsCtrl = jamEvents.createEventsController({
      getCtx: () => ctx,
      getDom: () => dom,
      getOverlay: () => el.jamOverlay,
      getEngine: () => engine,
      getJamAudio: () => jamAudio,
      isOpen: () => openFlag,
      isZenMode: () => zenCtrl.isActive(),
      isHotkeysOpen: () => hotkeysOpen,
      isJamMobile,
      hasActiveGroove,
      isGroovePaused: () => groovePaused,
      getActivePanel: () => activePanel,
      getPopoverCellIdx: () => popoverCellIdx,
      getKeyId: () => keyId,
      getBpm: () => bpm,
      getBeatsPerCell: () => beatsPerCell,
      getMasterVolume: () => masterVolume,
      getSpatialMode: () => spatialMode,
      getAmbientFlags,
      getAmbientLayerVolume,
      openPanel: (/** @type {any} */ p) => openPanel(p),
      closeHotkeys: () => closeHotkeys(),
      toggleHotkeys: () => toggleHotkeys(),
      requestExit: () => requestExit(),
      close: (/** @type {any} */ opts) => close(opts),
      toggleZenMode: () => zenCtrl.toggle(),
      cycleSpatialMode: () => cycleSpatialMode(),
      setKey: (/** @type {string} */ k) => setKey(k),
      selectMelodyTimbre: (/** @type {string} */ t) => selectMelodyTimbre(t),
      setMelodyTimbre: (/** @type {string} */ t, /** @type {any} */ o) => setMelodyTimbre(t, o),
      nextMotif: (/** @type {boolean} */ a) => nextMotif(a),
      toggleRandomMotifMode: (/** @type {boolean} */ a) => toggleRandomMotifMode(a),
      cycleDrumPresetWithOff: () => cycleDrumPresetWithOff(),
      toggleGroove: () => toggleGroove(),
      toggleBass: (/** @type {boolean} */ a) => toggleBass(a),
      cycleAccompPreset: (/** @type {any} */ o) => cycleAccompPreset(o),
      toggleAmbientAll: () => toggleAmbientAll(),
      toggleAmbientLayer: (/** @type {any} */ k) => toggleAmbientLayer(k),
      toggleChime: () => toggleChime(),
      setRhythmPattern: (/** @type {string} */ p) => setRhythmPattern(p),
      setBassPattern: (/** @type {string} */ p) => setBassPattern(p),
      setAccompPattern: (/** @type {string} */ p) => setAccompPattern(p),
      setBeatsPerCell: (/** @type {2 | 4} */ b) => setBeatsPerCell(b),
      setGridCell: (/** @type {number} */ idx, /** @type {string | null} */ cid) => setGridCell(idx, cid),
      openChordPopover: (/** @type {number} */ idx) => openChordPopover(idx),
      closeChordPopover: () => closeChordPopover(),
      toggleNotesHidden: (/** @type {boolean | undefined} */ f) => toggleNotesHidden(f),
      peekSessionAndClock: (/** @type {number} */ ms) => sessionCtrl.peekSessionAndClock(ms),
      clearClockPeek: (/** @type {boolean} */ r) => sessionCtrl.clearClockPeek(r),
      clearBpmFlash: () => sessionCtrl.clearBpmFlash(),
      showBpmFlash: (/** @type {number} */ ms) => sessionCtrl.showBpmFlash(bpm, ms),
      setMasterVolume: (/** @type {number} */ v, /** @type {any} */ o) => setMasterVolume(v, o),
      adjustMasterVolume: (/** @type {number} */ d) => adjustMasterVolume(d),
      setXy: (/** @type {number} */ x, /** @type {number} */ y, /** @type {any} */ o) => setXy(x, y, o),
      togglePadFloat: (/** @type {boolean} */ a) => padCtrl.togglePadFloat(a),
      clearPadFloatAnimTimer: () => padCtrl.clearPadFloatAnimTimer(),
      afterPadRelease: () => { if (padCtrl.isFloatActive()) padCtrl.schedulePadFloatTick(); },
      flushPendingRender: () => { if (renderDebounceTimer !== undefined) syncSequencerConfig({ debounceMs: 0 }); },
      snapshotPadDown: () => ({ xyX, xyY, autoSoloActive, drumPreset, padDrumsAutoStarted }),
      restorePadDownSnap: (/** @type {any} */ snap) => {
        xyX = snap.xyX;
        xyY = snap.xyY;
        padCtrl.syncVisToXy(xyX, xyY);
        autoSoloActive = snap.autoSoloActive;
        drumPreset = snap.drumPreset;
        padDrumsAutoStarted = snap.padDrumsAutoStarted;
        syncTopControlsUI();
        syncSequencerConfig();
        drawXyCanvas();
      },
      ensurePadDrumsAutoStarted: () => {
        if (!padDrumsAutoStarted) {
          padDrumsAutoStarted = true;
          if (drumPreset === 'off' && !groovePaused) {
            drumPreset = 'shaker';
            lastActiveDrumPreset = 'shaker';
            tempoAutoStarted = true;
          }
        }
      },
      applyPadTapBpm: (/** @type {number} */ nextBpm) => {
        bpm = nextBpm;
        bpmRevealed = true;
        sessionCtrl.showBpmFlash(bpm, CONST.BPM_FLASH_MS);
      },
      snapshotTempoState,
      restoreTempoState,
      tapCenter: (/** @type {number} */ nowMs) => tapCenter(nowMs),
      markBpmRevealed: () => { bpmRevealed = true; },
      setBpm: (/** @type {number} */ nextBpm) => setBpm(nextBpm),
      clearTapTimes: () => { tapTimes = []; },
      cancelSpaceHold: () => cancelSpaceHold(),
      syncTopControlsUI,
      renderGridAndStrip,
      syncSequencerConfig: (/** @type {any} */ opts) => syncSequencerConfig(opts),
      handleZenPadPointerDown: (/** @type {PointerEvent} */ e) => zenCtrl.handlePadPointerDown(e),
      handleZenPointerMove: (/** @type {PointerEvent} */ e) => zenCtrl.handleWindowPointerMove(e),
      handleZenPointerUp: (/** @type {PointerEvent} */ e) => zenCtrl.handleWindowPointerUp(e),
      handleZenPointerCancel: (/** @type {PointerEvent} */ e) => zenCtrl.handleWindowPointerCancel(e),
      cancelZenExitHold: () => zenCtrl.cancelHold()
    });

    function clearMotifDotTimer() {
      if (motifDotTimer !== undefined) {
        clearTimeout(motifDotTimer);
        motifDotTimer = undefined;
      }
      dom.motifRingEl?.classList?.remove('lit');
    }

    function flashMotifDot() {
      if (!openFlag || motifMode === 'random') {
        clearMotifDotTimer();
        return;
      }
      if (motifDotTimer !== undefined) {
        clearTimeout(motifDotTimer);
        motifDotTimer = undefined;
      }
      dom.motifRingEl?.classList?.add('lit');
      motifDotTimer = window.setTimeout(() => {
        motifDotTimer = undefined;
        dom.motifRingEl?.classList?.remove('lit');
      }, CONST.MOTIF_DOT_FLASH_MS);
    }

    /** @param {boolean} [announce] */
    function nextCuratedMotif(announce = false) {
      const lib = jamAudio?.SOLO_MOTIF_LIBRARY || [];
      if (lib.length > 0 && soloMotif?.curated) {
        curatedMotifIdx = (curatedMotifIdx + 1) % lib.length;
      }
      motifMode = 'curated';
      const stepsPerBar = jamAudio?.getStepsPerBar?.(rhythmPattern) || 16;
      soloMotif = typeof jamAudio?.buildCuratedMotif === 'function'
        ? jamAudio.buildCuratedMotif(curatedMotifIdx, {
            stepsPerBar,
            loopBars: CONST.LOOP_BARS,
            beatsPerCell,
            rhythmPattern
          })
        : (jamAudio?.generateSoloMotif?.({ stepsPerBar, loopBars: CONST.LOOP_BARS, beatsPerCell, rhythmPattern }) || null);
      motifCreatedAtMs = Date.now();
      scheduleMotifRotate();
      syncTopControlsUI();
      flashMotifDot();
      syncSequencerConfig();
      if (!isTabHidden()) drawXyCanvas();
      if (announce) showToast?.(soloMotif?.name || 'Next motif', 1100);
    }

    /** @param {boolean} [announce] */
    function randomizeMotif(announce = false) {
      motifMode = 'random';
      clearMotifDotTimer();
      if (!melodyTimbre) melodyTimbre = lastMelodyTimbre || 'glucophone';
      lastMelodyTimbre = melodyTimbre;
      autoSoloActive = true;
      groovePaused = false;
      const stepsPerBar = jamAudio?.getStepsPerBar?.(rhythmPattern) || 16;
      soloMotif = jamAudio?.generateSoloMotif?.({
        stepsPerBar,
        loopBars: CONST.LOOP_BARS,
        beatsPerCell,
        rhythmPattern
      }) || null;
      motifCreatedAtMs = Date.now();
      scheduleMotifRotate();
      syncTopControlsUI();
      syncSequencerConfig();
      if (!isTabHidden()) drawXyCanvas();
      if (announce) showToast?.('Random motif', 1000);
    }

    /** @param {boolean} [announce] */
    function regenerateMotif(announce = false) {
      nextCuratedMotif(announce);
    }

    /** @param {boolean} [announce] */
    function nextMotif(announce = true) {
      if (!hasActiveAutoSolo()) {
        if (!melodyTimbre) melodyTimbre = lastMelodyTimbre || 'glucophone';
        lastMelodyTimbre = melodyTimbre;
        autoSoloActive = true;
        groovePaused = false;
      }
      if (motifMode === 'random') randomizeMotif(announce);
      else nextCuratedMotif(announce);
    }

    /** @param {boolean} [announce] */
    function toggleRandomMotifMode(announce = true) {
      if (!hasActiveAutoSolo()) {
        if (!melodyTimbre) melodyTimbre = lastMelodyTimbre || 'glucophone';
        lastMelodyTimbre = melodyTimbre;
        autoSoloActive = true;
        groovePaused = false;
      }
      if (motifMode === 'random') {
        motifMode = 'curated';
        const stepsPerBar = jamAudio?.getStepsPerBar?.(rhythmPattern) || 16;
        soloMotif = typeof jamAudio?.buildCuratedMotif === 'function'
          ? jamAudio.buildCuratedMotif(curatedMotifIdx, { stepsPerBar, loopBars: CONST.LOOP_BARS, beatsPerCell, rhythmPattern })
          : soloMotif;
        motifCreatedAtMs = Date.now();
        scheduleMotifRotate();
        syncTopControlsUI();
        flashMotifDot();
        syncSequencerConfig();
        drawXyCanvas();
        if (announce) showToast?.(`Presets · ${soloMotif?.name || ''}`.trim(), 1200);
      } else {
        randomizeMotif(false);
        if (announce) showToast?.('Melody: Random', 1200);
      }
    }

    /** @param {boolean} [announce] */
    function rerollRandomTimbre(announce = true) {
      setMelodyTimbre('random', { reroll: true, announce });
    }

    function scheduleBarUiTick() {
      clearBarUiTimer();
      if (!openFlag || !isPlaying() || isTabHidden()) return;
      const phase = engine?.getPlaybackPhase?.();
      const barDurSec = (60 / Math.max(40, bpm)) * 4;
      const cellDurSec = beatsPerCell === 4 ? barDurSec : barDurSec / 2;
      if (!phase || !phase.playing || !(phase.loopDurSec > 0)) {
        barUiTimer = window.setTimeout(scheduleBarUiTick, 220);
        return;
      }
      const elapsed = Math.max(0, phase.currentTime - phase.loopStartTime);
      const posInLoop = elapsed % phase.loopDurSec;
      const nextIdx = Math.floor(posInLoop / cellDurSec) % CONST.LOOP_BARS;
      if (nextIdx !== currentBar) {
        currentBar = nextIdx;
        syncPlayingBarUI();
      }
      const remSec = cellDurSec - (posInLoop % cellDurSec);
      const delayMs = Math.max(80, Math.min(4000, Math.round(remSec * 1000) + 20));
      barUiTimer = window.setTimeout(scheduleBarUiTick, delayMs);
    }

    /** @param {{ debounceMs?: number }} [opts] */
    function syncSequencerConfig(opts = {}) {
      if (hasActiveAutoSolo()) ensureMotifMatchesGrid();
      engine?.setConfig?.({
        bpm,
        keyId,
        masterVolume,
        spatialMode,
        melodyTimbre: hasActiveAutoSolo() ? melodyTimbre : '',
        drumPreset,
        rhythmPattern,
        accompEnabled,
        accompPattern,
        bassEnabled,
        bassPattern,
        autoSoloEnabled: hasActiveAutoSolo(),
        autoSoloX: xyX,
        autoSoloY: xyY,
        soloMotif,
        randomTimbre,
        zenMode: zenCtrl.isActive(),
        zenSeed: zenCtrl.getSeed(),
        beatsPerCell,
        loopBars: CONST.LOOP_BARS,
        grid
      });
      clearRenderDebounce();
      if (!openFlag || !hasActiveGroove() || groovePaused) {
        currentBar = -1;
        clearBarUiTimer();
        padCtrl.clearSoloFlashTimer();
        padCtrl.clearPadFloatTimer();
        engine?.stopAll?.();
        syncPlayingBarUI();
        ctx.sound?.syncJamKeepalive?.(false);
        return;
      }
      ctx.sound?.syncJamKeepalive?.(true);
      const waitMs = Number(opts.debounceMs) || 0;
      if (waitMs > 0) {
        renderDebounceTimer = window.setTimeout(() => {
          renderDebounceTimer = undefined;
          if (openFlag && isPlaying()) {
            engine?.syncRunning?.();
            scheduleBarUiTick();
            padCtrl.scheduleSoloFlashTick();
            if (padCtrl.isFloatActive() && !padCtrl.hasPadFloatTimer()) padCtrl.schedulePadFloatTick();
          }
        }, waitMs);
      } else {
        engine?.syncRunning?.();
        scheduleBarUiTick();
        padCtrl.scheduleSoloFlashTick();
        if (padCtrl.isFloatActive() && !padCtrl.hasPadFloatTimer()) padCtrl.schedulePadFloatTick();
      }
    }

    function snapshotTempoState() {
      return {
        tapTimes: tapTimes.slice(),
        bpm,
        bpmRevealed,
        tempoAutoStarted,
        drumPreset,
        activePanel
      };
    }

    /** @param {ReturnType<typeof snapshotTempoState> | null} snap */
    function restoreTempoState(snap) {
      if (!snap) return;
      tapTimes = snap.tapTimes;
      bpm = snap.bpm;
      bpmRevealed = snap.bpmRevealed;
      tempoAutoStarted = snap.tempoAutoStarted;
      drumPreset = snap.drumPreset;
      activePanel = snap.activePanel;
    }

    function triggerDiceRollAnim() {
      const btn = el.jamOverlay?.querySelector?.('[data-jam-timbre="random"]');
      if (!btn) return;
      if (diceAnimTimer !== undefined) {
        clearTimeout(diceAnimTimer);
        diceAnimTimer = undefined;
      }
      btn.classList?.remove('dice-rolling');
      try { void btn.offsetWidth; } catch {}
      btn.classList?.add('dice-rolling');
      diceAnimTimer = window.setTimeout(() => {
        diceAnimTimer = undefined;
        btn.classList?.remove('dice-rolling');
      }, 460);
    }

    /** @param {number} cellIdx */
    function openChordPopover(cellIdx) {
      if (!Number.isInteger(cellIdx) || cellIdx < 0 || cellIdx >= CONST.LOOP_BARS) return;
      popoverCellIdx = cellIdx;
      dom.chordPopoverEl?.classList?.add('open');
      syncChordLabels();
      renderGridAndStrip();
    }

    function closeChordPopover() {
      if (popoverCellIdx === -1 && !dom.chordPopoverEl?.classList?.contains('open')) return;
      popoverCellIdx = -1;
      dom.chordPopoverEl?.classList?.remove('open');
      syncChordLabels();
      renderGridAndStrip();
    }

    /**
     * Adjust X (motif density / sparseness) and Y (register shift in key) as a gentle motif corrector.
     * @param {number} nextX
     * @param {number} nextY
     * @param {{ activate?: boolean, preview?: boolean, debounceMs?: number }} [opts]
     */
    function setXy(nextX, nextY, { activate = true, preview = false, debounceMs = 0 } = {}) {
      xyX = clamp01(nextX);
      xyY = clamp01(nextY);
      padCtrl.syncVisToXy(xyX, xyY);
      if (activate) {
        if (!melodyTimbre) melodyTimbre = lastMelodyTimbre || 'glucophone';
        lastMelodyTimbre = melodyTimbre;
        autoSoloActive = true;
        groovePaused = false;
        ensureMotifMatchesGrid();
        scheduleMotifRotate();
      }
      if (preview && jamAudio && melodyTimbre) {
        const scale = jamAudio.getScaleNotes?.(keyId) || [];
        if (scale.length > 0) {
          const idx = Math.max(0, Math.min(scale.length - 1, Math.round(xyY * (scale.length - 1))));
          engine?.playMelodyNote?.(scale[idx].midi, melodyTimbre, undefined, 0.72, randomTimbre);
          padCtrl.flashPadHit();
        }
      }
      syncTopControlsUI();
      syncSequencerConfig({ debounceMs });
      drawXyCanvas();
    }

    /**
     * @param {number} dx
     * @param {number} dy
     */
    function nudgeXy(dx, dy) {
      setXy(xyX + dx, xyY + dy, { activate: true, preview: false, debounceMs: 0 });
    }

    function stopAutoSolo() {
      autoSoloActive = false;
      padCtrl.setFloatFlag(false);
      padCtrl.clearPadFloatTimer();
      clearMotifRotateTimer();
      clearMotifDotTimer();
      padCtrl.clearSoloFlashTimer();
      padCtrl.clearSoloHitTimer();
      padCtrl.setSoloHit(false);
      syncTopControlsUI();
      syncSequencerConfig();
      drawXyCanvas();
    }

    function readPlayerVolume() {
      if (ctx.state?.isMuted) return 0;
      const cur = Number(ctx.state?.curVolume);
      return Number.isFinite(cur) ? Math.round(clamp01(cur) * 100) / 100 : masterVolume;
    }

    /** @param {number} vol */
    function syncVolumeFromPlayer(vol) {
      const clamped = Math.round(clamp01(Number.isFinite(Number(vol)) ? Number(vol) : 0.85) * 100) / 100;
      masterVolume = clamped;
      eventsCtrl.syncVolStripUI();
      engine?.setMasterVolume?.(masterVolume);
    }

    /**
     * @param {number} nextVol
     * @param {{ syncPlayer?: boolean, persist?: boolean }} [opts]
     */
    function setMasterVolume(nextVol, { syncPlayer = true, persist = false } = {}) {
      const clamped = Math.round(clamp01(Number.isFinite(Number(nextVol)) ? Number(nextVol) : 0.85) * 100) / 100;
      masterVolume = clamped;
      eventsCtrl.syncVolStripUI();
      engine?.setMasterVolume?.(masterVolume);
      if (!syncPlayer) return;
      if (mainFadeTimer === undefined && (!el.audio || el.audio.paused) && typeof ctx.player?.setVolume === 'function') {
        ctx.player.setVolume(masterVolume, persist);
      } else if (ctx.state) {
        ctx.state.curVolume = masterVolume;
        ctx.state.isMuted = false;
        const pct = Math.round(masterVolume * 100);
        if (el.volFill?.style) el.volFill.style.height = `${pct}%`;
        el.volStrip?.setAttribute?.('aria-valuenow', String(pct));
        if (persist) ctx.library?.savePrefs?.();
      }
    }

    /** @param {number} delta */
    function adjustMasterVolume(delta) {
      setMasterVolume(masterVolume + (Number(delta) || 0), { syncPlayer: true, persist: true });
      showToast?.(`Volume: ${Math.round(masterVolume * 100)}%`, 900);
    }

    /** @param {number} mode */
    function setSpatialMode(mode) {
      spatialMode = mode === 1 || mode === 2 ? mode : 0;
      engine?.setSpatialMode?.(spatialMode);
      syncTopControlsUI();
    }

    function cycleSpatialMode() {
      const next = (spatialMode + 1) % 3;
      setSpatialMode(next);
      const label = (jamAudio?.SPATIAL_MODES || []).find((/** @type {any} */ m) => m.id === next)?.label || 'Spatial: Off';
      showToast?.(label, 1200);
    }

    /** @param {number} [fadeMs] */
    function duckForChime(fadeMs = 1400) {
      engine?.setDuckGain?.(0, fadeMs);
    }

    /** @param {number} [fadeMs] */
    function restoreFromChime(fadeMs = 1500) {
      engine?.setDuckGain?.(1, fadeMs);
    }

    /** @param {number} nextBpm */
    function setBpm(nextBpm) {
      if (typeof nextBpm !== 'number' || !Number.isFinite(nextBpm)) return;
      bpm = Math.max(CONST.BPM_MIN, Math.min(CONST.BPM_MAX, Math.round(nextBpm)));
      bpmRevealed = true;
      const dragging = eventsCtrl.isCenterDragging();
      sessionCtrl.showBpmFlash(bpm, dragging ? 0 : CONST.BPM_FLASH_MS);
      syncTopControlsUI();
      syncSequencerConfig({ debounceMs: dragging ? CONST.PAD_RENDER_DEBOUNCE_MS : 0 });
    }

    /** @param {number} [nowMs] */
    function tapCenter(nowMs = performance.now()) {
      eventsCtrl.clearPadTapTimes();
      tapTimes.push(nowMs);
      if (tapTimes.length > 8) tapTimes = tapTimes.slice(-8);
      const nextBpm = jamAudio?.computeTapTempoBpm?.(tapTimes);
      if (typeof nextBpm === 'number') {
        bpm = nextBpm;
        bpmRevealed = true;
        if (!tempoAutoStarted) {
          tempoAutoStarted = true;
          if (drumPreset === 'off' && !groovePaused) drumPreset = 'shaker';
        }
        syncTopControlsUI();
        renderGridAndStrip();
        syncSequencerConfig();
      }
      sessionCtrl.showBpmFlash(bpm, CONST.BPM_FLASH_MS);
      engine?.playTapPulse?.();
    }

    function cancelSpaceHold() {
      if (spaceHoldTimer !== undefined) {
        clearTimeout(spaceHoldTimer);
        spaceHoldTimer = undefined;
      }
    }

    function pressSpaceTempo() {
      cancelSpaceHold();
      spaceTempoSnap = snapshotTempoState();
      tapCenter(performance.now());
      if (hasActiveGroove() || groovePaused) {
        spaceHoldTimer = window.setTimeout(() => {
          spaceHoldTimer = undefined;
          restoreTempoState(spaceTempoSnap);
          spaceTempoSnap = null;
          toggleGroove();
        }, CONST.CENTER_HOLD_MS);
      }
    }

    function releaseSpaceTempo() {
      cancelSpaceHold();
    }

    function toggleGroove() {
      if (hasActiveGroove()) {
        savedDrumPreset = drumPreset;
        savedBassEnabled = bassEnabled;
        savedAccompEnabled = accompEnabled;
        savedAccompPresetIdx = accompPresetIdx;
        savedAutoSoloActive = hasActiveAutoSolo();
        drumPreset = 'off';
        bassEnabled = false;
        accompEnabled = false;
        autoSoloActive = false;
        padCtrl.setFloatFlag(false);
        padCtrl.clearPadFloatTimer();
        clearMotifRotateTimer();
        padCtrl.clearSoloHitTimer();
        padCtrl.setSoloHit(false);
        groovePaused = true;
        currentBar = -1;
        syncPlayingBarUI();
        syncTopControlsUI();
        renderGridAndStrip();
        syncSequencerConfig();
        drawXyCanvas();
      } else if (groovePaused) {
        drumPreset = savedDrumPreset;
        bassEnabled = savedBassEnabled;
        accompEnabled = savedAccompEnabled;
        accompPresetIdx = savedAccompPresetIdx;
        autoSoloActive = savedAutoSoloActive;
        groovePaused = false;
        if (hasActiveAutoSolo()) scheduleMotifRotate();
        syncTopControlsUI();
        renderGridAndStrip();
        syncSequencerConfig();
        drawXyCanvas();
      }
    }

    /** @param {boolean} on */
    function setBassEnabled(on) {
      bassEnabled = Boolean(on);
      if (bassEnabled) groovePaused = false;
      else if (!hasActiveGroove()) groovePaused = false;
      syncTopControlsUI();
      syncSequencerConfig();
    }

    /** @param {boolean} [announce] */
    function toggleBass(announce = false) {
      setBassEnabled(!bassEnabled);
      if (announce) showToast?.(bassEnabled ? 'Bass: ON' : 'Bass: OFF', 1200);
    }

    /** @param {string} nextKeyId */
    function setKey(nextKeyId) {
      const valid = jamAudio?.JAM_KEYS?.some((/** @type {any} */ k) => k.id === nextKeyId);
      if (!valid) return;
      keyId = nextKeyId;
      syncSequencerConfig();
      syncTopControlsUI();
      syncChordLabels();
      renderGridAndStrip();
      drawXyCanvas();
    }

    /**
     * @param {string} nextTimbre
     * @param {{ regenerateIfActive?: boolean, reroll?: boolean, announce?: boolean }} [opts]
     */
    function setMelodyTimbre(nextTimbre, opts = {}) {
      if (!nextTimbre) {
        melodyTimbre = '';
        autoSoloActive = false;
        padCtrl.setFloatFlag(false);
        padCtrl.clearPadFloatTimer();
        clearMotifRotateTimer();
        padCtrl.clearSoloHitTimer();
        padCtrl.setSoloHit(false);
        if (!hasActiveGroove()) groovePaused = false;
        syncTopControlsUI();
        syncSequencerConfig();
        drawXyCanvas();
        if (opts.announce) showToast?.('Solo: Off', 1000);
        return;
      }
      const valid = jamAudio?.MELODY_TIMBRES?.some((/** @type {any} */ t) => t.id === nextTimbre);
      if (!valid) return;
      const alreadyActive = autoSoloActive && melodyTimbre === nextTimbre;
      if (alreadyActive && opts.regenerateIfActive) {
        regenerateMotif(true);
        return;
      }
      if (nextTimbre === 'random' && typeof jamAudio?.generateRandomTimbre === 'function' && (!randomTimbre || opts.reroll)) {
        randomTimbre = jamAudio.generateRandomTimbre();
        triggerDiceRollAnim();
      }
      melodyTimbre = nextTimbre;
      lastMelodyTimbre = nextTimbre;
      autoSoloActive = true;
      groovePaused = false;
      ensureMotifMatchesGrid();
      scheduleMotifRotate();
      syncTopControlsUI();
      syncSequencerConfig();
      drawXyCanvas();
      if (opts.announce) {
        const label = nextTimbre === 'random' && randomTimbre?.name
          ? randomTimbre.name
          : ((jamAudio?.MELODY_TIMBRES || []).find((/** @type {any} */ t) => t.id === nextTimbre)?.label || nextTimbre);
        showToast?.(label, 1000);
      }
    }

    function toggleMelodyTimbres() {
      if (autoSoloActive && melodyTimbre) {
        setMelodyTimbre('', { announce: true });
      } else {
        setMelodyTimbre(lastMelodyTimbre || 'glucophone', { announce: true });
      }
    }

    /** @param {string} timbreId */
    function selectMelodyTimbre(timbreId) {
      if (autoSoloActive && melodyTimbre === timbreId) {
        setMelodyTimbre('');
      } else {
        setMelodyTimbre(timbreId, { announce: timbreId === 'random' });
      }
    }

    /** @param {string} nextPreset */
    function setDrumPreset(nextPreset) {
      const valid = jamAudio?.DRUM_PRESETS?.some((/** @type {any} */ d) => d.id === nextPreset);
      if (!valid) return;
      drumPreset = nextPreset;
      if (nextPreset !== 'off') {
        lastActiveDrumPreset = nextPreset;
        groovePaused = false;
      } else if (!hasActiveGroove()) {
        groovePaused = false;
      }
      syncTopControlsUI();
      renderGridAndStrip();
      syncSequencerConfig();
    }

    /** @param {string} nextPattern */
    function setRhythmPattern(nextPattern) {
      const valid = jamAudio?.RHYTHM_PATTERNS?.some((/** @type {any} */ r) => r.id === nextPattern);
      if (!valid) return;
      rhythmPattern = nextPattern;
      if (hasActiveAutoSolo()) ensureMotifMatchesGrid();
      syncTopControlsUI();
      syncSequencerConfig();
    }

    /** @param {string} nextPattern */
    function setBassPattern(nextPattern) {
      const valid = jamAudio?.BASS_PATTERN_MODES?.some((/** @type {any} */ b) => b.id === nextPattern);
      if (!valid) return;
      bassPattern = nextPattern;
      bassEnabled = true;
      groovePaused = false;
      syncTopControlsUI();
      syncSequencerConfig();
    }

    /** @param {string} nextPattern */
    function setAccompPattern(nextPattern) {
      const valid = jamAudio?.ACCOMP_PATTERNS?.some((/** @type {any} */ p) => p.id === nextPattern);
      if (!valid) return;
      accompPattern = nextPattern;
      const presets = jamAudio?.CHORD_PRESETS || jamAudio?.ACCOMP_PRESETS || [];
      if (!accompEnabled || !grid.some(Boolean)) {
        if (presets[0]) {
          accompPresetIdx = 0;
          grid = presets[0].chords.slice(0, CONST.LOOP_BARS);
          while (grid.length < CONST.LOOP_BARS) grid.push(null);
        }
        accompEnabled = true;
        groovePaused = false;
      }
      syncTopControlsUI();
      renderGridAndStrip();
      syncSequencerConfig();
    }

    /**
     * 1-click cyclic geometric chord preset: off -> circle -> square -> diamond -> oval -> off.
     * @param {{ announce?: boolean }} [opts]
     */
    function cycleAccompPreset(opts = {}) {
      const presets = jamAudio?.CHORD_PRESETS || jamAudio?.ACCOMP_PRESETS || [];
      if (!presets.length) {
        setAccompEnabled(!accompEnabled);
        return;
      }
      if (!accompEnabled || accompPresetIdx < 0) {
        accompPresetIdx = 0;
      } else if (accompPresetIdx + 1 < presets.length) {
        accompPresetIdx += 1;
      } else {
        accompPresetIdx = -1;
      }
      if (accompPresetIdx >= 0) {
        const preset = presets[accompPresetIdx];
        accompEnabled = true;
        grid = preset.chords.slice(0, CONST.LOOP_BARS);
        while (grid.length < CONST.LOOP_BARS) grid.push(null);
        groovePaused = false;
        if (opts.announce) showToast?.(preset.label, 1200);
      } else {
        accompEnabled = false;
        if (!hasActiveGroove()) groovePaused = false;
        if (opts.announce) showToast?.('Accompaniment: Off', 1000);
      }
      eventsCtrl.cancelStripHold();
      closeChordPopover();
      syncTopControlsUI();
      renderGridAndStrip();
      syncSequencerConfig();
    }

    /** @param {boolean} on */
    function setAccompEnabled(on) {
      if (on) {
        const presets = jamAudio?.CHORD_PRESETS || jamAudio?.ACCOMP_PRESETS || [];
        if (!grid.some(Boolean) && presets[0]) {
          accompPresetIdx = 0;
          grid = presets[0].chords.slice(0, CONST.LOOP_BARS);
          while (grid.length < CONST.LOOP_BARS) grid.push(null);
        }
        accompEnabled = true;
        groovePaused = false;
      } else {
        accompEnabled = false;
        accompPresetIdx = -1;
        if (!hasActiveGroove()) groovePaused = false;
      }
      syncTopControlsUI();
      renderGridAndStrip();
      syncSequencerConfig();
    }

    /** @param {2 | 4} beats */
    function setBeatsPerCell(beats) {
      beatsPerCell = beats === 4 ? 4 : 2;
      if (hasActiveAutoSolo()) ensureMotifMatchesGrid();
      syncTopControlsUI();
      syncSequencerConfig();
    }

    /**
     * @param {number} idx
     * @param {string | null} chordId
     */
    function setGridCell(idx, chordId) {
      if (!Number.isInteger(idx) || idx < 0 || idx >= CONST.LOOP_BARS) return;
      if (chordId !== null && !jamAudio?.getChordById?.(keyId, chordId)) return;
      grid[idx] = chordId;
      syncTopControlsUI();
      renderGridAndStrip();
      syncSequencerConfig();
    }

    /** @param {boolean} [force] */
    function toggleNotesHidden(force) {
      notesHidden = force === undefined ? !notesHidden : Boolean(force);
      if (notesHidden) hideTooltip?.();
      syncTopControlsUI();
      drawXyCanvas();
    }

    function toggleAmbientAll() {
      ctx.sound?.toggleAllAmbient?.({ fadeMs: 600 });
      syncTopControlsUI();
    }

    function toggleChime() {
      if (!ctx.state) return;
      ctx.state.chimeOn = !ctx.state.chimeOn;
      ctx.sound?.onChimeChange?.(ctx.state.chimeOn);
      ctx.library?.savePrefs?.();
      ctx.timers?.updateSleepBarUI?.();
      if (ctx.state.chimeOn) {
        showToast?.('Chime: ON');
        ctx.sound?.triggerHalfHourChime?.(true);
      } else {
        ctx.sound?.clearSheetChime?.();
        ctx.sound?.cancelAudioDuck?.();
        sessionCtrl.clearClockPeek(true);
        showToast?.('Chime: OFF');
      }
    }

    /** @param {'purr' | 'noise' | 'fire'} kind */
    function toggleAmbientLayer(kind) {
      const flags = getAmbientFlags();
      if (kind === 'noise') ctx.sound?.setBgNoise?.(!flags.noise);
      else if (kind === 'purr') ctx.sound?.setAmbient?.('purr', !flags.purr);
      else if (kind === 'fire') ctx.sound?.setAmbient?.('fire', !flags.fire);
      syncTopControlsUI();
    }

    /** @param {null | 'drums' | 'bass' | 'accomp' | 'ambient' | 'spatial'} panel */
    function openPanel(panel) {
      eventsCtrl.cancelStripHold();
      closeChordPopover();
      if (panel === null || panel !== 'ambient') eventsCtrl.cancelAmbVolHold();
      activePanel = activePanel === panel ? null : panel;
      if (activePanel !== null) eventsCtrl.resetFlyoutIdleTimer();
      else eventsCtrl.clearFlyoutIdleTimer();
      syncTopControlsUI();
      renderGridAndStrip();
    }

    function cycleKey() {
      const keys = jamAudio?.JAM_KEYS || [];
      if (!keys.length) return;
      const idx = keys.findIndex((/** @type {any} */ k) => k.id === keyId);
      const next = keys[(idx + 1) % keys.length];
      setKey(next.id);
      showToast?.(`Key: ${next.label}`, 1200);
    }

    function cycleMelodyTimbre() {
      const list = jamAudio?.MELODY_TIMBRES || [];
      if (!list.length) return;
      const idx = list.findIndex((/** @type {any} */ t) => t.id === melodyTimbre);
      const next = list[(idx + 1) % list.length];
      setMelodyTimbre(next.id, { announce: true });
    }

    function cycleDrumPreset() {
      const list = (jamAudio?.DRUM_PRESETS || []).filter((/** @type {any} */ d) => d.id !== 'off');
      if (!list.length) return;
      if (drumPreset === 'off') {
        setDrumPreset(list[0].id);
        showToast?.(`Drums: ${list[0].label}`, 1200);
        return;
      }
      const idx = list.findIndex((/** @type {any} */ d) => d.id === drumPreset);
      const next = list[(idx + 1) % list.length];
      setDrumPreset(next.id);
      showToast?.(`Drums: ${next.label}`, 1200);
    }

    function cycleDrumPresetWithOff() {
      const list = jamAudio?.DRUM_PRESETS || [];
      if (!list.length) return;
      const idx = list.findIndex((/** @type {any} */ d) => d.id === drumPreset);
      const next = list[(idx + 1) % list.length];
      setDrumPreset(next.id);
    }

    function disableDrums() {
      setDrumPreset('off');
      showToast?.('Drums: Off', 1200);
    }

    function toggleDrums() {
      if (drumPreset !== 'off') {
        disableDrums();
      } else {
        const target = lastActiveDrumPreset || 'shaker';
        const meta = (jamAudio?.DRUM_PRESETS || []).find((/** @type {any} */ d) => d.id === target);
        setDrumPreset(target);
        showToast?.(`Drums: ${meta ? meta.label : target}`, 1200);
      }
    }

    function cycleRhythmPattern() {
      const list = jamAudio?.RHYTHM_PATTERNS || [];
      if (!list.length) return;
      const idx = list.findIndex((/** @type {any} */ r) => r.id === rhythmPattern);
      const next = list[(idx + 1) % list.length];
      setRhythmPattern(next.id);
      showToast?.(`Groove: ${next.label}`, 1200);
    }

    function disableAccomp() {
      setAccompEnabled(false);
      showToast?.('Accompaniment: Off', 1200);
    }

    function toggleAccomp() {
      if (accompEnabled) disableAccomp();
      else cycleAccompPreset({ announce: true });
    }

    /** @param {boolean} next */
    function setHotkeysOpen(next) {
      hotkeysOpen = Boolean(next);
      if (hotkeysOpen) {
        openPanel(null);
        closeChordPopover();
        renderJamHotkeys();
      }
      const modal = el.jamOverlay?.querySelector('#jamHotkeysModal');
      const btn = el.jamOverlay?.querySelector('#jamHotkeysBtn');
      modal?.classList.toggle('open', hotkeysOpen);
      modal?.setAttribute('aria-hidden', String(!hotkeysOpen));
      btn?.classList.toggle('open', hotkeysOpen);
      btn?.setAttribute('aria-expanded', String(hotkeysOpen));
    }

    function toggleHotkeys() { setHotkeysOpen(!hotkeysOpen); }
    function closeHotkeys() { if (hotkeysOpen) setHotkeysOpen(false); }

    function init() {
      const overlay = el.jamOverlay;
      if (!overlay || domReady) return;
      domReady = true;
      overlay.innerHTML = jamView.buildMarkup({ jamAudio, keyId, bpm, masterVolume });
      dom = jamView.queryDomRefs(overlay);
      eventsCtrl.bind();
      syncTopControlsUI();
      syncChordLabels();
      renderGridAndStrip();
      drawXyCanvas();
      syncSequencerConfig();
    }

    function cancelMainFade() {
      if (mainFadeTimer !== undefined) {
        clearTimeout(mainFadeTimer);
        mainFadeTimer = undefined;
      }
      ctx.sound?.cancelAudioDuck?.();
    }

    function open() {
      if (!el.jamOverlay) return;
      if (!domReady) init();
      if (openFlag) return;
      openFlag = true;
      tabHidden = Boolean(document?.hidden);
      cancelMainFade();
      cachedAccentRgb = getAccentHiRgb();
      masterVolume = readPlayerVolume();
      engine?.setDuckGain?.(1, 30);
      const hadMeditation = Boolean(ctx.clock?.getState?.().breathOn);
      wasMainPlaying = Boolean(el.audio && el.audio.src && !el.audio.paused);

      const startVol = typeof el.audio?.volume === 'number' ? el.audio.volume : 1;
      if (hadMeditation) ctx.clock?.setClockBreath?.(false, false);
      if (wasMainPlaying) {
        if (typeof ctx.sound?.rampAudioVolume === 'function') {
          ctx.sound.rampAudioVolume(startVol, 0, CONST.AUDIO_FADE_OUT_MS);
          mainFadeTimer = window.setTimeout(() => {
            mainFadeTimer = undefined;
            if (!openFlag) return;
            ctx.sound?.markLocalMainPause?.();
            try { el.audio.pause(); } catch {}
          }, CONST.AUDIO_FADE_OUT_MS + 15);
        } else {
          try { el.audio.pause(); } catch {}
        }
      }
      hideTooltip?.();
      el.jamOverlay.classList.add('open');
      el.jamOverlay.setAttribute('aria-hidden', 'false');
      document.body.classList?.add('jam-open');
      sessionCtrl.onOpen();
      if (hasActiveAutoSolo()) scheduleMotifRotate();
      ctx.sound?.stashUnstartedAmbient?.();
      syncTopControlsUI();
      eventsCtrl.syncSleepBarUI();
      syncChordLabels();
      renderGridAndStrip();
      renderJamHotkeys();
      drawXyCanvas();
      syncSequencerConfig();
    }

    /** @param {number} [fadeMs] */
    function sleepFadeOut(fadeMs = 0) {
      if (!openFlag || !isPlaying()) return;
      savedDrumPreset = drumPreset;
      savedBassEnabled = bassEnabled;
      savedAccompEnabled = accompEnabled;
      savedAccompPresetIdx = accompPresetIdx;
      savedAutoSoloActive = hasActiveAutoSolo();
      drumPreset = 'off';
      bassEnabled = false;
      accompEnabled = false;
      autoSoloActive = false;
      padCtrl.setFloatFlag(false);
      groovePaused = true;
      wasMainPlaying = false;
      clearRenderDebounce();
      clearMotifRotateTimer();
      clearMotifDotTimer();
      clearBarUiTimer();
      padCtrl.clearSoloFlashTimer();
      padCtrl.clearPadFloatTimer();
      padCtrl.clearSoloHitTimer();
      padCtrl.setSoloHit(false);
      engine?.stopAll?.({ fadeSec: Math.max(0, Number(fadeMs) || 0) / 1000 });
      ctx.sound?.syncJamKeepalive?.(false);
      currentBar = -1;
      syncPlayingBarUI();
      syncTopControlsUI();
      eventsCtrl.syncSleepBarUI();
      renderGridAndStrip();
      drawXyCanvas();
    }

    function requestExit() {
      if (!openFlag) return;
      if (sessionCtrl.isExitSummaryActive()) {
        close({ smooth: true });
        return;
      }
      const elapsedSec = sessionCtrl.getElapsedSec();
      closeHotkeys();
      openPanel(null);
      closeChordPopover();
      cancelSpaceHold();
      eventsCtrl.cancelAll();
      zenCtrl.forceReset();
      clearRenderDebounce();
      clearMotifRotateTimer();
      clearMotifDotTimer();
      clearBarUiTimer();
      padCtrl.clearSoloFlashTimer();
      padCtrl.clearPadFloatTimer();
      sessionCtrl.clearForRequestExit();
      hideTooltip?.();
      dom.centerBtnEl?.classList?.remove('swinging');
      engine?.stopAll?.({ fadeSec: CONST.EXIT_AUDIO_FADE_SEC });
      ctx.sound?.syncJamKeepalive?.(false);
      sessionCtrl.startExitSummary(elapsedSec, () => close({ smooth: true }));
    }

    /** @param {{ smooth?: boolean }} [opts] */
    function close(opts = {}) {
      if (!openFlag) return;
      openFlag = false;
      tabHidden = false;
      sessionCtrl.onCloseReset();
      closeHotkeys();
      cancelMainFade();
      cancelSpaceHold();
      clearRenderDebounce();
      clearMotifRotateTimer();
      clearMotifDotTimer();
      clearBarUiTimer();
      padCtrl.clearSoloFlashTimer();
      padCtrl.clearPadFloatTimer();
      if (diceAnimTimer !== undefined) {
        clearTimeout(diceAnimTimer);
        diceAnimTimer = undefined;
      }
      padCtrl.clearSoloHitTimer();
      dom.centerBtnEl?.classList?.remove('swinging');
      padCtrl.setSoloHit(false);
      autoSoloActive = false;
      padCtrl.setFloatFlag(false);
      eventsCtrl.cancelAll({ forClose: true });
      zenCtrl.forceReset();
      closeChordPopover();
      engine?.stopAll?.();
      engine?.setDuckGain?.(1, 30);
      ctx.sound?.syncJamKeepalive?.(false);
      ctx.sound?.restoreUnstartedAmbientPrefs?.();
      currentBar = -1;
      syncPlayingBarUI();
      drawXyCanvas();
      sessionCtrl.scheduleExitCleanup(Boolean(opts?.smooth));
      el.jamOverlay?.setAttribute('aria-hidden', 'true');
      document.body.classList?.remove('jam-open');
      const resumeMain = wasMainPlaying;
      wasMainPlaying = false;
      if (resumeMain && el.audio?.src) {
        ctx.sound?.cancelAudioDuck?.();
        const targetVol = typeof ctx.player?.getTargetAudioVolume === 'function'
          ? ctx.player.getTargetAudioVolume()
          : (typeof ctx.state?.curVolume === 'number' ? ctx.state.curVolume : 1);
        const fadeIn = () => {
          if (typeof ctx.sound?.rampAudioVolume === 'function') {
            ctx.sound.rampAudioVolume(0, targetVol, CONST.AUDIO_FADE_IN_MS);
          } else {
            el.audio.volume = targetVol;
          }
        };
        if (el.audio.paused) {
          if (ctx.state?.radioOn) ctx.modes?.syncRadioLivePos?.();
          el.audio.volume = 0;
          try {
            const p = el.audio.play();
            if (p && typeof p.then === 'function') {
              p.then(fadeIn).catch(() => { el.audio.volume = targetVol; });
            } else {
              fadeIn();
            }
          } catch {
            el.audio.volume = targetVol;
          }
        } else if (typeof ctx.sound?.rampAudioVolume === 'function') {
          ctx.sound.rampAudioVolume(el.audio.volume, targetVol, CONST.AUDIO_FADE_IN_MS);
        } else {
          el.audio.volume = targetVol;
        }
      }
    }

    /**
     * Keep OfflineAudioContext-baked loop playing seamlessly in the background.
     * Pause only lightweight visual timers while hidden, and rotate motif on return if elapsed.
     * @param {boolean} hidden
     */
    function onVisibilityChange(hidden) {
      if (!openFlag) return;
      tabHidden = Boolean(hidden);
      sessionCtrl.onVisibilityChange(tabHidden);
      if (tabHidden) {
        clearBarUiTimer();
        clearMotifDotTimer();
        padCtrl.clearSoloFlashTimer();
        padCtrl.clearPadFloatAnimTimer();
        padCtrl.clearSoloHitTimer();
        padCtrl.setSoloHit(false);
        if (padCtrl.isFloatActive() && isPlaying() && hasActiveAutoSolo()) {
          padCtrl.schedulePadFloatTick();
        }
      } else {
        padCtrl.syncVisToXy(xyX, xyY);
        eventsCtrl.syncSleepBarUI();
        if (zenCtrl.isActive()) zenCtrl.requestWakeLock();
        if (hasActiveAutoSolo() && Date.now() - motifCreatedAtMs >= CONST.MOTIF_ROTATE_MS) {
          nextMotif(false);
        } else {
          drawXyCanvas();
          scheduleBarUiTick();
          padCtrl.scheduleSoloFlashTick();
          padCtrl.schedulePadFloatTick();
        }
      }
    }

    function toggle() {
      if (openFlag) close();
      else open();
    }

    function getState() {
      return {
        open: openFlag,
        hotkeysOpen,
        keyId,
        melodyTimbre,
        toolsUnlocked,
        activePanel,
        drumPreset,
        rhythmPattern,
        accompEnabled,
        accompPresetIdx,
        accompPattern,
        bassEnabled,
        bassPattern,
        autoSoloActive: hasActiveAutoSolo(),
        soloMotif,
        randomTimbre,
        motifMode,
        curatedMotifIdx,
        motifCreatedAtMs,
        xyX,
        xyY,
        padFloatActive: padCtrl.isFloatActive(),
        zenMode: zenCtrl.isActive(),
        beatsPerCell,
        loopBars: CONST.LOOP_BARS,
        grid: [...grid],
        popoverCellIdx,
        bpm,
        bpmRevealed,
        masterVolume,
        spatialMode,
        groovePaused,
        hasActiveGroove: hasActiveGroove(),
        notesHidden,
        clockPeekActive: Boolean(sessionCtrl.getClockPeekDate()),
        sandGrainsLit: sessionCtrl.getSandGrainsLit(),
        currentBar
      };
    }

    return {
      init,
      open,
      requestExit,
      close,
      toggle,
      isOpen: () => openFlag,
      isPlaying,
      isHotkeysOpen: () => hotkeysOpen,
      toggleHotkeys,
      closeHotkeys,
      setXy,
      nudgeXy,
      setPadFloat: (/** @type {boolean} */ next, /** @type {boolean | undefined} */ announce) => padCtrl.setPadFloat(next, announce),
      togglePadFloat: (/** @type {boolean | undefined} */ announce) => padCtrl.togglePadFloat(announce),
      enterZenMode: () => zenCtrl.enter(),
      exitZenMode: (/** @type {boolean | undefined} */ announce) => zenCtrl.exit(announce),
      toggleZenMode: () => zenCtrl.toggle(),
      isZenMode: () => zenCtrl.isActive(),
      stopAutoSolo,
      regenerateMotif,
      nextCuratedMotif,
      nextMotif,
      toggleRandomMotifMode,
      rerollRandomTimbre,
      randomizeMotif,
      tapCenter,
      pressSpaceTempo,
      releaseSpaceTempo,
      setBpm,
      setMasterVolume,
      syncVolumeFromPlayer,
      syncSleepBarUI: () => eventsCtrl.syncSleepBarUI(),
      adjustMasterVolume,
      setSpatialMode,
      cycleSpatialMode,
      toggleAmbientAll,
      toggleAmbientLayer,
      toggleChime,
      onVisibilityChange,
      showClockPeek: (/** @type {Date | undefined} */ date, /** @type {number | undefined} */ durationMs) => sessionCtrl.showClockPeek(date, durationMs),
      onChime: (/** @type {Date | undefined} */ displayDate, /** @type {number | undefined} */ durationMs) => sessionCtrl.onChime(displayDate, durationMs),
      duckForChime,
      restoreFromChime,
      sleepFadeOut,
      toggleGroove,
      setKey,
      setMelodyTimbre,
      selectMelodyTimbre,
      toggleMelodyTimbres,
      setDrumPreset,
      setRhythmPattern,
      setBassPattern,
      setAccompPattern,
      cycleAccompPreset,
      setAccompEnabled,
      setBeatsPerCell,
      setBassEnabled,
      toggleBass,
      setGridCell,
      openChordPopover,
      closeChordPopover,
      toggleNotesHidden,
      openPanel,
      cycleKey,
      cycleMelodyTimbre,
      cycleDrumPreset,
      cycleDrumPresetWithOff,
      disableDrums,
      toggleDrums,
      cycleRhythmPattern,
      cycleAccompTimbre: () => cycleAccompPreset({ announce: true }),
      cycleAccompTimbreWithOff: () => cycleAccompPreset({ announce: false }),
      disableAccomp,
      toggleAccomp,
      getState
    };
  }

  ns.jam = { createJamController };
})();
