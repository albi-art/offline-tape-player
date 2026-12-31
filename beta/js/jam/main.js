// @ts-check
(() => {
  'use strict';

  const ns = /** @type {any} */ (window).TapeBeta = /** @type {any} */ (window).TapeBeta || {};
  const { isMobileDevice, createTimerBag } = ns.utils;
  const { jamAudio, jamView, jamPad, jamSession, jamZen, jamEvents } = ns;
  const { CONST, clamp01, getAccentHiRgb } = jamView;

  /** @param {any} ctx */
  function createJamController(ctx) {
    const { el, ui: { showToast, hideTooltip } } = ctx;
    const timers = createTimerBag();

    const engine = jamAudio?.createJamAudioEngine
      ? jamAudio.createJamAudioEngine(() => ctx.sound?.getSharedAudioCtx?.() || null)
      : null;
    engine?.setPendingChangeListener?.(() => {
      syncTopControlsUI();
      renderGridAndStrip();
    });

    const isJamMobile = () => Boolean(isMobileDevice ? isMobileDevice() : window.matchMedia?.('(pointer: coarse)')?.matches);

    /** @type {any} */
    const s = {
      open: false,
      tabHidden: false,
      hotkeysOpen: false,
      keyId: 'Am',
      melodyTimbre: 'glucophone',
      lastMelodyTimbre: 'glucophone',
      randomTimbre: null,
      soloMotif: null,
      curatedMotifIdx: 0,
      motifMode: 'curated',
      motifCreatedAtMs: 0,
      toolsUnlocked: true,
      activePanel: null,
      drumPreset: 'off',
      lastActiveDrumPreset: 'shaker',
      rhythmPattern: 'straight',
      accompPresetIdx: -1,
      accompEnabled: false,
      accompPattern: 'pad',
      bassEnabled: false,
      bassPattern: 'groove',
      beatsPerCell: 2,
      grid: [null, null, null, null],
      xyX: 0.5,
      xyY: 0.5,
      autoSoloActive: false,
      bpm: 60,
      bpmRevealed: false,
      tempoAutoStarted: false,
      padDrumsAutoStarted: false,
      masterVolume: 0.85,
      spatialMode: 0,
      groovePaused: false,
      notesHidden: true,
      currentBar: -1,
      popoverCellIdx: -1
    };

    const isTabHidden = () => Boolean(s.tabHidden || document?.hidden);
    let wasMainPlaying = false;
    /** @type {any} */
    let spaceTempoSnap = null;
    let cachedAccentRgb = '';
    /** @type {number[]} */
    let tapTimes = [];
    let savedDrumPreset = 'off';
    let savedBassEnabled = false;
    let savedAccompEnabled = false;
    let savedAccompPresetIdx = -1;
    let savedAutoSoloActive = false;
    let domReady = false;
    /** @type {any} */
    let dom = {};
    const stripRenderCache = { lastRenderKey: '' };

    const hasActiveAutoSolo = () => Boolean(s.autoSoloActive && s.melodyTimbre);
    const hasActiveGroove = () => Boolean(
      hasActiveAutoSolo() || s.drumPreset !== 'off' || s.bassEnabled || (s.accompEnabled && s.grid.some(Boolean))
    );
    const isPlaying = () => Boolean(s.open && hasActiveGroove() && !s.groovePaused);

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

    function scheduleMotifRotate() {
      timers.clear('motifRotate');
      if (!s.open || !hasActiveAutoSolo()) return;
      timers.set('motifRotate', () => {
        if (s.open && hasActiveAutoSolo()) nextMotif(true);
      }, CONST.MOTIF_ROTATE_MS);
    }

    function clearMotifDotTimer() {
      timers.clear('motifDot');
      dom.motifRingEl?.classList?.remove('lit');
    }

    function flashMotifDot() {
      if (!s.open || s.motifMode === 'random') {
        clearMotifDotTimer();
        return;
      }
      dom.motifRingEl?.classList?.add('lit');
      timers.set('motifDot', () => {
        dom.motifRingEl?.classList?.remove('lit');
      }, CONST.MOTIF_DOT_FLASH_MS);
    }

    function ensureMotifMatchesGrid() {
      const stepsPerBar = jamAudio?.getStepsPerBar?.(s.rhythmPattern) || 16;
      const barsInLoop = s.beatsPerCell === 4 ? CONST.LOOP_BARS : Math.max(2, Math.round(CONST.LOOP_BARS / 2));
      const expectedTotal = barsInLoop * stepsPerBar;
      if (!s.soloMotif || s.soloMotif.stepsPerBar !== stepsPerBar || s.soloMotif.totalSteps !== expectedTotal || s.soloMotif.rhythmPattern !== s.rhythmPattern) {
        s.soloMotif = s.motifMode === 'curated' && typeof jamAudio?.buildCuratedMotif === 'function'
          ? jamAudio.buildCuratedMotif(s.curatedMotifIdx, { stepsPerBar, loopBars: CONST.LOOP_BARS, beatsPerCell: s.beatsPerCell, rhythmPattern: s.rhythmPattern })
          : (jamAudio?.generateSoloMotif?.({ stepsPerBar, loopBars: CONST.LOOP_BARS, beatsPerCell: s.beatsPerCell, rhythmPattern: s.rhythmPattern }) || null);
        s.motifCreatedAtMs = Date.now();
      }
    }

    function ensureSoloOn() {
      if (!s.melodyTimbre) s.melodyTimbre = s.lastMelodyTimbre || 'glucophone';
      s.lastMelodyTimbre = s.melodyTimbre;
      s.autoSoloActive = true;
      s.groovePaused = false;
    }

    function drawXyCanvas() {
      const vis = padCtrl.getVisXy();
      const accentRgb = cachedAccentRgb || (cachedAccentRgb = getAccentHiRgb());
      jamPad.drawXyCanvas(dom.xyCanvasEl || null, {
        xyX: s.xyX,
        xyY: s.xyY,
        visX: vis.visX,
        visY: vis.visY,
        padFloatActive: padCtrl.isFloatActive(),
        xyPointerDown: eventsCtrl.isXyPointerDown(),
        soloOn: hasActiveAutoSolo(),
        accentRgb,
        clockPeekDate: sessionCtrl.getClockPeekDate(),
        notesHidden: s.notesHidden
      });
    }

    const syncPlayingBarUI = () => jamView.syncPlayingBarUI(el.jamOverlay, s.currentBar);
    const syncChordLabels = () => jamView.syncChordLabels(el.jamOverlay, jamAudio, s.keyId, s.grid, s.popoverCellIdx);
    const renderJamHotkeys = () => jamView.renderJamHotkeys(el.jamOverlay, isJamMobile());

    function syncTopControlsUI() {
      jamView.syncTopControlsUI(el.jamOverlay, dom, {
        jamAudio,
        engine,
        state: { ...s, openFlag: s.open, hasActiveAutoSolo: hasActiveAutoSolo(), hasActiveGroove: hasActiveGroove() },
        ctxState: ctx.state,
        getAmbientFlags,
        getAmbientLayerVolume,
        syncAmbientVolUI: eventsCtrl.syncAmbientVolUI,
        ambVolActiveKind: eventsCtrl.getAmbVolActiveKind(),
        syncVolStripUI: eventsCtrl.syncVolStripUI,
        masterVolPeeking: eventsCtrl.isMasterVolPeeking()
      });
    }

    function renderGridAndStrip() {
      jamView.renderGridAndStrip(el.jamOverlay, dom, {
        jamAudio,
        engine,
        toolsUnlocked: s.toolsUnlocked,
        accompEnabled: s.accompEnabled,
        grid: s.grid,
        keyId: s.keyId,
        popoverCellIdx: s.popoverCellIdx,
        currentBar: s.currentBar,
        renderCache: stripRenderCache
      });
    }

    const sessionCtrl = jamSession.createSessionController({
      getDom: () => dom,
      getOverlay: () => el.jamOverlay,
      isOpen: () => s.open,
      isTabHidden,
      drawXyCanvas
    });

    const zenCtrl = jamZen.createZenController({
      getDom: () => dom,
      getOverlay: () => el.jamOverlay,
      isOpen: () => s.open,
      hideTooltip,
      openPanel: (/** @type {any} */ p) => openPanel(p),
      closeChordPopover: () => closeChordPopover(),
      closeHotkeys: () => closeHotkeys(),
      snapshotZenState: () => ({
        bpm: s.bpm, drumPreset: s.drumPreset, bassEnabled: s.bassEnabled, bassPattern: s.bassPattern,
        accompEnabled: s.accompEnabled, accompPattern: s.accompPattern, autoSoloActive: s.autoSoloActive,
        melodyTimbre: s.melodyTimbre, padFloatActive: padCtrl.isFloatActive(),
        xyX: s.xyX, xyY: s.xyY, beatsPerCell: s.beatsPerCell
      }),
      applyZenEnter: () => {
        if (!hasActiveAutoSolo()) ensureSoloOn();
        s.groovePaused = false;
        padCtrl.setFloatFlag(true);
        s.bpm = Math.max(CONST.BPM_MIN, Math.min(s.bpm, 46));
        s.beatsPerCell = 4;
        if (s.drumPreset === 'beat' || s.drumPreset === 'kick-shaker') s.drumPreset = 'off';
        if (s.accompEnabled) s.accompPattern = 'pad';
        if (s.bassEnabled) s.bassPattern = 'drone';
        s.xyX = Math.min(s.xyX, 0.52);
        padCtrl.syncVisToXy(s.xyX, s.xyY);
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
          Object.assign(s, {
            bpm: prev.bpm, drumPreset: prev.drumPreset, bassEnabled: prev.bassEnabled, bassPattern: prev.bassPattern,
            accompEnabled: prev.accompEnabled, accompPattern: prev.accompPattern, autoSoloActive: prev.autoSoloActive,
            melodyTimbre: prev.melodyTimbre, beatsPerCell: prev.beatsPerCell, xyX: prev.xyX, xyY: prev.xyY
          });
          if (s.melodyTimbre) s.lastMelodyTimbre = s.melodyTimbre;
          padCtrl.setFloatFlag(prev.padFloatActive);
          padCtrl.syncVisToXy(s.xyX, s.xyY);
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
        s.xyX = nx; s.xyY = ny;
        padCtrl.syncVisToXy(nx, ny);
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
      getState: () => ({ bpm: s.bpm, keyId: s.keyId, xyX: s.xyX, xyY: s.xyY, soloMotif: s.soloMotif, zenMode: zenCtrl.isActive(), zenSeed: zenCtrl.getSeed() }),
      isOpen: () => s.open,
      isPlaying,
      isTabHidden,
      hasActiveAutoSolo,
      isXyPointerDown: () => eventsCtrl.isXyPointerDown(),
      getEngine: () => engine,
      getJamAudio: () => jamAudio,
      ensureSoloOnForFloat: () => { ensureSoloOn(); ensureMotifMatchesGrid(); scheduleMotifRotate(); },
      commitFloatXy: (/** @type {number} */ x, /** @type {number} */ y) => { s.xyX = x; s.xyY = y; },
      bumpZenSeed: () => zenCtrl.bumpSeed(),
      syncTopControlsUI,
      syncSequencerConfig: (/** @type {any} */ opts) => syncSequencerConfig(opts),
      drawXyCanvas,
      showToast
    });

    const eventsCtrl = jamEvents.createEventsController({
      s,
      getCtx: () => ctx,
      getDom: () => dom,
      getOverlay: () => el.jamOverlay,
      getEngine: () => engine,
      getJamAudio: () => jamAudio,
      isZenMode: () => zenCtrl.isActive(),
      isJamMobile,
      hasActiveGroove,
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
      showBpmFlash: (/** @type {number} */ ms) => sessionCtrl.showBpmFlash(s.bpm, ms),
      setMasterVolume: (/** @type {number} */ v, /** @type {any} */ o) => setMasterVolume(v, o),
      adjustMasterVolume: (/** @type {number} */ d) => adjustMasterVolume(d),
      setXy: (/** @type {number} */ x, /** @type {number} */ y, /** @type {any} */ o) => setXy(x, y, o),
      togglePadFloat: (/** @type {boolean} */ a) => padCtrl.togglePadFloat(a),
      clearPadFloatAnimTimer: () => padCtrl.clearPadFloatAnimTimer(),
      afterPadRelease: () => { if (padCtrl.isFloatActive()) padCtrl.schedulePadFloatTick(); },
      flushPendingRender: () => { if (timers.has('renderDebounce')) syncSequencerConfig({ debounceMs: 0 }); },
      snapshotPadDown: () => ({ xyX: s.xyX, xyY: s.xyY, autoSoloActive: s.autoSoloActive, drumPreset: s.drumPreset, padDrumsAutoStarted: s.padDrumsAutoStarted }),
      restorePadDownSnap: (/** @type {any} */ snap) => {
        Object.assign(s, { xyX: snap.xyX, xyY: snap.xyY, autoSoloActive: snap.autoSoloActive, drumPreset: snap.drumPreset, padDrumsAutoStarted: snap.padDrumsAutoStarted });
        padCtrl.syncVisToXy(s.xyX, s.xyY);
        syncTopControlsUI();
        syncSequencerConfig();
        drawXyCanvas();
      },
      ensurePadDrumsAutoStarted: () => {
        if (!s.padDrumsAutoStarted) {
          s.padDrumsAutoStarted = true;
          if (s.drumPreset === 'off' && !s.groovePaused) {
            s.drumPreset = 'shaker';
            s.lastActiveDrumPreset = 'shaker';
            s.tempoAutoStarted = true;
          }
        }
      },
      applyPadTapBpm: (/** @type {number} */ nextBpm) => {
        s.bpm = nextBpm;
        s.bpmRevealed = true;
        sessionCtrl.showBpmFlash(s.bpm, CONST.BPM_FLASH_MS);
      },
      snapshotTempoState,
      restoreTempoState,
      tapCenter: (/** @type {number} */ nowMs) => tapCenter(nowMs),
      setBpm: (/** @type {number} */ nextBpm) => setBpm(nextBpm),
      clearTapTimes: () => { tapTimes = []; },
      cancelSpaceHold: () => timers.clear('spaceHold'),
      syncTopControlsUI,
      renderGridAndStrip,
      syncSequencerConfig: (/** @type {any} */ opts) => syncSequencerConfig(opts),
      handleZenPadPointerDown: (/** @type {PointerEvent} */ e) => zenCtrl.handlePadPointerDown(e),
      handleZenPointerMove: (/** @type {PointerEvent} */ e) => zenCtrl.handleWindowPointerMove(e),
      handleZenPointerUp: (/** @type {PointerEvent} */ e) => zenCtrl.handleWindowPointerUp(e),
      handleZenPointerCancel: (/** @type {PointerEvent} */ e) => zenCtrl.handleWindowPointerCancel(e),
      cancelZenExitHold: () => zenCtrl.cancelHold()
    });

    /** @param {boolean} [announce] */
    function nextCuratedMotif(announce = false) {
      const lib = jamAudio?.SOLO_MOTIF_LIBRARY || [];
      if (lib.length > 0 && s.soloMotif?.curated) s.curatedMotifIdx = (s.curatedMotifIdx + 1) % lib.length;
      s.motifMode = 'curated';
      const stepsPerBar = jamAudio?.getStepsPerBar?.(s.rhythmPattern) || 16;
      s.soloMotif = typeof jamAudio?.buildCuratedMotif === 'function'
        ? jamAudio.buildCuratedMotif(s.curatedMotifIdx, { stepsPerBar, loopBars: CONST.LOOP_BARS, beatsPerCell: s.beatsPerCell, rhythmPattern: s.rhythmPattern })
        : (jamAudio?.generateSoloMotif?.({ stepsPerBar, loopBars: CONST.LOOP_BARS, beatsPerCell: s.beatsPerCell, rhythmPattern: s.rhythmPattern }) || null);
      s.motifCreatedAtMs = Date.now();
      scheduleMotifRotate();
      syncTopControlsUI();
      flashMotifDot();
      syncSequencerConfig();
      if (!isTabHidden()) drawXyCanvas();
      if (announce) showToast?.(s.soloMotif?.name || 'Next motif', 1100);
    }

    /** @param {boolean} [announce] */
    function randomizeMotif(announce = false) {
      s.motifMode = 'random';
      clearMotifDotTimer();
      ensureSoloOn();
      const stepsPerBar = jamAudio?.getStepsPerBar?.(s.rhythmPattern) || 16;
      s.soloMotif = jamAudio?.generateSoloMotif?.({ stepsPerBar, loopBars: CONST.LOOP_BARS, beatsPerCell: s.beatsPerCell, rhythmPattern: s.rhythmPattern }) || null;
      s.motifCreatedAtMs = Date.now();
      scheduleMotifRotate();
      syncTopControlsUI();
      syncSequencerConfig();
      if (!isTabHidden()) drawXyCanvas();
      if (announce) showToast?.('Random motif', 1000);
    }

    /** @param {boolean} [announce] */
    function regenerateMotif(announce = false) { nextCuratedMotif(announce); }

    /** @param {boolean} [announce] */
    function nextMotif(announce = true) {
      if (!hasActiveAutoSolo()) ensureSoloOn();
      if (s.motifMode === 'random') randomizeMotif(announce);
      else nextCuratedMotif(announce);
    }

    /** @param {boolean} [announce] */
    function toggleRandomMotifMode(announce = true) {
      if (!hasActiveAutoSolo()) ensureSoloOn();
      if (s.motifMode === 'random') {
        s.motifMode = 'curated';
        const stepsPerBar = jamAudio?.getStepsPerBar?.(s.rhythmPattern) || 16;
        s.soloMotif = typeof jamAudio?.buildCuratedMotif === 'function'
          ? jamAudio.buildCuratedMotif(s.curatedMotifIdx, { stepsPerBar, loopBars: CONST.LOOP_BARS, beatsPerCell: s.beatsPerCell, rhythmPattern: s.rhythmPattern })
          : s.soloMotif;
        s.motifCreatedAtMs = Date.now();
        scheduleMotifRotate();
        syncTopControlsUI();
        flashMotifDot();
        syncSequencerConfig();
        drawXyCanvas();
        if (announce) showToast?.(`Presets · ${s.soloMotif?.name || ''}`.trim(), 1200);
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
      timers.clear('barUi');
      if (!s.open || !isPlaying() || isTabHidden()) return;
      const phase = engine?.getPlaybackPhase?.();
      const barDurSec = (60 / Math.max(40, s.bpm)) * 4;
      const cellDurSec = s.beatsPerCell === 4 ? barDurSec : barDurSec / 2;
      if (!phase || !phase.playing || !(phase.loopDurSec > 0)) {
        timers.set('barUi', scheduleBarUiTick, 220);
        return;
      }
      const posInLoop = Math.max(0, phase.currentTime - phase.loopStartTime) % phase.loopDurSec;
      const nextIdx = Math.floor(posInLoop / cellDurSec) % CONST.LOOP_BARS;
      if (nextIdx !== s.currentBar) {
        s.currentBar = nextIdx;
        syncPlayingBarUI();
      }
      const remSec = cellDurSec - (posInLoop % cellDurSec);
      timers.set('barUi', scheduleBarUiTick, Math.max(80, Math.min(4000, Math.round(remSec * 1000) + 20)));
    }

    /** @param {{ debounceMs?: number }} [opts] */
    function syncSequencerConfig(opts = {}) {
      if (hasActiveAutoSolo()) ensureMotifMatchesGrid();
      engine?.setConfig?.({
        bpm: s.bpm, keyId: s.keyId, masterVolume: s.masterVolume, spatialMode: s.spatialMode,
        melodyTimbre: hasActiveAutoSolo() ? s.melodyTimbre : '', drumPreset: s.drumPreset,
        rhythmPattern: s.rhythmPattern, accompEnabled: s.accompEnabled, accompPattern: s.accompPattern,
        bassEnabled: s.bassEnabled, bassPattern: s.bassPattern, autoSoloEnabled: hasActiveAutoSolo(),
        autoSoloX: s.xyX, autoSoloY: s.xyY, soloMotif: s.soloMotif, randomTimbre: s.randomTimbre,
        zenMode: zenCtrl.isActive(), zenSeed: zenCtrl.getSeed(), beatsPerCell: s.beatsPerCell,
        loopBars: CONST.LOOP_BARS, grid: s.grid
      });
      timers.clear('renderDebounce');
      if (!s.open || !hasActiveGroove() || s.groovePaused) {
        s.currentBar = -1;
        timers.clear('barUi');
        padCtrl.clearSoloFlashTimer();
        padCtrl.clearPadFloatTimer();
        engine?.stopAll?.();
        syncPlayingBarUI();
        ctx.sound?.syncJamKeepalive?.(false);
        return;
      }
      ctx.sound?.syncJamKeepalive?.(true);
      const runNow = () => {
        if (s.open && isPlaying()) {
          engine?.syncRunning?.();
          scheduleBarUiTick();
          padCtrl.scheduleSoloFlashTick();
          if (padCtrl.isFloatActive() && !padCtrl.hasPadFloatTimer()) padCtrl.schedulePadFloatTick();
        }
      };
      const waitMs = Number(opts.debounceMs) || 0;
      if (waitMs > 0) timers.set('renderDebounce', runNow, waitMs);
      else runNow();
    }

    function snapshotTempoState() {
      return {
        tapTimes: tapTimes.slice(), bpm: s.bpm, bpmRevealed: s.bpmRevealed,
        tempoAutoStarted: s.tempoAutoStarted, drumPreset: s.drumPreset, activePanel: s.activePanel
      };
    }

    /** @param {ReturnType<typeof snapshotTempoState> | null} snap */
    function restoreTempoState(snap) {
      if (!snap) return;
      tapTimes = snap.tapTimes;
      Object.assign(s, { bpm: snap.bpm, bpmRevealed: snap.bpmRevealed, tempoAutoStarted: snap.tempoAutoStarted, drumPreset: snap.drumPreset, activePanel: snap.activePanel });
    }

    function triggerDiceRollAnim() {
      const btn = dom.randTimbreBtnEl || el.jamOverlay?.querySelector?.('[data-jam-timbre="random"]');
      if (!btn) return;
      timers.clear('diceAnim');
      btn.classList?.remove('dice-rolling');
      try { void btn.offsetWidth; } catch {}
      btn.classList?.add('dice-rolling');
      timers.set('diceAnim', () => btn.classList?.remove('dice-rolling'), 460);
    }

    /** @param {number} cellIdx */
    function openChordPopover(cellIdx) {
      if (!Number.isInteger(cellIdx) || cellIdx < 0 || cellIdx >= CONST.LOOP_BARS) return;
      s.popoverCellIdx = cellIdx;
      dom.chordPopoverEl?.classList?.add('open');
      syncChordLabels();
      renderGridAndStrip();
    }

    function closeChordPopover() {
      if (s.popoverCellIdx === -1 && !dom.chordPopoverEl?.classList?.contains('open')) return;
      s.popoverCellIdx = -1;
      dom.chordPopoverEl?.classList?.remove('open');
      syncChordLabels();
      renderGridAndStrip();
    }

    /** @param {number} nextX @param {number} nextY @param {{ activate?: boolean, preview?: boolean, debounceMs?: number }} [opts] */
    function setXy(nextX, nextY, { activate = true, preview = false, debounceMs = 0 } = {}) {
      s.xyX = clamp01(nextX);
      s.xyY = clamp01(nextY);
      padCtrl.syncVisToXy(s.xyX, s.xyY);
      if (activate) {
        ensureSoloOn();
        ensureMotifMatchesGrid();
        scheduleMotifRotate();
      }
      if (preview && jamAudio && s.melodyTimbre) {
        const scale = jamAudio.getScaleNotes?.(s.keyId) || [];
        if (scale.length > 0) {
          const idx = Math.max(0, Math.min(scale.length - 1, Math.round(s.xyY * (scale.length - 1))));
          engine?.playMelodyNote?.(scale[idx].midi, s.melodyTimbre, undefined, 0.72, s.randomTimbre);
          padCtrl.flashPadHit();
        }
      }
      syncTopControlsUI();
      syncSequencerConfig({ debounceMs });
      drawXyCanvas();
    }

    const nudgeXy = (/** @type {number} */ dx, /** @type {number} */ dy) => setXy(s.xyX + dx, s.xyY + dy, { activate: true, preview: false, debounceMs: 0 });

    function stopAutoSolo() {
      s.autoSoloActive = false;
      padCtrl.setFloatFlag(false);
      padCtrl.clearPadFloatTimer();
      timers.clear('motifRotate');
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
      return Number.isFinite(cur) ? Math.round(clamp01(cur) * 100) / 100 : s.masterVolume;
    }

    /** @param {number} vol */
    function syncVolumeFromPlayer(vol) {
      s.masterVolume = Math.round(clamp01(Number.isFinite(Number(vol)) ? Number(vol) : 0.85) * 100) / 100;
      eventsCtrl.syncVolStripUI();
      engine?.setMasterVolume?.(s.masterVolume);
    }

    /** @param {number} nextVol @param {{ syncPlayer?: boolean, persist?: boolean }} [opts] */
    function setMasterVolume(nextVol, { syncPlayer = true, persist = false } = {}) {
      s.masterVolume = Math.round(clamp01(Number.isFinite(Number(nextVol)) ? Number(nextVol) : 0.85) * 100) / 100;
      eventsCtrl.syncVolStripUI();
      engine?.setMasterVolume?.(s.masterVolume);
      if (!syncPlayer) return;
      if (!timers.has('mainFade') && (!el.audio || el.audio.paused) && typeof ctx.player?.setVolume === 'function') {
        ctx.player.setVolume(s.masterVolume, persist);
      } else if (ctx.state) {
        ctx.state.curVolume = s.masterVolume;
        ctx.state.isMuted = false;
        const pct = Math.round(s.masterVolume * 100);
        if (el.volFill?.style) el.volFill.style.height = `${pct}%`;
        el.volStrip?.setAttribute?.('aria-valuenow', String(pct));
        if (persist) ctx.library?.savePrefs?.();
      }
    }

    /** @param {number} delta */
    function adjustMasterVolume(delta) {
      setMasterVolume(s.masterVolume + (Number(delta) || 0), { syncPlayer: true, persist: true });
      showToast?.(`Volume: ${Math.round(s.masterVolume * 100)}%`, 900);
    }

    /** @param {number} mode */
    function setSpatialMode(mode) {
      s.spatialMode = mode === 1 || mode === 2 ? mode : 0;
      engine?.setSpatialMode?.(s.spatialMode);
      syncTopControlsUI();
    }

    function cycleSpatialMode() {
      const next = (s.spatialMode + 1) % 3;
      setSpatialMode(next);
      showToast?.((jamAudio?.SPATIAL_MODES || []).find((/** @type {any} */ m) => m.id === next)?.label || 'Spatial: Off', 1200);
    }

    const duckForChime = (fadeMs = 1400) => engine?.setDuckGain?.(0, fadeMs);
    const restoreFromChime = (fadeMs = 1500) => engine?.setDuckGain?.(1, fadeMs);

    /** @param {number} nextBpm */
    function setBpm(nextBpm) {
      if (typeof nextBpm !== 'number' || !Number.isFinite(nextBpm)) return;
      s.bpm = Math.max(CONST.BPM_MIN, Math.min(CONST.BPM_MAX, Math.round(nextBpm)));
      s.bpmRevealed = true;
      const dragging = eventsCtrl.isCenterDragging();
      sessionCtrl.showBpmFlash(s.bpm, dragging ? 0 : CONST.BPM_FLASH_MS);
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
        s.bpm = nextBpm;
        s.bpmRevealed = true;
        if (!s.tempoAutoStarted) {
          s.tempoAutoStarted = true;
          if (s.drumPreset === 'off' && !s.groovePaused) s.drumPreset = 'shaker';
        }
        syncTopControlsUI();
        renderGridAndStrip();
        syncSequencerConfig();
      }
      sessionCtrl.showBpmFlash(s.bpm, CONST.BPM_FLASH_MS);
      engine?.playTapPulse?.();
    }

    function pressSpaceTempo() {
      timers.clear('spaceHold');
      spaceTempoSnap = snapshotTempoState();
      tapCenter(performance.now());
      if (hasActiveGroove() || s.groovePaused) {
        timers.set('spaceHold', () => {
          restoreTempoState(spaceTempoSnap);
          spaceTempoSnap = null;
          toggleGroove();
        }, CONST.CENTER_HOLD_MS);
      }
    }

    function releaseSpaceTempo() { timers.clear('spaceHold'); }

    function toggleGroove() {
      if (hasActiveGroove()) {
        savedDrumPreset = s.drumPreset;
        savedBassEnabled = s.bassEnabled;
        savedAccompEnabled = s.accompEnabled;
        savedAccompPresetIdx = s.accompPresetIdx;
        savedAutoSoloActive = hasActiveAutoSolo();
        Object.assign(s, { drumPreset: 'off', bassEnabled: false, accompEnabled: false, autoSoloActive: false, groovePaused: true, currentBar: -1 });
        padCtrl.setFloatFlag(false);
        padCtrl.clearPadFloatTimer();
        timers.clear('motifRotate');
        padCtrl.clearSoloHitTimer();
        padCtrl.setSoloHit(false);
      } else if (s.groovePaused) {
        Object.assign(s, {
          drumPreset: savedDrumPreset, bassEnabled: savedBassEnabled, accompEnabled: savedAccompEnabled,
          accompPresetIdx: savedAccompPresetIdx, autoSoloActive: savedAutoSoloActive, groovePaused: false
        });
        if (hasActiveAutoSolo()) scheduleMotifRotate();
      } else return;
      syncPlayingBarUI();
      syncTopControlsUI();
      renderGridAndStrip();
      syncSequencerConfig();
      drawXyCanvas();
    }

    /** @param {boolean} on */
    function setBassEnabled(on) {
      s.bassEnabled = Boolean(on);
      if (s.bassEnabled || !hasActiveGroove()) s.groovePaused = false;
      syncTopControlsUI();
      syncSequencerConfig();
    }

    /** @param {boolean} [announce] */
    function toggleBass(announce = false) {
      setBassEnabled(!s.bassEnabled);
      if (announce) showToast?.(s.bassEnabled ? 'Bass: ON' : 'Bass: OFF', 1200);
    }

    /** @param {string} nextKeyId */
    function setKey(nextKeyId) {
      if (!jamAudio?.JAM_KEYS?.some((/** @type {any} */ k) => k.id === nextKeyId)) return;
      s.keyId = nextKeyId;
      syncSequencerConfig();
      syncTopControlsUI();
      syncChordLabels();
      renderGridAndStrip();
      drawXyCanvas();
    }

    /** @param {string} nextTimbre @param {{ regenerateIfActive?: boolean, reroll?: boolean, announce?: boolean }} [opts] */
    function setMelodyTimbre(nextTimbre, opts = {}) {
      if (!nextTimbre) {
        s.melodyTimbre = '';
        s.autoSoloActive = false;
        padCtrl.setFloatFlag(false);
        padCtrl.clearPadFloatTimer();
        timers.clear('motifRotate');
        padCtrl.clearSoloHitTimer();
        padCtrl.setSoloHit(false);
        if (!hasActiveGroove()) s.groovePaused = false;
        syncTopControlsUI();
        syncSequencerConfig();
        drawXyCanvas();
        if (opts.announce) showToast?.('Solo: Off', 1000);
        return;
      }
      if (!jamAudio?.MELODY_TIMBRES?.some((/** @type {any} */ t) => t.id === nextTimbre)) return;
      if (s.autoSoloActive && s.melodyTimbre === nextTimbre && opts.regenerateIfActive) {
        regenerateMotif(true);
        return;
      }
      if (nextTimbre === 'random' && typeof jamAudio?.generateRandomTimbre === 'function' && (!s.randomTimbre || opts.reroll)) {
        s.randomTimbre = jamAudio.generateRandomTimbre();
        triggerDiceRollAnim();
      }
      s.melodyTimbre = nextTimbre;
      s.lastMelodyTimbre = nextTimbre;
      s.autoSoloActive = true;
      s.groovePaused = false;
      ensureMotifMatchesGrid();
      scheduleMotifRotate();
      syncTopControlsUI();
      syncSequencerConfig();
      drawXyCanvas();
      if (opts.announce) {
        const label = nextTimbre === 'random' && s.randomTimbre?.name
          ? s.randomTimbre.name
          : ((jamAudio?.MELODY_TIMBRES || []).find((/** @type {any} */ t) => t.id === nextTimbre)?.label || nextTimbre);
        showToast?.(label, 1000);
      }
    }

    const toggleMelodyTimbres = () => setMelodyTimbre(s.autoSoloActive && s.melodyTimbre ? '' : (s.lastMelodyTimbre || 'glucophone'), { announce: true });
    const selectMelodyTimbre = (/** @type {string} */ timbreId) => (
      s.autoSoloActive && s.melodyTimbre === timbreId
        ? setMelodyTimbre('')
        : setMelodyTimbre(timbreId, { announce: timbreId === 'random' })
    );

    /** @param {string} nextPreset */
    function setDrumPreset(nextPreset) {
      if (!jamAudio?.DRUM_PRESETS?.some((/** @type {any} */ d) => d.id === nextPreset)) return;
      s.drumPreset = nextPreset;
      if (nextPreset !== 'off') { s.lastActiveDrumPreset = nextPreset; s.groovePaused = false; }
      else if (!hasActiveGroove()) s.groovePaused = false;
      syncTopControlsUI();
      renderGridAndStrip();
      syncSequencerConfig();
    }

    /** @param {string} nextPattern */
    function setRhythmPattern(nextPattern) {
      if (!jamAudio?.RHYTHM_PATTERNS?.some((/** @type {any} */ r) => r.id === nextPattern)) return;
      s.rhythmPattern = nextPattern;
      if (hasActiveAutoSolo()) ensureMotifMatchesGrid();
      syncTopControlsUI();
      syncSequencerConfig();
    }

    /** @param {string} nextPattern */
    function setBassPattern(nextPattern) {
      if (!jamAudio?.BASS_PATTERN_MODES?.some((/** @type {any} */ b) => b.id === nextPattern)) return;
      s.bassPattern = nextPattern;
      s.bassEnabled = true;
      s.groovePaused = false;
      syncTopControlsUI();
      syncSequencerConfig();
    }

    function loadPresetChords(/** @type {number} */ idx) {
      const presets = jamAudio?.CHORD_PRESETS || jamAudio?.ACCOMP_PRESETS || [];
      if (!presets[idx]) return false;
      s.accompPresetIdx = idx;
      s.grid = presets[idx].chords.slice(0, CONST.LOOP_BARS);
      while (s.grid.length < CONST.LOOP_BARS) s.grid.push(null);
      s.accompEnabled = true;
      s.groovePaused = false;
      return true;
    }

    /** @param {string} nextPattern */
    function setAccompPattern(nextPattern) {
      if (!jamAudio?.ACCOMP_PATTERNS?.some((/** @type {any} */ p) => p.id === nextPattern)) return;
      s.accompPattern = nextPattern;
      if (!s.accompEnabled || !s.grid.some(Boolean)) loadPresetChords(0);
      syncTopControlsUI();
      renderGridAndStrip();
      syncSequencerConfig();
    }

    /** @param {{ announce?: boolean }} [opts] */
    function cycleAccompPreset(opts = {}) {
      const presets = jamAudio?.CHORD_PRESETS || jamAudio?.ACCOMP_PRESETS || [];
      if (!presets.length) { setAccompEnabled(!s.accompEnabled); return; }
      const nextIdx = (!s.accompEnabled || s.accompPresetIdx < 0) ? 0 : (s.accompPresetIdx + 1 < presets.length ? s.accompPresetIdx + 1 : -1);
      if (nextIdx >= 0) {
        loadPresetChords(nextIdx);
        if (opts.announce) showToast?.(presets[nextIdx].label, 1200);
      } else {
        s.accompPresetIdx = -1;
        s.accompEnabled = false;
        if (!hasActiveGroove()) s.groovePaused = false;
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
        if (!s.grid.some(Boolean)) loadPresetChords(0);
        s.accompEnabled = true;
        s.groovePaused = false;
      } else {
        s.accompEnabled = false;
        s.accompPresetIdx = -1;
        if (!hasActiveGroove()) s.groovePaused = false;
      }
      syncTopControlsUI();
      renderGridAndStrip();
      syncSequencerConfig();
    }

    /** @param {2 | 4} beats */
    function setBeatsPerCell(beats) {
      s.beatsPerCell = beats === 4 ? 4 : 2;
      if (hasActiveAutoSolo()) ensureMotifMatchesGrid();
      syncTopControlsUI();
      syncSequencerConfig();
    }

    /** @param {number} idx @param {string | null} chordId */
    function setGridCell(idx, chordId) {
      if (!Number.isInteger(idx) || idx < 0 || idx >= CONST.LOOP_BARS) return;
      if (chordId !== null && !jamAudio?.getChordById?.(s.keyId, chordId)) return;
      s.grid[idx] = chordId;
      syncTopControlsUI();
      renderGridAndStrip();
      syncSequencerConfig();
    }

    /** @param {boolean} [force] */
    function toggleNotesHidden(force) {
      s.notesHidden = force === undefined ? !s.notesHidden : Boolean(force);
      if (s.notesHidden) hideTooltip?.();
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
      else ctx.sound?.setAmbient?.(kind, !flags[kind]);
      syncTopControlsUI();
    }

    /** @param {null | 'drums' | 'bass' | 'accomp' | 'ambient' | 'spatial'} panel */
    function openPanel(panel) {
      eventsCtrl.cancelStripHold();
      closeChordPopover();
      if (panel === null || panel !== 'ambient') eventsCtrl.cancelAmbVolHold();
      s.activePanel = s.activePanel === panel ? null : panel;
      if (s.activePanel !== null) eventsCtrl.resetFlyoutIdleTimer();
      else eventsCtrl.clearFlyoutIdleTimer();
      syncTopControlsUI();
      renderGridAndStrip();
    }

    function cycleList(/** @type {any[]} */ list, /** @type {string} */ curId, /** @type {(id: string) => void} */ apply, /** @type {string} */ prefix) {
      if (!list.length) return;
      const idx = list.findIndex((item) => item.id === curId);
      const next = list[(idx + 1) % list.length];
      apply(next.id);
      if (prefix) showToast?.(`${prefix}: ${next.label}`, 1200);
    }

    const cycleKey = () => cycleList(jamAudio?.JAM_KEYS || [], s.keyId, setKey, 'Key');
    const cycleMelodyTimbre = () => cycleList(jamAudio?.MELODY_TIMBRES || [], s.melodyTimbre, (id) => setMelodyTimbre(id, { announce: true }), '');
    const cycleDrumPresetWithOff = () => cycleList(jamAudio?.DRUM_PRESETS || [], s.drumPreset, setDrumPreset, '');
    const cycleRhythmPattern = () => cycleList(jamAudio?.RHYTHM_PATTERNS || [], s.rhythmPattern, setRhythmPattern, 'Groove');
    function cycleDrumPreset() {
      const list = (jamAudio?.DRUM_PRESETS || []).filter((/** @type {any} */ d) => d.id !== 'off');
      if (!list.length) return;
      const next = s.drumPreset === 'off' ? list[0] : list[(list.findIndex((/** @type {any} */ d) => d.id === s.drumPreset) + 1) % list.length];
      setDrumPreset(next.id);
      showToast?.(`Drums: ${next.label}`, 1200);
    }
    const disableDrums = () => { setDrumPreset('off'); showToast?.('Drums: Off', 1200); };
    function toggleDrums() {
      if (s.drumPreset !== 'off') { disableDrums(); return; }
      const target = s.lastActiveDrumPreset || 'shaker';
      const meta = (jamAudio?.DRUM_PRESETS || []).find((/** @type {any} */ d) => d.id === target);
      setDrumPreset(target);
      showToast?.(`Drums: ${meta ? meta.label : target}`, 1200);
    }
    const disableAccomp = () => { setAccompEnabled(false); showToast?.('Accompaniment: Off', 1200); };
    const toggleAccomp = () => (s.accompEnabled ? disableAccomp() : cycleAccompPreset({ announce: true }));

    /** @param {boolean} next */
    function setHotkeysOpen(next) {
      s.hotkeysOpen = Boolean(next);
      if (s.hotkeysOpen) { openPanel(null); closeChordPopover(); renderJamHotkeys(); }
      const modal = dom.hotkeysModalEl || el.jamOverlay?.querySelector('#jamHotkeysModal');
      const btn = dom.hotkeysBtnEl || el.jamOverlay?.querySelector('#jamHotkeysBtn');
      modal?.classList.toggle('open', s.hotkeysOpen);
      modal?.setAttribute('aria-hidden', String(!s.hotkeysOpen));
      btn?.classList.toggle('open', s.hotkeysOpen);
      btn?.setAttribute('aria-expanded', String(s.hotkeysOpen));
    }
    const toggleHotkeys = () => setHotkeysOpen(!s.hotkeysOpen);
    const closeHotkeys = () => { if (s.hotkeysOpen) setHotkeysOpen(false); };

    function init() {
      const overlay = el.jamOverlay;
      if (!overlay || domReady) return;
      domReady = true;
      overlay.innerHTML = jamView.buildMarkup({ jamAudio, keyId: s.keyId, bpm: s.bpm, masterVolume: s.masterVolume });
      dom = jamView.queryDomRefs(overlay);
      eventsCtrl.bind();
      syncTopControlsUI();
      syncChordLabels();
      renderGridAndStrip();
      drawXyCanvas();
      syncSequencerConfig();
    }

    function cancelMainFade() {
      timers.clear('mainFade');
      ctx.sound?.cancelAudioDuck?.();
    }

    function open() {
      if (!el.jamOverlay) return;
      if (!domReady) init();
      if (s.open) return;
      s.open = true;
      s.tabHidden = Boolean(document?.hidden);
      cancelMainFade();
      cachedAccentRgb = getAccentHiRgb();
      s.masterVolume = readPlayerVolume();
      engine?.setDuckGain?.(1, 30);
      const hadMeditation = Boolean(ctx.clock?.getState?.().breathOn);
      wasMainPlaying = Boolean(el.audio && el.audio.src && !el.audio.paused);
      const startVol = typeof el.audio?.volume === 'number' ? el.audio.volume : 1;
      if (el.tapperOverlay?.classList?.contains('open')) ctx.tapper?.close?.();
      if (hadMeditation) ctx.clock?.setClockBreath?.(false, false);
      if (wasMainPlaying) {
        if (typeof ctx.sound?.rampAudioVolume === 'function') {
          ctx.sound.rampAudioVolume(startVol, 0, CONST.AUDIO_FADE_OUT_MS);
          timers.set('mainFade', () => {
            if (!s.open) return;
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
      ctx.syncRoomHash?.();
    }

    /** @param {number} [fadeMs] */
    function sleepFadeOut(fadeMs = 0) {
      if (!s.open || !isPlaying()) return;
      savedDrumPreset = s.drumPreset;
      savedBassEnabled = s.bassEnabled;
      savedAccompEnabled = s.accompEnabled;
      savedAccompPresetIdx = s.accompPresetIdx;
      savedAutoSoloActive = hasActiveAutoSolo();
      Object.assign(s, { drumPreset: 'off', bassEnabled: false, accompEnabled: false, autoSoloActive: false, groovePaused: true, currentBar: -1 });
      padCtrl.setFloatFlag(false);
      wasMainPlaying = false;
      timers.clear('renderDebounce');
      timers.clear('motifRotate');
      clearMotifDotTimer();
      timers.clear('barUi');
      padCtrl.clearSoloFlashTimer();
      padCtrl.clearPadFloatTimer();
      padCtrl.clearSoloHitTimer();
      padCtrl.setSoloHit(false);
      engine?.stopAll?.({ fadeSec: Math.max(0, Number(fadeMs) || 0) / 1000 });
      ctx.sound?.syncJamKeepalive?.(false);
      syncPlayingBarUI();
      syncTopControlsUI();
      eventsCtrl.syncSleepBarUI();
      renderGridAndStrip();
      drawXyCanvas();
    }

    function requestExit() {
      if (!s.open) return;
      if (sessionCtrl.isExitSummaryActive()) { close({ smooth: true }); return; }
      const elapsedSec = sessionCtrl.getElapsedSec();
      closeHotkeys();
      openPanel(null);
      closeChordPopover();
      timers.clear('spaceHold');
      eventsCtrl.cancelAll();
      zenCtrl.forceReset();
      timers.clear('renderDebounce');
      timers.clear('motifRotate');
      clearMotifDotTimer();
      timers.clear('barUi');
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
      if (!s.open) return;
      s.open = false;
      s.tabHidden = false;
      sessionCtrl.onCloseReset();
      closeHotkeys();
      timers.clearAll();
      ctx.sound?.cancelAudioDuck?.();
      dom.motifRingEl?.classList?.remove('lit');
      padCtrl.clearSoloFlashTimer();
      padCtrl.clearPadFloatTimer();
      padCtrl.clearSoloHitTimer();
      dom.centerBtnEl?.classList?.remove('swinging');
      padCtrl.setSoloHit(false);
      s.autoSoloActive = false;
      padCtrl.setFloatFlag(false);
      eventsCtrl.cancelAll({ forClose: true });
      zenCtrl.forceReset();
      closeChordPopover();
      engine?.stopAll?.();
      engine?.setDuckGain?.(1, 30);
      ctx.sound?.syncJamKeepalive?.(false);
      ctx.sound?.restoreUnstartedAmbientPrefs?.();
      s.currentBar = -1;
      syncPlayingBarUI();
      drawXyCanvas();
      sessionCtrl.scheduleExitCleanup(Boolean(opts?.smooth));
      el.jamOverlay?.setAttribute('aria-hidden', 'true');
      document.body.classList?.remove('jam-open');
      ctx.syncRoomHash?.();
      const resumeMain = wasMainPlaying;
      wasMainPlaying = false;
      if (resumeMain && el.audio?.src) {
        ctx.sound?.cancelAudioDuck?.();
        const targetVol = typeof ctx.player?.getTargetAudioVolume === 'function'
          ? ctx.player.getTargetAudioVolume()
          : (typeof ctx.state?.curVolume === 'number' ? ctx.state.curVolume : 1);
        const fadeIn = () => {
          if (typeof ctx.sound?.rampAudioVolume === 'function') ctx.sound.rampAudioVolume(0, targetVol, CONST.AUDIO_FADE_IN_MS);
          else el.audio.volume = targetVol;
        };
        if (el.audio.paused) {
          if (ctx.state?.radioOn) ctx.modes?.syncRadioLivePos?.();
          el.audio.volume = 0;
          try {
            const p = el.audio.play();
            if (p && typeof p.then === 'function') p.then(fadeIn).catch(() => { el.audio.volume = targetVol; });
            else fadeIn();
          } catch { el.audio.volume = targetVol; }
        } else if (typeof ctx.sound?.rampAudioVolume === 'function') {
          ctx.sound.rampAudioVolume(el.audio.volume, targetVol, CONST.AUDIO_FADE_IN_MS);
        } else {
          el.audio.volume = targetVol;
        }
      }
    }

    /** @param {boolean} hidden */
    function onVisibilityChange(hidden) {
      if (!s.open) return;
      s.tabHidden = Boolean(hidden);
      sessionCtrl.onVisibilityChange(s.tabHidden);
      if (s.tabHidden) {
        timers.clear('barUi');
        clearMotifDotTimer();
        padCtrl.clearSoloFlashTimer();
        padCtrl.clearPadFloatAnimTimer();
        padCtrl.clearSoloHitTimer();
        padCtrl.setSoloHit(false);
        if (padCtrl.isFloatActive() && isPlaying() && hasActiveAutoSolo()) padCtrl.schedulePadFloatTick();
      } else {
        padCtrl.syncVisToXy(s.xyX, s.xyY);
        eventsCtrl.syncSleepBarUI();
        if (zenCtrl.isActive()) zenCtrl.requestWakeLock();
        if (hasActiveAutoSolo() && Date.now() - s.motifCreatedAtMs >= CONST.MOTIF_ROTATE_MS) {
          nextMotif(false);
        } else {
          drawXyCanvas();
          scheduleBarUiTick();
          padCtrl.scheduleSoloFlashTick();
          padCtrl.schedulePadFloatTick();
        }
      }
    }

    const toggle = () => (s.open ? close() : open());
    const getState = () => ({
      ...s,
      autoSoloActive: hasActiveAutoSolo(),
      padFloatActive: padCtrl.isFloatActive(),
      zenMode: zenCtrl.isActive(),
      loopBars: CONST.LOOP_BARS,
      grid: [...s.grid],
      hasActiveGroove: hasActiveGroove(),
      clockPeekActive: Boolean(sessionCtrl.getClockPeekDate()),
      sandGrainsLit: sessionCtrl.getSandGrainsLit()
    });

    return {
      init, open, requestExit, close, toggle,
      isOpen: () => s.open, isPlaying, isHotkeysOpen: () => s.hotkeysOpen,
      toggleHotkeys, closeHotkeys, setXy, nudgeXy,
      setPadFloat: (/** @type {boolean} */ next, /** @type {boolean | undefined} */ announce) => padCtrl.setPadFloat(next, announce),
      togglePadFloat: (/** @type {boolean | undefined} */ announce) => padCtrl.togglePadFloat(announce),
      enterZenMode: () => zenCtrl.enter(),
      exitZenMode: (/** @type {boolean | undefined} */ announce) => zenCtrl.exit(announce),
      toggleZenMode: () => zenCtrl.toggle(),
      isZenMode: () => zenCtrl.isActive(),
      stopAutoSolo, regenerateMotif, nextCuratedMotif, nextMotif, toggleRandomMotifMode, rerollRandomTimbre, randomizeMotif,
      tapCenter, pressSpaceTempo, releaseSpaceTempo, setBpm, setMasterVolume, syncVolumeFromPlayer,
      syncSleepBarUI: () => eventsCtrl.syncSleepBarUI(), adjustMasterVolume, setSpatialMode, cycleSpatialMode,
      toggleAmbientAll, toggleAmbientLayer, toggleChime, onVisibilityChange,
      showClockPeek: (/** @type {Date | undefined} */ date, /** @type {number | undefined} */ durationMs) => sessionCtrl.showClockPeek(date, durationMs),
      onChime: (/** @type {Date | undefined} */ displayDate, /** @type {number | undefined} */ durationMs) => sessionCtrl.onChime(displayDate, durationMs),
      duckForChime, restoreFromChime, sleepFadeOut, toggleGroove, setKey, setMelodyTimbre, selectMelodyTimbre, toggleMelodyTimbres,
      setDrumPreset, setRhythmPattern, setBassPattern, setAccompPattern, cycleAccompPreset, setAccompEnabled,
      setBeatsPerCell, setBassEnabled, toggleBass, setGridCell, openChordPopover, closeChordPopover, toggleNotesHidden,
      openPanel, cycleKey, cycleMelodyTimbre, cycleDrumPreset, cycleDrumPresetWithOff, disableDrums, toggleDrums,
      cycleRhythmPattern,
      cycleAccompTimbre: () => cycleAccompPreset({ announce: true }),
      cycleAccompTimbreWithOff: () => cycleAccompPreset({ announce: false }),
      disableAccomp, toggleAccomp, getState
    };
  }

  ns.jam = { createJamController };
})();
