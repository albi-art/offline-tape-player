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

  // Symmetric 10-petal Am pentatonic layout (2 full octaves): digits 1-5 left (bottom->top), 6-0 right (top->bottom)
  const GLUCOPHONE_BASE_PETALS = [
    { idx: 0, midi: 57, degree: '6', octaveShift: -1, angleDeg: 108, keyCode: 'Digit1', keyLabel: '1' }, // A3 bottom-left
    { idx: 1, midi: 60, degree: '1', octaveShift: 0,  angleDeg: 72,  keyCode: 'Digit0', keyLabel: '0' }, // C4 bottom-right
    { idx: 2, midi: 62, degree: '2', octaveShift: 0,  angleDeg: 144, keyCode: 'Digit2', keyLabel: '2' }, // D4 lower-mid-left
    { idx: 3, midi: 64, degree: '3', octaveShift: 0,  angleDeg: 36,  keyCode: 'Digit9', keyLabel: '9' }, // E4 lower-mid-right
    { idx: 4, midi: 67, degree: '5', octaveShift: 0,  angleDeg: 180, keyCode: 'Digit3', keyLabel: '3' }, // G4 mid-left
    { idx: 5, midi: 69, degree: '6', octaveShift: 0,  angleDeg: 0,   keyCode: 'Digit8', keyLabel: '8' }, // A4 mid-right
    { idx: 6, midi: 72, degree: '1', octaveShift: 1,  angleDeg: 216, keyCode: 'Digit4', keyLabel: '4' }, // C5 upper-mid-left (root)
    { idx: 7, midi: 74, degree: '2', octaveShift: 1,  angleDeg: 324, keyCode: 'Digit7', keyLabel: '7' }, // D5 upper-mid-right
    { idx: 8, midi: 76, degree: '3', octaveShift: 1,  angleDeg: 252, keyCode: 'Digit5', keyLabel: '5' }, // E5 top-left
    { idx: 9, midi: 79, degree: '5', octaveShift: 1,  angleDeg: 288, keyCode: 'Digit6', keyLabel: '6' }  // G5 top-right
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
    {
      id: 'III',
      degree: '1',
      degreeNum: 1,
      quality: '',
      baseBass: 48,
      baseVoicing: [52, 55, 60, 64],
      names: { Am: 'C', 'C#m': 'E', 'F#m': 'A' },
      ...chordToneForDegree(1)
    },
    {
      id: 'VII',
      degree: '5',
      degreeNum: 5,
      quality: '',
      baseBass: 43,
      baseVoicing: [50, 55, 59, 62],
      names: { Am: 'G', 'C#m': 'B', 'F#m': 'E' },
      ...chordToneForDegree(5)
    },
    {
      id: 'i',
      degree: '6m',
      degreeNum: 6,
      quality: 'm',
      baseBass: 45,
      baseVoicing: [52, 57, 60, 64],
      names: { Am: 'Am', 'C#m': 'C#m', 'F#m': 'F#m' },
      ...chordToneForDegree(6)
    },
    {
      id: 'VI',
      degree: '4',
      degreeNum: 4,
      quality: '',
      baseBass: 41,
      baseVoicing: [53, 57, 60, 65],
      names: { Am: 'F', 'C#m': 'A', 'F#m': 'D' },
      ...chordToneForDegree(4)
    },
    {
      id: 'V7',
      degree: '3\u2077',
      degreeNum: 3,
      quality: '7',
      baseBass: 40,
      baseVoicing: [52, 56, 59, 62],
      names: { Am: 'E7', 'C#m': 'G#7', 'F#m': 'C#7' },
      ...chordToneForDegree(3)
    },
    {
      id: 'IV7',
      degree: '2\u2077',
      degreeNum: 2,
      quality: '7',
      baseBass: 50,
      baseVoicing: [50, 54, 57, 60],
      names: { Am: 'D7', 'C#m': 'F#7', 'F#m': 'B7' },
      ...chordToneForDegree(2)
    }
  ];

  const CHORD_PRESETS = [
    { id: 'circle', label: '1 · 6m · 4 · 5', chords: ['III', 'i', 'VI', 'VII'] },
    { id: 'square', label: '1 · 5 · 6m · 4', chords: ['III', 'VII', 'i', 'VI'] },
    { id: 'diamond', label: '4 · 3\u2077 · 6m · 2\u2077', chords: ['VI', 'V7', 'i', 'IV7'] },
    { id: 'oval', label: '6m · 5 · 1 · 6m', chords: ['i', 'VII', 'III', 'i'] }
  ];

  const MELODY_TIMBRES = [
    { id: 'glucophone', label: 'Glucophone', sustain: false },
    { id: 'xylophone', label: 'Xylophone', sustain: false },
    { id: 'flute', label: 'Flute', sustain: true },
    { id: 'trumpet', label: 'Trumpet', sustain: true },
    { id: 'saxophone', label: 'Saxophone', sustain: true }
  ];

  /** @param {string} timbreId */
  function isSustainTimbre(timbreId) {
    return Boolean(MELODY_TIMBRES.find((t) => t.id === timbreId)?.sustain);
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
    { id: 'hammond', label: 'Hammond' },
    { id: 'choir', label: 'Choir' }
  ];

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

  /** @param {string} keyId */
  function getTransposedChords(keyId) {
    const key = findKey(keyId);
    return JAM_CHORDS.map((c) => ({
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
  }

  /**
   * @param {string} keyId
   * @param {string | null | undefined} chordId
   */
  function getChordById(keyId, chordId) {
    if (!chordId) return null;
    const list = getTransposedChords(keyId);
    return list.find((c) => c.id === chordId) || null;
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
  function computeTapTempoBpm(taps, { minBpm = 55, maxBpm = 160, resetMs = 2000 } = {}) {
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
    if (typeof param.setValueAtTime === 'function') param.setValueAtTime(val, t);
    else param.value = val;
  }

  /**
   * @param {any} param
   * @param {number} val
   * @param {number} t
   */
  function safeLinear(param, val, t) {
    if (!param) return;
    if (typeof param.linearRampToValueAtTime === 'function') param.linearRampToValueAtTime(val, t);
    else safeSet(param, val, t);
  }

  /**
   * @param {any} param
   * @param {number} val
   * @param {number} t
   */
  function safeExp(param, val, t) {
    if (!param) return;
    const safeVal = Math.max(0.0001, val);
    if (typeof param.exponentialRampToValueAtTime === 'function') {
      param.exponentialRampToValueAtTime(safeVal, t);
    } else {
      safeLinear(param, safeVal, t);
    }
  }

  /**
   * @param {any} node
   * @param {number} t
   */
  function safeStart(node, t) {
    try {
      if (node && typeof node.start === 'function') node.start(t);
    } catch {}
  }

  /**
   * @param {any} node
   * @param {number} t
   */
  function safeStop(node, t) {
    try {
      if (node && typeof node.stop === 'function') node.stop(t);
    } catch {}
  }

  /**
   * @param {AudioContext} ac
   * @param {number} [seconds]
   */
  function createShortNoiseBuffer(ac, seconds = 0.5) {
    if (typeof ac.createBuffer !== 'function') return null;
    try {
      const sr = ac.sampleRate || 44100;
      const len = Math.max(1, Math.floor(sr * seconds));
      const buf = ac.createBuffer(1, len, sr);
      const data = buf.getChannelData(0);
      let s = 1337;
      for (let i = 0; i < len; i++) {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        data[i] = (s / 0x7fffffff) - 1;
      }
      return buf;
    } catch {
      return null;
    }
  }

  /**
   * @param {AudioContext} ac
   * @param {number} [durSec]
   * @param {number} [decayPower]
   */
  function createReverbImpulse(ac, durSec = 3.8, decayPower = 1.85) {
    if (typeof ac.createBuffer !== 'function') return null;
    try {
      const sr = ac.sampleRate || 44100;
      const len = Math.max(1, Math.floor(sr * durSec));
      const buf = ac.createBuffer(2, len, sr);
      for (let ch = 0; ch < 2; ch++) {
        const data = buf.getChannelData(ch);
        let lp = 0;
        for (let i = 0; i < len; i++) {
          const decay = Math.pow(1 - i / len, decayPower);
          const white = Math.random() * 2 - 1;
          lp = lp * 0.62 + white * 0.38;
          data[i] = lp * decay * 0.5;
        }
      }
      return buf;
    } catch {
      return null;
    }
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
    straight: [
      { step: 0, interval: 0, vel: 0.9 },
      { step: 6, interval: 0, vel: 0.58 },
      { step: 8, interval: 7, vel: 0.78 },
      { step: 12, interval: 0, vel: 0.72 }
    ],
    syncopated: [
      { step: 0, interval: 0, vel: 0.92 },
      { step: 6, interval: 7, vel: 0.74 },
      { step: 10, interval: 0, vel: 0.84 },
      { step: 14, interval: 7, vel: 0.62 }
    ],
    triplet: [
      { step: 0, interval: 0, vel: 0.92 },
      { step: 5, interval: 7, vel: 0.64 },
      { step: 6, interval: 0, vel: 0.82 },
      { step: 10, interval: 7, vel: 0.7 }
    ],
    reggae: [
      { step: 0, interval: 0, vel: 0.94 },
      { step: 3, interval: 0, vel: 0.62 },
      { step: 8, interval: 7, vel: 0.82 },
      { step: 11, interval: 0, vel: 0.76 },
      { step: 14, interval: 7, vel: 0.64 }
    ]
  };

  /** @type {Record<string, Array<{ step: number, interval: number, vel: number }>>} */
  const BASS_PATTERNS_HALF = {
    straight: [
      { step: 0, interval: 0, vel: 0.92 },
      { step: 4, interval: 0, vel: 0.72 },
      { step: 6, interval: 7, vel: 0.58 }
    ],
    syncopated: [
      { step: 0, interval: 0, vel: 0.92 },
      { step: 3, interval: 7, vel: 0.68 },
      { step: 6, interval: 0, vel: 0.8 }
    ],
    triplet: [
      { step: 0, interval: 0, vel: 0.92 },
      { step: 3, interval: 7, vel: 0.72 },
      { step: 5, interval: 7, vel: 0.56 }
    ],
    reggae: [
      { step: 0, interval: 0, vel: 0.94 },
      { step: 3, interval: 7, vel: 0.76 },
      { step: 6, interval: 0, vel: 0.82 }
    ]
  };

  /** @type {Record<string, Array<{ step: number, interval: number, vel: number }>>} */
  const BASS_OCTAVE_PATTERNS = {
    straight: [
      { step: 0, interval: 0, vel: 0.9 },
      { step: 4, interval: 12, vel: 0.72 },
      { step: 8, interval: 0, vel: 0.84 },
      { step: 12, interval: 12, vel: 0.68 }
    ],
    syncopated: [
      { step: 0, interval: 0, vel: 0.92 },
      { step: 6, interval: 12, vel: 0.74 },
      { step: 10, interval: 0, vel: 0.84 },
      { step: 14, interval: 12, vel: 0.66 }
    ],
    triplet: [
      { step: 0, interval: 0, vel: 0.92 },
      { step: 3, interval: 12, vel: 0.7 },
      { step: 6, interval: 0, vel: 0.84 },
      { step: 9, interval: 12, vel: 0.68 }
    ],
    reggae: [
      { step: 0, interval: 0, vel: 0.94 },
      { step: 6, interval: 12, vel: 0.72 },
      { step: 8, interval: 0, vel: 0.88 },
      { step: 14, interval: 12, vel: 0.7 }
    ]
  };

  /** @type {Record<string, Array<{ step: number, interval: number, vel: number }>>} */
  const BASS_OCTAVE_PATTERNS_HALF = {
    straight: [
      { step: 0, interval: 0, vel: 0.92 },
      { step: 4, interval: 12, vel: 0.72 }
    ],
    syncopated: [
      { step: 0, interval: 0, vel: 0.92 },
      { step: 3, interval: 12, vel: 0.72 },
      { step: 6, interval: 0, vel: 0.8 }
    ],
    triplet: [
      { step: 0, interval: 0, vel: 0.92 },
      { step: 3, interval: 12, vel: 0.72 }
    ],
    reggae: [
      { step: 0, interval: 0, vel: 0.94 },
      { step: 6, interval: 12, vel: 0.74 }
    ]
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

  const ARP_NOTE_ORDER = [0, 1, 2, 3, 2, 1];

  /**
   * Create procedural Web Audio synthesizer + lookahead sequencer for Jam Mode.
   * @param {() => AudioContext | null} getSharedAudioCtx
   */
  function createJamAudioEngine(getSharedAudioCtx) {
    /** @type {AudioContext | null} */
    let busCtx = null;
    /** @type {GainNode | null} */
    let masterGain = null;
    /** @type {GainNode | null} */
    let reverbSend = null;
    /** @type {AudioBuffer | null} */
    let noiseBuffer = null;

    /** @type {Set<any>} */
    const activeAccompNodes = new Set();
    /** @type {Set<{ release: () => void }>} */
    const activeSustainVoices = new Set();
    /** @type {number | undefined} */
    let schedulerTimer;
    /** @type {Set<number>} */
    const uiTimers = new Set();
    let isRunning = false;
    let nextStepTime = 0;
    let stepCursor = 0;
    let cellCursor = 0;

    let cfg = {
      bpm: 86,
      keyId: 'Am',
      drumPreset: 'off',
      rhythmPattern: 'straight',
      accompEnabled: true,
      accompTimbre: 'hammond',
      accompPattern: 'pad',
      bassEnabled: false,
      bassPattern: 'groove',
      beatsPerCell: 2,
      /** @type {number} */
      loopBars: 4,
      /** @type {Array<string | null>} */
      grid: [null, null, null, null],
      /** @type {((info: { barIdx: number, cellIdx: number, stepIdx: number, stepsPerBar: number, beatIdx: number, isDownbeat: boolean, isCellStart: boolean, time: number }) => void) | null} */
      onStep: null
    };

    function ensureBus() {
      const ac = typeof getSharedAudioCtx === 'function' ? getSharedAudioCtx() : null;
      if (!ac) return null;
      if (busCtx === ac && masterGain) return { ac, master: masterGain, reverb: reverbSend, noise: noiseBuffer };
      busCtx = ac;
      masterGain = ac.createGain();
      safeSet(masterGain.gain, 0.85, ac.currentTime || 0);

      /** @type {AudioNode} */
      let outNode = masterGain;
      if (typeof ac.createDynamicsCompressor === 'function') {
        try {
          const comp = ac.createDynamicsCompressor();
          safeSet(comp.threshold, -10, ac.currentTime || 0);
          safeSet(comp.knee, 18, ac.currentTime || 0);
          safeSet(comp.ratio, 4, ac.currentTime || 0);
          masterGain.connect(comp);
          outNode = comp;
        } catch {}
      }
      try { outNode.connect(ac.destination); } catch {}

      reverbSend = null;
      if (typeof ac.createConvolver === 'function') {
        try {
          const impulse = createReverbImpulse(ac, 3.8, 1.85);
          if (impulse) {
            const send = ac.createGain();
            safeSet(send.gain, 0.66, ac.currentTime || 0);
            const conv = ac.createConvolver();
            conv.buffer = impulse;
            send.connect(conv);
            conv.connect(masterGain);
            reverbSend = send;
          }
        } catch {}
      }

      noiseBuffer = createShortNoiseBuffer(ac, 0.5);
      return { ac, master: masterGain, reverb: reverbSend, noise: noiseBuffer };
    }

    /**
     * @param {any} bus
     * @param {AudioNode} node
     * @param {number} wetLevel
     */
    function routeWet(bus, node, wetLevel = 0.28) {
      if (!bus.reverb || wetLevel <= 0) return;
      try {
        const send = bus.ac.createGain();
        safeSet(send.gain, wetLevel, bus.ac.currentTime || 0);
        node.connect(send);
        send.connect(bus.reverb);
      } catch {}
    }

    /**
     * @param {any} bus
     * @param {number} freq
     * @param {number} q
     * @param {number} t
     * @param {number} dur
     * @param {number} peak
     * @param {'bandpass' | 'highpass' | 'lowpass'} type
     */
    function playNoiseBurst(bus, type, freq, q, t, dur, peak) {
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
      g.connect(bus.master);
      safeStart(src, t);
      safeStop(src, t + dur + 0.02);
    }

    /**
     * Build a wind/brass voice (trumpet, saxophone, flute) for one-shot or sustained playback.
     * @param {any} bus
     * @param {string} timbre
     * @param {number} freq
     * @param {number} t
     * @param {boolean} sustained
     */
    function buildWindVoice(bus, timbre, freq, t, sustained) {
      const { ac, master } = bus;
      /** @type {any[]} */
      const sources = [];
      const env = ac.createGain();
      /** @type {any} */
      let releaseFilter = null;
      let releaseFilterTarget = 450;
      let releaseSec = 0.18;
      let stopSec = 0.9;

      if (timbre === 'trumpet') {
        releaseSec = 0.15;
        stopSec = 0.72;
        safeSet(env.gain, 0.0001, t);
        safeLinear(env.gain, 0.22, t + 0.042);
        if (sustained) {
          safeLinear(env.gain, 0.18, t + 0.12);
        } else {
          safeLinear(env.gain, 0.16, t + 0.14);
          safeExp(env.gain, 0.0001, t + 0.68);
        }

        const osc1 = ac.createOscillator();
        const osc2 = ac.createOscillator();
        osc1.type = 'sawtooth';
        osc2.type = 'triangle';
        safeSet(osc1.frequency, freq, t);
        safeSet(osc2.frequency, freq, t);
        if (osc2.detune) safeSet(osc2.detune, 4, t);

        const lfo = ac.createOscillator();
        const lfoGain = ac.createGain();
        lfo.type = 'sine';
        safeSet(lfo.frequency, 5.2, t);
        safeSet(lfoGain.gain, freq * 0.006, t);
        lfo.connect(lfoGain);
        if (osc1.frequency) lfoGain.connect(osc1.frequency);
        if (osc2.frequency) lfoGain.connect(osc2.frequency);

        const mix = ac.createGain();
        safeSet(mix.gain, 0.55, t);
        osc1.connect(mix);
        osc2.connect(mix);

        if (typeof ac.createBiquadFilter === 'function') {
          const lp = ac.createBiquadFilter();
          lp.type = 'lowpass';
          safeSet(lp.Q, 2.2, t);
          safeSet(lp.frequency, 320, t);
          safeLinear(lp.frequency, Math.min(sustained ? 2500 : 2600, freq * 5.2), t + 0.055);
          safeExp(
            lp.frequency,
            sustained ? Math.max(520, Math.min(1550, freq * 3.0)) : Math.max(480, Math.min(1400, freq * 2.8)),
            t + (sustained ? 0.22 : 0.35)
          );
          if (sustained) {
            releaseFilter = lp;
            releaseFilterTarget = 450;
          }
          mix.connect(lp);
          lp.connect(env);
        } else {
          mix.connect(env);
        }
        env.connect(master);
        routeWet(bus, env, sustained ? 0.34 : 0.32);
        sources.push(osc1, osc2, lfo);
      } else if (timbre === 'saxophone') {
        const saxFreq = freq * 0.5;
        releaseSec = 0.22;
        stopSec = 0.89;
        safeSet(env.gain, 0.0001, t);
        safeLinear(env.gain, 0.28, t + 0.06);
        if (sustained) {
          safeLinear(env.gain, 0.22, t + 0.16);
        } else {
          safeLinear(env.gain, 0.2, t + 0.2);
          safeExp(env.gain, 0.0001, t + 0.85);
        }

        const osc1 = ac.createOscillator();
        const osc2 = ac.createOscillator();
        const osc3 = ac.createOscillator();
        const g2 = ac.createGain();
        const g3 = ac.createGain();
        osc1.type = 'sawtooth';
        osc2.type = 'triangle';
        osc3.type = 'square';
        for (const osc of [osc1, osc2, osc3]) {
          safeSet(osc.frequency, saxFreq * 0.988, t);
          safeLinear(osc.frequency, saxFreq, t + 0.045);
        }
        safeSet(g2.gain, 0.3, t);
        safeSet(g3.gain, 0.14, t);

        const lfo = ac.createOscillator();
        const lfoGain = ac.createGain();
        lfo.type = 'sine';
        safeSet(lfo.frequency, 4.4, t);
        safeSet(lfoGain.gain, saxFreq * 0.0065, t);
        lfo.connect(lfoGain);
        if (osc1.frequency) lfoGain.connect(osc1.frequency);

        const mix = ac.createGain();
        safeSet(mix.gain, 0.56, t);
        osc1.connect(mix);
        osc2.connect(g2);
        g2.connect(mix);
        osc3.connect(g3);
        g3.connect(mix);

        if (typeof ac.createBiquadFilter === 'function') {
          const bp = ac.createBiquadFilter();
          bp.type = 'bandpass';
          safeSet(bp.frequency, Math.min(950, Math.max(420, saxFreq * 2.4)), t);
          safeSet(bp.Q, 1.4, t);
          const lp = ac.createBiquadFilter();
          lp.type = 'lowpass';
          safeSet(lp.frequency, 1350, t);
          const dry = ac.createGain();
          safeSet(dry.gain, 0.45, t);
          mix.connect(bp);
          bp.connect(lp);
          mix.connect(dry);
          dry.connect(lp);
          lp.connect(env);
        } else {
          mix.connect(env);
        }
        playNoiseBurst(bus, 'bandpass', Math.min(1800, saxFreq * 3.5), 2.0, t, 0.036, 0.035);
        env.connect(master);
        routeWet(bus, env, 0.38);
        sources.push(osc1, osc2, osc3, lfo);
      } else {
        // Flute
        releaseSec = 0.18;
        stopSec = 0.9;
        safeSet(env.gain, 0.0001, t);
        if (sustained) {
          safeLinear(env.gain, 0.25, t + 0.06);
          safeLinear(env.gain, 0.22, t + 0.14);
        } else {
          safeLinear(env.gain, 0.25, t + 0.055);
          safeExp(env.gain, 0.0001, t + 0.86);
        }

        const osc1 = ac.createOscillator();
        const osc2 = ac.createOscillator();
        const g2 = ac.createGain();
        osc1.type = 'sine';
        osc2.type = 'triangle';
        safeSet(osc1.frequency, freq, t);
        safeSet(osc2.frequency, freq * 2, t);
        safeSet(g2.gain, 0.14, t);

        const lfo = ac.createOscillator();
        const lfoGain = ac.createGain();
        lfo.type = 'sine';
        safeSet(lfo.frequency, 5.0, t);
        safeSet(lfoGain.gain, freq * 0.006, t);
        lfo.connect(lfoGain);
        if (osc1.frequency) lfoGain.connect(osc1.frequency);

        osc1.connect(env);
        osc2.connect(g2);
        g2.connect(env);
        playNoiseBurst(bus, 'bandpass', Math.min(3200, freq * 2.2), 2.2, t, 0.055, 0.05);

        if (sustained && bus.noise && typeof ac.createBufferSource === 'function') {
          const breathSrc = ac.createBufferSource();
          breathSrc.buffer = bus.noise;
          breathSrc.loop = true;
          const breathG = ac.createGain();
          safeSet(breathG.gain, 0.016, t);
          if (typeof ac.createBiquadFilter === 'function') {
            const bbp = ac.createBiquadFilter();
            bbp.type = 'bandpass';
            safeSet(bbp.frequency, Math.min(3200, freq * 2.2), t);
            safeSet(bbp.Q, 2.2, t);
            breathSrc.connect(bbp);
            bbp.connect(breathG);
          } else {
            breathSrc.connect(breathG);
          }
          breathG.connect(env);
          sources.push(breathSrc);
        }

        env.connect(master);
        routeWet(bus, env, 0.44);
        sources.push(osc1, osc2, lfo);
      }

      return { env, sources, releaseFilter, releaseFilterTarget, releaseSec, stopSec };
    }

    /**
     * @param {number} midi
     * @param {string} timbre
     * @param {number} [atTime]
     */
    function playMelodyNote(midi, timbre = 'glucophone', atTime) {
      const bus = ensureBus();
      if (!bus) return;
      const { ac, master } = bus;
      const t = Math.max(ac.currentTime || 0, atTime ?? (ac.currentTime || 0));
      const freq = midiToFreq(midi);

      if (timbre === 'trumpet' || timbre === 'saxophone' || timbre === 'flute') {
        const v = buildWindVoice(bus, timbre, freq, t, false);
        for (const src of v.sources) {
          safeStart(src, t);
          safeStop(src, t + v.stopSec);
        }
        return;
      }

      if (timbre === 'xylophone') {
        const env = ac.createGain();
        safeSet(env.gain, 0.0001, t);
        safeLinear(env.gain, 0.34, t + 0.004);
        safeExp(env.gain, 0.0001, t + 0.36);

        const osc1 = ac.createOscillator();
        osc1.type = 'sine';
        safeSet(osc1.frequency, freq, t);
        osc1.connect(env);

        const ov1 = ac.createOscillator();
        const ov1g = ac.createGain();
        ov1.type = 'sine';
        safeSet(ov1.frequency, freq * 3.0, t);
        safeSet(ov1g.gain, 0.22, t);
        safeExp(ov1g.gain, 0.0001, t + 0.055);
        ov1.connect(ov1g);
        ov1g.connect(env);

        const ov2 = ac.createOscillator();
        const ov2g = ac.createGain();
        ov2.type = 'sine';
        safeSet(ov2.frequency, freq * 3.98, t);
        safeSet(ov2g.gain, 0.1, t);
        safeExp(ov2g.gain, 0.0001, t + 0.035);
        ov2.connect(ov2g);
        ov2g.connect(env);

        playNoiseBurst(bus, 'highpass', 1800, 1.0, t, 0.012, 0.06);
        env.connect(master);
        routeWet(bus, env, 0.22);

        safeStart(osc1, t); safeStop(osc1, t + 0.39);
        safeStart(ov1, t); safeStop(ov1, t + 0.08);
        safeStart(ov2, t); safeStop(ov2, t + 0.06);
        return;
      }

      // Default: warm resonant glucophone (steel tongue drum)
      const env = ac.createGain();
      safeSet(env.gain, 0.0001, t);
      safeLinear(env.gain, 0.34, t + 0.008);
      safeExp(env.gain, 0.0001, t + 1.65);

      const osc1 = ac.createOscillator();
      osc1.type = 'sine';
      safeSet(osc1.frequency, freq, t);
      osc1.connect(env);

      const harm2 = ac.createOscillator();
      const harm2g = ac.createGain();
      harm2.type = 'sine';
      safeSet(harm2.frequency, freq * 2.0, t);
      safeSet(harm2g.gain, 0.14, t);
      safeExp(harm2g.gain, 0.0001, t + 0.65);
      harm2.connect(harm2g);
      harm2g.connect(env);

      const metal = ac.createOscillator();
      const metalg = ac.createGain();
      metal.type = 'sine';
      safeSet(metal.frequency, freq * 2.76, t);
      safeSet(metalg.gain, 0.08, t);
      safeExp(metalg.gain, 0.0001, t + 0.18);
      metal.connect(metalg);
      metalg.connect(env);

      playNoiseBurst(bus, 'bandpass', Math.min(2000, freq * 2.4), 1.8, t, 0.014, 0.035);
      env.connect(master);
      routeWet(bus, env, 0.42);

      safeStart(osc1, t); safeStop(osc1, t + 1.7);
      safeStart(harm2, t); safeStop(harm2, t + 0.7);
      safeStart(metal, t); safeStop(metal, t + 0.22);
    }

    /**
     * Start a sustained wind/brass note (flute, trumpet, saxophone) until release() is called.
     * @param {number} midi
     * @param {string} timbre
     * @returns {{ release: () => void }}
     */
    function startSustainedNote(midi, timbre = 'flute') {
      const bus = ensureBus();
      if (!bus) return { release: () => {} };
      const { ac } = bus;
      const t = ac.currentTime || 0;
      const v = buildWindVoice(bus, timbre, midiToFreq(midi), t, true);
      for (const src of v.sources) safeStart(src, t);

      let released = false;
      const voice = {
        release: () => {
          if (released) return;
          released = true;
          activeSustainVoices.delete(voice);
          const now = ac.currentTime || 0;
          try {
            if (typeof v.env.gain?.cancelScheduledValues === 'function') {
              v.env.gain.cancelScheduledValues(now);
            }
          } catch {}
          safeSet(v.env.gain, Math.max(0.0001, v.env.gain?.value ?? 0.16), now);
          safeExp(v.env.gain, 0.0001, now + v.releaseSec);
          if (v.releaseFilter?.frequency) {
            try {
              if (typeof v.releaseFilter.frequency.cancelScheduledValues === 'function') {
                v.releaseFilter.frequency.cancelScheduledValues(now);
              }
            } catch {}
            safeExp(v.releaseFilter.frequency, v.releaseFilterTarget, now + v.releaseSec);
          }
          for (const src of v.sources) safeStop(src, now + v.releaseSec + 0.04);
        }
      };
      activeSustainVoices.add(voice);
      return voice;
    }

    function playTapPulse() {
      const bus = ensureBus();
      if (!bus) return;
      const t = bus.ac.currentTime || 0;
      const osc = bus.ac.createOscillator();
      const g = bus.ac.createGain();
      osc.type = 'sine';
      safeSet(osc.frequency, 340, t);
      safeExp(osc.frequency, 165, t + 0.045);
      safeSet(g.gain, 0.0001, t);
      safeLinear(g.gain, 0.11, t + 0.003);
      safeExp(g.gain, 0.0001, t + 0.055);
      osc.connect(g);
      g.connect(bus.master);
      safeStart(osc, t);
      safeStop(osc, t + 0.065);
      playNoiseBurst(bus, 'bandpass', 720, 2.2, t, 0.016, 0.035);
    }

    /**
     * @param {any} bus
     * @param {number} t
     * @param {number} vel
     */
    function playShaker(bus, t, vel) {
      playNoiseBurst(bus, 'highpass', 4800, 1.2, t, 0.038 + vel * 0.014, 0.095 * vel);
    }

    /**
     * @param {any} bus
     * @param {number} t
     * @param {number} vel
     */
    function playKick(bus, t, vel) {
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
    function playCajon(bus, t, vel, isSlap) {
      const { ac, master } = bus;
      if (isSlap) {
        playNoiseBurst(bus, 'bandpass', 1800, 1.6, t, 0.072, 0.14 * vel);
        const osc = ac.createOscillator();
        const g = ac.createGain();
        osc.type = 'triangle';
        safeSet(osc.frequency, 290, t);
        safeExp(osc.frequency, 160, t + 0.085);
        safeSet(g.gain, 0.0001, t);
        safeLinear(g.gain, 0.2 * vel, t + 0.003);
        safeExp(g.gain, 0.0001, t + 0.09);
        osc.connect(g);
        g.connect(master);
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
        g.connect(master);
        safeStart(osc, t);
        safeStop(osc, t + 0.16);
      }
    }

    /**
     * @param {string} preset
     * @param {string} pattern
     * @param {number} stepIdx
     * @param {number} [atTime]
     */
    function triggerDrumStep(preset, pattern, stepIdx, atTime) {
      if (preset === 'off') return;
      const bus = ensureBus();
      if (!bus) return;
      const t = Math.max(bus.ac.currentTime || 0, atTime ?? (bus.ac.currentTime || 0));
      const pat = DRUM_PATTERNS[pattern] || DRUM_PATTERNS.straight;
      const idx = stepIdx % pat.shaker.length;
      const sh = pat.shaker[idx];
      if (sh > 0) playShaker(bus, t, sh);
      if (preset === 'kick-shaker' || preset === 'beat') {
        const k = pat.kick[idx];
        if (k > 0 && (preset === 'beat' || idx !== 10)) playKick(bus, t, k);
      }
      if (preset === 'beat') {
        const slap = pat.cajonSlap[idx];
        if (slap > 0) playCajon(bus, t, slap, true);
        const bass = pat.cajonBass[idx];
        if (bass > 0) playCajon(bus, t, bass, false);
      }
    }

    /**
     * @param {any} node
     */
    function trackAccomp(node) {
      activeAccompNodes.add(node);
      if (node && typeof node === 'object') {
        node.onended = () => {
          activeAccompNodes.delete(node);
        };
      }
      return node;
    }

    /**
     * @param {any} bus
     * @param {{ bassMidi: number, voicingMidi: number[] }} chord
     * @param {string} timbre
     * @param {number} t
     * @param {number} durSec
     * @param {boolean} [skank]
     */
    function triggerChordPad(bus, chord, timbre, t, durSec, skank = false) {
      const { ac, master } = bus;
      const safeDur = skank ? Math.max(0.12, durSec) : Math.max(0.25, durSec);
      const env = ac.createGain();

      if (timbre === 'choir') {
        safeSet(env.gain, 0.0001, t);
        if (skank) {
          safeLinear(env.gain, 0.22, t + 0.025);
          safeExp(env.gain, 0.0001, t + Math.min(0.24, safeDur) + 0.06);
        } else {
          safeLinear(env.gain, 0.24, t + Math.min(0.22, safeDur * 0.3));
          safeSet(env.gain, 0.22, t + Math.max(0.23, safeDur - 0.14));
          safeExp(env.gain, 0.0001, t + safeDur + 0.32);
        }

        const mix = ac.createGain();
        safeSet(mix.gain, 0.78, t);
        const stopAt = skank ? t + Math.min(0.24, safeDur) + 0.1 : t + safeDur + 0.36;
        for (const midi of chord.voicingMidi) {
          const f = midiToFreq(midi);
          const o1 = trackAccomp(ac.createOscillator());
          const o2 = trackAccomp(ac.createOscillator());
          o1.type = 'triangle';
          o2.type = 'sawtooth';
          safeSet(o1.frequency, f, t);
          safeSet(o2.frequency, f, t);
          if (o2.detune) safeSet(o2.detune, 7, t);
          const g2 = ac.createGain();
          safeSet(g2.gain, 0.32, t);
          o1.connect(mix);
          o2.connect(g2);
          g2.connect(mix);
          safeStart(o1, t); safeStop(o1, stopAt);
          safeStart(o2, t); safeStop(o2, stopAt);
        }
        if (typeof ac.createBiquadFilter === 'function') {
          const f1 = ac.createBiquadFilter();
          f1.type = 'bandpass';
          safeSet(f1.frequency, 560, t);
          safeSet(f1.Q, 2.2, t);
          const f2 = ac.createBiquadFilter();
          f2.type = 'bandpass';
          safeSet(f2.frequency, 1150, t);
          safeSet(f2.Q, 2.6, t);
          const body = ac.createGain();
          safeSet(body.gain, 0.22, t);
          const lp = ac.createBiquadFilter();
          lp.type = 'lowpass';
          safeSet(lp.frequency, 1900, t);
          mix.connect(f1);
          mix.connect(f2);
          mix.connect(body);
          f1.connect(lp);
          f2.connect(lp);
          body.connect(lp);
          lp.connect(env);
        } else {
          mix.connect(env);
        }
        env.connect(master);
        routeWet(bus, env, skank ? 0.32 : 0.52);
        return;
      }

      // Hammond organ pad (or crisp reggae skank chop when skank=true)
      safeSet(env.gain, 0.0001, t);
      if (skank) {
        safeLinear(env.gain, 0.11, t + 0.008);
        safeExp(env.gain, 0.0001, t + Math.min(0.18, safeDur) + 0.04);
      } else {
        safeLinear(env.gain, 0.085, t + Math.min(0.065, safeDur * 0.2));
        safeSet(env.gain, 0.075, t + Math.max(0.07, safeDur - 0.08));
        safeExp(env.gain, 0.0001, t + safeDur + 0.16);
      }

      const mix = ac.createGain();
      safeSet(mix.gain, 0.38, t);
      const stopAt = skank ? t + Math.min(0.18, safeDur) + 0.08 : t + safeDur + 0.2;
      for (const midi of chord.voicingMidi) {
        const f = midiToFreq(midi);
        const ratios = [
          { r: 1, g: 1 },
          { r: 2, g: 0.35 },
          { r: 3, g: 0.14 }
        ];
        for (const bar of ratios) {
          const osc = trackAccomp(ac.createOscillator());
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
        trackAccomp(lfo);
        safeStart(lfo, t); safeStop(lfo, stopAt);
      }

      if (typeof ac.createBiquadFilter === 'function') {
        const lp = ac.createBiquadFilter();
        lp.type = 'lowpass';
        safeSet(lp.frequency, skank ? 2600 : 1800, t);
        mix.connect(lp);
        lp.connect(env);
      } else {
        mix.connect(env);
      }
      env.connect(master);
      routeWet(bus, env, skank ? 0.22 : 0.34);
    }

    /**
     * @param {any} bus
     * @param {number} midi
     * @param {string} timbre
     * @param {number} t
     * @param {number} dur
     */
    function triggerAccompArpNote(bus, midi, timbre, t, dur) {
      const { ac, master } = bus;
      const safeDur = Math.max(0.12, dur);
      const freq = midiToFreq(midi);
      const env = ac.createGain();

      if (timbre === 'choir') {
        safeSet(env.gain, 0.0001, t);
        safeLinear(env.gain, 0.095, t + Math.min(0.055, safeDur * 0.3));
        safeExp(env.gain, 0.0001, t + safeDur + 0.16);
        const mix = ac.createGain();
        safeSet(mix.gain, 0.55, t);
        const o1 = trackAccomp(ac.createOscillator());
        const o2 = trackAccomp(ac.createOscillator());
        o1.type = 'triangle';
        o2.type = 'sawtooth';
        safeSet(o1.frequency, freq, t);
        safeSet(o2.frequency, freq, t);
        if (o2.detune) safeSet(o2.detune, 6, t);
        const g2 = ac.createGain();
        safeSet(g2.gain, 0.28, t);
        o1.connect(mix);
        o2.connect(g2);
        g2.connect(mix);
        safeStart(o1, t); safeStop(o1, t + safeDur + 0.2);
        safeStart(o2, t); safeStop(o2, t + safeDur + 0.2);
        if (typeof ac.createBiquadFilter === 'function') {
          const bp = ac.createBiquadFilter();
          bp.type = 'bandpass';
          safeSet(bp.frequency, 850, t);
          safeSet(bp.Q, 1.8, t);
          const lp = ac.createBiquadFilter();
          lp.type = 'lowpass';
          safeSet(lp.frequency, 1800, t);
          mix.connect(bp);
          bp.connect(lp);
          lp.connect(env);
        } else {
          mix.connect(env);
        }
        env.connect(master);
        routeWet(bus, env, 0.5);
        return;
      }

      // Hammond drawbar single-note arpeggio
      safeSet(env.gain, 0.0001, t);
      safeLinear(env.gain, 0.11, t + 0.015);
      safeExp(env.gain, 0.0001, t + safeDur + 0.12);
      const mix = ac.createGain();
      safeSet(mix.gain, 0.55, t);
      const ratios = [
        { r: 1, g: 1 },
        { r: 2, g: 0.34 },
        { r: 3, g: 0.12 }
      ];
      for (const bar of ratios) {
        const osc = trackAccomp(ac.createOscillator());
        const og = ac.createGain();
        osc.type = 'sine';
        safeSet(osc.frequency, freq * bar.r, t);
        safeSet(og.gain, bar.g * 0.6, t);
        osc.connect(og);
        og.connect(mix);
        safeStart(osc, t); safeStop(osc, t + safeDur + 0.16);
      }
      if (typeof ac.createBiquadFilter === 'function') {
        const lp = ac.createBiquadFilter();
        lp.type = 'lowpass';
        safeSet(lp.frequency, 2100, t);
        mix.connect(lp);
        lp.connect(env);
      } else {
        mix.connect(env);
      }
      env.connect(master);
      routeWet(bus, env, 0.38);
    }

    /**
     * @param {any} bus
     * @param {number} midi
     * @param {number} t
     * @param {number} vel
     * @param {number} [dur]
     */
    function triggerBassNote(bus, midi, t, vel = 0.85, dur = 0.42) {
      const { ac, master } = bus;
      const freq = midiToFreq(midi - 12);
      const env = ac.createGain();
      safeSet(env.gain, 0.0001, t);
      safeLinear(env.gain, 0.28 * vel, t + 0.012);
      safeExp(env.gain, 0.0001, t + dur);

      const o1 = trackAccomp(ac.createOscillator());
      const o2 = trackAccomp(ac.createOscillator());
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
        safeSet(lp.frequency, 780, t);
        safeExp(lp.frequency, 210, t + Math.min(0.18, dur * 0.6));
        safeSet(lp.Q, 1.4, t);
        mix.connect(lp);
        lp.connect(env);
      } else {
        mix.connect(env);
      }
      env.connect(master);
      safeStart(o1, t); safeStop(o1, t + dur + 0.04);
      safeStart(o2, t); safeStop(o2, t + dur + 0.04);
    }

    /**
     * @param {{ bassMidi: number, voicingMidi: number[] } | null} chord
     * @param {string} timbre
     */
    function playChordPreview(chord, timbre = 'hammond') {
      if (!chord) return;
      const bus = ensureBus();
      if (!bus) return;
      const t = bus.ac.currentTime || 0;
      if (timbre === 'bass') {
        triggerBassNote(bus, chord.bassMidi, t, 0.85, 0.55);
      } else {
        triggerChordPad(bus, chord, timbre, t, 0.55);
      }
    }

    /**
     * @param {number} stepIdx
     * @param {number} cellIdx
     * @param {number} time
     */
    function scheduleStep(stepIdx, cellIdx, time) {
      const stepsPerBar = getStepsPerBar(cfg.rhythmPattern);
      const isHalf = cfg.beatsPerCell === 2;
      const stepsPerCell = isHalf ? stepsPerBar / 2 : stepsPerBar;
      const stepInCell = stepIdx % stepsPerCell;
      const barDurSec = (60 / Math.max(40, cfg.bpm)) * 4;
      const cellDurSec = isHalf ? barDurSec / 2 : barDurSec;
      const stepDurSec = barDurSec / stepsPerBar;

      if (cfg.drumPreset !== 'off') {
        triggerDrumStep(cfg.drumPreset, cfg.rhythmPattern, stepIdx, time);
      }

      const totalBars = cfg.loopBars && cfg.loopBars > 0 ? cfg.loopBars : 4;
      const barChord = getChordById(cfg.keyId, cfg.grid[cellIdx % totalBars]);

      if (cfg.accompEnabled && barChord) {
        const acompPat = cfg.accompPattern || 'pad';
        if (acompPat === 'pad') {
          if (stepInCell === 0) {
            const bus = ensureBus();
            if (bus) triggerChordPad(bus, barChord, cfg.accompTimbre, time, cellDurSec);
          }
        } else if (acompPat === 'pulse') {
          const pulseTable = isHalf ? ACCOMP_PULSE_STEPS_HALF : ACCOMP_PULSE_STEPS;
          const hits = pulseTable[cfg.rhythmPattern] || pulseTable.straight;
          if (hits.includes(stepInCell)) {
            const bus = ensureBus();
            const isSkank = cfg.rhythmPattern === 'reggae';
            const pulseDur = isSkank
              ? Math.min(0.18, stepDurSec * 1.15)
              : Math.max(0.2, stepDurSec * (cfg.rhythmPattern === 'triplet' ? 2.2 : 2.8));
            if (bus) triggerChordPad(bus, barChord, cfg.accompTimbre, time, pulseDur, isSkank);
          }
        } else if (acompPat === 'arp') {
          const isTriplet = cfg.rhythmPattern === 'triplet';
          if (isTriplet || stepInCell % 2 === 0) {
            const arpStep = isTriplet ? stepInCell : Math.floor(stepInCell / 2);
            const arpDur = stepDurSec * (isTriplet ? 1.35 : 2.2);
            const voicing = barChord.voicingMidi;
            if (voicing && voicing.length > 0) {
              const midi = voicing[ARP_NOTE_ORDER[arpStep % ARP_NOTE_ORDER.length] % voicing.length];
              const bus = ensureBus();
              if (bus) triggerAccompArpNote(bus, midi, cfg.accompTimbre, time, arpDur);
            }
          }
        }
      }

      if (cfg.bassEnabled) {
        const hasGridChords = cfg.grid.slice(0, totalBars).some(Boolean);
        const bassChord = hasGridChords ? barChord : getChordById(cfg.keyId, 'III');
        if (bassChord) {
          const bassPat = cfg.bassPattern || 'groove';
          if (bassPat === 'drone') {
            if (stepInCell === 0) {
              const bus = ensureBus();
              if (bus) triggerBassNote(bus, bassChord.bassMidi, time, 0.88, Math.max(0.45, cellDurSec * 0.96));
            }
          } else if (bassPat === 'octave') {
            const octTable = isHalf ? BASS_OCTAVE_PATTERNS_HALF : BASS_OCTAVE_PATTERNS;
            const pat = octTable[cfg.rhythmPattern] || octTable.straight;
            const hit = pat.find((p) => p.step === stepInCell);
            if (hit) {
              const bus = ensureBus();
              if (bus) triggerBassNote(bus, bassChord.bassMidi + hit.interval, time, hit.vel, stepDurSec * 2.8);
            }
          } else {
            const table = isHalf ? BASS_PATTERNS_HALF : BASS_PATTERNS;
            const pat = table[cfg.rhythmPattern] || table.straight;
            const hit = pat.find((p) => p.step === stepInCell);
            if (hit) {
              const bus = ensureBus();
              if (bus) triggerBassNote(bus, bassChord.bassMidi + hit.interval, time, hit.vel, stepDurSec * 3.1);
            }
          }
        }
      }

      if (typeof cfg.onStep === 'function') {
        const ac = busCtx || (typeof getSharedAudioCtx === 'function' ? getSharedAudioCtx() : null);
        const delayMs = ac ? Math.max(0, Math.round((time - (ac.currentTime || 0)) * 1000)) : 0;
        const beatsPerBar = 4;
        const stepsPerBeat = stepsPerBar / beatsPerBar;
        const beatIdx = stepIdx % stepsPerBeat === 0 ? Math.floor(stepIdx / stepsPerBeat) : -1;
        const info = { barIdx: cellIdx, cellIdx, stepIdx, stepsPerBar, beatIdx, isDownbeat: stepIdx === 0, isCellStart: stepInCell === 0, time };
        const tid = window.setTimeout(() => {
          uiTimers.delete(tid);
          cfg.onStep?.(info);
        }, delayMs);
        uiTimers.add(tid);
      }
    }

    function schedulerTick() {
      if (!isRunning) return;
      const bus = ensureBus();
      if (!bus) return;
      const lookaheadSec = 0.1;
      const stepsPerBar = getStepsPerBar(cfg.rhythmPattern);
      const isHalf = cfg.beatsPerCell === 2;
      const stepsPerCell = isHalf ? stepsPerBar / 2 : stepsPerBar;
      const stepDurSec = (60 / Math.max(40, cfg.bpm)) * (4 / stepsPerBar);
      const totalBars = cfg.loopBars && cfg.loopBars > 0 ? cfg.loopBars : 4;
      const now = bus.ac.currentTime || 0;
      if (nextStepTime < now - 0.15) nextStepTime = now + 0.02;

      while (nextStepTime < now + lookaheadSec) {
        scheduleStep(stepCursor, cellCursor, nextStepTime);
        nextStepTime += stepDurSec;
        stepCursor = (stepCursor + 1) % stepsPerBar;
        if (stepCursor % stepsPerCell === 0) {
          cellCursor = (cellCursor + 1) % totalBars;
        }
      }
    }

    function shouldRun() {
      if (cfg.drumPreset !== 'off' || cfg.bassEnabled) return true;
      if (cfg.accompEnabled && cfg.loopBars && cfg.loopBars > 0) {
        return cfg.grid.slice(0, cfg.loopBars).some(Boolean);
      }
      return false;
    }

    function syncRunning() {
      const want = shouldRun();
      if (want && !isRunning) {
        const bus = ensureBus();
        if (!bus) return;
        isRunning = true;
        stepCursor = 0;
        cellCursor = 0;
        nextStepTime = (bus.ac.currentTime || 0) + 0.03;
        schedulerTick();
        schedulerTimer = window.setInterval(schedulerTick, 25);
      } else if (!want && isRunning) {
        stopAll();
      }
    }

    function stopAll() {
      isRunning = false;
      if (schedulerTimer !== undefined) {
        clearInterval(schedulerTimer);
        schedulerTimer = undefined;
      }
      for (const tid of uiTimers) clearTimeout(tid);
      uiTimers.clear();
      for (const node of activeAccompNodes) safeStop(node, 0);
      activeAccompNodes.clear();
      for (const voice of Array.from(activeSustainVoices)) voice.release();
      activeSustainVoices.clear();
    }

    /** @param {Partial<typeof cfg>} patch */
    function setConfig(patch) {
      cfg = { ...cfg, ...patch };
      if (patch.beatsPerCell !== undefined) {
        cfg.beatsPerCell = patch.beatsPerCell === 4 ? 4 : 2;
      }
      if (Array.isArray(patch.grid)) cfg.grid = [...patch.grid];
      if (cfg.loopBars && cellCursor >= cfg.loopBars) cellCursor = 0;
      const stepsPerBar = getStepsPerBar(cfg.rhythmPattern);
      if (stepCursor >= stepsPerBar) stepCursor = 0;
    }

    return {
      playMelodyNote,
      startSustainedNote,
      playTapPulse,
      triggerDrumStep,
      playChordPreview,
      setConfig,
      getConfig: () => ({ ...cfg, grid: [...cfg.grid] }),
      syncRunning,
      stopAll,
      isRunning: () => isRunning
    };
  }

  ns.jamAudio = {
    JAM_KEYS,
    GLUCOPHONE_BASE_PETALS,
    JAM_CHORDS,
    CHORD_PRESETS,
    MELODY_TIMBRES,
    isSustainTimbre,
    DRUM_PRESETS,
    RHYTHM_PATTERNS,
    ACCOMP_TIMBRES,
    BASS_PATTERN_MODES,
    ACCOMP_PATTERNS,
    midiToFreq,
    midiToNoteName,
    getTransposedPetals,
    getPetalIdxByKeyCode,
    getTransposedChords,
    getChordById,
    getStepsPerBar,
    computeTapTempoBpm,
    createJamAudioEngine
  };
})();
