// @ts-check
(() => {
  'use strict';

  const ns = /** @type {any} */ (window).TapeBeta = /** @type {any} */ (window).TapeBeta || {};
  const theory = ns.jamAudioTheory;
  const patterns = ns.jamAudioPatterns;
  const synth = ns.jamAudioSynth;

  const {
    JAM_KEYS,
    GLUCOPHONE_BASE_PETALS,
    JAM_CHORDS,
    MELODY_TIMBRES,
    DRUM_PRESETS,
    RHYTHM_PATTERNS,
    ACCOMP_TIMBRES,
    CHORD_PRESETS,
    ACCOMP_PRESETS,
    BASS_PATTERN_MODES,
    ACCOMP_PATTERNS,
    SPATIAL_MODES,
    midiToFreq,
    midiToNoteName,
    getTransposedPetals,
    getScaleNotes,
    generateRandomTimbre,
    getPetalIdxByKeyCode,
    getTransposedChords,
    getChordById,
    getStepsPerBar,
    computeTapTempoBpm
  } = theory;

  const {
    getAutoSoloDensity,
    SOLO_MOTIF_LIBRARY,
    buildCuratedMotif,
    generateSoloMotif,
    resolveMotifEvents,
    getHumanizeDynamics
  } = patterns;

  const {
    safeSet,
    safeLinear,
    safeExp,
    safeStart,
    safeStop,
    createMixBus,
    synthPercNote,
    synthDrumStep,
    synthHammondChord,
    synthNoiseTick,
    foldTailIntoLoopBuffer,
    scheduleLoopIntoBus
  } = synth;

  /**
   * Create an OfflineAudioContext-baked seamless loop engine for Jam Mode.
   * All active layers (drums + bass + Hammond accomp + solo motif loop) render into one AudioBuffer
   * and loop natively via AudioBufferSourceNode (loop = true) with zero JS timers.
   * @param {() => AudioContext | null} getSharedAudioCtx
   */
  function createJamAudioEngine(getSharedAudioCtx) {
    /** @type {AudioContext | null} */
    let liveCtx = null;
    /** @type {any} */
    let liveBus = null;
    /** @type {GainNode | null} */
    let masterGain = null;
    let duckScale = 1;
    /** @type {BiquadFilterNode | null} */
    let zenFilter = null;
    /** @type {OscillatorNode | null} */
    let zenLfo = null;
    /** @type {GainNode | null} */
    let zenLfoGain = null;
    let activeZenMode = false;
    /** @type {AudioNode | null} */
    let busOutNode = null;
    let spatialAttached = false;
    /** @type {GainNode | null} */
    let spatialDryGain = null;
    /** @type {GainNode | null} */
    let spatialSpeakersGain = null;
    /** @type {GainNode | null} */
    let spatialHrtfGain = null;

    /** @type {AudioBufferSourceNode | null} */
    let activeSource = null;
    /** @type {GainNode | null} */
    let activeGain = null;
    /** @type {number | undefined} */
    let oldStopTimer;
    let loopStartTime = 0;
    let loopDurSec = 0;
    let renderGen = 0;
    let isLoopPlaying = false;
    let activeHasAccomp = false;
    let activeHasPitched = false;
    let activeKeyId = '';
    let activeRenderKey = '';
    let lastRenderKey = '';
    let pendingRender = false;
    /** @type {{ accomp: boolean, key: boolean, keyId: string } | null} */
    let pendingRenderMeta = null;
    /** @type {{ src: AudioBufferSourceNode, gain: GainNode, durSec: number, swapAt: number, hasAccomp: boolean, hasPitched: boolean, keyId: string, renderKey: string, reasons: { accomp: boolean, key: boolean }, timer?: number } | null} */
    let pendingSwap = null;
    /** @type {(() => void) | null} */
    let onPendingChange = null;
    const SWAP_CROSSFADE_SEC = 0.08;
    const STOP_FADE_SEC = 0.24;

    let cfg = {
      bpm: 60,
      keyId: 'Am',
      masterVolume: 0.85,
      spatialMode: 0,
      melodyTimbre: 'glucophone',
      /** @type {any} */
      randomTimbre: null,
      drumPreset: 'off',
      rhythmPattern: 'straight',
      accompEnabled: false,
      accompPattern: 'pad',
      bassEnabled: false,
      bassPattern: 'groove',
      autoSoloEnabled: false,
      autoSoloX: 0.5,
      autoSoloY: 0.5,
      /** @type {any} */
      soloMotif: null,
      beatsPerCell: 2,
      loopBars: 4,
      zenMode: false,
      zenSeed: 1,
      /** @type {Array<string | null>} */
      grid: [null, null, null, null]
    };

    function ensureLiveBus() {
      const ac = typeof getSharedAudioCtx === 'function' ? getSharedAudioCtx() : null;
      if (!ac) return null;
      if (liveCtx === ac && liveBus && masterGain) return liveBus;
      liveCtx = ac;
      spatialAttached = false;
      spatialDryGain = null;
      spatialSpeakersGain = null;
      spatialHrtfGain = null;
      liveBus = createMixBus(ac, ac.destination, {
        withReverb: false,
        masterVol: Math.max(0, Math.min(1, Number(cfg.masterVolume) || 0.85)) * duckScale
      });
      masterGain = liveBus.master;
      busOutNode = liveBus.outNode;
      zenFilter = null;
      zenLfo = null;
      zenLfoGain = null;
      if (typeof ac.createBiquadFilter === 'function') {
        try {
          const zf = ac.createBiquadFilter();
          zf.type = 'lowpass';
          const t0 = ac.currentTime || 0;
          safeSet(zf.Q, 0.7, t0);
          safeSet(zf.frequency, cfg.zenMode ? 1650 : 18000, t0);
          try { liveBus.outNode.disconnect(ac.destination); } catch { try { liveBus.outNode.disconnect(); } catch {} }
          liveBus.outNode.connect(zf);
          zf.connect(ac.destination);
          zenFilter = zf;
          busOutNode = zf;
          if (typeof ac.createOscillator === 'function') {
            const lfo = ac.createOscillator();
            const lfoG = ac.createGain();
            lfo.type = 'sine';
            safeSet(lfo.frequency, 1 / 28, t0);
            safeSet(lfoG.gain, cfg.zenMode ? 1050 : 0, t0);
            lfo.connect(lfoG);
            if (zf.frequency) lfoG.connect(zf.frequency);
            safeStart(lfo, t0);
            zenLfo = lfo;
            zenLfoGain = lfoG;
          }
        } catch {}
      }
      if (cfg.spatialMode > 0) {
        ensureSpatialBus();
        applySpatialGains();
      }
      return liveBus;
    }

    function ensureSpatialBus() {
      if (spatialAttached || !liveCtx || !busOutNode) return;
      const ac = liveCtx;
      const inputNode = busOutNode;
      try { inputNode.disconnect(ac.destination); } catch { try { inputNode.disconnect(); } catch {} }

      spatialDryGain = ac.createGain();
      safeSet(spatialDryGain.gain, cfg.spatialMode === 0 ? 1 : 0, ac.currentTime || 0);
      inputNode.connect(spatialDryGain);
      spatialDryGain.connect(ac.destination);

      if (typeof ac.createStereoPanner === 'function') {
        const t0 = (ac.currentTime || 0) + 0.02;

        // Speakers mode: gentle stereo pan (±0.6, ~18s cycle)
        const spkPanner = ac.createStereoPanner();
        const spkLfo = ac.createOscillator();
        const spkLfoGain = ac.createGain();
        spkLfo.type = 'sine';
        safeSet(spkLfo.frequency, 0.055, t0);
        safeSet(spkLfoGain.gain, 0.6, t0);
        spkLfo.connect(spkLfoGain);
        if (spkPanner.pan) spkLfoGain.connect(spkPanner.pan);
        safeStart(spkLfo, t0);
        spatialSpeakersGain = ac.createGain();
        safeSet(spatialSpeakersGain.gain, cfg.spatialMode === 1 ? 1 : 0, ac.currentTime || 0);
        inputNode.connect(spkPanner);
        spkPanner.connect(spatialSpeakersGain);
        spatialSpeakersGain.connect(ac.destination);

        // Headphones mode: 360° orbit
        const hpFilter = typeof ac.createBiquadFilter === 'function' ? ac.createBiquadFilter() : null;
        if (hpFilter) {
          hpFilter.type = 'lowpass';
          safeSet(hpFilter.frequency, 11500, t0);
          safeSet(hpFilter.Q, 0.5, t0);
        }
        const hpDepthGain = ac.createGain();
        safeSet(hpDepthGain.gain, 0.9, t0);
        const hpPanner = ac.createStereoPanner();

        const hpPanLfo = ac.createOscillator();
        const hpPanDepth = ac.createGain();
        hpPanLfo.type = 'sine';
        safeSet(hpPanLfo.frequency, 0.055, t0);
        safeSet(hpPanDepth.gain, 0.6, t0);
        hpPanLfo.connect(hpPanDepth);
        if (hpPanner.pan) hpPanDepth.connect(hpPanner.pan);

        const hpCosLfo = ac.createOscillator();
        safeSet(hpCosLfo.frequency, 0.055, t0);
        if (typeof ac.createPeriodicWave === 'function' && typeof hpCosLfo.setPeriodicWave === 'function') {
          try { hpCosLfo.setPeriodicWave(ac.createPeriodicWave(new Float32Array([0, 1]), new Float32Array([0, 0]))); } catch {}
        } else {
          hpCosLfo.type = 'sine';
        }
        if (hpFilter) {
          const hpFreqDepth = ac.createGain();
          safeSet(hpFreqDepth.gain, 6500, t0);
          hpCosLfo.connect(hpFreqDepth);
          if (hpFilter.frequency) hpFreqDepth.connect(hpFilter.frequency);
        }
        const hpVolDepth = ac.createGain();
        safeSet(hpVolDepth.gain, 0.08, t0);
        hpCosLfo.connect(hpVolDepth);
        if (hpDepthGain.gain) hpVolDepth.connect(hpDepthGain.gain);

        safeStart(hpPanLfo, t0);
        safeStart(hpCosLfo, t0);

        spatialHrtfGain = ac.createGain();
        safeSet(spatialHrtfGain.gain, cfg.spatialMode === 2 ? 1 : 0, ac.currentTime || 0);
        if (hpFilter) {
          inputNode.connect(hpFilter);
          hpFilter.connect(hpDepthGain);
        } else {
          inputNode.connect(hpDepthGain);
        }
        hpDepthGain.connect(hpPanner);
        hpPanner.connect(spatialHrtfGain);
        spatialHrtfGain.connect(ac.destination);
      }

      spatialAttached = true;
    }

    function applySpatialGains() {
      if (!spatialAttached || !liveCtx) return;
      const now = liveCtx.currentTime || 0;
      const m = cfg.spatialMode === 1 || cfg.spatialMode === 2 ? cfg.spatialMode : 0;
      const rampGain = (/** @type {GainNode | null} */ g, /** @type {number} */ target) => {
        if (!g?.gain) return;
        try {
          if (typeof g.gain.cancelScheduledValues === 'function') g.gain.cancelScheduledValues(now);
          const cur = typeof g.gain.value === 'number' ? g.gain.value : target;
          safeSet(g.gain, cur, now);
          safeLinear(g.gain, target, now + 0.06);
        } catch {
          g.gain.value = target;
        }
      };
      rampGain(spatialDryGain, m === 0 || (!spatialSpeakersGain && m > 0) ? 1 : 0);
      rampGain(spatialSpeakersGain, m === 1 ? 1 : 0);
      rampGain(spatialHrtfGain, m === 2 ? 1 : 0);
    }

    /**
     * @param {number} target
     * @param {number} [rampSec]
     */
    function rampMasterGain(target, rampSec = 0.03) {
      if (!masterGain?.gain || !liveCtx) return;
      const now = liveCtx.currentTime || 0;
      const clamped = Math.max(0, Math.min(1, Number.isFinite(target) ? target : 0));
      const dur = Math.max(0.01, Number.isFinite(rampSec) ? rampSec : 0.03);
      try {
        if (typeof masterGain.gain.cancelScheduledValues === 'function') masterGain.gain.cancelScheduledValues(now);
        safeSet(masterGain.gain, typeof masterGain.gain.value === 'number' ? masterGain.gain.value : clamped, now);
        safeLinear(masterGain.gain, clamped, now + dur);
      } catch {
        masterGain.gain.value = clamped;
      }
    }

    /** @param {number} vol */
    function setMasterVolume(vol) {
      const clamped = Math.max(0, Math.min(1, Number.isFinite(Number(vol)) ? Number(vol) : 0.85));
      if (clamped === cfg.masterVolume) return;
      cfg.masterVolume = clamped;
      rampMasterGain(cfg.masterVolume * duckScale, 0.03);
    }

    /**
     * Smoothly duck or restore Jam master output (e.g. during half-hour Chime).
     * @param {number} scale 0..1 multiplier
     * @param {number} [rampMs]
     */
    function setDuckGain(scale, rampMs = 30) {
      const nextScale = Math.max(0, Math.min(1, Number.isFinite(Number(scale)) ? Number(scale) : 1));
      duckScale = nextScale;
      rampMasterGain(cfg.masterVolume * duckScale, Math.max(0.03, (Number(rampMs) || 30) / 1000));
    }

    /**
     * Smoothly engage or release the meditative breathing low-pass filter (28s Web Audio LFO).
     * @param {boolean} enabled
     * @param {number} [rampSec]
     */
    function setZenMode(enabled, rampSec = 1.2) {
      cfg.zenMode = Boolean(enabled);
      if (!zenFilter || !liveCtx) return;
      const now = liveCtx.currentTime || 0;
      const dur = Math.max(0.05, Number.isFinite(rampSec) ? rampSec : 1.2);
      const targetFreq = cfg.zenMode ? 1650 : 18000;
      const targetDepth = cfg.zenMode ? 1050 : 0;
      try {
        if (zenFilter.frequency) {
          if (typeof zenFilter.frequency.cancelScheduledValues === 'function') zenFilter.frequency.cancelScheduledValues(now);
          safeSet(zenFilter.frequency, typeof zenFilter.frequency.value === 'number' ? zenFilter.frequency.value : targetFreq, now);
          safeLinear(zenFilter.frequency, targetFreq, now + dur);
        }
        if (zenLfoGain?.gain) {
          if (typeof zenLfoGain.gain.cancelScheduledValues === 'function') zenLfoGain.gain.cancelScheduledValues(now);
          safeSet(zenLfoGain.gain, typeof zenLfoGain.gain.value === 'number' ? zenLfoGain.gain.value : targetDepth, now);
          safeLinear(zenLfoGain.gain, targetDepth, now + dur);
        }
      } catch {
        if (zenFilter.frequency) zenFilter.frequency.value = targetFreq;
        if (zenLfoGain?.gain) zenLfoGain.gain.value = targetDepth;
      }
    }

    /** @param {number} mode */
    function setSpatialMode(mode) {
      const m = mode === 1 || mode === 2 ? mode : 0;
      cfg.spatialMode = m;
      if (m > 0) {
        ensureLiveBus();
        ensureSpatialBus();
      }
      applySpatialGains();
    }

    function shouldRun() {
      if ((cfg.autoSoloEnabled && cfg.melodyTimbre) || cfg.drumPreset !== 'off' || cfg.bassEnabled) return true;
      if (cfg.accompEnabled && cfg.loopBars && cfg.loopBars > 0) {
        return cfg.grid.slice(0, cfg.loopBars).some(Boolean);
      }
      return false;
    }

    /**
     * Render a seamless exact-length loop buffer via OfflineAudioContext.
     * @param {any} snap
     */
    async function renderLoopBuffer(snap) {
      const bus = ensureLiveBus();
      if (!bus) return null;
      const OfflineCtx = /** @type {any} */ (window).OfflineAudioContext || /** @type {any} */ (window).webkitOfflineAudioContext;
      if (typeof OfflineCtx !== 'function') return null;

      const sr = Math.max(8000, Math.round(bus.ac.sampleRate || 44100));
      const isHalf = snap.beatsPerCell !== 4;
      const totalBars = snap.loopBars && snap.loopBars > 0 ? snap.loopBars : 4;
      const barDurSec = (60 / Math.max(40, snap.bpm || 60)) * 4;
      const cellDurSec = isHalf ? barDurSec / 2 : barDurSec;
      const exactLoopDurSec = cellDurSec * totalBars;
      const isZen = Boolean(snap.zenMode);
      const tailSec = Math.min(exactLoopDurSec, isZen ? 4.2 : 2.0);
      const loopSamples = Math.max(1, Math.round(exactLoopDurSec * sr));
      const totalSamples = loopSamples + Math.max(1, Math.round(tailSec * sr));

      const offlineAc = new OfflineCtx(2, totalSamples, sr);
      const offlineBus = createMixBus(offlineAc, offlineAc.destination, {
        withReverb: true,
        reverbDurSec: isZen ? 3.4 : 1.5,
        zenMode: isZen,
        masterVol: 1
      });
      scheduleLoopIntoBus(offlineBus, snap);

      const rendered = await offlineAc.startRendering();
      if (!rendered) return null;
      const buffer = foldTailIntoLoopBuffer(bus.ac, rendered, loopSamples);
      return { buffer, durationSec: exactLoopDurSec };
    }

    function isMidLoopForQuantize() {
      if (!activeSource || !activeGain || loopDurSec <= 0 || !isLoopPlaying || !liveCtx) return false;
      const now = liveCtx.currentTime || 0;
      const elapsed = Math.max(0, now - loopStartTime);
      const posInLoop = elapsed % loopDurSec;
      const remSec = loopDurSec - posInLoop;
      return posInLoop >= 0.08 && remSec > 0.04;
    }

    function getPendingState() {
      const src = pendingRenderMeta || (pendingSwap
        ? { accomp: pendingSwap.reasons.accomp, key: pendingSwap.reasons.key, keyId: pendingSwap.keyId }
        : null);
      if (!src || (!src.accomp && !src.key)) {
        return { active: false, accomp: false, key: false, keyId: null };
      }
      return {
        active: true,
        accomp: Boolean(src.accomp),
        key: Boolean(src.key),
        keyId: src.key ? src.keyId : null
      };
    }

    /**
     * @param {boolean} [restoreActiveGain]
     * @param {boolean} [notify]
     */
    function cancelPendingSwap(restoreActiveGain = true, notify = true) {
      if (!pendingSwap) return;
      const ps = pendingSwap;
      pendingSwap = null;
      if (ps.timer !== undefined) clearTimeout(ps.timer);
      safeStop(ps.src, 0);
      try { ps.src.disconnect?.(); } catch {}
      try { ps.gain.disconnect?.(); } catch {}
      if (restoreActiveGain && activeGain?.gain && liveCtx) {
        const now = liveCtx.currentTime || 0;
        try {
          if (typeof activeGain.gain.cancelScheduledValues === 'function') activeGain.gain.cancelScheduledValues(now);
          safeSet(activeGain.gain, 1, now);
        } catch {}
      }
      if (notify) onPendingChange?.();
    }

    /**
     * Swap the currently playing AudioBufferSourceNode smoothly with phase alignment.
     * When Accompaniment enters from OFF -> ON or Key changes with pitched layers mid-loop,
     * schedule the transition strictly at the next loop start.
     * @param {AudioBuffer} buffer
     * @param {number} durSec
     * @param {{ hasAccomp?: boolean, hasPitched?: boolean, keyId?: string, renderKey?: string, zenMode?: boolean, slowCrossfade?: boolean }} [meta]
     */
    function swapLoopBuffer(buffer, durSec, meta = {}) {
      const bus = ensureLiveBus();
      if (!bus || typeof bus.ac.createBufferSource !== 'function') return;
      const hasAccomp = Boolean(meta.hasAccomp);
      const hasPitched = Boolean(meta.hasPitched);
      const keyId = meta.keyId || cfg.keyId;
      const renderKey = meta.renderKey || '';
      const hadPending = Boolean(pendingSwap || pendingRenderMeta);
      pendingRenderMeta = null;
      cancelPendingSwap(true, false);
      const ac = bus.ac;
      const now = ac.currentTime || 0;

      const waitAccomp = Boolean(hasAccomp && !activeHasAccomp);
      const waitKey = Boolean(activeKeyId && keyId && keyId !== activeKeyId && (activeHasPitched || hasPitched));
      if ((waitAccomp || waitKey) && activeSource && activeGain && loopDurSec > 0 && isLoopPlaying) {
        const elapsed = Math.max(0, now - loopStartTime);
        const posInLoop = elapsed % loopDurSec;
        const remSec = loopDurSec - posInLoop;
        if (posInLoop >= 0.08 && remSec > 0.04) {
          const swapAt = now + remSec;
          const prevSrc = activeSource;
          const prevGain = activeGain;
          const nextSrc = ac.createBufferSource();
          nextSrc.buffer = buffer;
          nextSrc.loop = true;
          const nextGain = ac.createGain();
          safeSet(nextGain.gain, 0.0001, now);
          safeSet(nextGain.gain, 0.0001, swapAt);
          safeLinear(nextGain.gain, 1, swapAt + 0.025);
          if (prevGain?.gain) {
            try {
              if (typeof prevGain.gain.cancelScheduledValues === 'function') prevGain.gain.cancelScheduledValues(now);
              safeSet(prevGain.gain, 1, now);
              safeSet(prevGain.gain, 1, swapAt);
              safeLinear(prevGain.gain, 0.0001, swapAt + 0.025);
            } catch {}
          }
          nextSrc.connect(nextGain);
          nextGain.connect(bus.master);
          try { nextSrc.start(swapAt, 0); } catch { safeStart(nextSrc, swapAt); }
          /** @type {{ src: AudioBufferSourceNode, gain: GainNode, durSec: number, swapAt: number, hasAccomp: boolean, hasPitched: boolean, keyId: string, renderKey: string, reasons: { accomp: boolean, key: boolean }, timer?: number }} */
          const entry = {
            src: nextSrc,
            gain: nextGain,
            durSec,
            swapAt,
            hasAccomp,
            hasPitched,
            keyId,
            renderKey,
            reasons: { accomp: waitAccomp, key: waitKey }
          };
          entry.timer = window.setTimeout(() => {
            if (pendingSwap !== entry) return;
            pendingSwap = null;
            if (prevSrc) {
              safeStop(prevSrc, 0);
              try { prevSrc.disconnect?.(); } catch {}
            }
            if (prevGain) {
              try { prevGain.disconnect?.(); } catch {}
            }
            activeSource = nextSrc;
            activeGain = nextGain;
            activeHasAccomp = entry.hasAccomp;
            activeHasPitched = entry.hasPitched;
            activeKeyId = entry.keyId;
            activeRenderKey = entry.renderKey;
            loopStartTime = swapAt;
            loopDurSec = durSec;
            isLoopPlaying = true;
            onPendingChange?.();
          }, Math.max(20, Math.round((remSec + 0.04) * 1000)));
          pendingSwap = entry;
          onPendingChange?.();
          return;
        }
      }

      let offsetSec = 0;
      if (activeSource && loopDurSec > 0 && isLoopPlaying) {
        const elapsed = Math.max(0, now - loopStartTime);
        const phase = (elapsed % loopDurSec) / loopDurSec;
        offsetSec = Math.max(0, Math.min(Math.max(0, durSec - 0.001), phase * durSec));
      }

      const nextSrc = ac.createBufferSource();
      nextSrc.buffer = buffer;
      nextSrc.loop = true;
      const nextGain = ac.createGain();
      const prevSrc = activeSource;
      const prevGain = activeGain;

      if (prevSrc && prevGain) {
        const crossfadeSec = meta.slowCrossfade ? 0.45 : SWAP_CROSSFADE_SEC;
        safeSet(nextGain.gain, 0.0001, now);
        safeLinear(nextGain.gain, 1, now + crossfadeSec);
        try {
          if (typeof prevGain.gain.cancelScheduledValues === 'function') prevGain.gain.cancelScheduledValues(now);
          safeSet(prevGain.gain, typeof prevGain.gain.value === 'number' ? prevGain.gain.value : 1, now);
          safeLinear(prevGain.gain, 0.0001, now + crossfadeSec);
        } catch {}
        safeStop(prevSrc, now + crossfadeSec + 0.02);
        if (oldStopTimer !== undefined) clearTimeout(oldStopTimer);
        oldStopTimer = window.setTimeout(() => {
          oldStopTimer = undefined;
          try { prevSrc.disconnect?.(); } catch {}
          try { prevGain.disconnect?.(); } catch {}
        }, Math.round((crossfadeSec + 0.05) * 1000));
      } else {
        safeSet(nextGain.gain, 0.0001, now);
        safeLinear(nextGain.gain, 1, now + 0.03);
      }

      nextSrc.connect(nextGain);
      nextGain.connect(bus.master);
      try { nextSrc.start(now, offsetSec); } catch { safeStart(nextSrc, now); }

      activeSource = nextSrc;
      activeGain = nextGain;
      activeHasAccomp = hasAccomp;
      activeZenMode = Boolean(meta.zenMode);
      activeHasPitched = hasPitched;
      activeKeyId = keyId;
      activeRenderKey = renderKey;
      loopStartTime = now - offsetSec;
      loopDurSec = durSec;
      isLoopPlaying = true;
      if (hadPending) onPendingChange?.();
    }

    /**
     * @param {any} snap
     * @param {Array<{ step: number, midi: number, velocity: number }> | null} resolvedMotif
     */
    function computeRenderKey(snap, resolvedMotif) {
      const base = `${snap.bpm}|${snap.keyId}|${snap.drumPreset}|${snap.rhythmPattern}|${snap.accompEnabled ? 1 : 0}|${snap.accompPattern}|${snap.bassEnabled ? 1 : 0}|${snap.bassPattern}|${snap.beatsPerCell}|${snap.loopBars}|${snap.grid.slice(0, snap.loopBars || 4).join(',')}|${snap.autoSoloEnabled ? 1 : 0}|${snap.melodyTimbre}|${snap.zenMode ? 1 : 0}|${snap.zenSeed || 0}`;
      if (!snap.autoSoloEnabled || !snap.melodyTimbre) return base;
      const rtKey = snap.melodyTimbre === 'random' && snap.randomTimbre
        ? `|${snap.randomTimbre.wave}:${snap.randomTimbre.ov1Ratio}:${snap.randomTimbre.ov2Ratio}:${snap.randomTimbre.attack}:${snap.randomTimbre.decay}:${snap.randomTimbre.lpFreq}:${snap.randomTimbre.noiseFreq}`
        : '';
      const evKey = resolvedMotif
        ? `|${snap.soloMotif?.totalSteps || 0}:${resolvedMotif.map((ev) => `${ev.step}:${ev.midi}:${ev.velocity}`).join(';')}`
        : '';
      return `${base}${rtKey}${evKey}`;
    }

    function requestRender() {
      if (!shouldRun()) {
        stopAll();
        return;
      }
      const resolvedMotif = cfg.autoSoloEnabled && cfg.melodyTimbre && cfg.soloMotif
        ? resolveMotifEvents(cfg.soloMotif, {
            keyId: cfg.keyId,
            x: cfg.autoSoloX,
            y: cfg.autoSoloY,
            zenMode: Boolean(cfg.zenMode),
            zenSeed: cfg.zenSeed || 1
          })
        : null;
      const hasAccomp = Boolean(cfg.accompEnabled && Array.isArray(cfg.grid) && cfg.grid.slice(0, cfg.loopBars || 4).some(Boolean));
      const hasPitched = Boolean(hasAccomp || cfg.bassEnabled || (cfg.autoSoloEnabled && cfg.melodyTimbre));
      const waitAccomp = Boolean(hasAccomp && !activeHasAccomp);
      const waitKey = Boolean(activeKeyId && cfg.keyId !== activeKeyId && (activeHasPitched || hasPitched));
      const renderKey = computeRenderKey(cfg, resolvedMotif);
      if (!waitAccomp && !waitKey && (pendingSwap || pendingRenderMeta)) {
        pendingRenderMeta = null;
        cancelPendingSwap(true, false);
        if (isLoopPlaying && renderKey === activeRenderKey) {
          renderGen++;
          pendingRender = false;
          lastRenderKey = renderKey;
          onPendingChange?.();
          return;
        }
        onPendingChange?.();
      }
      if ((isLoopPlaying || pendingRender) && renderKey === lastRenderKey) return;

      const nextMeta = (waitAccomp || waitKey) && isMidLoopForQuantize()
        ? { accomp: waitAccomp, key: waitKey, keyId: cfg.keyId }
        : null;
      const metaChanged = Boolean(nextMeta) !== Boolean(pendingRenderMeta)
        || (nextMeta && pendingRenderMeta && (
          nextMeta.accomp !== pendingRenderMeta.accomp
          || nextMeta.key !== pendingRenderMeta.key
          || nextMeta.keyId !== pendingRenderMeta.keyId
        ));
      pendingRenderMeta = nextMeta;
      if (metaChanged) onPendingChange?.();

      const myGen = ++renderGen;
      pendingRender = true;
      lastRenderKey = renderKey;
      const snap = {
        ...cfg,
        grid: [...cfg.grid],
        soloMotif: cfg.soloMotif ? { ...cfg.soloMotif, events: [...cfg.soloMotif.events] } : null,
        _resolvedMotif: resolvedMotif,
        randomTimbre: cfg.randomTimbre ? { ...cfg.randomTimbre } : null
      };
      renderLoopBuffer(snap)
        .then((res) => {
          if (myGen !== renderGen) return;
          pendingRender = false;
          if (!res || !shouldRun()) {
            if (!res) lastRenderKey = '';
            if (pendingRenderMeta) {
              pendingRenderMeta = null;
              onPendingChange?.();
            }
            return;
          }
          swapLoopBuffer(res.buffer, res.durationSec, {
            hasAccomp,
            hasPitched,
            keyId: snap.keyId,
            renderKey,
            zenMode: Boolean(snap.zenMode),
            slowCrossfade: Boolean(snap.zenMode) !== activeZenMode
          });
        })
        .catch(() => {
          if (myGen === renderGen) {
            pendingRender = false;
            lastRenderKey = '';
            if (pendingRenderMeta) {
              pendingRenderMeta = null;
              onPendingChange?.();
            }
          }
        });
    }

    function syncRunning() {
      if (shouldRun()) requestRender();
      else stopAll();
    }

    /** @param {{ fadeSec?: number }} [opts] */
    function stopAll(opts = {}) {
      renderGen++;
      pendingRender = false;
      lastRenderKey = '';
      activeRenderKey = '';
      activeHasAccomp = false;
      activeHasPitched = false;
      activeKeyId = '';
      pendingRenderMeta = null;
      isLoopPlaying = false;
      cancelPendingSwap(false);
      if (oldStopTimer !== undefined) {
        clearTimeout(oldStopTimer);
        oldStopTimer = undefined;
      }
      const src = activeSource;
      const gain = activeGain;
      activeSource = null;
      activeGain = null;
      loopDurSec = 0;
      if (!src) return;
      const fadeSec = Number.isFinite(opts?.fadeSec) ? Math.max(0, Number(opts.fadeSec)) : STOP_FADE_SEC;
      if (fadeSec > 0 && gain?.gain && liveCtx) {
        const now = liveCtx.currentTime || 0;
        try {
          if (typeof gain.gain.cancelScheduledValues === 'function') gain.gain.cancelScheduledValues(now);
          safeSet(gain.gain, Math.max(0.0001, typeof gain.gain.value === 'number' ? gain.gain.value : 1), now);
          safeExp(gain.gain, 0.0001, now + fadeSec);
        } catch {}
        safeStop(src, now + fadeSec + 0.03);
      } else {
        safeStop(src, 0);
      }
    }

    /**
     * Immediate tactile note preview on live bus.
     * @param {number} midi
     * @param {string} [timbre]
     * @param {number} [atTime]
     * @param {number} [velocity]
     * @param {any} [customTimbre]
     */
    function playMelodyNote(midi, timbre = 'glucophone', atTime, velocity = 0.85, customTimbre) {
      const bus = ensureLiveBus();
      if (!bus) return;
      const t = Math.max(bus.ac.currentTime || 0, atTime ?? (bus.ac.currentTime || 0));
      const resolved = timbre === 'xylophone' || timbre === 'random' ? timbre : 'glucophone';
      synthPercNote(bus, midi, resolved, t, velocity, customTimbre || cfg.randomTimbre);
    }

    function playTapPulse() {
      const bus = ensureLiveBus();
      if (!bus) return;
      const t = bus.ac.currentTime || 0;
      synthNoiseTick(bus, t);
    }

    /**
     * @param {string} preset
     * @param {string} pattern
     * @param {number} stepIdx
     * @param {number} [atTime]
     * @param {{ velScale?: number }} [opts]
     */
    function triggerDrumStep(preset, pattern, stepIdx, atTime, opts = {}) {
      if (preset === 'off') return;
      const bus = ensureLiveBus();
      if (!bus) return;
      const t = Math.max(bus.ac.currentTime || 0, atTime ?? (bus.ac.currentTime || 0));
      synthDrumStep(bus, preset, pattern, stepIdx, t, Number.isFinite(opts.velScale) ? Number(opts.velScale) : 1);
    }

    /**
     * @param {{ bassMidi: number, voicingMidi: number[] } | null} chord
     */
    function playChordPreview(chord) {
      if (!chord) return;
      const bus = ensureLiveBus();
      if (!bus) return;
      const t = bus.ac.currentTime || 0;
      synthHammondChord(bus, chord, t, 0.55);
    }

    /** @param {Partial<typeof cfg>} patch */
    function setConfig(patch) {
      cfg = { ...cfg, ...patch };
      if (patch.melodyTimbre !== undefined) {
        cfg.melodyTimbre = MELODY_TIMBRES.some((t) => t.id === patch.melodyTimbre) ? patch.melodyTimbre : '';
      }
      if (patch.beatsPerCell !== undefined) {
        cfg.beatsPerCell = patch.beatsPerCell === 4 ? 4 : 2;
      }
      if (patch.autoSoloX !== undefined) {
        cfg.autoSoloX = Math.max(0, Math.min(1, Number(patch.autoSoloX) || 0));
      }
      if (patch.autoSoloY !== undefined) {
        cfg.autoSoloY = Math.max(0, Math.min(1, Number(patch.autoSoloY) || 0));
      }
      if (Array.isArray(patch.grid)) cfg.grid = [...patch.grid];
      if (patch.zenSeed !== undefined) cfg.zenSeed = Math.floor(Number(patch.zenSeed)) || 1;
      if (patch.zenMode !== undefined) setZenMode(Boolean(patch.zenMode));
      if (patch.masterVolume !== undefined) setMasterVolume(patch.masterVolume);
      if (patch.spatialMode !== undefined) setSpatialMode(patch.spatialMode);
    }

    function getPlaybackPhase() {
      const currentTime = liveCtx ? (liveCtx.currentTime || 0) : 0;
      return {
        playing: isLoopPlaying,
        loopStartTime,
        loopDurSec,
        currentTime
      };
    }

    return {
      playMelodyNote,
      playTapPulse,
      triggerDrumStep,
      playChordPreview,
      setMasterVolume,
      setDuckGain,
      setZenMode,
      getZenFilterState: () => ({
        enabled: Boolean(cfg.zenMode),
        frequency: zenFilter?.frequency?.value ?? null,
        lfoFrequency: zenLfo?.frequency?.value ?? null,
        lfoDepth: zenLfoGain?.gain?.value ?? null
      }),
      setSpatialMode,
      setConfig,
      getConfig: () => ({ ...cfg, grid: [...cfg.grid] }),
      requestRender,
      renderLoopBuffer,
      syncRunning,
      stopAll,
      getPlaybackPhase,
      getPendingState,
      getActiveKeyId: () => activeKeyId || cfg.keyId,
      isAccompPending: () => Boolean(getPendingState().accomp),
      setPendingChangeListener: (/** @type {(() => void) | null} */ fn) => {
        onPendingChange = typeof fn === 'function' ? fn : null;
      },
      isPlaying: () => isLoopPlaying,
      isRunning: () => isLoopPlaying
    };
  }

  ns.jamAudio = {
    JAM_KEYS,
    GLUCOPHONE_BASE_PETALS,
    JAM_CHORDS,
    MELODY_TIMBRES,
    DRUM_PRESETS,
    RHYTHM_PATTERNS,
    ACCOMP_TIMBRES,
    CHORD_PRESETS,
    ACCOMP_PRESETS,
    BASS_PATTERN_MODES,
    ACCOMP_PATTERNS,
    SPATIAL_MODES,
    midiToFreq,
    midiToNoteName,
    getTransposedPetals,
    getScaleNotes,
    getAutoSoloDensity,
    SOLO_MOTIF_LIBRARY,
    buildCuratedMotif,
    generateSoloMotif,
    generateRandomTimbre,
    resolveMotifEvents,
    getHumanizeDynamics,
    getPetalIdxByKeyCode,
    getTransposedChords,
    getChordById,
    getStepsPerBar,
    computeTapTempoBpm,
    createJamAudioEngine
  };
})();
