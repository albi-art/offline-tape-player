// @ts-check
(() => {
  'use strict';

  const ns = /** @type {any} */ (window).TapeBeta = /** @type {any} */ (window).TapeBeta || {};
  const { clamp } = ns.utils;

  /**
   * @param {any} ctx
   * @param {{ getSharedAudioCtx: () => AudioContext | null, getAudioCtx: () => AudioContext | null }} audioDeps
   */
  function createSpatialController(ctx, { getSharedAudioCtx, getAudioCtx }) {
    const { el, state: s } = ctx;

    /** @type {MediaElementAudioSourceNode | null} */
    let spatialSource = null;
    /** @type {StereoPannerNode | null} */
    let spatialDryPanner = null;
    /** @type {GainNode | null} */
    let spatialDryGain = null;
    /** @type {GainNode | null} */
    let spatialSpeakersGain = null;
    /** @type {GainNode | null} */
    let spatialHrtfGain = null;

    function ensureSpatialGraph() {
      if (spatialSource) return true;
      const ac = getSharedAudioCtx();
      if (!ac || typeof ac.createMediaElementSource !== 'function') return false;
      try {
        spatialSource = ac.createMediaElementSource(el.audio);
        spatialDryGain = ac.createGain();
        spatialDryGain.gain.value = 1;
        if (typeof ac.createStereoPanner === 'function') {
          spatialDryPanner = ac.createStereoPanner();
          spatialDryPanner.pan.value = Number(s.audioBalance) || 0;
          spatialSource.connect(spatialDryPanner);
          spatialDryPanner.connect(spatialDryGain);
        } else {
          spatialSource.connect(spatialDryGain);
        }
        spatialDryGain.connect(ac.destination);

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
          spatialSource.connect(spkPanner);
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
          spatialSource.connect(hpFilter);
          hpFilter.connect(hpDepthGain);
          hpDepthGain.connect(hpPanner);
          hpPanner.connect(spatialHrtfGain);
          spatialHrtfGain.connect(ac.destination);
        }
        return true;
      } catch {
        return false;
      }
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
      ramp(spatialDryGain, (m === 0 || (m === 1 && !hasSpk) || (m === 2 && !hasHrtf)) ? 1 : 0);
      ramp(spatialSpeakersGain, m === 1 && hasSpk ? 1 : 0);
      ramp(spatialHrtfGain, m === 2 && hasHrtf ? 1 : 0);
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
      el.volStrip?.classList.toggle('spatial-on', m > 0);
      el.volStrip?.classList.toggle('spatial-hrtf', m === 2);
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
      const modeTip = m === 1 ? 'Spatial: Speakers' : m === 2 ? 'Spatial: Headphones' : (b ? formatBalanceLabel(b) : 'Hold: Spatial / Balance');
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
      if (next !== 0 && persist) ensureSpatialGraph();
      else if (next !== 0 && !spatialSource && !el.audio.paused) ensureSpatialGraph();
      const ac = getAudioCtx();
      if (spatialDryPanner && ac) {
        spatialDryPanner.pan.setTargetAtTime(next, ac.currentTime, 0.02);
      }
      updateSpatialUI();
      if (persist) ctx.library.savePrefs();
    }

    /**
     * @param {number} mode
     * @param {boolean} [persist]
     * @param {boolean} [announce]
     */
    function setSpatialMode(mode, persist = true, announce = true) {
      const next = [0, 1, 2].includes(Number(mode)) ? Number(mode) : 0;
      s.spatialMode = next;
      if (next > 0 && announce) {
        if (ensureSpatialGraph()) applySpatialGains();
      } else if (spatialSource) {
        applySpatialGains();
      }
      updateSpatialUI();
      if (persist) ctx.library.savePrefs();
      if (announce) {
        const msg = next === 1 ? 'Spatial: Speakers' : next === 2 ? 'Spatial: Headphones' : 'Spatial: Off';
        ctx.ui?.showToast?.(msg, 1600);
      }
    }

    function resumeSpatialIfActive() {
      if (!(s.spatialMode > 0) && !s.audioBalance) return;
      if (ensureSpatialGraph()) {
        applySpatialGains();
        const ac = getAudioCtx();
        if (spatialDryPanner && ac) {
          spatialDryPanner.pan.setTargetAtTime(Number(s.audioBalance) || 0, ac.currentTime, 0.02);
        }
      }
    }

    function cycleSpatialMode() {
      setSpatialMode(((s.spatialMode || 0) + 1) % 3, true, true);
    }

    return {
      formatBalanceLabel,
      updateSpatialUI,
      setAudioBalance,
      setSpatialMode,
      resumeSpatialIfActive,
      cycleSpatialMode
    };
  }

  ns.spatial = { createSpatialController };
})();
