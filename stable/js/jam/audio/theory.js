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

  ns.jamAudioTheory = {
    NOTE_NAMES,
    JAM_KEYS,
    GLUCOPHONE_BASE_PETALS,
    chordToneForDegree,
    JAM_CHORDS,
    MELODY_TIMBRES,
    RANDOM_TIMBRE_NAMES,
    DEFAULT_RANDOM_TIMBRE,
    DRUM_PRESETS,
    RHYTHM_PATTERNS,
    ACCOMP_TIMBRES,
    CHORD_PRESETS,
    ACCOMP_PRESETS,
    BASS_PATTERN_MODES,
    ACCOMP_PATTERNS,
    ARP_NOTE_ORDER,
    SPATIAL_MODES,
    generateRandomTimbre,
    findKey,
    midiToFreq,
    midiToNoteName,
    getTransposedPetals,
    getPetalIdxByKeyCode,
    getScaleNotes,
    getTransposedChords,
    getChordById,
    getStepsPerBar,
    computeTapTempoBpm
  };
})();
