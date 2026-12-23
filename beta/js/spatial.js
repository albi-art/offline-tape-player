// @ts-check
(() => {
  'use strict';

  const ns = /** @type {any} */ (window).TapeBeta = /** @type {any} */ (window).TapeBeta || {};
  const { clamp } = ns.utils;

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
      spatialDryGain = ac.createGain();
      spatialDryGain.gain.value = 1;
      if (typeof ac.createStereoPanner === 'function') {
        spatialDryPanner = ac.createStereoPanner();
        spatialDryPanner.pan.value = Number(s.audioBalance) || 0;
        inputNode.connect(spatialDryPanner);
        spatialDryPanner.connect(spatialDryGain);
      } else {
        inputNode.connect(spatialDryGain);
      }
      spatialDryGain.connect(ac.destination);

      if (typeof ac.createChannelSplitter === 'function' && typeof ac.createChannelMerger === 'function') {
        attachVocalCut(ac, inputNode);
      }

      if (typeof ac.createStereoPanner === 'function') {
        const t0 = ac.currentTime + 0.02;

        // Speakers mode: clean, gentle stereo pan (±0.72, ~18s cycle)
        const spkPanner = ac.createStereoPanner();
        const spkLfo = ac.createOscillator();
        const spkLfoGain = ac.createGain();
        spkLfo.type = 'sine';
        spkLfo.frequency.value = 0.055;
        spkLfoGain.gain.value = 0.6;
        spkLfo.connect(spkLfoGain);
        spkLfoGain.connect(spkPanner.pan);
        spkLfo.start(t0);
        spatialSpeakersGain = ac.createGain();
        spatialSpeakersGain.gain.value = 0;
        inputNode.connect(spkPanner);
        spkPanner.connect(spatialSpeakersGain);
        spatialSpeakersGain.connect(ac.destination);

        // Headphones mode: crackle-free 360° orbit (wide stereo pan + cosine behind-head lowpass & subtle depth)
        const hpFilter = ac.createBiquadFilter();
        hpFilter.type = 'lowpass';
        hpFilter.frequency.value = 11500;
        hpFilter.Q.value = 0.5;

        const hpDepthGain = ac.createGain();
        hpDepthGain.gain.value = 0.9;

        const hpPanner = ac.createStereoPanner();

        // Sine LFO -> smooth left/right pan (20/80 <-> 80/20)
        const hpPanLfo = ac.createOscillator();
        const hpPanDepth = ac.createGain();
        hpPanLfo.type = 'sine';
        hpPanLfo.frequency.value = 0.055;
        hpPanDepth.gain.value = 0.6;
        hpPanLfo.connect(hpPanDepth);
        hpPanDepth.connect(hpPanner.pan);

        // Cosine LFO (90° phase shift) -> brighter & closer in front (+1), warmer & slightly softer behind (-1)
        const hpCosLfo = ac.createOscillator();
        hpCosLfo.frequency.value = 0.055;
        if (typeof ac.createPeriodicWave === 'function') {
          hpCosLfo.setPeriodicWave(ac.createPeriodicWave(new Float32Array([0, 1]), new Float32Array([0, 0])));
        } else {
          hpCosLfo.type = 'sine';
        }
        const hpFreqDepth = ac.createGain();
        hpFreqDepth.gain.value = 6500; // 11500 ± 6500 => 18kHz front, 5kHz behind
        hpCosLfo.connect(hpFreqDepth);
        hpFreqDepth.connect(hpFilter.frequency);

        const hpVolDepth = ac.createGain();
        hpVolDepth.gain.value = 0.08; // 0.90 ± 0.08 => 0.98 front, 0.82 behind
        hpCosLfo.connect(hpVolDepth);
        hpVolDepth.connect(hpDepthGain.gain);

        hpPanLfo.start(t0);
        hpCosLfo.start(t0);

        spatialHrtfGain = ac.createGain();
        spatialHrtfGain.gain.value = 0;
        inputNode.connect(hpFilter);
        hpFilter.connect(hpDepthGain);
        hpDepthGain.connect(hpPanner);
        hpPanner.connect(spatialHrtfGain);
        spatialHrtfGain.connect(ac.destination);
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
      const now = ac.currentTime;
      const ramp = (/** @type {GainNode | null} */ g, /** @type {number} */ v) => {
        if (!g) return;
        g.gain.cancelScheduledValues(now);
        g.gain.setValueAtTime(g.gain.value, now);
        g.gain.linearRampToValueAtTime(v, now + 0.18);
      };
      const m = s.spatialMode || 0;
      const hasSpk = Boolean(spatialSpeakersGain);
      const hasHrtf = Boolean(spatialHrtfGain);
      const hasVocal = Boolean(spatialVocalGain);
      ramp(spatialDryGain, (m === 0 || (m === 1 && !hasSpk) || (m === 2 && !hasHrtf) || (m === 3 && !hasVocal)) ? 1 : 0);
      ramp(spatialSpeakersGain, m === 1 && hasSpk ? 1 : 0);
      ramp(spatialHrtfGain, m === 2 && hasHrtf ? 1 : 0);
      ramp(spatialVocalGain, m === 3 && hasVocal ? 1 : 0);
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

  ns.spatial = { createSpatialController };
})();
