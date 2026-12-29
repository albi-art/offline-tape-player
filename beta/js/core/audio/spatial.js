// @ts-check
(() => {
  'use strict';

  const ns = /** @type {any} */ (window).TapeBeta = /** @type {any} */ (window).TapeBeta || {};
  const { clamp } = ns.utils;

  /**
   * Shared Dry + Speakers (±0.6 LFO) + Headphones (360° orbit lowpass + cosine/sine LFO) spatial router.
   * Reused by both the main player and Jam Mode.
   * @param {AudioContext} ac
   * @param {AudioNode} inputNode
   * @param {{ dest?: AudioNode, initialMode?: number, withBalance?: boolean, balanceVal?: number }} [opts]
   */
  function attachOrbitSpatial(ac, inputNode, opts = {}) {
    const dest = opts.dest || ac.destination;
    const initMode = Number(opts.initialMode) || 0;
    const setParam = (/** @type {any} */ param, /** @type {number} */ val, /** @type {number} */ t) => {
      if (!param) return;
      if (typeof param.setValueAtTime === 'function') {
        try { param.setValueAtTime(val, t); return; } catch {}
      }
      try { param.value = val; } catch {}
    };
    const startOsc = (/** @type {any} */ osc, /** @type {number} */ t) => {
      try { osc.start?.(t); } catch {}
    };
    const now = ac.currentTime || 0;
    const dryGain = ac.createGain();
    setParam(dryGain.gain, initMode === 0 ? 1 : 0, now);
    /** @type {StereoPannerNode | null} */
    let dryPanner = null;
    if (opts.withBalance && typeof ac.createStereoPanner === 'function') {
      dryPanner = ac.createStereoPanner();
      setParam(dryPanner.pan, Number(opts.balanceVal) || 0, now);
      inputNode.connect(dryPanner);
      dryPanner.connect(dryGain);
    } else {
      inputNode.connect(dryGain);
    }
    dryGain.connect(dest);

    /** @type {GainNode | null} */
    let speakersGain = null;
    /** @type {GainNode | null} */
    let hrtfGain = null;

    if (typeof ac.createStereoPanner === 'function') {
      const t0 = now + 0.02;

      // Speakers mode: clean, gentle stereo pan (±0.6, ~18s cycle)
      const spkPanner = ac.createStereoPanner();
      const spkLfo = ac.createOscillator();
      const spkLfoGain = ac.createGain();
      spkLfo.type = 'sine';
      setParam(spkLfo.frequency, 0.055, t0);
      setParam(spkLfoGain.gain, 0.6, t0);
      spkLfo.connect(spkLfoGain);
      if (spkPanner.pan) spkLfoGain.connect(spkPanner.pan);
      startOsc(spkLfo, t0);
      speakersGain = ac.createGain();
      setParam(speakersGain.gain, initMode === 1 ? 1 : 0, now);
      inputNode.connect(spkPanner);
      spkPanner.connect(speakersGain);
      speakersGain.connect(dest);

      // Headphones mode: crackle-free 360° orbit (wide stereo pan + cosine behind-head lowpass & subtle depth)
      const hpFilter = typeof ac.createBiquadFilter === 'function' ? ac.createBiquadFilter() : null;
      if (hpFilter) {
        hpFilter.type = 'lowpass';
        setParam(hpFilter.frequency, 11500, t0);
        setParam(hpFilter.Q, 0.5, t0);
      }
      const hpDepthGain = ac.createGain();
      setParam(hpDepthGain.gain, 0.9, t0);
      const hpPanner = ac.createStereoPanner();

      const hpPanLfo = ac.createOscillator();
      const hpPanDepth = ac.createGain();
      hpPanLfo.type = 'sine';
      setParam(hpPanLfo.frequency, 0.055, t0);
      setParam(hpPanDepth.gain, 0.6, t0);
      hpPanLfo.connect(hpPanDepth);
      if (hpPanner.pan) hpPanDepth.connect(hpPanner.pan);

      const hpCosLfo = ac.createOscillator();
      setParam(hpCosLfo.frequency, 0.055, t0);
      if (typeof ac.createPeriodicWave === 'function' && typeof hpCosLfo.setPeriodicWave === 'function') {
        try { hpCosLfo.setPeriodicWave(ac.createPeriodicWave(new Float32Array([0, 1]), new Float32Array([0, 0]))); } catch {}
      } else {
        hpCosLfo.type = 'sine';
      }
      if (hpFilter) {
        const hpFreqDepth = ac.createGain();
        setParam(hpFreqDepth.gain, 6500, t0);
        hpCosLfo.connect(hpFreqDepth);
        if (hpFilter.frequency) hpFreqDepth.connect(hpFilter.frequency);
      }
      const hpVolDepth = ac.createGain();
      setParam(hpVolDepth.gain, 0.08, t0);
      hpCosLfo.connect(hpVolDepth);
      if (hpDepthGain.gain) hpVolDepth.connect(hpDepthGain.gain);

      startOsc(hpPanLfo, t0);
      startOsc(hpCosLfo, t0);

      hrtfGain = ac.createGain();
      setParam(hrtfGain.gain, initMode === 2 ? 1 : 0, now);
      if (hpFilter) {
        inputNode.connect(hpFilter);
        hpFilter.connect(hpDepthGain);
      } else {
        inputNode.connect(hpDepthGain);
      }
      hpDepthGain.connect(hpPanner);
      hpPanner.connect(hrtfGain);
      hrtfGain.connect(dest);
    }

    return { dryGain, dryPanner, speakersGain, hrtfGain };
  }

  /**
   * Smoothly crossfade dry / speakers / headphones / optional vocal-cut branches.
   * @param {AudioContext} ac
   * @param {{ dryGain: GainNode | null, speakersGain: GainNode | null, hrtfGain: GainNode | null, vocalGain?: GainNode | null }} branches
   * @param {number} mode
   * @param {number} [rampSec]
   */
  function rampSpatialGains(ac, branches, mode, rampSec = 0.18) {
    const now = ac.currentTime || 0;
    const ramp = (/** @type {GainNode | null | undefined} */ g, /** @type {number} */ v) => {
      if (!g?.gain) return;
      try {
        if (typeof g.gain.cancelScheduledValues === 'function') g.gain.cancelScheduledValues(now);
        const cur = typeof g.gain.value === 'number' ? g.gain.value : v;
        if (typeof g.gain.setValueAtTime === 'function') g.gain.setValueAtTime(cur, now);
        else g.gain.value = cur;
        if (typeof g.gain.linearRampToValueAtTime === 'function') g.gain.linearRampToValueAtTime(v, now + rampSec);
        else g.gain.value = v;
      } catch {
        try { g.gain.value = v; } catch {}
      }
    };
    const m = mode || 0;
    const hasSpk = Boolean(branches.speakersGain);
    const hasHrtf = Boolean(branches.hrtfGain);
    const hasVocal = Boolean(branches.vocalGain);
    ramp(branches.dryGain, (m === 0 || (m === 1 && !hasSpk) || (m === 2 && !hasHrtf) || (m === 3 && !hasVocal)) ? 1 : 0);
    ramp(branches.speakersGain, m === 1 && hasSpk ? 1 : 0);
    ramp(branches.hrtfGain, m === 2 && hasHrtf ? 1 : 0);
    if (branches.vocalGain !== undefined) ramp(branches.vocalGain, m === 3 && hasVocal ? 1 : 0);
  }

  /**
   * @param {any} ctx
   * @param {{
   *   ensureMainAudioGraph: () => boolean,
   *   getAudioCtx: () => AudioContext | null,
   *   hasMediaSource: () => boolean
   * }} audioDeps
   */
  function createSpatialController(ctx, { ensureMainAudioGraph, getAudioCtx, hasMediaSource }) {
    const { el, state: s } = ctx;

    /** @type {StereoPannerNode | null} */
    let spatialDryPanner = null;
    /** @type {GainNode | null} */
    let spatialDryGain = null;
    /** @type {GainNode | null} */
    let spatialSpeakersGain = null;
    /** @type {GainNode | null} */
    let spatialHrtfGain = null;
    /** @type {StereoPannerNode | null} */
    let spatialVocalPanner = null;
    /** @type {GainNode | null} */
    let spatialVocalGain = null;

    const MODE_COUNT = 4; // 0 Off · 1 Speakers · 2 Headphones · 3 Vocal Cut
    const VOCAL_CUT_LOW_HZ = 200;
    const VOCAL_CUT_HIGH_HZ = 6000;
    /** @param {number} m */
    const modeLabel = (m) => m === 1 ? 'Spatial: Speakers' : m === 2 ? 'Spatial: Headphones' : m === 3 ? 'Vocal Cut' : 'Spatial: Off';

    /**
     * Attach Dry/Balance, Speakers, and Headphones branches after EQ.
     * @param {AudioContext} ac
     * @param {AudioNode} inputNode
     */
    function attach(ac, inputNode) {
      if (spatialDryGain) return;
      const branches = attachOrbitSpatial(ac, inputNode, {
        dest: ac.destination,
        initialMode: 0,
        withBalance: true,
        balanceVal: Number(s.audioBalance) || 0
      });
      spatialDryGain = branches.dryGain;
      spatialDryPanner = branches.dryPanner;
      spatialSpeakersGain = branches.speakersGain;
      spatialHrtfGain = branches.hrtfGain;

      if (typeof ac.createChannelSplitter === 'function' && typeof ac.createChannelMerger === 'function') {
        attachVocalCut(ac, inputNode);
      }
    }

    /**
     * Vocal Cut: Mid/Side split where the Mid keeps only lows + highs (Linkwitz-Riley 4th order crossovers).
     * L' = S + Mk, R' = -S + Mk, with S = (L-R)/2 untouched and Mk = LR4lp(M, 200 Hz) + LR4hp(M, 6 kHz), M = (L+R)/2.
     * Center content in 200 Hz..6 kHz (vocals) is filtered out (about -15..-54 dB at 300 Hz..4 kHz) rather than
     * phase-cancelled, while wide instruments, reverb, bass/kick and air stay. Needs a stereo source.
     * @param {AudioContext} ac
     * @param {AudioNode} inputNode
     */
    function attachVocalCut(ac, inputNode) {
      /** @param {number} count @param {ChannelInterpretation} [interp] */
      const fixedGain = (count, interp = 'speakers') => {
        const g = ac.createGain();
        g.channelCount = count;
        g.channelCountMode = 'explicit';
        g.channelInterpretation = interp;
        return g;
      };
      /** @param {BiquadFilterType} type @param {number} hz */
      const lr4 = (type, hz) => {
        const a = ac.createBiquadFilter();
        const b = ac.createBiquadFilter();
        for (const f of [a, b]) { f.type = type; f.frequency.value = hz; f.Q.value = Math.SQRT1_2; }
        a.connect(b);
        return { input: a, output: b };
      };

      // Force stereo first so mono files become L=R (ChannelSplitter itself always upmixes discretely)
      const stereoIn = fixedGain(2);
      inputNode.connect(stereoIn);

      // Side: (L - R) / 2 -> [S, -S]
      const splitter = ac.createChannelSplitter(2);
      stereoIn.connect(splitter);
      const halfL = ac.createGain();
      halfL.gain.value = 0.5;
      const halfR = ac.createGain();
      halfR.gain.value = -0.5;
      splitter.connect(halfL, 0);
      splitter.connect(halfR, 1);
      const side = fixedGain(1, 'discrete');
      halfL.connect(side);
      halfR.connect(side);
      const sideInv = fixedGain(1, 'discrete');
      sideInv.gain.value = -1;
      side.connect(sideInv);
      const merger = ac.createChannelMerger(2);
      side.connect(merger, 0, 0);
      sideInv.connect(merger, 0, 1);

      // Mid kept outside the vocal band: (L + R) / 2 -> LR4 lowpass + LR4 highpass
      const mid = fixedGain(1);
      stereoIn.connect(mid);
      const lows = lr4('lowpass', VOCAL_CUT_LOW_HZ);
      const highs = lr4('highpass', VOCAL_CUT_HIGH_HZ);
      mid.connect(lows.input);
      mid.connect(highs.input);
      const midKeep = fixedGain(2); // upmix mono -> L = R
      lows.output.connect(midKeep);
      highs.output.connect(midKeep);

      const vcSum = fixedGain(2);
      merger.connect(vcSum);
      midKeep.connect(vcSum);

      spatialVocalGain = ac.createGain();
      spatialVocalGain.gain.value = 0;
      if (typeof ac.createStereoPanner === 'function') {
        spatialVocalPanner = ac.createStereoPanner();
        spatialVocalPanner.pan.value = Number(s.audioBalance) || 0;
        vcSum.connect(spatialVocalPanner);
        spatialVocalPanner.connect(spatialVocalGain);
      } else {
        vcSum.connect(spatialVocalGain);
      }
      spatialVocalGain.connect(ac.destination);
    }

    function applySpatialGains() {
      const ac = getAudioCtx();
      if (!ac || !spatialDryGain) return;
      rampSpatialGains(
        ac,
        { dryGain: spatialDryGain, speakersGain: spatialSpeakersGain, hrtfGain: spatialHrtfGain, vocalGain: spatialVocalGain },
        s.spatialMode || 0,
        0.18
      );
    }

    /** @param {number} v */
    function applyBalancePan(v) {
      const ac = getAudioCtx();
      if (!ac) return;
      for (const p of [spatialDryPanner, spatialVocalPanner]) {
        if (p) p.pan.setTargetAtTime(v, ac.currentTime, 0.02);
      }
    }

    function applyCurrent() {
      applySpatialGains();
      applyBalancePan(Number(s.audioBalance) || 0);
    }

    /** @param {number} v */
    function formatBalanceLabel(v) {
      if (!v) return 'Balance: Center';
      const rPct = Math.round(((v + 1) / 2) * 100);
      return `Balance: L ${100 - rPct} / R ${rPct}`;
    }

    function updateSpatialUI() {
      const m = s.spatialMode || 0;
      const b = Number(s.audioBalance) || 0;
      el.volStrip?.classList.toggle('spatial-on', m === 1 || m === 2);
      el.volStrip?.classList.toggle('spatial-hrtf', m === 2);
      el.volStrip?.classList.toggle('spatial-vocal', m === 3);
      if (el.balanceThumb) {
        const pctMag = Math.abs(b) * 50;
        if (pctMag < 1) {
          el.balanceThumb.style.left = 'calc(50% - 2px)';
          el.balanceThumb.style.width = '4px';
        } else if (b < 0) {
          el.balanceThumb.style.left = `${(50 - pctMag).toFixed(1)}%`;
          el.balanceThumb.style.width = `${pctMag.toFixed(1)}%`;
        } else {
          el.balanceThumb.style.left = '50%';
          el.balanceThumb.style.width = `${pctMag.toFixed(1)}%`;
        }
      }
      const pct = Math.round(s.curVolume * 100);
      const balTip = b ? formatBalanceLabel(b) : 'Hold: Spatial / Balance';
      const modeTip = m === 1 || m === 2 ? modeLabel(m) : m === 3 ? `Vocal Cut · ${balTip}` : balTip;
      ctx.ui?.setTip?.(el.volStrip, `Volume: ${pct}% · ${modeTip}`);
    }

    /**
     * @param {number} val
     * @param {boolean} [persist]
     */
    function setAudioBalance(val, persist = true) {
      let next = clamp(Number(val) || 0, -1, 1);
      if (Math.abs(next) < 0.06) next = 0;
      next = Math.round(next * 100) / 100;
      s.audioBalance = next;
      if (next !== 0 && persist) ensureMainAudioGraph();
      else if (next !== 0 && !hasMediaSource() && el.audio && !el.audio.paused) ensureMainAudioGraph();
      applyBalancePan(next);
      updateSpatialUI();
      if (persist) ctx.library.savePrefs();
    }

    /**
     * @param {number} mode
     * @param {boolean} [persist]
     * @param {boolean} [announce]
     */
    function setSpatialMode(mode, persist = true, announce = true) {
      const n = Number(mode);
      const next = Number.isInteger(n) && n >= 0 && n < MODE_COUNT ? n : 0;
      s.spatialMode = next;
      if (next > 0 && announce) {
        if (ensureMainAudioGraph()) applySpatialGains();
      } else if (hasMediaSource()) {
        applySpatialGains();
      }
      updateSpatialUI();
      if (persist) ctx.library.savePrefs();
      if (announce) ctx.ui?.showToast?.(modeLabel(next), 1600);
    }

    function cycleSpatialMode() {
      setSpatialMode(((s.spatialMode || 0) + 1) % MODE_COUNT, true, true);
    }

    function toggleVocalCut() {
      setSpatialMode((s.spatialMode || 0) === 3 ? 0 : 3, true, true);
    }

    return {
      attach,
      applySpatialGains,
      applyCurrent,
      formatBalanceLabel,
      updateSpatialUI,
      setAudioBalance,
      setSpatialMode,
      cycleSpatialMode,
      toggleVocalCut
    };
  }

  ns.spatial = { attachOrbitSpatial, rampSpatialGains, createSpatialController };
})();
