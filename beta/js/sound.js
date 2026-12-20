// @ts-check
(() => {
  'use strict';

  const ns = /** @type {any} */ (window).TapeBeta = /** @type {any} */ (window).TapeBeta || {};
  const { clamp, computeTapBpm } = ns.utils;

  /** @param {Date} date */
  function formatLocalClockParts(date) {
    try {
      const parts = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' }).formatToParts(date);
      const hh = parts.find((p) => p.type === 'hour')?.value || String(date.getHours()).padStart(2, '0');
      const mm = parts.find((p) => p.type === 'minute')?.value || String(date.getMinutes()).padStart(2, '0');
      return { hh, mm };
    } catch {
      return {
        hh: String(date.getHours()).padStart(2, '0'),
        mm: String(date.getMinutes()).padStart(2, '0')
      };
    }
  }

  function isMobileDevice() {
    try {
      if (window.matchMedia?.('(pointer: coarse)')?.matches) return true;
    } catch {}
    try {
      return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
    } catch {
      return false;
    }
  }

  function createSilentWavUrl() {
    const sampleRate = 8000;
    const durationSec = 10;
    const numSamples = sampleRate * durationSec;
    const dataSize = numSamples * 2;
    const buffer = new ArrayBuffer(44 + dataSize);
    const view = new DataView(buffer);
    const writeAscii = (/** @type {number} */ offset, /** @type {string} */ str) => {
      for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
    };
    writeAscii(0, 'RIFF');
    view.setUint32(4, 36 + dataSize, true);
    writeAscii(8, 'WAVE');
    writeAscii(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeAscii(36, 'data');
    view.setUint32(40, dataSize, true);
    try {
      if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' && typeof Blob !== 'undefined') {
        return URL.createObjectURL(new Blob([buffer], { type: 'audio/wav' }));
      }
    } catch {}
    const bytes = new Uint8Array(buffer);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 8192) {
      bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
    }
    return `data:audio/wav;base64,${btoa(bin)}`;
  }

  /**
   * @param {'lowpass' | 'highpass' | 'bandpass'} type
   * @param {number} sr
   * @param {number} f0
   * @param {number} q
   */
  function createBiquad(type, sr, f0, q) {
    const freq = Math.min(f0, sr * 0.45);
    const w0 = (2 * Math.PI * freq) / sr;
    const cosw = Math.cos(w0);
    const alpha = Math.sin(w0) / (2 * q);
    const a0 = 1 + alpha;
    const a1 = (-2 * cosw) / a0;
    const a2 = (1 - alpha) / a0;
    let b0, b1, b2;
    if (type === 'lowpass') {
      b0 = ((1 - cosw) / 2) / a0;
      b1 = (1 - cosw) / a0;
      b2 = b0;
    } else if (type === 'highpass') {
      b0 = ((1 + cosw) / 2) / a0;
      b1 = -(1 + cosw) / a0;
      b2 = b0;
    } else {
      b0 = alpha / a0;
      b1 = 0;
      b2 = -alpha / a0;
    }
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    /** @param {number} x */
    return (x) => {
      const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      x2 = x1; x1 = x;
      y2 = y1; y1 = y;
      return y;
    };
  }

  /** @param {AudioContext} audioCtx */
  function createPurrBuffer(audioCtx) {
    const sr = audioCtx.sampleRate;
    const breathHz = 15 / 60;
    const duration = 4 / breathHz;
    const n = Math.round(sr * duration);
    const warmup = Math.round(sr * 0.5);
    const crossfade = Math.min(Math.round(sr * 0.25), Math.floor(n / 4));
    const total = warmup + n + crossfade;

    let rngState = 7;
    const randNorm = () => {
      rngState = (Math.imul(rngState, 1664525) + 1013904223) >>> 0;
      const u1 = (rngState + 1) / 4294967297;
      rngState = (Math.imul(rngState, 1664525) + 1013904223) >>> 0;
      const u2 = (rngState + 1) / 4294967297;
      return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
    };

    const bp1 = createBiquad('bandpass', sr, 150, 1.8);
    const bp2 = createBiquad('bandpass', sr, 260, 2.5);
    const rumbleLen = Math.max(16, Math.round(120 * sr / 44100));
    const rumbleBuf = new Float64Array(rumbleLen);
    let rumbleSum = 0;
    let rumbleIdx = 0;
    const jitterStd = 0.0008 * Math.sqrt(44100 / sr);
    const twoSigmaSq = 2 * 0.08 * 0.08;
    const out = new Float32Array(n);
    let phase = 0;

    for (let i = 0; i < total; i++) {
      const t = (i - warmup) / sr;
      const breath = Math.sin(2 * Math.PI * breathHz * t);
      const pulseRate = 26 + 2.2 * breath;
      phase += pulseRate / sr + randNorm() * jitterStd;
      const frac = phase - Math.floor(phase);
      const d = frac - 0.5;
      const pulse = (Math.exp(-(d * d) / twoSigmaSq) - 0.20053) * 2.0;
      const body = 0.75 * bp1(pulse) + 0.35 * bp2(pulse);

      const noise = randNorm();
      rumbleSum -= rumbleBuf[rumbleIdx];
      rumbleBuf[rumbleIdx] = noise;
      rumbleSum += noise;
      rumbleIdx = (rumbleIdx + 1) % rumbleLen;
      const rumble = (rumbleSum / rumbleLen) * 0.08;
      const sample = body + rumble;

      if (i < warmup) continue;
      if (i < warmup + n) {
        out[i - warmup] = sample;
      } else {
        const k = i - warmup - n;
        const theta = 0.5 * Math.PI * (k / crossfade);
        out[k] = out[k] * Math.sin(theta) + sample * Math.cos(theta);
      }
    }

    let maxAbs = 0;
    for (let j = 0; j < n; j++) {
      const abs = Math.abs(out[j]);
      if (abs > maxAbs) maxAbs = abs;
    }
    const scale = 0.75 / (maxAbs + 1e-9);
    const buf = audioCtx.createBuffer(1, n, sr);
    const data = buf.getChannelData(0);
    for (let j = 0; j < n; j++) data[j] = out[j] * scale;
    return buf;
  }

  /** @param {AudioContext} audioCtx */
  function createFireBuffer(audioCtx) {
    const sr = audioCtx.sampleRate;
    const duration = 16;
    const n = Math.round(sr * duration);
    const warmup = Math.round(sr * 0.5);
    const crossfade = Math.min(Math.round(sr * 0.5), Math.floor(n / 4));
    const total = warmup + n + crossfade;

    let rngState = 1337;
    const rand01 = () => {
      rngState = (Math.imul(rngState, 1664525) + 1013904223) >>> 0;
      return (rngState + 0.5) / 4294967296;
    };
    const randSigned = () => rand01() * 2 - 1;

    const bedL = new Float32Array(n);
    const bedR = new Float32Array(n);
    const crackL = new Float32Array(n);
    const crackR = new Float32Array(n);

    const hpL = createBiquad('highpass', sr, 1540, 0.05);
    const hpR = createBiquad('highpass', sr, 1540, 0.05);
    const airL = createBiquad('bandpass', sr, 9600, 0.55);
    const airR = createBiquad('bandpass', sr, 9600, 0.55);

    const slowAlpha = 1 - Math.exp(-2 * Math.PI * 0.45 / sr);
    const flutterAlpha = 1 - Math.exp(-2 * Math.PI * 2.2 / sr);
    let envSlow = 0, envFlut1 = 0, envFlut2 = 0;
    let p0L = 0, p1L = 0, p2L = 0;
    let p0R = 0, p1R = 0, p2R = 0;

    for (let i = 0; i < total; i++) {
      const wShared = randSigned();
      const wL = wShared * 0.55 + randSigned() * 0.45;
      const wR = wShared * 0.55 + randSigned() * 0.45;

      p0L = 0.997 * p0L + wL * 0.029;
      p1L = 0.985 * p1L + wL * 0.032;
      p2L = 0.950 * p2L + wL * 0.048;
      const pinkL = (p0L + p1L + p2L + wL * 0.18) * 0.28;

      p0R = 0.997 * p0R + wR * 0.029;
      p1R = 0.985 * p1R + wR * 0.032;
      p2R = 0.950 * p2R + wR * 0.048;
      const pinkR = (p0R + p1R + p2R + wR * 0.18) * 0.28;

      envSlow += (randSigned() - envSlow) * slowAlpha;
      envFlut1 += (randSigned() - envFlut1) * flutterAlpha;
      envFlut2 += (envFlut1 - envFlut2) * flutterAlpha;
      const swell = clamp(1.0 + envSlow * 1.1 + envFlut2 * 0.9, 0.80, 1.22);

      const sL = hpL(pinkL) * swell + airL(wL) * 0.10 * (0.75 + 0.35 * swell);
      const sR = hpR(pinkR) * swell + airR(wR) * 0.10 * (0.75 + 0.35 * swell);

      if (i < warmup) continue;
      if (i < warmup + n) {
        const idx = i - warmup;
        bedL[idx] = sL;
        bedR[idx] = sR;
      } else {
        const k = i - warmup - n;
        const theta = 0.5 * Math.PI * (k / crossfade);
        const sinT = Math.sin(theta);
        const cosT = Math.cos(theta);
        bedL[k] = bedL[k] * sinT + sL * cosT;
        bedR[k] = bedR[k] * sinT + sR * cosT;
      }
    }

    /**
     * @param {number} startIdx
     * @param {number} freq
     * @param {number} q
     * @param {number} attackSec
     * @param {number} decaySec
     * @param {number} amp
     * @param {number} pan
     */
    const stampSoftCrackle = (startIdx, freq, q, attackSec, decaySec, amp, pan) => {
      const atk = Math.max(4, Math.round(sr * attackSec));
      const len = Math.min(n, Math.max(atk + 24, Math.round(sr * (attackSec + decaySec * 5))));
      const bp = createBiquad('bandpass', sr, freq, q);
      const decayRate = 1 / (sr * decaySec);
      const panAngle = (clamp(pan, -1, 1) + 1) * 0.25 * Math.PI;
      const gL = amp * Math.cos(panAngle);
      const gR = amp * Math.sin(panAngle);
      for (let j = 0; j < len; j++) {
        const env = j < atk
          ? 0.5 - 0.5 * Math.cos((Math.PI * j) / atk)
          : Math.exp(-(j - atk) * decayRate);
        const v = bp(randSigned() * env);
        const idx = (startIdx + j) % n;
        crackL[idx] += v * gL;
        crackR[idx] += v * gR;
      }
    };

    /** @param {number} idx @param {number} count */
    const slotPos = (idx, count) => Math.floor(((idx + 0.1 + rand01() * 0.8) / count) * n) % n;

    const dustCount = Math.round(duration * 14);
    for (let c = 0; c < dustCount; c++) {
      stampSoftCrackle(
        slotPos(c, dustCount),
        1400 + rand01() * 2000,
        1.0 + rand01() * 0.8,
        0.00035 + rand01() * 0.00035,
        0.0018 + rand01() * 0.0024,
        0.14 + rand01() * 0.12,
        (rand01() * 2 - 1) * 0.6
      );
    }

    const emberCount = Math.round(duration * 4.5);
    for (let c = 0; c < emberCount; c++) {
      let pos = slotPos(c, emberCount);
      const pan = (rand01() * 2 - 1) * 0.5;
      const burst = rand01() < 0.35 ? 2 : 1;
      for (let b = 0; b < burst; b++) {
        stampSoftCrackle(
          pos,
          800 + rand01() * 1500,
          1.1 + rand01() * 0.9,
          0.0005 + rand01() * 0.0005,
          0.003 + rand01() * 0.0045,
          (0.24 + rand01() * 0.18) * (b === 0 ? 1 : 0.75),
          pan + (rand01() - 0.5) * 0.15
        );
        pos = (pos + Math.round(sr * (0.018 + rand01() * 0.035))) % n;
      }
    }

    const puffCount = Math.round(duration * 1.4);
    for (let c = 0; c < puffCount; c++) {
      stampSoftCrackle(
        slotPos(c, puffCount),
        350 + rand01() * 600,
        0.9 + rand01() * 0.7,
        0.0012 + rand01() * 0.0012,
        0.007 + rand01() * 0.009,
        0.26 + rand01() * 0.16,
        (rand01() * 2 - 1) * 0.4
      );
    }

    let bedSq = 0;
    let crackSq = 0;
    for (let i = 0; i < n; i++) {
      bedSq += bedL[i] * bedL[i] + bedR[i] * bedR[i];
      crackSq += crackL[i] * crackL[i] + crackR[i] * crackR[i];
    }
    const bedGain = 0.095 / (Math.sqrt(bedSq / (2 * n)) + 1e-9);
    const crackGain = 0.044 / (Math.sqrt(crackSq / (2 * n)) + 1e-9);

    const masterLpL = createBiquad('lowpass', sr, 8000, 0.6);
    const masterLpR = createBiquad('lowpass', sr, 8000, 0.6);
    const preRoll = Math.min(n, Math.round(sr * 0.05));
    for (let i = n - preRoll; i < n; i++) {
      masterLpL(bedL[i] * bedGain + crackL[i] * crackGain);
      masterLpR(bedR[i] * bedGain + crackR[i] * crackGain);
    }

    const buf = audioCtx.createBuffer(2, n, sr);
    const dataL = buf.getChannelData(0);
    const dataR = buf.getChannelData(1);
    for (let i = 0; i < n; i++) {
      dataL[i] = Math.tanh(masterLpL(bedL[i] * bedGain + crackL[i] * crackGain) / 0.55) * 0.55;
      dataR[i] = Math.tanh(masterLpR(bedR[i] * bedGain + crackR[i] * crackGain) / 0.55) * 0.55;
    }
    return buf;
  }

  /**
   * @param {any} ctx
   */
  function createSoundController(ctx) {
    const { el, ICONS, state: s, ui: { showToast } } = ctx;

    /** @type {number | undefined} */
    let chimeNextTimer;
    /** @type {number | undefined} */
    let chimeHideTimer;
    /** @type {number | undefined} */
    let duckTimer;
    /** @type {number | undefined} */
    let duckRestoreTimer;
    /** @type {number | undefined} */
    let chimeSoundTimer;
    /** @type {AudioContext | null} */
    let chimeAudioCtx = null;
    /** @type {AudioBufferSourceNode | null} */
    let bgNoiseSrc = null;
    /** @type {GainNode | null} */
    let bgNoiseGain = null;
    /** @type {number | undefined} */
    let bgNoiseStopTimer;
    /** @type {HTMLAudioElement | null} */
    let keepaliveAudio = null;
    /** @type {string | null} */
    let keepaliveSrc = null;
    let keepaliveWantPlay = false;
    let keepaliveGen = 0;
    let keepalivePrimed = false;
    let keepaliveSleepSuppressed = false;
    /** @type {{ noise: boolean, purr: boolean, fire: boolean } | null} */
    let lastAmbientSet = null;
    let disablingAllAmbient = false;
    let ambientExternallyMuted = false;
    let ambientTrackSwitchDucked = false;
    /** @type {number | undefined} */
    let trackSwitchRestoreTimer;
    /** @type {'keepalive' | 'main' | null} */
    let ambientPausedSource = null;
    /** @type {number | undefined} */
    let ambientSuspendTimer;
    let localMainPausePending = false;
    /** @type {number | undefined} */
    let localMainPauseResetTimer;

    function hasAnyAmbientOn() {
      return Boolean(s.bgNoiseOn || s.ambient?.purr?.on || s.ambient?.fire?.on);
    }

    function isChimeKeepaliveMode() {
      return Boolean(s.chimeOn && !keepaliveSleepSuppressed);
    }

    function shouldHoldKeepalive() {
      return !keepaliveSleepSuppressed && (hasAnyAmbientOn() || Boolean(s.chimeOn));
    }

    function captureAmbientSet() {
      if (!hasAnyAmbientOn()) return;
      lastAmbientSet = {
        noise: Boolean(s.bgNoiseOn),
        purr: Boolean(s.ambient?.purr?.on),
        fire: Boolean(s.ambient?.fire?.on)
      };
    }

    function getAmbientRestoreSet() {
      if (lastAmbientSet && (lastAmbientSet.noise || lastAmbientSet.purr || lastAmbientSet.fire)) {
        return lastAmbientSet;
      }
      return { noise: true, purr: false, fire: false };
    }

    function restoreAmbientSet({ persist = false, silent = true } = {}) {
      const target = getAmbientRestoreSet();
      if (target.noise) setBgNoise(true, { persist, silent });
      if (target.purr) setAmbient('purr', true, { persist, silent });
      if (target.fire) setAmbient('fire', true, { persist, silent });
    }

    function isMainAudioPaused() {
      return !el.audio || Boolean(el.audio.paused);
    }

    /** @param {'playing' | 'paused'} state */
    function setMediaSessionPlaybackState(state) {
      if ('mediaSession' in navigator) {
        try { navigator.mediaSession.playbackState = state; } catch {}
      }
    }

    function isAmbientGainSuppressed() {
      return ambientExternallyMuted || ambientTrackSwitchDucked;
    }

    /**
     * @param {number} fadeMs
     * @param {number} noiseTau
     */
    function syncAmbientLayerGains(fadeMs, noiseTau) {
      if (s.bgNoiseOn && bgNoiseGain && chimeAudioCtx) {
        syncBgNoiseVolume(noiseTau);
      }
      for (const kind of /** @type {const} */ (['purr', 'fire'])) {
        if (s.ambient?.[kind]?.on && ambientNodes[kind].gain && chimeAudioCtx) {
          rampGainNode(ambientNodes[kind].gain, isAmbientGainSuppressed() ? 0 : s.ambient[kind].vol, fadeMs);
        }
      }
    }

    /**
     * @param {boolean} muted
     * @param {number} [fadeMs]
     */
    function applyAmbientMuteState(muted, fadeMs = 80) {
      ambientExternallyMuted = Boolean(muted);
      clearTimeout(ambientSuspendTimer);
      ambientSuspendTimer = undefined;
      if (!ambientExternallyMuted && chimeAudioCtx && chimeAudioCtx.state === 'suspended') {
        chimeAudioCtx.resume().catch(() => {});
      }
      syncAmbientLayerGains(fadeMs, ambientExternallyMuted ? 0.02 : 0.08);
      if (ambientExternallyMuted) {
        ambientSuspendTimer = window.setTimeout(() => {
          ambientSuspendTimer = undefined;
          if (ambientExternallyMuted && isMainAudioPaused() && chimeAudioCtx && typeof chimeAudioCtx.suspend === 'function') {
            chimeAudioCtx.suspend().catch(() => {});
          }
        }, Math.max(80, fadeMs + 40));
      }
    }

    function ensureKeepaliveAudio() {
      if (keepaliveAudio) return keepaliveAudio;
      const audio = document.createElement('audio');
      keepaliveSrc = keepaliveSrc || createSilentWavUrl();
      audio.src = keepaliveSrc;
      audio.loop = true;
      audio.preload = 'auto';
      audio.volume = 1;
      audio.muted = false;
      audio.setAttribute('playsinline', '');
      audio.addEventListener('pause', () => {
        if (!keepaliveWantPlay || !keepaliveAudio || !keepaliveAudio.paused) return;
        if (!shouldHoldKeepalive() || (!isMainAudioPaused() && !s.fadingToPause)) {
          keepaliveWantPlay = false;
          return;
        }
        ambientPausedSource = 'keepalive';
        applyAmbientMuteState(true, 60);
        setMediaSessionPlaybackState('paused');
      });
      audio.addEventListener('play', () => {
        if (!keepaliveWantPlay || !shouldHoldKeepalive() || (!isMainAudioPaused() && !s.fadingToPause)) {
          stopAmbientKeepalive();
          return;
        }
        if (ambientExternallyMuted) {
          ambientPausedSource = null;
          applyAmbientMuteState(false, 220);
        }
        if (isMainAudioPaused()) {
          setMediaSessionPlaybackState('playing');
        }
      });
      keepaliveAudio = audio;
      return audio;
    }

    function primeAmbientKeepalive() {
      if (!isMobileDevice() || keepalivePrimed || !shouldHoldKeepalive()) return;
      const audio = ensureKeepaliveAudio();
      keepalivePrimed = true;
      if (!audio.paused) return;
      keepaliveWantPlay = false;
      try {
        const p = audio.play();
        if (p && typeof p.then === 'function') {
          p.then(() => {
            if (!keepaliveWantPlay && !audio.paused) {
              try { audio.pause(); } catch {}
            }
          }).catch(() => { keepalivePrimed = false; });
        } else if (!keepaliveWantPlay && !audio.paused) {
          try { audio.pause(); } catch {}
        }
      } catch {
        keepalivePrimed = false;
      }
    }

    function startAmbientKeepalive() {
      if (!isMobileDevice() || !shouldHoldKeepalive() || s.applyingFolder) return;
      if (!isMainAudioPaused() && !s.fadingToPause) return;
      const audio = ensureKeepaliveAudio();
      keepaliveWantPlay = true;
      if (!audio.paused) {
        if (isMainAudioPaused()) setMediaSessionPlaybackState('playing');
        return;
      }
      const gen = ++keepaliveGen;
      try {
        const p = audio.play();
        if (p && typeof p.then === 'function') {
          p.then(() => {
            keepalivePrimed = true;
            if (gen === keepaliveGen && keepaliveWantPlay && isMainAudioPaused()) {
              setMediaSessionPlaybackState('playing');
            }
          }).catch(() => {
            if (gen === keepaliveGen) keepaliveWantPlay = false;
          });
        } else {
          keepalivePrimed = true;
          if (isMainAudioPaused()) setMediaSessionPlaybackState('playing');
        }
      } catch {
        if (gen === keepaliveGen) keepaliveWantPlay = false;
      }
    }

    function stopAmbientKeepalive() {
      keepaliveWantPlay = false;
      keepaliveGen++;
      if (keepaliveAudio && !keepaliveAudio.paused) {
        try { keepaliveAudio.pause(); } catch {}
      }
    }

    function syncAmbientKeepalive({ userAction = false } = {}) {
      if (shouldHoldKeepalive()) {
        if (userAction && ambientExternallyMuted) {
          ambientPausedSource = null;
          applyAmbientMuteState(false, 200);
        }
        if (!ambientExternallyMuted && (isMainAudioPaused() || s.fadingToPause)) {
          startAmbientKeepalive();
        } else if (userAction && !isMainAudioPaused() && !s.fadingToPause) {
          primeAmbientKeepalive();
        }
      } else {
        stopAmbientKeepalive();
        ambientPausedSource = null;
        if (ambientExternallyMuted) applyAmbientMuteState(false, 50);
      }
    }

    function markLocalMainPause() {
      localMainPausePending = true;
      clearTimeout(localMainPauseResetTimer);
      localMainPauseResetTimer = window.setTimeout(() => {
        localMainPauseResetTimer = undefined;
        localMainPausePending = false;
      }, 500);
    }

    function prepareAmbientKeepalive() {
      if (!shouldHoldKeepalive()) return;
      if (ambientExternallyMuted) {
        ambientPausedSource = null;
        applyAmbientMuteState(false, 200);
      }
      startAmbientKeepalive();
    }

    function beginTrackSwitchAmbientFade() {
      if (!hasAnyAmbientOn()) return;
      ambientTrackSwitchDucked = true;
      clearTimeout(trackSwitchRestoreTimer);
      syncAmbientLayerGains(120, 0.03);
      trackSwitchRestoreTimer = window.setTimeout(() => {
        trackSwitchRestoreTimer = undefined;
        endTrackSwitchAmbientFade();
      }, 5000);
    }

    function endTrackSwitchAmbientFade() {
      clearTimeout(trackSwitchRestoreTimer);
      trackSwitchRestoreTimer = undefined;
      if (!ambientTrackSwitchDucked) return;
      ambientTrackSwitchDucked = false;
      if (!ambientExternallyMuted) {
        syncAmbientLayerGains(600, 0.22);
        if (isMainAudioPaused() && hasAnyAmbientOn()) startAmbientKeepalive();
      }
    }

    function onMainAudioPlay() {
      keepaliveSleepSuppressed = false;
      localMainPausePending = false;
      clearTimeout(localMainPauseResetTimer);
      localMainPauseResetTimer = undefined;
      stopAmbientKeepalive();
      ambientPausedSource = null;
      if (ambientExternallyMuted) applyAmbientMuteState(false, 220);
    }

    function onMainAudioPlaying() {
      if (!ambientTrackSwitchDucked) return;
      clearTimeout(trackSwitchRestoreTimer);
      trackSwitchRestoreTimer = window.setTimeout(() => {
        trackSwitchRestoreTimer = undefined;
        endTrackSwitchAmbientFade();
      }, 1200);
    }

    function onMainAudioPause() {
      const wasLocal = localMainPausePending;
      localMainPausePending = false;
      clearTimeout(localMainPauseResetTimer);
      localMainPauseResetTimer = undefined;
      if (ambientTrackSwitchDucked) return;
      if (s.applyingFolder || !shouldHoldKeepalive() || !isMobileDevice()) return;
      if (el.audio?.ended && s.sleepEndOfTrack) return;
      if (wasLocal || el.audio?.ended) {
        startAmbientKeepalive();
      } else {
        stopAmbientKeepalive();
        ambientPausedSource = 'main';
        applyAmbientMuteState(true, 60);
      }
    }

    function isAmbientKeepalivePlaying() {
      return Boolean(keepaliveWantPlay && keepaliveAudio && !keepaliveAudio.paused);
    }

    function isAmbientPausedViaKeepalive() {
      return ambientExternallyMuted && ambientPausedSource === 'keepalive';
    }

    function pauseAmbientKeepaliveExternal() {
      if (!isAmbientKeepalivePlaying() || !keepaliveAudio) return;
      ambientPausedSource = 'keepalive';
      applyAmbientMuteState(true, 60);
      setMediaSessionPlaybackState('paused');
      try { keepaliveAudio.pause(); } catch {}
    }

    function resumeAmbientKeepalive() {
      if (!shouldHoldKeepalive() || !isMainAudioPaused()) return;
      ambientPausedSource = null;
      applyAmbientMuteState(false, 220);
      startAmbientKeepalive();
    }

    /** @param {{ persist?: boolean, silent?: boolean, fadeMs?: number }} [opts] */
    function disableAllAmbient({ persist = false, silent = true, fadeMs = 50 } = {}) {
      captureAmbientSet();
      disablingAllAmbient = true;
      try {
        if (s.bgNoiseOn) setBgNoise(false, { persist, silent, fadeMs });
        for (const kind of /** @type {const} */ (['purr', 'fire'])) {
          if (s.ambient?.[kind]?.on) setAmbient(kind, false, { persist, silent, fadeMs });
        }
      } finally {
        disablingAllAmbient = false;
      }
    }

    /** @param {boolean} enabled */
    function onChimeChange(enabled) {
      if (enabled) keepaliveSleepSuppressed = false;
      syncAmbientKeepalive({ userAction: Boolean(enabled) });
    }

    function suppressKeepaliveForSleep() {
      keepaliveSleepSuppressed = true;
      stopAmbientKeepalive();
    }

    function toggleAmbientFromHeadset() {
      if (!isAmbientKeepalivePlaying()) return false;
      if (isChimeKeepaliveMode()) {
        if (hasAnyAmbientOn()) {
          disableAllAmbient({ persist: false, silent: true, fadeMs: 220 });
        } else {
          restoreAmbientSet({ persist: false, silent: true });
        }
        return true;
      }
      pauseAmbientKeepaliveExternal();
      return true;
    }

    /** @type {Record<'purr' | 'fire', { label: string, build: (ctx: AudioContext) => AudioBuffer, buffer: AudioBuffer | null, src: AudioBufferSourceNode | null, gain: GainNode | null, stopTimer: number | undefined, generation: number }>} */
    const ambientNodes = {
      purr: { label: 'Purr', build: createPurrBuffer, buffer: null, src: null, gain: null, stopTimer: undefined, generation: 0 },
      fire: { label: 'Fire', build: createFireBuffer, buffer: null, src: null, gain: null, stopTimer: undefined, generation: 0 }
    };

    /**
     * @param {GainNode} gainNode
     * @param {number} target
     * @param {number} duration
     */
    function rampGainNode(gainNode, target, duration) {
      if (!chimeAudioCtx) return;
      const now = chimeAudioCtx.currentTime;
      const gain = gainNode.gain;
      gain.cancelScheduledValues(now);
      gain.setValueAtTime(gain.value, now);
      gain.linearRampToValueAtTime(target, now + duration / 1000);
    }

    /**
     * @param {'purr' | 'fire'} kind
     * @param {boolean} enable
     * @param {{persist?: boolean, silent?: boolean, fadeMs?: number}} [opts]
     */
    function setAmbient(kind, enable, { persist = true, silent = false, fadeMs = 1400 } = {}) {
      const node = ambientNodes[kind];
      const state = s.ambient[kind];
      if (!enable && !disablingAllAmbient && state.on) captureAmbientSet();
      state.on = Boolean(enable);
      if (state.on) keepaliveSleepSuppressed = false;
      const generation = ++node.generation;
      clearTimeout(node.stopTimer);
      node.stopTimer = undefined;

      if (state.on) {
        const fail = (/** @type {unknown} */ error) => {
          if (generation !== node.generation) return;
          state.on = false;
          try { node.src?.stop(); } catch {}
          node.src = null;
          node.gain = null;
          if (kind === 'purr') ctx.clock?.onPurrChange?.(false);
          syncAmbientKeepalive();
          ctx.library.savePrefs();
          console.error(`Unable to play ${node.label.toLowerCase()} audio`, error);
          showToast(`${node.label}: playback failed`);
        };
        try {
          const audioCtx = getSharedAudioCtx();
          if (!audioCtx) throw new Error('Web Audio is not available');
          if (!node.src || !node.gain) {
            if (!node.buffer || node.buffer.sampleRate !== audioCtx.sampleRate) {
              node.buffer = node.build(audioCtx);
            }
            const src = audioCtx.createBufferSource();
            src.buffer = node.buffer;
            src.loop = true;

            const gain = audioCtx.createGain();
            gain.gain.value = 0;
            gain.gain.setValueAtTime(0, audioCtx.currentTime);

            src.connect(gain);
            gain.connect(audioCtx.destination);
            src.start();

            node.src = src;
            node.gain = gain;
          }
          if (ambientExternallyMuted && persist) {
            ambientPausedSource = null;
            applyAmbientMuteState(false, 200);
          }
          const scheduleRampIn = () => {
            if (generation !== node.generation || !state.on || !node.gain || !chimeAudioCtx) return;
            rampGainNode(node.gain, isAmbientGainSuppressed() ? 0 : state.vol, 550);
          };
          if (audioCtx.state === 'suspended') {
            audioCtx.resume().then(scheduleRampIn).catch(fail);
          } else {
            scheduleRampIn();
          }
        } catch (error) {
          fail(error);
          return;
        }
        if (kind === 'purr') ctx.clock?.onPurrChange?.(true);
        captureAmbientSet();
        syncAmbientKeepalive({ userAction: persist });
      } else {
        if (kind === 'purr') ctx.clock?.onPurrChange?.(false);
        syncAmbientKeepalive();
        const offMs = Math.max(50, Number(fadeMs) || 1400);
        if (node.gain && chimeAudioCtx) rampGainNode(node.gain, 0, offMs);
        node.stopTimer = window.setTimeout(() => {
          node.stopTimer = undefined;
          if (state.on) return;
          try { node.src?.stop(); } catch {}
          node.src = null;
          node.gain = null;
        }, offMs + 50);
      }
      if (persist) ctx.library.savePrefs();
      if (!silent) showToast(`${node.label}: ${state.on ? `ON (${Math.round(state.vol * 100)}%)` : 'OFF'}`);
    }

    /** @param {'purr' | 'fire'} kind @param {number} volume @param {boolean} [persist] */
    function setAmbientVolume(kind, volume, persist = true) {
      const node = ambientNodes[kind];
      const state = s.ambient[kind];
      state.vol = Math.round(clamp(volume, 0.05, 1) * 100) / 100;
      if (state.on && ambientExternallyMuted) {
        ambientPausedSource = null;
        applyAmbientMuteState(false, 200);
      }
      if (state.on && node.gain && chimeAudioCtx) rampGainNode(node.gain, isAmbientGainSuppressed() ? 0 : state.vol, 80);
      if (state.on) syncAmbientKeepalive({ userAction: true });
      if (persist) ctx.library.savePrefs();
      showToast(`${node.label}: ${Math.round(state.vol * 100)}%`);
    }

    const PULSE_TARGET = 10;
    const PULSE_RESET_MS = 2200;
    const PULSE_COOLDOWN_MS = 4000;
    /** @type {number[]} */
    let pulseTaps = [];
    let pulseCooldownUntil = 0;

    function cancelAudioDuck() {
      clearInterval(duckTimer);
      duckTimer = undefined;
      clearTimeout(duckRestoreTimer);
      duckRestoreTimer = undefined;
      clearTimeout(chimeSoundTimer);
      chimeSoundTimer = undefined;
      el.audio.volume = s.curVolume;
    }

    /**
     * @param {number} fromVol
     * @param {number} toVol
     * @param {number} ms
     */
    function rampAudioVolume(fromVol, toVol, ms) {
      clearInterval(duckTimer);
      duckTimer = undefined;
      if (ms <= 0) {
        el.audio.volume = clamp(toVol, 0, 1);
        return;
      }
      const start = performance.now();
      const tick = () => {
        const p = clamp((performance.now() - start) / ms, 0, 1);
        const eased = 0.5 - 0.5 * Math.cos(Math.PI * p);
        el.audio.volume = clamp(fromVol + (toVol - fromVol) * eased, 0, 1);
        if (p >= 1) {
          clearInterval(duckTimer);
          duckTimer = undefined;
        }
      };
      tick();
      duckTimer = window.setInterval(tick, 25);
    }

    function getSharedAudioCtx() {
      const Ctx = window.AudioContext || /** @type {any} */ (window).webkitAudioContext;
      if (!Ctx) return null;
      if (!chimeAudioCtx) {
        try {
          chimeAudioCtx = new Ctx({ latencyHint: 'playback' });
        } catch {
          chimeAudioCtx = new Ctx();
        }
      }
      if (chimeAudioCtx.state === 'suspended') chimeAudioCtx.resume().catch(() => {});
      return chimeAudioCtx;
    }

    function getBgNoiseTargetGain() {
      if (isAmbientGainSuppressed()) return 0;
      let effVol = s.bgNoiseVol;
      const cs = ctx.clock.getState();
      if (cs.breathNoiseDucking) effVol = Math.min(effVol, 0.5);
      if (cs.clockTimerNoiseDucking) effVol = Math.min(effVol, 0.3);
      return Math.pow(effVol, 1.6) * 0.9;
    }

    /** @param {number} [tau] */
    function syncBgNoiseVolume(tau = 0.08) {
      if (!s.bgNoiseOn || !bgNoiseGain || !chimeAudioCtx) return;
      try {
        const now = chimeAudioCtx.currentTime;
        bgNoiseGain.gain.cancelScheduledValues(now);
        bgNoiseGain.gain.setTargetAtTime(getBgNoiseTargetGain(), now, tau);
      } catch {}
    }

    /**
     * @param {number} nextVol
     * @param {boolean} [persist]
     */
    function setBgNoiseVolume(nextVol, persist = true) {
      ctx.clock.clearNoiseDuckFlags();
      s.bgNoiseVol = Math.round(clamp(nextVol, 0.05, 1) * 100) / 100;
      if (s.bgNoiseOn) syncAmbientKeepalive({ userAction: true });
      syncBgNoiseVolume();
      if (persist) ctx.library.savePrefs();
      showToast(`Noise: ${Math.round(s.bgNoiseVol * 100)}%`);
    }

    /**
     * @param {boolean} enable
     * @param {{ persist?: boolean, silent?: boolean, fadeMs?: number }} [opts]
     */
    function setBgNoise(enable, { persist = true, silent = false, fadeMs = 1400 } = {}) {
      if (!enable && !disablingAllAmbient && s.bgNoiseOn) captureAmbientSet();
      s.bgNoiseOn = Boolean(enable);
      if (s.bgNoiseOn) keepaliveSleepSuppressed = false;
      document.body.classList.toggle('noise-on', s.bgNoiseOn);
      if (persist) ctx.library.savePrefs();
      clearTimeout(bgNoiseStopTimer);
      bgNoiseStopTimer = undefined;

      if (s.bgNoiseOn) {
        try {
          const audioCtx = getSharedAudioCtx();
          if (!audioCtx) { s.bgNoiseOn = false; document.body.classList.remove('noise-on'); return; }
          let isNew = false;
          if (!bgNoiseSrc || !bgNoiseGain) {
            isNew = true;
            const sampleRate = audioCtx.sampleRate;
            const length = sampleRate * 4;
            const buf = audioCtx.createBuffer(2, length, sampleRate);
            for (let ch = 0; ch < 2; ch++) {
              const data = buf.getChannelData(ch);
              let b0 = 0, b1 = 0, b2 = 0;
              for (let i = 0; i < length; i++) {
                const white = Math.random() * 2 - 1;
                b0 = 0.997 * b0 + white * 0.029;
                b1 = 0.985 * b1 + white * 0.032;
                b2 = 0.950 * b2 + white * 0.048;
                data[i] = clamp((b0 + b1 + b2 + white * 0.05) * 0.28, -1, 1);
              }
            }
            const src = audioCtx.createBufferSource();
            src.buffer = buf;
            src.loop = true;

            const filter = audioCtx.createBiquadFilter();
            filter.type = 'lowpass';
            filter.frequency.value = 1100;

            const gain = audioCtx.createGain();
            gain.gain.value = 0.0001;
            gain.gain.setValueAtTime(0.0001, audioCtx.currentTime);

            src.connect(filter);
            filter.connect(gain);
            gain.connect(audioCtx.destination);
            src.start();

            bgNoiseSrc = src;
            bgNoiseGain = gain;
          }
          if (ambientExternallyMuted && persist) {
            ambientPausedSource = null;
            applyAmbientMuteState(false, 200);
          }
          const scheduleRampIn = () => {
            if (!s.bgNoiseOn || !bgNoiseGain || !chimeAudioCtx) return;
            const now = chimeAudioCtx.currentTime;
            const startGain = isNew ? 0.0001 : Math.max(0.0001, bgNoiseGain.gain.value);
            const targetGain = isAmbientGainSuppressed() ? 0 : Math.max(0.0002, getBgNoiseTargetGain());
            bgNoiseGain.gain.cancelScheduledValues(now);
            bgNoiseGain.gain.setValueAtTime(startGain, now);
            bgNoiseGain.gain.setTargetAtTime(targetGain, now, 0.55);
          };
          if (audioCtx.state === 'suspended') {
            audioCtx.resume().then(scheduleRampIn).catch(() => {});
          } else {
            scheduleRampIn();
          }
          captureAmbientSet();
          syncAmbientKeepalive({ userAction: persist });
          if (!silent) showToast(`Noise: ON (${Math.round(s.bgNoiseVol * 100)}%)`);
        } catch {
          s.bgNoiseOn = false;
          document.body.classList.remove('noise-on');
          syncAmbientKeepalive();
        }
        return;
      }

      syncAmbientKeepalive();
      const offMs = Math.max(50, Number(fadeMs) || 1400);
      if (bgNoiseGain && chimeAudioCtx) {
        try {
          const now = chimeAudioCtx.currentTime;
          const curG = Math.max(0.0001, bgNoiseGain.gain.value);
          bgNoiseGain.gain.cancelScheduledValues(now);
          bgNoiseGain.gain.setValueAtTime(curG, now);
          bgNoiseGain.gain.setTargetAtTime(0.0001, now, (offMs / 1000) * 0.25);
        } catch {}
      }
      bgNoiseStopTimer = window.setTimeout(() => {
        bgNoiseStopTimer = undefined;
        if (s.bgNoiseOn) return;
        try { bgNoiseSrc?.stop(); } catch {}
        bgNoiseSrc = null;
        bgNoiseGain = null;
      }, offMs + 50);
      if (!silent) showToast('Noise: OFF');
    }

    /** @param {boolean} isFullHour */
    function playChimeSound(isFullHour) {
      try {
        const audioCtx = getSharedAudioCtx();
        if (!audioCtx) return;

        const now = audioCtx.currentTime + 0.08;
        const gainScale = Math.max(0.08, s.curVolume * 0.22);
        const seq = isFullHour
          ? [
              { f: 392.0, at: 0 },
              { f: 523.25, at: 0.48 },
              { f: 659.25, at: 0.96 },
              { f: 587.33, at: 1.56 },
              { f: 523.25, at: 2.08 }
            ]
          : [
              { f: 392.0, at: 0 },
              { f: 523.25, at: 0.45 },
              { f: 659.25, at: 0.9 }
            ];

        seq.forEach(({ f, at }, i) => {
          const t = now + at;
          const decay = i === seq.length - 1 ? 2.6 : 1.75;
          const osc1 = audioCtx.createOscillator();
          const osc2 = audioCtx.createOscillator();
          const g = audioCtx.createGain();
          const g2 = audioCtx.createGain();

          osc1.type = 'sine';
          osc1.frequency.setValueAtTime(f, t);
          osc2.type = 'triangle';
          osc2.frequency.setValueAtTime(f * 2, t);

          g.gain.setValueAtTime(0.0001, t);
          g.gain.linearRampToValueAtTime(gainScale, t + 0.06);
          g.gain.exponentialRampToValueAtTime(0.0001, t + decay);

          g2.gain.setValueAtTime(0.0001, t);
          g2.gain.linearRampToValueAtTime(gainScale * 0.1, t + 0.05);
          g2.gain.exponentialRampToValueAtTime(0.0001, t + decay * 0.55);

          osc1.connect(g);
          osc2.connect(g2);
          g2.connect(g);
          g.connect(audioCtx.destination);

          osc1.start(t);
          osc2.start(t);
          osc1.stop(t + decay + 0.05);
          osc2.stop(t + decay * 0.6);
        });
      } catch {}
    }

    /** @param {boolean} isFullHour */
    function runChimeAudioSequence(isFullHour) {
      clearTimeout(duckRestoreTimer);
      clearTimeout(chimeSoundTimer);
      const isPlayingMusic = Boolean(el.audio.src && !el.audio.paused && s.curVolume > 0.01);
      const fadeOutMs = isPlayingMusic ? 1400 : 0;
      const chimeTailMs = isFullHour ? 3800 : 2500;

      if (isPlayingMusic) {
        rampAudioVolume(el.audio.volume, 0, fadeOutMs);
      }

      chimeSoundTimer = window.setTimeout(() => {
        chimeSoundTimer = undefined;
        if (isPlayingMusic) {
          clearInterval(duckTimer);
          duckTimer = undefined;
          el.audio.volume = 0;
        }
        playChimeSound(isFullHour);
      }, fadeOutMs + 80);

      if (isPlayingMusic) {
        duckRestoreTimer = window.setTimeout(() => {
          duckRestoreTimer = undefined;
          rampAudioVolume(el.audio.volume, s.curVolume, 1500);
        }, fadeOutMs + chimeTailMs);
      }
    }

    function clearSheetChimeTimer() {
      clearTimeout(chimeHideTimer);
      chimeHideTimer = undefined;
    }

    /**
     * @param {Node} node
     * @param {number} visMs
     */
    function showSheetOverlay(node, visMs) {
      clearTimeout(chimeHideTimer);
      el.sheetBtn.classList.add('chime');
      el.chevron.replaceChildren(node);
      chimeHideTimer = window.setTimeout(clearSheetChime, visMs);
    }

    function clearSheetChime() {
      clearSheetChimeTimer();
      if (ctx.timers?.isStopwatchRunning()) {
        ctx.timers.renderStopwatchRunning();
        return;
      }
      if (!el.sheetBtn.classList.contains('chime')) return;
      el.sheetBtn.classList.remove('chime');
      el.chevron.innerHTML = s.minimalView ? ICONS.up : ICONS.down;
    }

    /**
     * @param {Date} date
     * @param {number} visMs
     */
    function showSheetClock(date, visMs) {
      clearTimeout(chimeHideTimer);
      const { hh, mm } = formatLocalClockParts(date);
      el.sheetBtn.classList.add('chime');
      const clockEl = document.createElement('span');
      clockEl.className = 'sheet-chime-clock';
      clockEl.style.animationDuration = `${visMs}ms`;
      const hEl = document.createElement('span');
      hEl.textContent = hh;
      const cEl = document.createElement('span');
      cEl.className = 'sheet-chime-colon';
      cEl.textContent = ':';
      const mEl = document.createElement('span');
      mEl.textContent = mm;
      clockEl.append(hEl, cEl, mEl);
      el.chevron.replaceChildren(clockEl);
      chimeHideTimer = window.setTimeout(clearSheetChime, visMs);
    }

    /**
     * @param {string} mainText
     * @param {{ visMs: number, unit?: string, counting?: boolean }} opts
     */
    function showSheetPulse(mainText, { visMs, unit = '', counting = false }) {
      clearTimeout(chimeHideTimer);
      el.sheetBtn.classList.add('chime');
      const wrap = document.createElement('span');
      wrap.className = counting ? 'sheet-pulse-readout counting' : 'sheet-pulse-readout';
      if (!counting) wrap.style.animationDuration = `${visMs}ms`;
      const mainEl = document.createElement('span');
      mainEl.textContent = mainText;
      wrap.append(mainEl);
      if (unit) {
        const unitEl = document.createElement('span');
        unitEl.className = 'sheet-pulse-unit';
        unitEl.textContent = unit;
        wrap.append(unitEl);
      }
      el.chevron.replaceChildren(wrap);
      chimeHideTimer = window.setTimeout(clearSheetChime, visMs);
    }

    /** @param {number} tapMs */
    function handleBgTap(tapMs) {
      if (tapMs < pulseCooldownUntil) return;
      if (pulseTaps.length && (tapMs - pulseTaps[pulseTaps.length - 1]) > PULSE_RESET_MS) {
        pulseTaps = [];
      }
      pulseTaps.push(tapMs);
      if (pulseTaps.length >= PULSE_TARGET) {
        const bpm = computeTapBpm(pulseTaps);
        pulseTaps = [];
        pulseCooldownUntil = performance.now() + PULSE_COOLDOWN_MS;
        if (bpm > 0) showSheetPulse(`♥ ${bpm}`, { visMs: 6000, unit: 'bpm' });
        return;
      }
      if (pulseTaps.length >= 3) {
        showSheetPulse(`♥ ${pulseTaps.length}/${PULSE_TARGET}`, { visMs: 2500, counting: true });
        return;
      }
      showSheetClock(new Date(), 4500);
    }

    /**
     * @param {boolean} [force]
     * @param {boolean | null} [forceFullHour]
     */
    function triggerHalfHourChime(force = false, forceFullHour = null) {
      let suppressChime = s.sleepWaitReturn;
      if (!force && !s.chimeOn || suppressChime) return;
      if (!el.launcher.classList.contains('hidden')) return;
      const now = new Date();
      const isFullHour = forceFullHour !== null ? forceFullHour : now.getMinutes() === 0;
      const displayDate = (forceFullHour === true && now.getMinutes() === 59) ? new Date(now.getTime() + 60000) : new Date(now.getTime());
      if (forceFullHour === true) displayDate.setMinutes(0, 0, 0);
      else if (forceFullHour === false) displayDate.setMinutes(30, 0, 0);
      const visMs = isFullHour ? 8200 : 7000;
      showSheetClock(displayDate, visMs);
      runChimeAudioSequence(isFullHour);
    }

    function scheduleHalfHourChime() {
      clearTimeout(chimeNextTimer);
      const now = new Date();
      const mins = now.getMinutes();
      const nextMin = mins < 30 ? 30 : 60;
      const targetIsFullHour = nextMin === 60;
      const delayMs = ((nextMin - mins) * 60 - now.getSeconds()) * 1000 - now.getMilliseconds() + 50;
      chimeNextTimer = window.setTimeout(() => {
        triggerHalfHourChime(false, targetIsFullHour);
        scheduleHalfHourChime();
      }, Math.max(1000, delayMs));
    }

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
      if (!chimeAudioCtx || !spatialDryGain) return;
      const now = chimeAudioCtx.currentTime;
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
      if (spatialDryPanner && chimeAudioCtx) {
        spatialDryPanner.pan.setTargetAtTime(next, chimeAudioCtx.currentTime, 0.02);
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
        if (spatialDryPanner && chimeAudioCtx) {
          spatialDryPanner.pan.setTargetAtTime(Number(s.audioBalance) || 0, chimeAudioCtx.currentTime, 0.02);
        }
      }
    }

    function cycleSpatialMode() {
      setSpatialMode(((s.spatialMode || 0) + 1) % 3, true, true);
    }

    return {
      formatLocalClockParts,
      cancelAudioDuck,
      rampAudioVolume,
      getSharedAudioCtx,
      syncBgNoiseVolume,
      setBgNoiseVolume,
      setBgNoise,
      setAmbient,
      setAmbientVolume,
      markLocalMainPause,
      primeAmbientKeepalive,
      prepareAmbientKeepalive,
      beginTrackSwitchAmbientFade,
      endTrackSwitchAmbientFade,
      stopAmbientKeepalive,
      onMainAudioPlay,
      onMainAudioPlaying,
      onMainAudioPause,
      isAmbientKeepalivePlaying,
      isAmbientPausedViaKeepalive,
      pauseAmbientKeepaliveExternal,
      resumeAmbientKeepalive,
      disableAllAmbient,
      onChimeChange,
      suppressKeepaliveForSleep,
      toggleAmbientFromHeadset,
      runChimeAudioSequence,
      clearSheetChime,
      clearSheetChimeTimer,
      showSheetOverlay,
      isSheetChimeActive: () => chimeHideTimer !== undefined,
      showSheetPulse,
      handleBgTap,
      resetPulseTaps: () => { pulseTaps = []; },
      triggerHalfHourChime,
      scheduleHalfHourChime,
      setSpatialMode,
      cycleSpatialMode,
      setAudioBalance,
      formatBalanceLabel,
      resumeSpatialIfActive,
      updateSpatialUI
    };
  }

  ns.sound = { createSoundController };
})();
