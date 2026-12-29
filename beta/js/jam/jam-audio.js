// @ts-check
(() => {
  'use strict';

  const ns = /** @type {any} */ (window).TapeBeta = /** @type {any} */ (window).TapeBeta || {};

  const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

  const JAM_KEYS = [
    { id: 'F#m', label: 'A (F#m)', semitones: -3 },
    { id: 'Am', label: 'C (Am)', semitones: 0 },
    { id: 'C#m', label: 'E (C#m)', semitones: 4 }
  ];

  // Symmetric 10-note Am pentatonic layout (2 full octaves)
  const GLUCOPHONE_BASE_PETALS = [
    { idx: 0, midi: 57, degree: '6', octaveShift: -1, angleDeg: 108, keyCode: 'Digit1', keyLabel: '1' },
    { idx: 1, midi: 60, degree: '1', octaveShift: 0,  angleDeg: 72,  keyCode: 'Digit0', keyLabel: '0' },
    { idx: 2, midi: 62, degree: '2', octaveShift: 0,  angleDeg: 144, keyCode: 'Digit2', keyLabel: '2' },
    { idx: 3, midi: 64, degree: '3', octaveShift: 0,  angleDeg: 36,  keyCode: 'Digit9', keyLabel: '9' },
    { idx: 4, midi: 67, degree: '5', octaveShift: 0,  angleDeg: 180, keyCode: 'Digit3', keyLabel: '3' },
    { idx: 5, midi: 69, degree: '6', octaveShift: 0,  angleDeg: 0,   keyCode: 'Digit8', keyLabel: '8' },
    { idx: 6, midi: 72, degree: '1', octaveShift: 1,  angleDeg: 216, keyCode: 'Digit4', keyLabel: '4' },
    { idx: 7, midi: 74, degree: '2', octaveShift: 1,  angleDeg: 324, keyCode: 'Digit7', keyLabel: '7' },
    { idx: 8, midi: 76, degree: '3', octaveShift: 1,  angleDeg: 252, keyCode: 'Digit5', keyLabel: '5' },
    { idx: 9, midi: 79, degree: '5', octaveShift: 1,  angleDeg: 288, keyCode: 'Digit6', keyLabel: '6' }
  ];

  /** @param {number} degreeNum */
  function chordToneForDegree(degreeNum) {
    const idx = Math.max(0, Math.min(5, Math.round(degreeNum) - 1));
    const bgAlpha = [0.10, 0.17, 0.25, 0.33, 0.41, 0.50][idx];
    const borderAlpha = [0.24, 0.35, 0.47, 0.60, 0.73, 0.86][idx];
    const colorAlpha = [0.65, 0.72, 0.79, 0.86, 0.93, 1][idx];
    return {
      color: `rgba(var(--accent-hi-rgb), ${colorAlpha})`,
      bg: `rgba(var(--accent-hi-rgb), ${bgAlpha})`,
      border: `rgba(var(--accent-hi-rgb), ${borderAlpha})`
    };
  }

  const JAM_CHORDS = [
    { id: 'III', degree: '1', degreeNum: 1, quality: '',  baseBass: 48, baseVoicing: [52, 55, 60, 64], names: { Am: 'C', 'C#m': 'E', 'F#m': 'A' }, ...chordToneForDegree(1) },
    { id: 'VII', degree: '5', degreeNum: 5, quality: '',  baseBass: 43, baseVoicing: [50, 55, 59, 62], names: { Am: 'G', 'C#m': 'B', 'F#m': 'E' }, ...chordToneForDegree(5) },
    { id: 'i',   degree: '6m', degreeNum: 6, quality: 'm', baseBass: 45, baseVoicing: [52, 57, 60, 64], names: { Am: 'Am', 'C#m': 'C#m', 'F#m': 'F#m' }, ...chordToneForDegree(6) },
    { id: 'VI',  degree: '4', degreeNum: 4, quality: '',  baseBass: 41, baseVoicing: [53, 57, 60, 65], names: { Am: 'F', 'C#m': 'A', 'F#m': 'D' }, ...chordToneForDegree(4) },
    { id: 'V7',  degree: '3\u2077', degreeNum: 3, quality: '7', baseBass: 40, baseVoicing: [52, 56, 59, 62], names: { Am: 'E7', 'C#m': 'G#7', 'F#m': 'C#7' }, ...chordToneForDegree(3) },
    { id: 'IV7', degree: '2\u2077', degreeNum: 2, quality: '7', baseBass: 50, baseVoicing: [50, 54, 57, 60], names: { Am: 'D7', 'C#m': 'F#7', 'F#m': 'B7' }, ...chordToneForDegree(2) },
    { id: 'ivm', degree: '4m', degreeNum: 4, quality: 'm', baseBass: 41, baseVoicing: [53, 56, 60, 65], names: { Am: 'Fm', 'C#m': 'Am', 'F#m': 'Dm' }, ...chordToneForDegree(4) },
    { id: 'ii',  degree: '2m', degreeNum: 2, quality: 'm', baseBass: 50, baseVoicing: [50, 53, 57, 62], names: { Am: 'Dm', 'C#m': 'F#m', 'F#m': 'Bm' }, ...chordToneForDegree(2) }
  ];

  // Three radio-logic percussion solo instruments (one active at a time or off)
  const MELODY_TIMBRES = [
    { id: 'glucophone', label: 'Glucophone' },
    { id: 'xylophone', label: 'Xylophone' },
    { id: 'random', label: 'Random Timbre' }
  ];

  const RANDOM_TIMBRE_NAMES = ['Kalimba', 'Glass Bell', 'Warm Rhodes', 'Wood Marimba', 'Soft Harp', 'Crystal Chime'];
  const DEFAULT_RANDOM_TIMBRE = {
    name: 'Kalimba',
    wave: 'sine',
    ov1Ratio: 2.0,
    ov1Gain: 0.16,
    ov1Decay: 0.18,
    ov2Ratio: 3.0,
    ov2Gain: 0.06,
    ov2Decay: 0.06,
    attack: 0.006,
    decay: 0.62,
    noiseFreq: 2100,
    noiseGain: 0.04,
    reverbSend: 0.30,
    pan: 0.08,
    lpFreq: 3400
  };

  /**
   * Generate a musical, always-pleasant procedural percussion timbre within safe harmonic bounds.
   * @param {() => number} [randFn]
   */
  function generateRandomTimbre(randFn = Math.random) {
    const r = typeof randFn === 'function' ? randFn : Math.random;
    const ov1Pool = [1.5, 2.0, 2.76, 3.0, 4.0];
    const ov2Pool = [2.0, 3.0, 3.98, 5.0];
    const pick = (/** @type {any[]} */ arr) => arr[Math.floor(r() * arr.length) % arr.length];
    const wave = r() < 0.62 ? 'sine' : 'triangle';
    const ov1Ratio = pick(ov1Pool);
    const ov2Ratio = pick(ov2Pool);
    const attack = Number((0.003 + r() * 0.015).toFixed(4));
    const decay = Number((0.28 + r() * 0.74).toFixed(3));
    const ov1Gain = Number((0.08 + r() * 0.20).toFixed(3));
    const ov1Decay = Number((0.04 + r() * Math.min(0.34, decay * 0.6)).toFixed(3));
    const ov2Gain = Number((0.03 + r() * 0.09).toFixed(3));
    const ov2Decay = Number((0.02 + r() * 0.08).toFixed(3));
    const noiseFreq = Math.round(1200 + r() * 2400);
    const noiseGain = Number((0.02 + r() * 0.05).toFixed(3));
    const reverbSend = Number((0.20 + r() * 0.24).toFixed(2));
    const pan = Number((-0.18 + r() * 0.40).toFixed(2));
    const lpFreq = Math.round(1900 + r() * 3300);
    const name = ov1Ratio === 4.0
      ? 'Crystal Chime'
      : ov1Ratio === 2.76
        ? 'Glass Bell'
        : wave === 'triangle'
          ? (decay < 0.5 ? 'Wood Marimba' : 'Warm Rhodes')
          : (decay > 0.68 ? 'Soft Harp' : pick(RANDOM_TIMBRE_NAMES));
    return { name, wave, ov1Ratio, ov1Gain, ov1Decay, ov2Ratio, ov2Gain, ov2Decay, attack, decay, noiseFreq, noiseGain, reverbSend, pan, lpFreq };
  }

  const DRUM_PRESETS = [
    { id: 'off', label: 'Off' },
    { id: 'shaker', label: 'Shaker' },
    { id: 'kick-shaker', label: 'Kick + Shaker' },
    { id: 'beat', label: 'Beat' }
  ];

  const RHYTHM_PATTERNS = [
    { id: 'straight', label: 'Straight', steps: 16 },
    { id: 'syncopated', label: 'Syncopated', steps: 16 },
    { id: 'triplet', label: 'Triplet', steps: 12 },
    { id: 'reggae', label: 'Reggae', steps: 16 }
  ];

  const ACCOMP_TIMBRES = [
    { id: 'hammond', label: 'Hammond' }
  ];

  // Four geometric chord progression presets: off -> ○ -> □ -> ◇ -> ⬭ -> off
  const CHORD_PRESETS = [
    { id: 'circle', label: '○ · 1 · 6m · 4 · 5', chords: ['III', 'i', 'VI', 'VII'] },
    { id: 'square', label: '□ · 1 · 5 · 6m · 4', chords: ['III', 'VII', 'i', 'VI'] },
    { id: 'diamond', label: '◇ · 4 · 3\u2077 · 6m · 2\u2077', chords: ['VI', 'V7', 'i', 'IV7'] },
    { id: 'oval', label: '⬭ · 4 · 5 · 6m · 6m', chords: ['VI', 'VII', 'i', 'i'] }
  ];
  const ACCOMP_PRESETS = CHORD_PRESETS;

  const BASS_PATTERN_MODES = [
    { id: 'drone', label: 'Drone' },
    { id: 'groove', label: 'Groove' },
    { id: 'octave', label: 'Octave' }
  ];

  const ACCOMP_PATTERNS = [
    { id: 'pad', label: 'Pad' },
    { id: 'pulse', label: 'Pulse' },
    { id: 'arp', label: 'Arp' }
  ];

  const ARP_NOTE_ORDER = [0, 1, 2, 3, 2, 1];

  const SPATIAL_MODES = [
    { id: 0, key: 'off', label: 'Spatial: Off' },
    { id: 1, key: 'speakers', label: 'Spatial: Speakers' },
    { id: 2, key: 'headphones', label: 'Spatial: Headphones' }
  ];

  /** @param {string} keyId */
  function findKey(keyId) {
    return JAM_KEYS.find((k) => k.id === keyId) || JAM_KEYS.find((k) => k.id === 'Am') || JAM_KEYS[0];
  }

  /** @param {number} midi */
  function midiToFreq(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  /** @param {number} midi */
  function midiToNoteName(midi) {
    const rounded = Math.round(midi);
    const note = NOTE_NAMES[((rounded % 12) + 12) % 12];
    const oct = Math.floor(rounded / 12) - 1;
    return `${note}${oct}`;
  }

  /** @param {string} keyId */
  function getTransposedPetals(keyId) {
    const key = findKey(keyId);
    return GLUCOPHONE_BASE_PETALS.map((p) => {
      const midi = p.midi + key.semitones;
      const label = p.octaveShift > 0 ? `${p.degree}˙` : (p.octaveShift < 0 ? `${p.degree}.` : p.degree);
      return {
        idx: p.idx,
        midi,
        freq: midiToFreq(midi),
        degree: p.degree,
        octaveShift: p.octaveShift,
        label,
        angleDeg: p.angleDeg,
        keyCode: p.keyCode,
        keyLabel: p.keyLabel,
        isRoot: p.idx === 6
      };
    });
  }

  /** @param {string} code */
  function getPetalIdxByKeyCode(code) {
    const found = GLUCOPHONE_BASE_PETALS.find((p) => p.keyCode === code);
    return found ? found.idx : -1;
  }

  /** @type {Map<string, any[]>} */
  const scaleNotesCache = new Map();
  /** @type {Map<string, any[]>} */
  const transposedChordsCache = new Map();
  /** @type {Map<string, Map<string, any>>} */
  const chordByIdCache = new Map();

  /**
   * Sorted pentatonic scale notes for the given key (low -> high MIDI), cached by keyId.
   * @param {string} keyId
   */
  function getScaleNotes(keyId) {
    const key = findKey(keyId);
    let cached = scaleNotesCache.get(key.id);
    if (!cached) {
      cached = getTransposedPetals(key.id)
        .map((p) => ({ midi: p.midi, degree: p.degree, octaveShift: p.octaveShift, label: p.label }))
        .sort((a, b) => a.midi - b.midi);
      scaleNotesCache.set(key.id, cached);
    }
    return cached;
  }

  /** @param {string} keyId */
  function getTransposedChords(keyId) {
    const key = findKey(keyId);
    let cached = transposedChordsCache.get(key.id);
    if (!cached) {
      cached = JAM_CHORDS.map((c) => ({
        id: c.id,
        quality: c.quality,
        degreeNum: c.degreeNum,
        name: c.degree,
        bassMidi: c.baseBass + key.semitones,
        voicingMidi: c.baseVoicing.map((m) => m + key.semitones),
        color: c.color,
        bg: c.bg,
        border: c.border
      }));
      transposedChordsCache.set(key.id, cached);
      const byId = new Map();
      for (const ch of cached) byId.set(ch.id, ch);
      chordByIdCache.set(key.id, byId);
    }
    return cached;
  }

  /**
   * @param {string} keyId
   * @param {string | null | undefined} chordId
   */
  function getChordById(keyId, chordId) {
    if (!chordId) return null;
    const key = findKey(keyId);
    let byId = chordByIdCache.get(key.id);
    if (!byId) {
      getTransposedChords(key.id);
      byId = chordByIdCache.get(key.id);
    }
    return byId?.get(chordId) || null;
  }

  /** @param {string} patternId */
  function getStepsPerBar(patternId) {
    const found = RHYTHM_PATTERNS.find((p) => p.id === patternId);
    return found ? found.steps : 16;
  }

  /**
   * Calculate tap-tempo BPM from recent timestamps (ms).
   * @param {number[]} taps
   * @param {{ minBpm?: number, maxBpm?: number, resetMs?: number }} [opts]
   * @returns {number | null}
   */
  function computeTapTempoBpm(taps, { minBpm = 40, maxBpm = 160, resetMs = 2000 } = {}) {
    if (!Array.isArray(taps) || taps.length < 2) return null;
    const clean = [];
    for (let i = taps.length - 1; i >= 0; i--) {
      const t = taps[i];
      if (typeof t !== 'number' || !Number.isFinite(t)) continue;
      if (clean.length === 0) {
        clean.unshift(t);
      } else {
        const gap = clean[0] - t;
        if (gap > resetMs || gap <= 0) break;
        clean.unshift(t);
        if (clean.length >= 5) break;
      }
    }
    if (clean.length < 2) return null;
    const intervals = [];
    for (let i = 1; i < clean.length; i++) {
      intervals.push(clean[i] - clean[i - 1]);
    }
    let avgMs = 0;
    if (intervals.length >= 4) {
      const sorted = [...intervals].sort((a, b) => a - b);
      const trimmed = sorted.slice(1, -1);
      avgMs = trimmed.reduce((acc, v) => acc + v, 0) / trimmed.length;
    } else {
      avgMs = intervals.reduce((acc, v) => acc + v, 0) / intervals.length;
    }
    if (avgMs <= 0) return null;
    const raw = Math.round(60000 / avgMs);
    return Math.max(minBpm, Math.min(maxBpm, raw));
  }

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
   * Map X coordinate [0..1] to motif density threshold [0.24..1.0].
   * @param {number} x
   */
  function getAutoSoloDensity(x) {
    const cx = Math.max(0, Math.min(1, Number.isFinite(Number(x)) ? Number(x) : 0.5));
    return 0.24 + cx * 0.76;
  }

  /**
   * 12 curated, recognizable handpan / kalimba / marimba motif archetypes (original / folk-inspired).
   * Tuple: [step, degOffset, priority, vel, durSteps]
   * Priorities span skeleton (<=0.23), melodic body (0.28..0.66), and sparkle (0.72..0.95) tiers for X/Y shaping.
   */
  const SOLO_MOTIF_LIBRARY = [
    {
      id: 'hang-332', name: 'Hang 3-3-2',
      events16: [[0,0,0.08,0.88,3],[3,2,0.18,0.82,3],[6,1,0.14,0.84,2],[8,0,0.34,0.78,3],[11,3,0.48,0.76,3],[14,2,0.62,0.74,2],[2,-1,0.78,0.62,1],[10,1,0.86,0.64,1]],
      events12: [[0,0,0.08,0.88,3],[3,2,0.18,0.82,2],[5,1,0.42,0.74,2],[6,0,0.14,0.84,3],[9,3,0.52,0.76,3],[11,2,0.80,0.64,1]]
    },
    {
      id: 'rain-cascade', name: 'Rain Cascade',
      events16: [[0,3,0.08,0.86,2],[2,2,0.36,0.76,2],[4,1,0.16,0.80,2],[6,0,0.44,0.74,2],[8,-1,0.20,0.78,2],[10,-2,0.56,0.72,2],[12,-1,0.64,0.70,2],[14,0,0.84,0.64,2]],
      events12: [[0,3,0.08,0.86,2],[2,2,0.36,0.76,2],[4,1,0.16,0.80,2],[6,0,0.20,0.78,2],[8,-1,0.52,0.72,2],[10,-2,0.78,0.64,2]]
    },
    {
      id: 'call-answer', name: 'Call & Answer',
      events16: [[0,0,0.08,0.86,2],[2,1,0.34,0.78,2],[4,2,0.18,0.82,4],[8,3,0.12,0.84,2],[10,2,0.48,0.76,2],[12,1,0.58,0.74,2],[14,0,0.80,0.66,2],[7,1,0.90,0.58,1]],
      events12: [[0,0,0.08,0.86,2],[2,1,0.38,0.76,2],[4,2,0.18,0.82,2],[6,3,0.12,0.84,2],[8,2,0.52,0.74,2],[10,0,0.76,0.66,2]]
    },
    {
      id: 'lullaby-sway', name: 'Lullaby Sway',
      events16: [[0,0,0.08,0.84,4],[4,2,0.32,0.76,4],[8,1,0.16,0.80,4],[12,-1,0.44,0.72,4],[6,3,0.76,0.62,2],[14,0,0.86,0.60,2]],
      events12: [[0,0,0.08,0.84,3],[3,2,0.18,0.78,3],[6,1,0.36,0.74,3],[9,-1,0.52,0.72,3],[5,3,0.78,0.60,1],[11,0,0.88,0.60,1]]
    },
    {
      id: 'kalimba-bounce', name: 'Kalimba Bounce',
      events16: [[0,0,0.08,0.88,2],[2,2,0.40,0.76,2],[3,1,0.82,0.62,1],[4,3,0.18,0.82,2],[6,2,0.52,0.74,2],[8,0,0.14,0.84,2],[10,1,0.46,0.76,2],[12,2,0.62,0.74,2],[14,1,0.88,0.62,2]],
      events12: [[0,0,0.08,0.88,2],[2,2,0.40,0.76,1],[3,3,0.18,0.82,3],[6,0,0.14,0.84,2],[8,1,0.52,0.74,2],[10,2,0.82,0.64,2]]
    },
    {
      id: 'rising-arp', name: 'Rising Arp',
      events16: [[0,-2,0.08,0.84,2],[2,-1,0.32,0.74,2],[4,0,0.16,0.80,2],[6,1,0.44,0.74,2],[8,2,0.20,0.82,2],[10,3,0.56,0.78,2],[12,2,0.64,0.72,2],[14,0,0.82,0.66,2]],
      events12: [[0,-2,0.08,0.84,2],[2,-1,0.32,0.74,2],[4,0,0.16,0.80,2],[6,1,0.44,0.76,2],[8,2,0.20,0.82,2],[10,3,0.76,0.70,2]]
    },
    {
      id: 'zen-bell', name: 'Zen Bell',
      events16: [[0,0,0.06,0.90,4],[6,2,0.18,0.80,4],[12,-1,0.38,0.74,4],[3,1,0.60,0.66,2],[9,3,0.78,0.62,2],[14,0,0.90,0.58,2]],
      events12: [[0,0,0.06,0.90,4],[4,2,0.18,0.80,4],[8,-1,0.42,0.74,4],[2,1,0.74,0.62,2],[10,0,0.88,0.58,2]]
    },
    {
      id: 'synco-hook', name: 'Synco Hook',
      events16: [[0,0,0.08,0.88,2],[3,1,0.18,0.82,3],[6,2,0.14,0.84,2],[10,1,0.38,0.78,2],[12,3,0.54,0.76,2],[14,2,0.66,0.72,2],[5,0,0.82,0.60,1],[15,0,0.92,0.60,1]],
      events12: [[0,0,0.08,0.88,2],[2,1,0.36,0.78,2],[5,2,0.16,0.84,2],[8,1,0.52,0.76,2],[10,3,0.80,0.68,2]]
    },
    {
      id: 'marimba-wave', name: 'Marimba Wave',
      events16: [[0,0,0.08,0.86,2],[2,1,0.30,0.76,2],[4,2,0.16,0.80,2],[6,1,0.46,0.74,2],[8,0,0.20,0.82,2],[10,-1,0.54,0.72,2],[12,0,0.62,0.74,2],[14,1,0.80,0.66,2]],
      events12: [[0,0,0.08,0.86,2],[2,1,0.32,0.76,2],[4,2,0.16,0.80,2],[6,1,0.46,0.74,2],[8,0,0.20,0.82,2],[10,-1,0.78,0.66,2]]
    },
    {
      id: 'campfire-riff', name: 'Campfire Riff',
      events16: [[0,0,0.08,0.88,3],[4,0,0.32,0.76,2],[6,2,0.18,0.84,2],[8,3,0.44,0.78,2],[10,2,0.56,0.74,2],[12,1,0.22,0.80,2],[14,0,0.78,0.66,2],[11,1,0.90,0.58,1]],
      events12: [[0,0,0.08,0.88,3],[3,0,0.36,0.76,2],[5,2,0.18,0.84,2],[6,3,0.52,0.76,2],[8,2,0.22,0.80,2],[10,1,0.78,0.66,2]]
    },
    {
      id: 'starlight-pulse', name: 'Starlight Pulse',
      events16: [[0,1,0.08,0.84,2],[4,2,0.16,0.80,2],[8,3,0.22,0.82,2],[12,2,0.36,0.78,2],[2,0,0.52,0.70,2],[6,1,0.64,0.70,2],[10,1,0.78,0.64,2],[14,0,0.88,0.62,2]],
      events12: [[0,1,0.08,0.84,3],[3,2,0.16,0.80,3],[6,3,0.22,0.82,3],[9,2,0.42,0.76,3],[1,0,0.76,0.60,2],[7,1,0.86,0.60,2]]
    },
    {
      id: 'moon-walk', name: 'Moon Walk',
      events16: [[0,0,0.08,0.86,4],[4,-1,0.34,0.76,2],[6,0,0.18,0.82,2],[8,2,0.14,0.84,4],[12,1,0.48,0.76,2],[14,0,0.62,0.72,2],[3,1,0.78,0.60,1],[11,3,0.88,0.60,1]],
      events12: [[0,0,0.08,0.86,3],[3,-1,0.38,0.74,2],[5,0,0.18,0.82,1],[6,2,0.14,0.84,3],[9,1,0.56,0.74,2],[11,0,0.82,0.64,1]]
    }
  ];

  /**
   * Build a 2–4 bar motif from the curated 12-motif library with gentle A-A'-A-B tail cadence.
   * @param {number | string} indexOrId
   * @param {{ stepsPerBar?: number, loopBars?: number, beatsPerCell?: number, rhythmPattern?: string }} [opts]
   */
  function buildCuratedMotif(indexOrId, opts = {}) {
    const rhythmPattern = opts.rhythmPattern || 'straight';
    const stepsPerBar = Number.isFinite(Number(opts.stepsPerBar))
      ? Math.max(8, Math.round(Number(opts.stepsPerBar)))
      : getStepsPerBar(rhythmPattern);
    const loopBars = Number.isFinite(Number(opts.loopBars)) ? Math.max(1, Math.round(Number(opts.loopBars))) : 4;
    const beatsPerCell = opts.beatsPerCell === 4 ? 4 : 2;
    const barsInLoop = beatsPerCell === 4 ? loopBars : Math.max(2, Math.round(loopBars / 2));
    const totalSteps = barsInLoop * stepsPerBar;

    let motifIdx = 0;
    if (typeof indexOrId === 'string') {
      const found = SOLO_MOTIF_LIBRARY.findIndex((m) => m.id === indexOrId);
      motifIdx = found >= 0 ? found : 0;
    } else if (Number.isFinite(Number(indexOrId))) {
      const n = SOLO_MOTIF_LIBRARY.length;
      motifIdx = ((Math.round(Number(indexOrId)) % n) + n) % n;
    }
    const entry = SOLO_MOTIF_LIBRARY[motifIdx];
    const tuples = stepsPerBar === 12 ? entry.events12 : entry.events16;
    const basePhrase = tuples
      .map(([step, degOffset, priority, vel, durSteps]) => ({ step, degOffset, priority, vel, durSteps }))
      .sort((a, b) => a.step - b.step);

    /** @type {Array<{ step: number, degOffset: number, priority: number, vel: number, durSteps: number }>} */
    const events = [];
    for (let b = 0; b < barsInLoop; b++) {
      const offset = b * stepsPerBar;
      const isEcho = b === 1;
      const isTurn = b === barsInLoop - 1;
      for (let i = 0; i < basePhrase.length; i++) {
        const ev = basePhrase[i];
        let degOffset = ev.degOffset;
        let vel = ev.vel;
        let priority = ev.priority;
        if (isEcho && i === basePhrase.length - 1) {
          degOffset = Math.max(-3, Math.min(3, degOffset + (degOffset >= 0 ? -1 : 1)));
          vel = Math.max(0.52, vel * 0.94);
        } else if (isTurn && i >= basePhrase.length - 2) {
          degOffset = i === basePhrase.length - 1 ? 0 : (degOffset > 0 ? 1 : degOffset < 0 ? -1 : 0);
          priority = Math.max(0.16, priority - 0.06);
        }
        events.push({
          step: offset + ev.step,
          degOffset,
          priority: Number(priority.toFixed(3)),
          vel: Number(vel.toFixed(3)),
          durSteps: ev.durSteps
        });
      }
    }

    return {
      id: entry.id,
      name: entry.name,
      curated: true,
      motifIdx,
      barsInLoop,
      stepsPerBar,
      totalSteps,
      rhythmPattern,
      events
    };
  }

  /**
   * Generate a calm, memorable 2–4 bar solo motif with 3 priority tiers for gentle X/Y shaping.
   * @param {{ stepsPerBar?: number, loopBars?: number, beatsPerCell?: number, rhythmPattern?: string, randFn?: () => number, seed?: number }} [opts]
   */
  function generateSoloMotif(opts = {}) {
    const rand = typeof opts.randFn === 'function' ? opts.randFn : Math.random;
    const rhythmPattern = opts.rhythmPattern || 'straight';
    const stepsPerBar = Number.isFinite(Number(opts.stepsPerBar))
      ? Math.max(8, Math.round(Number(opts.stepsPerBar)))
      : getStepsPerBar(rhythmPattern);
    const loopBars = Number.isFinite(Number(opts.loopBars)) ? Math.max(1, Math.round(Number(opts.loopBars))) : 4;
    const beatsPerCell = opts.beatsPerCell === 4 ? 4 : 2;
    const barsInLoop = beatsPerCell === 4 ? loopBars : Math.max(2, Math.round(loopBars / 2));
    const totalSteps = barsInLoop * stepsPerBar;

    const isTriplet = stepsPerBar === 12;
    // Rhythmic anchor templates grouped by musical tier (skeleton / body / sparkle)
    const skeletonPool = isTriplet
      ? [[0, 6], [0, 9], [0, 4, 8]]
      : [[0, 8], [0, 6], [0, 10], [0, 4, 12]];
    const bodyPool = isTriplet
      ? [[3, 9], [2, 8], [3, 6, 10]]
      : [[4, 12], [3, 12], [4, 10], [6, 14], [2, 10]];
    const sparklePool = isTriplet
      ? [[5, 11], [2, 5, 11], [1, 7, 10]]
      : [[2, 14], [7, 15], [6, 11, 14], [3, 7, 14], [2, 7, 14]];

    /** @param {number[][]} pool */
    const pick = (pool) => pool[Math.floor(rand() * pool.length) % pool.length];
    const skelSlots = pick(skeletonPool);
    const bodySlots = pick(bodyPool);
    const spkSlots = pick(sparklePool);

    /** @type {Map<number, { step: number, priority: number }>} */
    const barSlots = new Map();
    const addTier = (/** @type {number[]} */ slots, /** @type {number} */ lo, /** @type {number} */ hi) => {
      for (const s of slots) {
        const clamped = Math.max(0, Math.min(stepsPerBar - 1, s));
        if (!barSlots.has(clamped)) {
          barSlots.set(clamped, { step: clamped, priority: lo + rand() * (hi - lo) });
        }
      }
    };
    addTier(skelSlots, 0.05, 0.23);
    addTier(bodySlots, 0.28, 0.66);
    addTier(spkSlots, 0.72, 0.96);

    const sortedSlots = Array.from(barSlots.values()).sort((a, b) => a.step - b.step);

    // Build hypnotic step-wise base phrase A (degree offsets -3..+3, anchored near 0)
    let curDeg = Math.round((rand() - 0.5) * 2);
    const basePhrase = sortedSlots.map((slot, idx) => {
      if (idx === 0) {
        curDeg = rand() < 0.65 ? 0 : (rand() < 0.5 ? 1 : -1);
      } else {
        const stepMag = rand() < 0.74 ? 1 : 2;
        const pull = curDeg > 1 ? -1 : curDeg < -1 ? 1 : (rand() < 0.5 ? 1 : -1);
        curDeg = Math.max(-3, Math.min(3, curDeg + pull * stepMag));
      }
      // Guarantee downbeat lands inside skeleton tier for clear looping pulse
      const priority = idx === 0 && slot.step === 0 ? Math.min(0.12, slot.priority) : slot.priority;
      const isStrong = slot.step === 0 || slot.step === Math.floor(stepsPerBar / 2);
      const vel = Math.max(0.56, Math.min(0.95, (isStrong ? 0.78 : 0.64) + rand() * 0.16));
      const nextStep = idx + 1 < sortedSlots.length ? sortedSlots[idx + 1].step : stepsPerBar;
      const durSteps = Math.max(1, Math.min(4, nextStep - slot.step));
      return {
        step: slot.step,
        degOffset: curDeg,
        priority: Number(priority.toFixed(3)),
        vel: Number(vel.toFixed(3)),
        durSteps
      };
    });

    // Expand A -> A–A' (2 bars) or A–A'–A–B (4 bars) for gentle looping variation
    /** @type {Array<{ step: number, degOffset: number, priority: number, vel: number, durSteps: number }>} */
    const events = [];
    for (let b = 0; b < barsInLoop; b++) {
      const offset = b * stepsPerBar;
      const isTurn = b === barsInLoop - 1;
      const isEcho = b === 1;
      for (let i = 0; i < basePhrase.length; i++) {
        const ev = basePhrase[i];
        let degOffset = ev.degOffset;
        let vel = ev.vel;
        let priority = ev.priority;
        if (isEcho && i === basePhrase.length - 1) {
          degOffset = Math.max(-3, Math.min(3, degOffset + (degOffset >= 0 ? -1 : 1)));
          vel = Math.max(0.52, vel * 0.94);
        } else if (isTurn && i >= basePhrase.length - 2) {
          // Gentle cadence resolving toward home degree 0
          degOffset = i === basePhrase.length - 1 ? 0 : (degOffset > 0 ? 1 : degOffset < 0 ? -1 : 0);
          priority = Math.max(0.18, priority - 0.08);
        } else if (b === 2 && i === 1) {
          degOffset = Math.max(-3, Math.min(3, degOffset + (rand() < 0.5 ? 1 : -1)));
        }
        events.push({
          step: offset + ev.step,
          degOffset,
          priority: Number(priority.toFixed(3)),
          vel: Number(vel.toFixed(3)),
          durSteps: ev.durSteps
        });
      }
    }

    const seed = Number.isFinite(Number(opts.seed))
      ? Number(opts.seed)
      : Math.floor(rand() * 0x7fffffff);

    return { id: 'random', name: 'Random', curated: false, seed, barsInLoop, stepsPerBar, totalSteps, rhythmPattern, events };
  }

  /**
   * Shape a solo motif using X (density / sparseness) and Y (register shift in key).
   * @param {{ events?: Array<{ step: number, degOffset: number, priority: number, vel: number, durSteps: number }> } | null | undefined} motif
   * @param {{ keyId?: string, x?: number, y?: number }} [opts]
   */
  function resolveMotifEvents(motif, opts = {}) {
    if (!motif || !Array.isArray(motif.events) || motif.events.length === 0) return [];
    const keyId = opts.keyId || 'Am';
    const scale = getScaleNotes(keyId);
    if (scale.length === 0) return [];
    const cx = Math.max(0, Math.min(1, Number.isFinite(Number(opts.x)) ? Number(opts.x) : 0.5));
    const cy = Math.max(0, Math.min(1, Number.isFinite(Number(opts.y)) ? Number(opts.y) : 0.5));
    const threshold = getAutoSoloDensity(cx);
    const span = Math.max(0, scale.length - 3);
    const baseIdx = Math.round(1 + cy * span);
    const maxIdx = scale.length - 1;
    const zenMode = Boolean(opts.zenMode);
    let zenRngState = (Math.floor(Number(opts.zenSeed)) || 1) >>> 0;
    const zenRand = () => {
      zenRngState = (Math.imul(zenRngState, 1664525) + 1013904223) >>> 0;
      return zenRngState / 4294967296;
    };

    /** @type {Array<{ step: number, noteIdx: number, midi: number, velocity: number, durSteps: number, rubatoSec?: number }>} */
    const candidates = [];
    for (const ev of motif.events) {
      if (ev.priority > threshold) continue;
      // Gently taper notes that just crossed the X density threshold
      const edgeDist = threshold - ev.priority;
      const edgeMul = edgeDist < 0.1 ? 0.72 + (edgeDist / 0.1) * 0.28 : 1;
      const noteIdx = Math.max(0, Math.min(maxIdx, baseIdx + ev.degOffset));
      const velocity = Math.max(0.25, Math.min(1, ev.vel * edgeMul));
      candidates.push({
        step: ev.step,
        noteIdx,
        midi: scale[noteIdx].midi,
        velocity: Number(velocity.toFixed(3)),
        durSteps: ev.durSteps || 2,
        priority: ev.priority
      });
    }
    if (!zenMode) return candidates;
    const minKeep = Math.min(3, candidates.length);
    const out = [];
    for (const c of candidates) {
      const isAnchor = (c.priority ?? 0) <= 0.22;
      if (!isAnchor && zenRand() < 0.35) continue;
      out.push({
        step: c.step,
        noteIdx: c.noteIdx,
        midi: c.midi,
        velocity: Number((c.velocity * 0.9).toFixed(3)),
        durSteps: c.durSteps,
        rubatoSec: Number((zenRand() * 0.032).toFixed(4))
      });
    }
    if (out.length < minKeep) {
      const sorted = [...candidates].sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0));
      for (const c of sorted) {
        if (out.length >= minKeep) break;
        if (out.some((o) => o.step === c.step && o.midi === c.midi)) continue;
        out.push({
          step: c.step,
          noteIdx: c.noteIdx,
          midi: c.midi,
          velocity: Number((c.velocity * 0.9).toFixed(3)),
          durSteps: c.durSteps,
          rubatoSec: Number((zenRand() * 0.032).toFixed(4))
        });
      }
      out.sort((a, b) => a.step - b.step);
    }
    return out;
  }

  /** @type {Record<string, { shaker: number[], kick: number[], cajonSlap: number[], cajonBass: number[] }>} */
  const DRUM_PATTERNS = {
    straight: {
      shaker: [0.85, 0.25, 0.65, 0.25, 0.85, 0.25, 0.65, 0.25, 0.85, 0.25, 0.65, 0.25, 0.85, 0.25, 0.65, 0.32],
      kick: [1, 0, 0, 0, 0, 0, 0, 0, 0.92, 0, 0, 0, 0, 0, 0, 0],
      cajonSlap: [0, 0, 0, 0, 0.9, 0, 0, 0, 0, 0, 0, 0, 0.92, 0, 0, 0],
      cajonBass: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.5, 0]
    },
    syncopated: {
      shaker: [0.55, 0.22, 0.85, 0.2, 0.55, 0.28, 0.88, 0.25, 0.5, 0.22, 0.85, 0.22, 0.58, 0.28, 0.9, 0.35],
      kick: [1, 0, 0, 0, 0, 0, 0.78, 0, 0, 0, 0.88, 0, 0, 0, 0, 0],
      cajonSlap: [0, 0, 0, 0, 0.88, 0, 0, 0.42, 0, 0, 0, 0, 0.9, 0, 0, 0.38],
      cajonBass: [0, 0, 0.36, 0, 0, 0, 0, 0, 0, 0.45, 0, 0, 0, 0, 0, 0]
    },
    triplet: {
      shaker: [0.85, 0.3, 0.5, 0.8, 0.28, 0.52, 0.86, 0.3, 0.5, 0.82, 0.28, 0.55],
      kick: [1, 0, 0, 0, 0, 0, 0.9, 0, 0, 0, 0.55, 0],
      cajonSlap: [0, 0, 0, 0.88, 0, 0, 0, 0, 0, 0.92, 0, 0],
      cajonBass: [0, 0, 0, 0, 0, 0, 0, 0, 0.48, 0, 0, 0]
    },
    reggae: {
      shaker: [0.32, 0, 0.78, 0.25, 0.45, 0, 0.85, 0.25, 0.35, 0, 0.78, 0.25, 0.48, 0, 0.88, 0.32],
      kick: [0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0],
      cajonSlap: [0, 0, 0, 0, 0, 0, 0, 0, 0.96, 0, 0, 0.36, 0, 0, 0, 0],
      cajonBass: [0, 0, 0, 0, 0.42, 0, 0, 0, 0, 0, 0, 0, 0.46, 0, 0.38, 0]
    }
  };

  /** @type {Record<string, Array<{ step: number, interval: number, vel: number }>>} */
  const BASS_PATTERNS = {
    straight: [{ step: 0, interval: 0, vel: 0.9 }, { step: 6, interval: 0, vel: 0.58 }, { step: 8, interval: 7, vel: 0.78 }, { step: 12, interval: 0, vel: 0.72 }],
    syncopated: [{ step: 0, interval: 0, vel: 0.92 }, { step: 6, interval: 7, vel: 0.74 }, { step: 10, interval: 0, vel: 0.84 }, { step: 14, interval: 7, vel: 0.62 }],
    triplet: [{ step: 0, interval: 0, vel: 0.92 }, { step: 5, interval: 7, vel: 0.64 }, { step: 6, interval: 0, vel: 0.82 }, { step: 10, interval: 7, vel: 0.7 }],
    reggae: [{ step: 0, interval: 0, vel: 0.94 }, { step: 3, interval: 0, vel: 0.62 }, { step: 8, interval: 7, vel: 0.82 }, { step: 11, interval: 0, vel: 0.76 }, { step: 14, interval: 7, vel: 0.64 }]
  };

  /** @type {Record<string, Array<{ step: number, interval: number, vel: number }>>} */
  const BASS_PATTERNS_HALF = {
    straight: [{ step: 0, interval: 0, vel: 0.92 }, { step: 4, interval: 0, vel: 0.72 }, { step: 6, interval: 7, vel: 0.58 }],
    syncopated: [{ step: 0, interval: 0, vel: 0.92 }, { step: 3, interval: 7, vel: 0.68 }, { step: 6, interval: 0, vel: 0.8 }],
    triplet: [{ step: 0, interval: 0, vel: 0.92 }, { step: 3, interval: 7, vel: 0.72 }, { step: 5, interval: 7, vel: 0.56 }],
    reggae: [{ step: 0, interval: 0, vel: 0.94 }, { step: 3, interval: 7, vel: 0.76 }, { step: 6, interval: 0, vel: 0.82 }]
  };

  /** @type {Record<string, Array<{ step: number, interval: number, vel: number }>>} */
  const BASS_OCTAVE_PATTERNS = {
    straight: [{ step: 0, interval: 0, vel: 0.9 }, { step: 4, interval: 12, vel: 0.72 }, { step: 8, interval: 0, vel: 0.84 }, { step: 12, interval: 12, vel: 0.68 }],
    syncopated: [{ step: 0, interval: 0, vel: 0.92 }, { step: 6, interval: 12, vel: 0.74 }, { step: 10, interval: 0, vel: 0.84 }, { step: 14, interval: 12, vel: 0.66 }],
    triplet: [{ step: 0, interval: 0, vel: 0.92 }, { step: 3, interval: 12, vel: 0.7 }, { step: 6, interval: 0, vel: 0.84 }, { step: 9, interval: 12, vel: 0.68 }],
    reggae: [{ step: 0, interval: 0, vel: 0.94 }, { step: 6, interval: 12, vel: 0.72 }, { step: 8, interval: 0, vel: 0.88 }, { step: 14, interval: 12, vel: 0.7 }]
  };

  /** @type {Record<string, Array<{ step: number, interval: number, vel: number }>>} */
  const BASS_OCTAVE_PATTERNS_HALF = {
    straight: [{ step: 0, interval: 0, vel: 0.92 }, { step: 4, interval: 12, vel: 0.72 }],
    syncopated: [{ step: 0, interval: 0, vel: 0.92 }, { step: 3, interval: 12, vel: 0.72 }, { step: 6, interval: 0, vel: 0.8 }],
    triplet: [{ step: 0, interval: 0, vel: 0.92 }, { step: 3, interval: 12, vel: 0.72 }],
    reggae: [{ step: 0, interval: 0, vel: 0.94 }, { step: 6, interval: 12, vel: 0.74 }]
  };

  /** @type {Record<string, number[]>} */
  const ACCOMP_PULSE_STEPS = {
    straight: [0, 4, 8, 12],
    syncopated: [0, 6, 10],
    triplet: [0, 3, 6, 9],
    reggae: [2, 6, 10, 14]
  };

  /** @type {Record<string, number[]>} */
  const ACCOMP_PULSE_STEPS_HALF = {
    straight: [0, 4],
    syncopated: [0, 3, 6],
    triplet: [0, 3],
    reggae: [2, 6]
  };

  /**
   * Slow 4-bar phrase breathing multiplier and per-hit velocity variation.
   * @param {number} cellIdx
   * @param {number} stepInCell
   * @param {number} stepsPerCell
   * @param {number} [loopBars]
   * @param {() => number} [randFn]
   */
  function getHumanizeDynamics(cellIdx, stepInCell, stepsPerCell, loopBars = 4, randFn = Math.random) {
    const bars = Math.max(1, Number(loopBars) || 4);
    const cellMod = ((cellIdx % bars) + bars) % bars;
    const phase = (cellMod + stepInCell / Math.max(1, stepsPerCell)) / bars;
    const breath = 0.91 + 0.14 * (0.5 - 0.5 * Math.cos(phase * Math.PI * 2));
    const jitter = 0.94 + randFn() * 0.12;
    return { breath, velMul: Math.max(0.78, Math.min(1.16, breath * jitter)) };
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
   * @param {number} velScale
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
     * Smoothly engage or release the meditative breathing low-pass filter (28s Web Audio LFO, zero rAF).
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
