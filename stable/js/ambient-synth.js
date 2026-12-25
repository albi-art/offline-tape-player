// @ts-check
(() => {
  'use strict';

  const ns = /** @type {any} */ (window).TapeBeta = /** @type {any} */ (window).TapeBeta || {};
  const { clamp } = ns.utils;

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
  function createNoiseBuffer(audioCtx) {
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
    return buf;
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

  ns.ambientSynth = { createSilentWavUrl, createBiquad, createNoiseBuffer, createPurrBuffer, createFireBuffer };
})();
