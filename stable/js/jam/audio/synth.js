// @ts-check
(() => {
  'use strict';

  const ns = /** @type {any} */ (window).TapeBeta = /** @type {any} */ (window).TapeBeta || {};
  const { DEFAULT_RANDOM_TIMBRE, ARP_NOTE_ORDER, midiToFreq, getChordById, getStepsPerBar } = ns.jamAudioTheory;
  const {
    DRUM_PATTERNS,
    BASS_PATTERNS,
    BASS_PATTERNS_HALF,
    BASS_OCTAVE_PATTERNS,
    BASS_OCTAVE_PATTERNS_HALF,
    ACCOMP_PULSE_STEPS,
    ACCOMP_PULSE_STEPS_HALF,
    resolveMotifEvents,
    getHumanizeDynamics
  } = ns.jamAudioPatterns;

  /**
   * @param {any} param
   * @param {number} val
   * @param {number} t
   */
  function safeSet(param, val, t) {
    if (!param) return;
    if (typeof param.setValueAtTime === 'function') {
      try { param.setValueAtTime(val, t); return; } catch {}
    }
    try { param.value = val; } catch {}
  }

  /**
   * @param {any} param
   * @param {number} val
   * @param {number} t
   */
  function safeLinear(param, val, t) {
    if (!param) return;
    if (typeof param.linearRampToValueAtTime === 'function') {
      try { param.linearRampToValueAtTime(val, t); return; } catch {}
    }
    try { param.value = val; } catch {}
  }

  /**
   * @param {any} param
   * @param {number} val
   * @param {number} t
   */
  function safeExp(param, val, t) {
    if (!param) return;
    const clamped = Math.max(0.0001, val);
    if (typeof param.exponentialRampToValueAtTime === 'function') {
      try { param.exponentialRampToValueAtTime(clamped, t); return; } catch {}
    }
    if (typeof param.linearRampToValueAtTime === 'function') {
      try { param.linearRampToValueAtTime(clamped, t); return; } catch {}
    }
    try { param.value = clamped; } catch {}
  }

  /**
   * @param {any} node
   * @param {number} t
   */
  function safeStart(node, t) {
    if (node && typeof node.start === 'function') {
      try { node.start(t); } catch {}
    }
  }

  /**
   * @param {any} node
   * @param {number} t
   */
  function safeStop(node, t) {
    if (node && typeof node.stop === 'function') {
      try { node.stop(t); } catch {}
    }
  }

  /** @type {Map<string, Float32Array>} */
  const noiseDataCache = new Map();

  /**
   * Generate and cache raw mono white noise Float32Array to avoid recomputing PRNG samples on every render.
   * @param {number} sampleRate
   * @param {number} [seconds]
   */
  function getCachedNoiseData(sampleRate, seconds = 0.5) {
    const sr = Math.max(8000, Math.round(sampleRate || 44100));
    const key = `${sr}:${seconds.toFixed(2)}`;
    const cached = noiseDataCache.get(key);
    if (cached) return cached;
    const len = Math.max(1, Math.floor(sr * seconds));
    const data = new Float32Array(len);
    let s = 1337;
    for (let i = 0; i < len; i++) {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      data[i] = (s / 0x7fffffff) - 1;
    }
    noiseDataCache.set(key, data);
    return data;
  }

  /**
   * @param {any} ac
   * @param {number} [seconds]
   */
  function createShortNoiseBuffer(ac, seconds = 0.5) {
    if (typeof ac?.createBuffer !== 'function') return null;
    try {
      const sr = ac.sampleRate || 44100;
      const raw = getCachedNoiseData(sr, seconds);
      const buf = ac.createBuffer(1, raw.length, sr);
      const data = buf.getChannelData(0);
      if (data && typeof data.set === 'function') data.set(raw);
      return buf;
    } catch {
      return null;
    }
  }

  /** @type {Map<string, Float32Array[]>} */
  const reverbDataCache = new Map();

  /**
   * Generate and cache raw stereo reverb IR Float32Arrays to avoid recomputing on every offline render.
   * @param {number} sampleRate
   * @param {number} [durSec]
   * @param {number} [decayPower]
   */
  function getCachedReverbData(sampleRate, durSec = 1.6, decayPower = 1.95) {
    const sr = Math.max(8000, Math.round(sampleRate || 44100));
    const key = `${sr}:${durSec.toFixed(2)}:${decayPower.toFixed(2)}`;
    const cached = reverbDataCache.get(key);
    if (cached) return cached;
    const len = Math.max(1, Math.floor(sr * durSec));
    /** @type {Float32Array[]} */
    const channels = [];
    for (let ch = 0; ch < 2; ch++) {
      const data = new Float32Array(len);
      let lp = 0;
      let s = ch === 0 ? 0x517cc1b7 : 0x2f6e2b1d;
      for (let i = 0; i < len; i++) {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        const white = (s / 0x7fffffff) - 1;
        const decay = Math.pow(1 - i / len, decayPower);
        lp = lp * 0.64 + white * 0.36;
        data[i] = lp * decay * 0.48;
      }
      channels.push(data);
    }
    reverbDataCache.set(key, channels);
    return channels;
  }

  /**
   * @param {any} ac
   * @param {number} [durSec]
   * @param {number} [decayPower]
   */
  function createReverbImpulse(ac, durSec = 1.6, decayPower = 1.95) {
    if (typeof ac?.createBuffer !== 'function') return null;
    try {
      const sr = ac.sampleRate || 44100;
      const raw = getCachedReverbData(sr, durSec, decayPower);
      const buf = ac.createBuffer(2, raw[0].length, sr);
      for (let ch = 0; ch < 2; ch++) {
        const dest = buf.getChannelData(ch);
        if (dest && typeof dest.set === 'function') dest.set(raw[ch]);
      }
      return buf;
    } catch {
      return null;
    }
  }

  /**
   * Build a mix bus inside any AudioContext or OfflineAudioContext.
   * @param {any} ac
   * @param {any} outTarget
   * @param {{ withReverb?: boolean, reverbDurSec?: number, zenMode?: boolean, masterVol?: number }} [opts]
   */
  function createMixBus(ac, outTarget, opts = {}) {
    const master = ac.createGain();
    safeSet(master.gain, opts.masterVol ?? 1, ac.currentTime || 0);
    /** @type {any} */
    let outNode = master;
    if (typeof ac.createDynamicsCompressor === 'function') {
      try {
        const comp = ac.createDynamicsCompressor();
        safeSet(comp.threshold, -10, ac.currentTime || 0);
        safeSet(comp.knee, 18, ac.currentTime || 0);
        safeSet(comp.ratio, 4, ac.currentTime || 0);
        master.connect(comp);
        outNode = comp;
      } catch {}
    }
    try { outNode.connect(outTarget); } catch {}

    let panLeft = null;
    let panSoftLeft = null;
    let panSoftRight = null;
    let panRight = null;
    if (typeof ac.createStereoPanner === 'function') {
      try {
        const mkPan = (/** @type {number} */ panVal) => {
          const p = ac.createStereoPanner();
          safeSet(p.pan, panVal, ac.currentTime || 0);
          p.connect(master);
          return p;
        };
        panLeft = mkPan(-0.22);
        panSoftLeft = mkPan(-0.14);
        panSoftRight = mkPan(0.16);
        panRight = mkPan(0.22);
      } catch {}
    }

    let reverb = null;
    let wetLow = null;
    let wetMid = null;
    let wetHigh = null;
    if (opts.withReverb && typeof ac.createConvolver === 'function') {
      try {
        const isZenBus = Boolean(opts.zenMode);
        const impulse = createReverbImpulse(ac, opts.reverbDurSec ?? (isZenBus ? 3.4 : 1.6), isZenBus ? 2.3 : 1.95);
        if (impulse) {
          const send = ac.createGain();
          safeSet(send.gain, isZenBus ? 1.05 : 0.9, ac.currentTime || 0);
          const conv = ac.createConvolver();
          conv.buffer = impulse;
          send.connect(conv);
          conv.connect(master);
          reverb = send;
          if (isZenBus && typeof ac.createDelay === 'function') {
            try {
              const mkDelay = (/** @type {number} */ delaySec, /** @type {number} */ panVal) => {
                const d = ac.createDelay(1.0);
                safeSet(d.delayTime, delaySec, ac.currentTime || 0);
                const fb = ac.createGain();
                safeSet(fb.gain, 0.26, ac.currentTime || 0);
                const dOut = ac.createGain();
                safeSet(dOut.gain, 0.34, ac.currentTime || 0);
                /** @type {any} */
                let tap = d;
                if (typeof ac.createBiquadFilter === 'function') {
                  const lp = ac.createBiquadFilter();
                  lp.type = 'lowpass';
                  safeSet(lp.frequency, 2200, ac.currentTime || 0);
                  d.connect(lp);
                  tap = lp;
                }
                tap.connect(fb);
                fb.connect(d);
                tap.connect(dOut);
                if (panVal && typeof ac.createStereoPanner === 'function') {
                  const p = ac.createStereoPanner();
                  safeSet(p.pan, panVal, ac.currentTime || 0);
                  dOut.connect(p);
                  p.connect(master);
                } else {
                  dOut.connect(master);
                }
                dOut.connect(conv);
                send.connect(d);
              };
              mkDelay(0.38, -0.32);
              mkDelay(0.57, 0.32);
            } catch {}
          }
          const mkSend = (/** @type {number} */ level) => {
            const g = ac.createGain();
            safeSet(g.gain, level, ac.currentTime || 0);
            g.connect(send);
            return g;
          };
          wetLow = mkSend(isZenBus ? 0.42 : 0.28);
          wetMid = mkSend(isZenBus ? 0.64 : 0.48);
          wetHigh = mkSend(isZenBus ? 0.84 : 0.68);
        }
      } catch {}
    }

    const noise = createShortNoiseBuffer(ac, 0.5);
    return { ac, master, outNode, reverb, wetLow, wetMid, wetHigh, panLeft, panSoftLeft, panSoftRight, panRight, noise };
  }

  /**
   * @param {any} bus
   * @param {any} node
   * @param {number} [pan]
   */
  function routeDry(bus, node, pan = 0) {
    if (!pan || !bus.panLeft) {
      node.connect(bus.master);
      return;
    }
    const target = pan <= -0.18 ? bus.panLeft : pan < 0 ? bus.panSoftLeft : pan >= 0.19 ? bus.panRight : bus.panSoftRight;
    node.connect(target || bus.master);
  }

  /**
   * @param {any} bus
   * @param {any} node
   * @param {number} wetLevel
   */
  function routeWet(bus, node, wetLevel = 0.28) {
    if (!bus.reverb || wetLevel <= 0) return;
    const target = wetLevel <= 0.22 ? bus.wetLow : wetLevel <= 0.36 ? bus.wetMid : bus.wetHigh;
    try { node.connect(target || bus.reverb); } catch {}
  }

  /**
   * @param {any} bus
   * @param {'bandpass' | 'highpass' | 'lowpass'} type
   * @param {number} freq
   * @param {number} q
   * @param {number} t
   * @param {number} dur
   * @param {number} peak
   * @param {number} [pan]
   */
  function playNoiseBurst(bus, type, freq, q, t, dur, peak, pan = 0) {
    if (!bus.noise || typeof bus.ac.createBufferSource !== 'function') return;
    const src = bus.ac.createBufferSource();
    src.buffer = bus.noise;
    const g = bus.ac.createGain();
    safeSet(g.gain, 0.0001, t);
    safeLinear(g.gain, peak, t + Math.min(0.004, dur * 0.25));
    safeExp(g.gain, 0.0001, t + dur);
    if (typeof bus.ac.createBiquadFilter === 'function') {
      const filter = bus.ac.createBiquadFilter();
      filter.type = type;
      safeSet(filter.frequency, freq, t);
      safeSet(filter.Q, q, t);
      src.connect(filter);
      filter.connect(g);
    } else {
      src.connect(g);
    }
    routeDry(bus, g, pan);
    safeStart(src, t);
    safeStop(src, t + dur + 0.02);
  }

  /**
   * Synthesize a single glucophone, xylophone, or guided random percussion note on the given mix bus.
   * @param {any} bus
   * @param {number} midi
   * @param {string} timbre
   * @param {number} t
   * @param {number} vel
   * @param {any} [customTimbre]
   * @param {boolean} [zenMode]
   */
  function synthPercNote(bus, midi, timbre, t, vel, customTimbre, zenMode = false) {
    const { ac, master } = bus;
    const freq = midiToFreq(midi);
    const v = Math.max(0.15, Math.min(1, Number.isFinite(Number(vel)) ? Number(vel) : 1));
    const overtoneMul = zenMode ? 0.45 : 1;
    const noiseMul = zenMode ? 0.15 : 1;

    if (timbre === 'random') {
      const p = customTimbre && typeof customTimbre === 'object' ? customTimbre : DEFAULT_RANDOM_TIMBRE;
      const atk = zenMode ? Math.max(0.055, (p.attack || 0.006) * 4) : (p.attack || 0.006);
      const dec = zenMode ? (p.decay || 0.62) * 2.1 : (p.decay || 0.62);
      const env = ac.createGain();
      safeSet(env.gain, 0.0001, t);
      safeLinear(env.gain, 0.34 * v, t + atk);
      safeExp(env.gain, 0.0001, t + dec);

      const osc1 = ac.createOscillator();
      osc1.type = p.wave === 'triangle' ? 'triangle' : 'sine';
      safeSet(osc1.frequency, freq, t);

      /** @type {any} */
      let carrierOut = env;
      if (typeof ac.createBiquadFilter === 'function' && p.wave === 'triangle') {
        const lp = ac.createBiquadFilter();
        lp.type = 'lowpass';
        safeSet(lp.frequency, p.lpFreq || 3200, t);
        osc1.connect(lp);
        lp.connect(env);
      } else {
        osc1.connect(env);
      }

      const ov1 = ac.createOscillator();
      const ov1g = ac.createGain();
      ov1.type = 'sine';
      safeSet(ov1.frequency, freq * (p.ov1Ratio || 2.0), t);
      safeSet(ov1g.gain, (p.ov1Gain || 0.14) * overtoneMul * (0.65 + v * 0.5), t);
      safeExp(ov1g.gain, 0.0001, t + (p.ov1Decay || 0.18));
      ov1.connect(ov1g);
      ov1g.connect(carrierOut);

      const ov2 = ac.createOscillator();
      const ov2g = ac.createGain();
      ov2.type = 'sine';
      safeSet(ov2.frequency, freq * (p.ov2Ratio || 3.0), t);
      safeSet(ov2g.gain, (p.ov2Gain || 0.06) * overtoneMul * (0.55 + v * 0.65), t);
      safeExp(ov2g.gain, 0.0001, t + (p.ov2Decay || 0.06));
      ov2.connect(ov2g);
      ov2g.connect(carrierOut);

      if ((p.noiseGain || 0) > 0 && noiseMul > 0) {
        playNoiseBurst(bus, 'bandpass', Math.min(4800, p.noiseFreq || 2100), 1.4, t, 0.013, (p.noiseGain || 0.04) * noiseMul * v, p.pan || 0);
      }
      routeDry(bus, env, p.pan || 0);
      routeWet(bus, env, zenMode ? 0.68 : (p.reverbSend ?? 0.30));

      safeStart(osc1, t); safeStop(osc1, t + dec + 0.04);
      safeStart(ov1, t); safeStop(ov1, t + (p.ov1Decay || 0.18) + 0.03);
      safeStart(ov2, t); safeStop(ov2, t + (p.ov2Decay || 0.06) + 0.03);
      return;
    }

    if (timbre === 'xylophone') {
      const atk = zenMode ? 0.055 : 0.004;
      const dec = zenMode ? 1.1 : 0.34;
      const env = ac.createGain();
      safeSet(env.gain, 0.0001, t);
      safeLinear(env.gain, 0.34 * v, t + atk);
      safeExp(env.gain, 0.0001, t + dec);

      const osc1 = ac.createOscillator();
      osc1.type = 'sine';
      safeSet(osc1.frequency, freq, t);
      osc1.connect(env);

      const ov1 = ac.createOscillator();
      const ov1g = ac.createGain();
      ov1.type = 'sine';
      safeSet(ov1.frequency, freq * 3.0, t);
      safeSet(ov1g.gain, 0.22 * overtoneMul * (0.65 + v * 0.5), t);
      safeExp(ov1g.gain, 0.0001, t + 0.055);
      ov1.connect(ov1g);
      ov1g.connect(env);

      const ov2 = ac.createOscillator();
      const ov2g = ac.createGain();
      ov2.type = 'sine';
      safeSet(ov2.frequency, freq * 3.98, t);
      safeSet(ov2g.gain, 0.1 * overtoneMul * (0.55 + v * 0.65), t);
      safeExp(ov2g.gain, 0.0001, t + 0.035);
      ov2.connect(ov2g);
      ov2g.connect(env);

      playNoiseBurst(bus, 'highpass', 1800, 1.0, t, 0.012, 0.06 * noiseMul * v, 0.2);
      routeDry(bus, env, 0.2);
      routeWet(bus, env, zenMode ? 0.68 : 0.2);

      safeStart(osc1, t); safeStop(osc1, t + dec + 0.04);
      safeStart(ov1, t); safeStop(ov1, t + 0.08);
      safeStart(ov2, t); safeStop(ov2, t + 0.06);
      return;
    }

    // Default: warm resonant glucophone (steel tongue drum)
    const atk = zenMode ? 0.075 : 0.008;
    const dec = zenMode ? 2.1 : 0.92;
    const env = ac.createGain();
    safeSet(env.gain, 0.0001, t);
    safeLinear(env.gain, 0.34 * v, t + atk);
    safeExp(env.gain, 0.0001, t + dec);

    const osc1 = ac.createOscillator();
    osc1.type = 'sine';
    safeSet(osc1.frequency, freq, t);
    osc1.connect(env);

    const harm2 = ac.createOscillator();
    const harm2g = ac.createGain();
    harm2.type = 'sine';
    safeSet(harm2.frequency, freq * 2.0, t);
    safeSet(harm2g.gain, 0.14 * overtoneMul * (0.65 + v * 0.5), t);
    safeExp(harm2g.gain, 0.0001, t + (zenMode ? 0.9 : 0.42));
    harm2.connect(harm2g);
    harm2g.connect(env);

    const metal = ac.createOscillator();
    const metalg = ac.createGain();
    metal.type = 'sine';
    safeSet(metal.frequency, freq * 2.76, t);
    safeSet(metalg.gain, 0.08 * overtoneMul * (0.55 + v * 0.65), t);
    safeExp(metalg.gain, 0.0001, t + 0.14);
    metal.connect(metalg);
    metalg.connect(env);

    playNoiseBurst(bus, 'bandpass', Math.min(2000, freq * 2.4), 1.8, t, 0.014, 0.035 * noiseMul * v);
    env.connect(master);
    routeWet(bus, env, zenMode ? 0.68 : 0.36);

    safeStart(osc1, t); safeStop(osc1, t + dec + 0.04);
    safeStart(harm2, t); safeStop(harm2, t + (zenMode ? 0.94 : 0.46));
    safeStart(metal, t); safeStop(metal, t + 0.18);
  }

  /**
   * @param {any} bus
   * @param {number} t
   * @param {number} vel
   */
  function synthShaker(bus, t, vel) {
    playNoiseBurst(bus, 'highpass', 4200 + vel * 1100, 1.2, t, 0.038 + vel * 0.014, 0.095 * vel, 0.16);
  }

  /**
   * @param {any} bus
   * @param {number} t
   * @param {number} vel
   */
  function synthKick(bus, t, vel) {
    const { ac, master } = bus;
    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.type = 'sine';
    safeSet(osc.frequency, 125, t);
    safeExp(osc.frequency, 44, t + 0.09);
    safeSet(g.gain, 0.0001, t);
    safeLinear(g.gain, 0.42 * vel, t + 0.004);
    safeExp(g.gain, 0.0001, t + 0.24);
    if (typeof ac.createBiquadFilter === 'function') {
      const lp = ac.createBiquadFilter();
      lp.type = 'lowpass';
      safeSet(lp.frequency, 210, t);
      osc.connect(lp);
      lp.connect(g);
    } else {
      osc.connect(g);
    }
    g.connect(master);
    safeStart(osc, t);
    safeStop(osc, t + 0.27);
  }

  /**
   * @param {any} bus
   * @param {number} t
   * @param {number} vel
   * @param {boolean} isSlap
   */
  function synthCajon(bus, t, vel, isSlap) {
    const { ac } = bus;
    if (isSlap) {
      playNoiseBurst(bus, 'bandpass', 1800, 1.6, t, 0.072, 0.14 * vel, 0.16);
      const osc = ac.createOscillator();
      const g = ac.createGain();
      osc.type = 'triangle';
      safeSet(osc.frequency, 290, t);
      safeExp(osc.frequency, 160, t + 0.085);
      safeSet(g.gain, 0.0001, t);
      safeLinear(g.gain, 0.2 * vel, t + 0.003);
      safeExp(g.gain, 0.0001, t + 0.09);
      osc.connect(g);
      routeDry(bus, g, 0.16);
      routeWet(bus, g, 0.2);
      safeStart(osc, t);
      safeStop(osc, t + 0.11);
    } else {
      const osc = ac.createOscillator();
      const g = ac.createGain();
      osc.type = 'sine';
      safeSet(osc.frequency, 98, t);
      safeExp(osc.frequency, 54, t + 0.11);
      safeSet(g.gain, 0.0001, t);
      safeLinear(g.gain, 0.18 * vel, t + 0.005);
      safeExp(g.gain, 0.0001, t + 0.14);
      osc.connect(g);
      routeDry(bus, g, 0.16);
      safeStart(osc, t);
      safeStop(osc, t + 0.16);
    }
  }

  /**
   * @param {any} bus
   * @param {string} preset
   * @param {string} pattern
   * @param {number} stepIdx
   * @param {number} t
   * @param {number} [velScale]
   */
  function synthDrumStep(bus, preset, pattern, stepIdx, t, velScale = 1) {
    if (preset === 'off') return;
    const pat = DRUM_PATTERNS[pattern] || DRUM_PATTERNS.straight;
    const idx = stepIdx % pat.shaker.length;
    const sh = pat.shaker[idx];
    if (sh > 0) synthShaker(bus, t, Math.max(0.15, Math.min(1.15, sh * velScale)));
    if (preset === 'kick-shaker' || preset === 'beat') {
      const k = pat.kick[idx];
      if (k > 0 && (preset === 'beat' || idx !== 10)) synthKick(bus, t, Math.max(0.15, Math.min(1.15, k * velScale)));
    }
    if (preset === 'beat') {
      const slap = pat.cajonSlap[idx];
      if (slap > 0) synthCajon(bus, t, Math.max(0.15, Math.min(1.15, slap * velScale)), true);
      const bass = pat.cajonBass[idx];
      if (bass > 0) synthCajon(bus, t, Math.max(0.15, Math.min(1.15, bass * velScale)), false);
    }
  }

  /**
   * Synthesize a warm Hammond organ chord pad or crisp pulse chop.
   * @param {any} bus
   * @param {{ bassMidi: number, voicingMidi: number[] }} chord
   * @param {number} t
   * @param {number} durSec
   * @param {boolean} [skank]
   * @param {number} [velScale]
   */
  function synthHammondChord(bus, chord, t, durSec, skank = false, velScale = 1) {
    const { ac } = bus;
    const safeDur = skank ? Math.max(0.12, durSec) : Math.max(0.25, durSec);
    const vs = Math.max(0.7, Math.min(1.2, Number.isFinite(velScale) ? velScale : 1));
    const lpScale = 0.88 + 0.18 * vs;
    const env = ac.createGain();
    safeSet(env.gain, 0.0001, t);
    if (skank) {
      const skankBody = Math.min(0.16, safeDur);
      safeLinear(env.gain, 0.19 * vs, t + 0.008);
      safeLinear(env.gain, 0.14 * vs, t + Math.max(0.055, skankBody * 0.62));
      safeExp(env.gain, 0.0001, t + skankBody + 0.09);
    } else {
      safeLinear(env.gain, 0.085 * vs, t + Math.min(0.065, safeDur * 0.2));
      safeSet(env.gain, 0.075 * vs, t + Math.max(0.07, safeDur - 0.08));
      safeExp(env.gain, 0.0001, t + safeDur + 0.12);
    }

    const mix = ac.createGain();
    safeSet(mix.gain, 0.38, t);
    const stopAt = skank ? t + Math.min(0.16, safeDur) + 0.13 : t + safeDur + 0.16;
    for (const midi of chord.voicingMidi) {
      const f = midiToFreq(midi);
      for (const bar of [{ r: 1, g: 1 }, { r: 2, g: 0.35 }, { r: 3, g: 0.14 }]) {
        const osc = ac.createOscillator();
        const og = ac.createGain();
        osc.type = 'sine';
        safeSet(osc.frequency, f * bar.r, t);
        safeSet(og.gain, bar.g * 0.65, t);
        osc.connect(og);
        og.connect(mix);
        safeStart(osc, t); safeStop(osc, stopAt);
      }
    }

    if (!skank) {
      const lfo = ac.createOscillator();
      const lfoGain = ac.createGain();
      lfo.type = 'sine';
      safeSet(lfo.frequency, 1.6, t);
      safeSet(lfoGain.gain, 0.014, t);
      lfo.connect(lfoGain);
      if (env.gain) lfoGain.connect(env.gain);
      safeStart(lfo, t); safeStop(lfo, stopAt);
    }

    if (typeof ac.createBiquadFilter === 'function') {
      const lp = ac.createBiquadFilter();
      lp.type = 'lowpass';
      safeSet(lp.frequency, (skank ? 2600 : 1800) * lpScale, t);
      mix.connect(lp);
      lp.connect(env);
    } else {
      mix.connect(env);
    }
    routeDry(bus, env, -0.14);
    routeWet(bus, env, skank ? 0.28 : 0.34);
  }

  /**
   * Synthesize a single warm Hammond drawbar note for arpeggio accompaniment.
   * @param {any} bus
   * @param {number} midi
   * @param {number} t
   * @param {number} durSec
   * @param {number} [velScale]
   */
  function synthHammondArpNote(bus, midi, t, durSec, velScale = 1) {
    const { ac } = bus;
    const safeDur = Math.max(0.14, durSec);
    const vs = Math.max(0.65, Math.min(1.2, Number.isFinite(velScale) ? velScale : 1));
    const f = midiToFreq(midi);
    const env = ac.createGain();
    safeSet(env.gain, 0.0001, t);
    safeLinear(env.gain, 0.26 * vs, t + 0.012);
    safeLinear(env.gain, 0.18 * vs, t + Math.max(0.04, safeDur * 0.72));
    safeExp(env.gain, 0.0001, t + safeDur + 0.14);

    const mix = ac.createGain();
    safeSet(mix.gain, 0.76, t);
    const stopAt = t + safeDur + 0.18;
    for (const bar of [{ r: 1, g: 1 }, { r: 2, g: 0.34 }, { r: 3, g: 0.12 }]) {
      const osc = ac.createOscillator();
      const og = ac.createGain();
      osc.type = 'sine';
      safeSet(osc.frequency, f * bar.r, t);
      safeSet(og.gain, bar.g * 0.65, t);
      osc.connect(og);
      og.connect(mix);
      safeStart(osc, t); safeStop(osc, stopAt);
    }

    if (typeof ac.createBiquadFilter === 'function') {
      const lp = ac.createBiquadFilter();
      lp.type = 'lowpass';
      safeSet(lp.frequency, 2600 * (0.88 + 0.18 * vs), t);
      mix.connect(lp);
      lp.connect(env);
    } else {
      mix.connect(env);
    }
    routeDry(bus, env, -0.14);
    routeWet(bus, env, 0.3);
  }

  /**
   * @param {any} bus
   * @param {number} midi
   * @param {number} t
   * @param {number} vel
   * @param {number} [dur]
   * @param {boolean} [zenMode]
   */
  function synthBassNote(bus, midi, t, vel = 0.85, dur = 0.42, zenMode = false) {
    const { ac, master } = bus;
    const freq = midiToFreq(midi - 12);
    const atk = zenMode ? 0.08 : 0.012;
    const tailDur = zenMode ? dur * 1.25 : dur;
    const env = ac.createGain();
    safeSet(env.gain, 0.0001, t);
    safeLinear(env.gain, 0.28 * vel, t + atk);
    safeExp(env.gain, 0.0001, t + tailDur);

    const o1 = ac.createOscillator();
    const o2 = ac.createOscillator();
    const g2 = ac.createGain();
    o1.type = 'triangle';
    o2.type = 'sawtooth';
    safeSet(o1.frequency, freq, t);
    safeSet(o2.frequency, freq, t);
    safeSet(g2.gain, 0.34, t);

    const mix = ac.createGain();
    safeSet(mix.gain, 0.72, t);
    o1.connect(mix);
    o2.connect(g2);
    g2.connect(mix);

    if (typeof ac.createBiquadFilter === 'function') {
      const lp = ac.createBiquadFilter();
      lp.type = 'lowpass';
      safeSet(lp.frequency, Math.max(420, 620 + vel * 240), t);
      safeExp(lp.frequency, 210, t + Math.min(0.18, dur * 0.6));
      safeSet(lp.Q, 1.4, t);
      mix.connect(lp);
      lp.connect(env);
    } else {
      mix.connect(env);
    }
    env.connect(master);
    safeStart(o1, t); safeStop(o1, t + tailDur + 0.04);
    safeStart(o2, t); safeStop(o2, t + tailDur + 0.04);
  }

  /**
   * @param {any} bus
   * @param {number} t
   */
  function synthNoiseTick(bus, t) {
    const { ac, master } = bus;
    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.type = 'sine';
    safeSet(osc.frequency, 880, t);
    safeExp(osc.frequency, 520, t + 0.035);
    safeSet(g.gain, 0.0001, t);
    safeLinear(g.gain, 0.14, t + 0.003);
    safeExp(g.gain, 0.0001, t + 0.045);
    osc.connect(g);
    g.connect(master);
    safeStart(osc, t);
    safeStop(osc, t + 0.06);
  }

  /**
   * Wrap rendered tail overhang cleanly onto the beginning of an exact-length loop buffer.
   * @param {any} liveAc
   * @param {any} rendered
   * @param {number} loopSamples
   */
  function foldTailIntoLoopBuffer(liveAc, rendered, loopSamples) {
    const chCount = Math.min(2, rendered.numberOfChannels || 1);
    const outSamples = Math.max(1, Math.min(loopSamples, rendered.length || loopSamples));
    const sr = rendered.sampleRate || liveAc.sampleRate || 44100;
    const outBuf = liveAc.createBuffer(2, outSamples, sr);
    const tailLen = Math.max(0, (rendered.length || 0) - outSamples);
    const fadeSamples = Math.min(Math.floor(sr * 0.004), Math.floor(outSamples / 8));
    for (let ch = 0; ch < 2; ch++) {
      const src = rendered.getChannelData(Math.min(ch, chCount - 1));
      const dst = outBuf.getChannelData(ch);
      for (let i = 0; i < outSamples; i++) dst[i] = src[i] || 0;
      const wrapLen = Math.min(tailLen, outSamples);
      for (let i = 0; i < wrapLen; i++) {
        const w = i >= wrapLen - fadeSamples && fadeSamples > 0
          ? (wrapLen - i) / fadeSamples
          : 1;
        dst[i] += (src[outSamples + i] || 0) * w;
      }
      // Soft peak clamp to avoid clipping on summed tails
      for (let i = 0; i < outSamples; i++) {
        if (dst[i] > 0.96) dst[i] = 0.96;
        else if (dst[i] < -0.96) dst[i] = -0.96;
      }
    }
    return outBuf;
  }

  /**
   * Schedule all active Jam layers for one exact 2–4 bar loop into a target mix bus.
   * @param {any} bus
   * @param {any} snap
   */
  function scheduleLoopIntoBus(bus, snap) {
    const stepsPerBar = getStepsPerBar(snap.rhythmPattern);
    const isHalf = snap.beatsPerCell !== 4;
    const stepsPerCell = isHalf ? Math.floor(stepsPerBar / 2) : stepsPerBar;
    const totalBars = snap.loopBars && snap.loopBars > 0 ? snap.loopBars : 4;
    const barDurSec = (60 / Math.max(40, snap.bpm || 60)) * 4;
    const cellDurSec = isHalf ? barDurSec / 2 : barDurSec;
    const stepDurSec = barDurSec / stepsPerBar;
    const loopSteps = totalBars * stepsPerCell;

    const isZen = Boolean(snap.zenMode);
    /** @type {Map<number, Array<{ midi: number, velocity: number, rubatoSec?: number }>>} */
    const motifByStep = new Map();
    if (snap.autoSoloEnabled && snap.melodyTimbre && snap.soloMotif) {
      const resolved = Array.isArray(snap._resolvedMotif)
        ? snap._resolvedMotif
        : resolveMotifEvents(snap.soloMotif, {
            keyId: snap.keyId,
            x: snap.autoSoloX,
            y: snap.autoSoloY,
            zenMode: isZen,
            zenSeed: snap.zenSeed || 1
          });
      const motifSteps = Math.max(1, snap.soloMotif.totalSteps || loopSteps);
      for (const ev of resolved) {
        const sIdx = ((ev.step % motifSteps) + motifSteps) % motifSteps;
        if (!motifByStep.has(sIdx)) motifByStep.set(sIdx, []);
        motifByStep.get(sIdx)?.push({ midi: ev.midi, velocity: ev.velocity, rubatoSec: ev.rubatoSec || 0 });
      }
    }

    const hasGridChords = Boolean(snap.accompEnabled) && Array.isArray(snap.grid) && snap.grid.slice(0, totalBars).some(Boolean);
    for (let gStep = 0; gStep < loopSteps; gStep++) {
      const cellIdx = Math.floor(gStep / stepsPerCell);
      const stepInCell = gStep % stepsPerCell;
      const barStepIdx = gStep % stepsPerBar;
      const t = gStep * stepDurSec;
      const dyn = getHumanizeDynamics(cellIdx, stepInCell, stepsPerCell, totalBars, () => 0.5);
      const barChordId = snap.grid?.[cellIdx % totalBars];
      const barChord = getChordById(snap.keyId, barChordId);

      if (snap.drumPreset && snap.drumPreset !== 'off') {
        synthDrumStep(bus, snap.drumPreset, snap.rhythmPattern, barStepIdx, t, dyn.breath * (isZen ? 0.55 : 1));
      }

      if (snap.accompEnabled && barChord) {
        const accompPat = snap.accompPattern || 'pad';
        if (accompPat === 'pad') {
          if (stepInCell === 0) {
            synthHammondChord(bus, barChord, t, cellDurSec, false, dyn.breath);
          }
        } else if (accompPat === 'arp') {
          if (stepInCell % 2 === 0) {
            const arpIdx = Math.floor(stepInCell / 2) % ARP_NOTE_ORDER.length;
            const voicing = barChord.voicingMidi;
            const noteMidi = voicing[ARP_NOTE_ORDER[arpIdx] % voicing.length];
            if (typeof noteMidi === 'number') {
              synthHammondArpNote(bus, noteMidi, t, Math.max(0.18, stepDurSec * 2.7), dyn.velMul * (arpIdx === 0 ? 1.0 : 0.92));
            }
          }
        } else {
          const pulseTable = isHalf ? ACCOMP_PULSE_STEPS_HALF : ACCOMP_PULSE_STEPS;
          const hits = pulseTable[snap.rhythmPattern] || pulseTable.straight;
          if (hits.includes(stepInCell)) {
            const isSkank = snap.rhythmPattern === 'reggae';
            const pulseDur = isSkank
              ? Math.min(0.22, stepDurSec * 1.35)
              : Math.max(0.2, stepDurSec * (snap.rhythmPattern === 'triplet' ? 2.2 : 2.8));
            synthHammondChord(bus, barChord, t, pulseDur, isSkank, dyn.velMul);
          }
        }
      }

      if (snap.bassEnabled) {
        const bassChord = hasGridChords ? barChord : getChordById(snap.keyId, 'III');
        if (bassChord) {
          const bassPat = snap.bassPattern || 'groove';
          if (bassPat === 'drone') {
            if (stepInCell === 0) {
              synthBassNote(bus, bassChord.bassMidi, t, 0.88 * dyn.breath, Math.max(0.45, cellDurSec * 0.96), isZen);
            }
          } else if (bassPat === 'octave') {
            const octTable = isHalf ? BASS_OCTAVE_PATTERNS_HALF : BASS_OCTAVE_PATTERNS;
            const pat = octTable[snap.rhythmPattern] || octTable.straight;
            const hit = pat.find((p) => p.step === stepInCell);
            if (hit) {
              synthBassNote(bus, bassChord.bassMidi + hit.interval, t, Math.max(0.25, Math.min(1.1, hit.vel * dyn.velMul)), stepDurSec * 2.8, isZen);
            }
          } else {
            const table = isHalf ? BASS_PATTERNS_HALF : BASS_PATTERNS;
            const pat = table[snap.rhythmPattern] || table.straight;
            const hit = pat.find((p) => p.step === stepInCell);
            if (hit) {
              synthBassNote(bus, bassChord.bassMidi + hit.interval, t, Math.max(0.25, Math.min(1.1, hit.vel * dyn.velMul)), stepDurSec * 3.1, isZen);
            }
          }
        }
      }

      if (snap.autoSoloEnabled && snap.melodyTimbre && motifByStep.has(gStep)) {
        for (const ev of motifByStep.get(gStep) || []) {
          synthPercNote(bus, ev.midi, snap.melodyTimbre, t + (ev.rubatoSec || 0), ev.velocity * dyn.breath, snap.randomTimbre, isZen);
        }
      }
    }

    return loopSteps * stepDurSec;
  }

  ns.jamAudioSynth = {
    safeSet,
    safeLinear,
    safeExp,
    safeStart,
    safeStop,
    createShortNoiseBuffer,
    createReverbImpulse,
    createMixBus,
    routeDry,
    routeWet,
    playNoiseBurst,
    synthPercNote,
    synthShaker,
    synthKick,
    synthCajon,
    synthDrumStep,
    synthHammondChord,
    synthHammondArpNote,
    synthBassNote,
    synthNoiseTick,
    foldTailIntoLoopBuffer,
    scheduleLoopIntoBus
  };
})();
