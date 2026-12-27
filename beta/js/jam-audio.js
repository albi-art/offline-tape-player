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
    },
    {
      id: 'ivm',
      degree: '4m',
      degreeNum: 4,
      quality: 'm',
      baseBass: 41,
      baseVoicing: [53, 56, 60, 65],
      names: { Am: 'Fm', 'C#m': 'Am', 'F#m': 'Dm' },
      ...chordToneForDegree(4)
    },
    {
      id: 'ii',
      degree: '2m',
      degreeNum: 2,
      quality: 'm',
      baseBass: 50,
      baseVoicing: [50, 53, 57, 62],
      names: { Am: 'Dm', 'C#m': 'F#m', 'F#m': 'Bm' },
      ...chordToneForDegree(2)
    }
  ];

  const CHORD_PRESETS = [
    { id: 'circle', label: '6m · 4 · 1 · 5', chords: ['i', 'VI', 'III', 'VII'] },
    { id: 'square', label: '1 · 5 · 6m · 4', chords: ['III', 'VII', 'i', 'VI'] },
    { id: 'diamond', label: '4 · 3\u2077 · 6m · 2\u2077', chords: ['VI', 'V7', 'i', 'IV7'] },
    { id: 'oval', label: '6m · 5 · 1 · 6m', chords: ['i', 'VII', 'III', 'i'] }
  ];

  // Full composition presets: chords + curated solo instruments + groove + bass + accompaniment + tempo/key
  const JAM_COMPOSITIONS = [
    {
      id: 'standby',
      name: 'Doo-Wop',
      label: 'Doo-Wop · 1 · 6m · 4 · 5',
      chords: ['III', 'i', 'VI', 'VII'],
      keyId: 'F#m',
      bpm: 118,
      beatsPerCell: 4,
      drumPreset: 'kick-shaker',
      rhythmPattern: 'syncopated',
      bassEnabled: true,
      bassPattern: 'groove',
      accompEnabled: true,
      accompTimbre: 'hammond',
      accompPattern: 'pad',
      melodyTimbres: ['saxophone'],
      xyX: 0.45,
      xyY: 0.48
    },
    {
      id: 'vinyl',
      name: 'Vinyl Jazz',
      label: 'Vinyl Jazz · 1 · 6m · 2m · 5',
      chords: ['III', 'i', 'ii', 'VII'],
      keyId: 'Am',
      bpm: 92,
      beatsPerCell: 2,
      drumPreset: 'shaker',
      rhythmPattern: 'syncopated',
      bassEnabled: true,
      bassPattern: 'octave',
      accompEnabled: true,
      accompTimbre: 'hammond',
      accompPattern: 'arp',
      melodyTimbres: ['xylophone', 'trumpet'],
      xyX: 0.62,
      xyY: 0.58
    },
    {
      id: 'sun',
      name: 'Sunny Drive',
      label: 'Sunny Drive · 1 · 4 · 5 · 4',
      chords: ['III', 'VI', 'VII', 'VI'],
      keyId: 'C#m',
      bpm: 112,
      beatsPerCell: 2,
      drumPreset: 'beat',
      rhythmPattern: 'reggae',
      bassEnabled: true,
      bassPattern: 'groove',
      accompEnabled: true,
      accompTimbre: 'hammond',
      accompPattern: 'pulse',
      melodyTimbres: ['glucophone', 'xylophone'],
      xyX: 0.72,
      xyY: 0.64
    },
    {
      id: 'sunset',
      name: 'Sunset',
      label: 'Sunset · 1 · 4 · 4m · 1',
      chords: ['III', 'VI', 'ivm', 'III'],
      keyId: 'F#m',
      bpm: 78,
      beatsPerCell: 4,
      drumPreset: 'shaker',
      rhythmPattern: 'straight',
      bassEnabled: true,
      bassPattern: 'drone',
      accompEnabled: true,
      accompTimbre: 'choir',
      accompPattern: 'pad',
      melodyTimbres: ['flute', 'saxophone'],
      xyX: 0.36,
      xyY: 0.50
    },
    {
      id: 'lofi',
      name: 'Lo-Fi',
      label: 'Lo-Fi · 2m · 5 · 1 · 6m',
      chords: ['ii', 'VII', 'III', 'i'],
      keyId: 'Am',
      bpm: 82,
      beatsPerCell: 2,
      drumPreset: 'kick-shaker',
      rhythmPattern: 'syncopated',
      bassEnabled: true,
      bassPattern: 'groove',
      accompEnabled: true,
      accompTimbre: 'hammond',
      accompPattern: 'pad',
      melodyTimbres: ['flute', 'trumpet'],
      xyX: 0.50,
      xyY: 0.54
    },
    {
      id: 'battery',
      name: 'Andalusian',
      label: 'Andalusian · 6m · 5 · 4 · 3\u2077',
      chords: ['i', 'VII', 'VI', 'V7'],
      keyId: 'Am',
      bpm: 88,
      beatsPerCell: 2,
      drumPreset: 'kick-shaker',
      rhythmPattern: 'straight',
      bassEnabled: true,
      bassPattern: 'groove',
      accompEnabled: true,
      accompTimbre: 'hammond',
      accompPattern: 'pad',
      melodyTimbres: ['glucophone', 'flute'],
      xyX: 0.55,
      xyY: 0.52
    }
  ];

  // Chord-following solo scales per chord for composition presets (transposed from Am)
  const BATTERY_CHORD_IDS = ['i', 'VII', 'VI', 'V7'];
  /** @type {Record<string, number[]>} */
  const CHORD_SOLO_BASE_SCALES = {
    i:   [57, 60, 64, 67, 69, 71, 72, 74, 76, 79],
    VII: [55, 59, 62, 64, 67, 69, 71, 74, 76, 79],
    VI:  [53, 57, 60, 62, 65, 67, 69, 72, 74, 77],
    V7:  [52, 56, 59, 62, 64, 68, 71, 74, 76, 80],
    III: [60, 62, 64, 67, 69, 72, 74, 76, 79, 81],
    ii:  [57, 60, 62, 65, 67, 69, 72, 74, 77, 79],
    ivm: [56, 60, 63, 65, 68, 72, 75, 77, 80, 84]
  };
  const BATTERY_CELL_Y_BIAS = [0.10, 0.02, -0.06, -0.02];

  /** @type {Record<string, Record<string, Record<string, number[]>>>} */
  const COMPOSITION_MOTIFS = {
    battery: {
      low: {
        i:   [57, 60, 64, 60],
        VII: [55, 59, 62, 59],
        VI:  [53, 57, 60, 57],
        V7:  [52, 56, 59, 56]
      },
      mid: {
        i:   [69, 72, 71, 69],
        VII: [67, 71, 69, 67],
        VI:  [65, 69, 67, 65],
        V7:  [64, 68, 71, 68]
      },
      high: {
        i:   [76, 72, 74, 76],
        VII: [74, 71, 72, 74],
        VI:  [72, 69, 71, 72],
        V7:  [71, 68, 71, 76]
      }
    },
    standby: {
      low: {
        III: [60, 64, 62, 60],
        i:   [57, 60, 59, 57],
        VI:  [53, 57, 60, 57],
        VII: [55, 59, 62, 59]
      },
      mid: {
        III: [72, 76, 74, 72],
        i:   [69, 72, 71, 69],
        VI:  [65, 69, 72, 69],
        VII: [67, 71, 74, 71]
      },
      high: {
        III: [76, 79, 76, 74],
        i:   [72, 76, 74, 72],
        VI:  [72, 77, 74, 72],
        VII: [74, 79, 76, 74]
      }
    },
    vinyl: {
      low: {
        III: [60, 62, 64, 60],
        i:   [57, 60, 64, 60],
        ii:  [57, 60, 62, 57],
        VII: [55, 59, 62, 59]
      },
      mid: {
        III: [72, 74, 76, 72],
        i:   [69, 72, 76, 72],
        ii:  [65, 69, 72, 69],
        VII: [67, 71, 74, 71]
      },
      high: {
        III: [76, 79, 74, 76],
        i:   [76, 72, 74, 76],
        ii:  [74, 77, 72, 74],
        VII: [74, 79, 76, 74]
      }
    },
    sun: {
      low: {
        III: [60, 64, 67, 64],
        VI:  [57, 60, 65, 60],
        VII: [59, 62, 67, 62]
      },
      mid: {
        III: [72, 76, 79, 76],
        VI:  [69, 72, 77, 72],
        VII: [71, 74, 79, 74]
      },
      high: {
        III: [76, 79, 81, 79],
        VI:  [72, 77, 79, 77],
        VII: [74, 79, 76, 74]
      }
    },
    sunset: {
      low: {
        III: [60, 64, 62, 60],
        VI:  [57, 60, 62, 60],
        ivm: [56, 60, 63, 56]
      },
      mid: {
        III: [72, 76, 74, 72],
        VI:  [69, 72, 74, 72],
        ivm: [68, 72, 75, 68]
      },
      high: {
        III: [76, 79, 74, 76],
        VI:  [72, 74, 77, 74],
        ivm: [75, 77, 80, 75]
      }
    },
    lofi: {
      low: {
        ii:  [57, 60, 62, 60],
        VII: [55, 59, 62, 60],
        III: [60, 64, 62, 60],
        i:   [57, 60, 64, 62]
      },
      mid: {
        ii:  [65, 69, 72, 69],
        VII: [67, 71, 74, 72],
        III: [71, 72, 76, 72],
        i:   [69, 72, 76, 74]
      },
      high: {
        ii:  [74, 72, 77, 74],
        VII: [74, 76, 79, 74],
        III: [76, 79, 74, 76],
        i:   [76, 74, 79, 76]
      }
    }
  };

  /**
   * Find a composition preset whose 4-bar chord loop matches the active grid.
   * @param {Array<string | null | undefined>} grid
   * @param {number} [loopBars]
   */
  function findMatchingComposition(grid, loopBars = 4) {
    if (!Array.isArray(grid) || loopBars !== 4) return null;
    return JAM_COMPOSITIONS.find((comp) => comp.chords.every((id, idx) => grid[idx] === id)) || null;
  }

  /**
   * Check whether the active 4-bar chord loop matches the Battery Andalusian progression (6m - 5 - 4 - 3⁷).
   * @param {Array<string | null | undefined>} grid
   * @param {number} [loopBars]
   */
  function isBatteryProgression(grid, loopBars = 4) {
    if (!Array.isArray(grid) || loopBars !== 4) return false;
    return BATTERY_CHORD_IDS.every((id, idx) => grid[idx] === id);
  }

  /**
   * Return 10 ascending MIDI notes tailored to the given chord inside composition solo modes.
   * @param {string} keyId
   * @param {string | null | undefined} chordId
   */
  function getCompositionSoloScale(keyId, chordId) {
    const key = findKey(keyId);
    const base = chordId ? CHORD_SOLO_BASE_SCALES[chordId] : null;
    if (!base) return getScaleNotes(keyId);
    return base
      .map((m, idx) => ({ idx, midi: m + key.semitones, chordId: String(chordId) }))
      .sort((a, b) => a.midi - b.midi);
  }

  /** @param {string} keyId @param {string | null | undefined} chordId */
  function getBatteryCoverScale(keyId, chordId) {
    return getCompositionSoloScale(keyId, chordId);
  }

  /**
   * Pick a chord-locked note from the given composition preset motif.
   * @param {string} compId
   * @param {string} keyId
   * @param {string | null | undefined} chordId
   * @param {number} phaseIdx
   * @param {number} y
   * @param {() => number} [randFn]
   */
  function pickCompositionSoloNote(compId, keyId, chordId, phaseIdx, y, randFn = Math.random) {
    const scale = getCompositionSoloScale(keyId, chordId);
    const tier = y < 0.34 ? 'low' : y > 0.68 ? 'high' : 'mid';
    const baseSeq = chordId ? COMPOSITION_MOTIFS[compId]?.[tier]?.[chordId] : null;
    if (!baseSeq || !baseSeq.length || !scale.length) {
      const idx = pickNextAutoSoloNote(4, y, scale.length, randFn);
      return { idx, midi: scale[idx]?.midi ?? 69 };
    }
    const semitones = findKey(keyId).semitones;
    const slot = Math.max(0, Math.min(3, Math.floor(Number(phaseIdx) || 0) % 4));
    const findNearestIdx = (/** @type {number} */ targetMidi) => {
      let best = 0;
      let bestDist = Infinity;
      for (let i = 0; i < scale.length; i++) {
        const d = Math.abs(scale[i].midi - targetMidi);
        if (d < bestDist) { bestDist = d; best = i; }
      }
      return best;
    };
    const r = randFn();
    let targetMidi = baseSeq[slot] + semitones;
    let idx = findNearestIdx(targetMidi);
    if (slot === 0) {
      if (r >= 0.85 && baseSeq.length > 1) {
        targetMidi = baseSeq[1] + semitones;
        idx = findNearestIdx(targetMidi);
      }
    } else if (r >= 0.75) {
      const step = randFn() < 0.5 ? -1 : 1;
      idx = Math.max(0, Math.min(scale.length - 1, idx + step));
    }
    return { idx, midi: scale[idx].midi };
  }

  /**
   * Pick a chord-locked note from an original descending Andalusian ballad motif for the Battery preset.
   * @param {string} keyId
   * @param {string | null | undefined} chordId
   * @param {number} phaseIdx
   * @param {number} y
   * @param {() => number} [randFn]
   */
  function pickBatteryCoverNote(keyId, chordId, phaseIdx, y, randFn = Math.random) {
    return pickCompositionSoloNote('battery', keyId, chordId, phaseIdx, y, randFn);
  }

  const MELODY_TIMBRES = [
    { id: 'glucophone', label: 'Glucophone', sustain: false },
    { id: 'xylophone', label: 'Xylophone', sustain: false },
    { id: 'flute', label: 'Flute', sustain: true },
    { id: 'trumpet', label: 'Trumpet', sustain: true },
    { id: 'saxophone', label: 'Saxophone', sustain: true }
  ];

  /** @type {Record<string, { yBias: number, percRole?: string, densityMul?: number, beatMul?: number, staggerBeats?: number }>} */
  const TIMBRE_PART_PROFILES = {
    glucophone: { yBias: 0, percRole: 'grounded', densityMul: 1.0 },
    xylophone: { yBias: 0.16, percRole: 'sparkle', densityMul: 0.80 },
    flute: { yBias: 0.18, beatMul: 1.0, staggerBeats: 0.0 },
    trumpet: { yBias: 0.04, beatMul: 1.15, staggerBeats: 1.0 },
    saxophone: { yBias: -0.18, beatMul: 1.25, staggerBeats: 0.5 }
  };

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
  const SCHEDULER_TICK_MS = 35;
  const LOOKAHEAD_SEC = 0.18;

  /**
   * Sorted pentatonic scale notes for the given key (low -> high MIDI).
   * @param {string} keyId
   */
  function getScaleNotes(keyId) {
    return getTransposedPetals(keyId)
      .map((p) => ({ midi: p.midi, degree: p.degree, octaveShift: p.octaveShift, label: p.label }))
      .sort((a, b) => a.midi - b.midi);
  }

  /**
   * Map X coordinate [0..1] to auto-solo note density [0.28..0.82].
   * @param {number} x
   */
  function getAutoSoloDensity(x) {
    const cx = Math.max(0, Math.min(1, Number.isFinite(Number(x)) ? Number(x) : 0.5));
    return 0.28 + cx * 0.54;
  }

  /**
   * Pick next note index in scale stepping ±1..±2 around the Y melodic center, strictly clamped to [0, scaleLen - 1].
   * @param {number} prevIdx
   * @param {number} y
   * @param {number} scaleLen
   * @param {() => number} [randFn]
   */
  function pickNextAutoSoloNote(prevIdx, y, scaleLen, randFn = Math.random) {
    if (!(scaleLen > 0)) return 0;
    const maxIdx = scaleLen - 1;
    const cy = Math.max(0, Math.min(1, Number.isFinite(Number(y)) ? Number(y) : 0.5));
    const centerIdx = Math.max(0, Math.min(maxIdx, Math.round(cy * maxIdx)));
    const cur = Math.max(0, Math.min(maxIdx, Number.isFinite(Number(prevIdx)) ? Math.round(Number(prevIdx)) : centerIdx));
    const diff = centerIdx - cur;
    const mag = randFn() < 0.68 ? 1 : 2;
    let dir;
    if (diff >= 2) dir = randFn() < 0.78 ? 1 : -1;
    else if (diff <= -2) dir = randFn() < 0.78 ? -1 : 1;
    else if (diff === 1) dir = randFn() < 0.62 ? 1 : -1;
    else if (diff === -1) dir = randFn() < 0.62 ? -1 : 1;
    else dir = randFn() < 0.5 ? 1 : -1;
    let next = cur + dir * mag;
    if (next < 0) next = cur + mag;
    if (next > maxIdx) next = cur - mag;
    return Math.max(0, Math.min(maxIdx, next));
  }

  /**
   * Pick a consonant pentatonic harmony index (±2 scale degrees) distinct from primaryIdx.
   * @param {number} primaryIdx
   * @param {number} scaleLen
   * @param {() => number} [randFn]
   */
  function pickHarmonyNoteIdx(primaryIdx, scaleLen, randFn = Math.random) {
    if (!Number.isFinite(scaleLen) || scaleLen < 2) return -1;
    const maxIdx = Math.floor(scaleLen) - 1;
    const cur = Math.max(0, Math.min(maxIdx, Math.round(Number(primaryIdx) || 0)));
    let candidates = [cur - 2, cur + 2].filter((idx) => idx >= 0 && idx <= maxIdx && idx !== cur);
    if (candidates.length === 0) {
      candidates = [cur - 1, cur + 1].filter((idx) => idx >= 0 && idx <= maxIdx && idx !== cur);
    }
    if (candidates.length === 0) return -1;
    if (candidates.length === 1) return candidates[0];
    const r = randFn();
    if (cur >= (maxIdx + 1) / 2) {
      return r < 0.65 ? candidates[0] : candidates[1];
    }
    return r < 0.65 ? candidates[1] : candidates[0];
  }

  /**
   * Compute sustained wind phrase timing and polyphony probability from pad X density and beat duration.
   * @param {number} x
   * @param {number} beatDurSec
   */
  function getWindPhraseParams(x, beatDurSec) {
    const cx = Math.max(0, Math.min(1, Number(x) || 0));
    const beat = Math.max(0.25, Number(beatDurSec) || 0.7);
    const phraseBeats = 4.0 - cx * 3.5;
    const stepAdvanceSec = Math.max(0.22, Math.min(4.8, beat * phraseBeats));
    const crossfadeSec = Math.min(0.32, Math.max(0.08, stepAdvanceSec * 0.22));
    const noteDur = Math.min(5.2, stepAdvanceSec + crossfadeSec);
    const entryProb = 1;
    const polyProb = 0.22 + cx * 0.32;
    return { phraseBeats, stepAdvanceSec, crossfadeSec, noteDur, entryProb, polyProb };
  }

  /**
   * Compute slow 4-bar phrase breathing multiplier and per-hit velocity variation (0 extra AudioNodes).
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
    const breath = 0.90 + 0.16 * (0.5 - 0.5 * Math.cos(phase * Math.PI * 2));
    const jitter = 0.92 + randFn() * 0.16;
    return { breath, velMul: Math.max(0.75, Math.min(1.18, breath * jitter)) };
  }

  /**
   * Compute subtle micro-timing offset for off-beat human groove (0 on downbeats).
   * @param {number} stepIdx
   * @param {number} stepsPerBar
   * @param {'drums' | 'bass' | 'accomp' | 'solo' | 'solo-wind'} role
   * @param {() => number} [randFn]
   */
  function getHumanizeTimeOffset(stepIdx, stepsPerBar, role, randFn = Math.random) {
    if (stepIdx % Math.max(1, stepsPerBar) === 0) return 0;
    if (role === 'drums') return (randFn() - 0.5) * 0.008;
    if (role === 'bass') return (randFn() - 0.5) * 0.010;
    if (role === 'accomp') return 0.002 + randFn() * 0.007;
    if (role === 'solo-wind') return randFn() * 0.005;
    return 0.002 + randFn() * 0.010;
  }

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
    /** @type {GainNode | null} */
    let wetLow = null;
    /** @type {GainNode | null} */
    let wetMid = null;
    /** @type {GainNode | null} */
    let wetHigh = null;
    /** @type {StereoPannerNode | null} */
    let panLeft = null;
    /** @type {StereoPannerNode | null} */
    let panSoftLeft = null;
    /** @type {StereoPannerNode | null} */
    let panSoftRight = null;
    /** @type {StereoPannerNode | null} */
    let panRight = null;
    /** @type {AudioNode | null} */
    let busOutNode = null;
    let spatialAttached = false;
    /** @type {GainNode | null} */
    let spatialDryGain = null;
    /** @type {GainNode | null} */
    let spatialSpeakersGain = null;
    /** @type {GainNode | null} */
    let spatialHrtfGain = null;
    /** @type {AudioBuffer | null} */
    let noiseBuffer = null;

    const STOP_FADE_SEC = 0.32;
    let masterMutedByStop = false;
    /** @type {Set<any>} */
    const pendingStopNodes = new Set();
    /** @type {Set<any>} */
    const activeAccompNodes = new Set();
    /** @type {Map<string, Set<any>>} */
    const activeSoloNodesByTimbre = new Map();
    /** @type {Map<string, { lastIdx: number, windNextNoteTime: number, windHarmFreeTime: number, initialized: boolean }>} */
    const soloPartStates = new Map();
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
      bpm: 60,
      keyId: 'Am',
      masterVolume: 0.85,
      spatialMode: 0,
      melodyTimbre: 'glucophone',
      /** @type {string[]} */
      melodyTimbres: ['glucophone'],
      drumPreset: 'off',
      rhythmPattern: 'straight',
      accompEnabled: true,
      accompTimbre: 'hammond',
      accompPattern: 'pad',
      bassEnabled: false,
      bassPattern: 'groove',
      autoSoloEnabled: false,
      autoSoloX: 0.5,
      autoSoloY: 0.5,
      beatsPerCell: 2,
      /** @type {number} */
      loopBars: 4,
      /** @type {Array<string | null>} */
      grid: [null, null, null, null],
      /** @type {((info: { barIdx: number, cellIdx: number, stepIdx: number, stepsPerBar: number, beatIdx: number, isDownbeat: boolean, isCellStart: boolean, time: number }) => void) | null} */
      onStep: null,
      /** @type {((info: { noteIdx: number, midi: number, velocity: number, time: number }) => void) | null} */
      onSoloNote: null
    };

    function ensureBus() {
      const ac = typeof getSharedAudioCtx === 'function' ? getSharedAudioCtx() : null;
      if (!ac) return null;
      if (busCtx === ac && masterGain) {
        return { ac, master: masterGain, reverb: reverbSend, wetLow, wetMid, wetHigh, panLeft, panSoftLeft, panSoftRight, panRight, noise: noiseBuffer };
      }
      busCtx = ac;
      busOutNode = null;
      spatialAttached = false;
      spatialDryGain = null;
      spatialSpeakersGain = null;
      spatialHrtfGain = null;
      masterMutedByStop = false;
      pendingStopNodes.clear();
      masterGain = ac.createGain();
      safeSet(masterGain.gain, Math.max(0, Math.min(1, Number(cfg.masterVolume) || 0.85)), ac.currentTime || 0);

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
      busOutNode = outNode;
      try { outNode.connect(ac.destination); } catch {}

      reverbSend = null;
      wetLow = null;
      wetMid = null;
      wetHigh = null;
      panLeft = null;
      panSoftLeft = null;
      panSoftRight = null;
      panRight = null;
      if (typeof ac.createStereoPanner === 'function') {
        try {
          const mkPan = (/** @type {number} */ panVal) => {
            const p = ac.createStereoPanner();
            safeSet(p.pan, panVal, ac.currentTime || 0);
            p.connect(masterGain);
            return p;
          };
          panLeft = mkPan(-0.22);
          panSoftLeft = mkPan(-0.14);
          panSoftRight = mkPan(0.16);
          panRight = mkPan(0.22);
        } catch {}
      }
      if (typeof ac.createConvolver === 'function') {
        try {
          const impulse = createReverbImpulse(ac, 2.4, 1.85);
          if (impulse) {
            const send = ac.createGain();
            safeSet(send.gain, 0.95, ac.currentTime || 0);
            const conv = ac.createConvolver();
            conv.buffer = impulse;
            send.connect(conv);
            conv.connect(masterGain);
            reverbSend = send;

            // Pre-allocate 3 shared send levels to avoid per-note GainNode churn
            const mkSend = (/** @type {number} */ level) => {
              const g = ac.createGain();
              safeSet(g.gain, level, ac.currentTime || 0);
              g.connect(send);
              return g;
            };
            wetLow = mkSend(0.30);
            wetMid = mkSend(0.52);
            wetHigh = mkSend(0.74);
          }
        } catch {}
      }

      noiseBuffer = createShortNoiseBuffer(ac, 0.5);
      if (cfg.spatialMode > 0) {
        ensureSpatialBus();
        applySpatialGains();
      }
      return { ac, master: masterGain, reverb: reverbSend, wetLow, wetMid, wetHigh, panLeft, panSoftLeft, panSoftRight, panRight, noise: noiseBuffer };
    }

    /**
     * Lazily attach master-bus Spatial Audio (Speakers + 360° Headphones) only when mode > 0.
     */
    function ensureSpatialBus() {
      if (spatialAttached || !busCtx || !busOutNode) return;
      const ac = busCtx;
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

        // Headphones mode: 360° orbit (stereo pan + cosine behind-head lowpass & subtle depth)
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
      if (!spatialAttached || !busCtx) return;
      const now = busCtx.currentTime || 0;
      const m = cfg.spatialMode === 1 || cfg.spatialMode === 2 ? cfg.spatialMode : 0;
      const rampGain = (/** @type {GainNode | null} */ node, /** @type {number} */ target) => {
        if (!node?.gain) return;
        try {
          if (typeof node.gain.cancelScheduledValues === 'function') node.gain.cancelScheduledValues(now);
          safeSet(node.gain, typeof node.gain.value === 'number' ? node.gain.value : target, now);
          safeLinear(node.gain, target, now + 0.06);
        } catch {
          node.gain.value = target;
        }
      };
      rampGain(spatialDryGain, m === 0 || (!spatialSpeakersGain && m > 0) ? 1 : 0);
      rampGain(spatialSpeakersGain, m === 1 ? 1 : 0);
      rampGain(spatialHrtfGain, m === 2 ? 1 : 0);
    }

    function wakeMasterGain() {
      if (!masterMutedByStop) return;
      masterMutedByStop = false;
      for (const node of pendingStopNodes) safeStop(node, 0);
      pendingStopNodes.clear();
      if (masterGain?.gain && busCtx) {
        const now = busCtx.currentTime || 0;
        const target = Math.max(0, Math.min(1, Number(cfg.masterVolume) || 0.85));
        try {
          if (typeof masterGain.gain.cancelScheduledValues === 'function') masterGain.gain.cancelScheduledValues(now);
          const cur = Math.max(0.0001, typeof masterGain.gain.value === 'number' ? masterGain.gain.value : 0.0001);
          safeSet(masterGain.gain, cur, now);
          safeLinear(masterGain.gain, target, now + 0.025);
        } catch {
          masterGain.gain.value = target;
        }
      }
    }

    /** @param {number} vol */
    function setMasterVolume(vol) {
      const clamped = Math.max(0, Math.min(1, Number.isFinite(Number(vol)) ? Number(vol) : 0.85));
      cfg.masterVolume = clamped;
      if (masterMutedByStop) {
        wakeMasterGain();
        return;
      }
      if (masterGain?.gain && busCtx) {
        const now = busCtx.currentTime || 0;
        try {
          if (typeof masterGain.gain.cancelScheduledValues === 'function') masterGain.gain.cancelScheduledValues(now);
          safeSet(masterGain.gain, typeof masterGain.gain.value === 'number' ? masterGain.gain.value : clamped, now);
          safeLinear(masterGain.gain, clamped, now + 0.03);
        } catch {
          masterGain.gain.value = clamped;
        }
      }
    }

    /** @param {number} mode */
    function setSpatialMode(mode) {
      const m = mode === 1 || mode === 2 ? mode : 0;
      cfg.spatialMode = m;
      if (m > 0) {
        ensureBus();
        ensureSpatialBus();
      }
      applySpatialGains();
    }

    /**
     * Route dry signal through one of 4 static stereo panner buses (zero per-note allocations).
     * @param {any} bus
     * @param {AudioNode} node
     * @param {number} [pan]
     */
    function routeDry(bus, node, pan = 0) {
      if (!pan || !bus.panLeft) {
        node.connect(bus.master);
        return;
      }
      const target = pan <= -0.18
        ? bus.panLeft
        : pan < 0
          ? bus.panSoftLeft
          : pan >= 0.19
            ? bus.panRight
            : bus.panSoftRight;
      node.connect(target || bus.master);
    }

    /**
     * Route a voice into one of the 3 shared reverb send buses (zero per-note allocations).
     * @param {any} bus
     * @param {AudioNode} node
     * @param {number} wetLevel
     */
    function routeWet(bus, node, wetLevel = 0.28) {
      if (!bus.reverb || wetLevel <= 0) return;
      const target = wetLevel <= 0.22
        ? bus.wetLow
        : wetLevel <= 0.36
          ? bus.wetMid
          : bus.wetHigh;
      try { node.connect(target || bus.reverb); } catch {}
    }

    /**
     * @param {any} bus
     * @param {number} freq
     * @param {number} q
     * @param {number} t
     * @param {number} dur
     * @param {number} peak
     * @param {'bandpass' | 'highpass' | 'lowpass'} type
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
     * Build a wind/brass voice (trumpet, saxophone, flute) for one-shot, legato, or sustained playback.
     * @param {any} bus
     * @param {string} timbre
     * @param {number} freq
     * @param {number} t
     * @param {boolean} sustained
     * @param {number} [vel]
     * @param {number} [durSec]
     * @param {boolean} [legato]
     */
    function buildWindVoice(bus, timbre, freq, t, sustained, vel = 1, durSec, legato = false) {
      const { ac, master } = bus;
      /** @type {any[]} */
      const sources = [];
      const env = ac.createGain();
      /** @type {any} */
      let releaseFilter = null;
      let releaseFilterTarget = 450;
      let releaseSec = 0.16;
      const isLegato = !sustained && Boolean(legato);
      const tailDur = Number.isFinite(durSec) ? Math.max(0.22, Math.min(0.75, Number(durSec))) : 0.62;
      const phraseDur = Number.isFinite(durSec) ? Math.max(0.24, Math.min(5.4, Number(durSec))) : 1.45;
      const bright = 0.72 + vel * 0.42;
      const microCents = (Math.random() - 0.5) * 7;
      let stopSec = tailDur + 0.08;

      if (timbre === 'trumpet') {
        releaseSec = 0.14;
        stopSec = isLegato ? phraseDur + 0.06 : tailDur + 0.06;
        safeSet(env.gain, 0.0001, t);
        if (isLegato) {
          const attackSec = Math.min(0.16, Math.max(0.04, phraseDur * 0.18));
          const relSec = Math.min(0.36, Math.max(0.08, phraseDur * 0.30));
          const sustainEnd = Math.min(t + phraseDur - 0.04, Math.max(t + attackSec + 0.03, t + phraseDur - relSec));
          safeLinear(env.gain, 0.18 * vel, t + attackSec);
          safeLinear(env.gain, 0.155 * vel, sustainEnd);
          safeExp(env.gain, 0.0001, t + phraseDur);
        } else {
          safeLinear(env.gain, 0.22 * vel, t + 0.042);
          if (sustained) {
            safeLinear(env.gain, 0.18 * vel, t + 0.12);
          } else {
            safeLinear(env.gain, 0.16 * vel, t + Math.min(0.14, tailDur * 0.35));
            safeExp(env.gain, 0.0001, t + tailDur);
          }
        }

        const osc1 = ac.createOscillator();
        const osc2 = ac.createOscillator();
        osc1.type = 'sawtooth';
        osc2.type = 'triangle';
        safeSet(osc1.frequency, freq, t);
        safeSet(osc2.frequency, freq, t);
        if (osc1.detune) safeSet(osc1.detune, microCents, t);
        if (osc2.detune) safeSet(osc2.detune, 4 + microCents, t);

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
          if (isLegato) {
            const attackSec = Math.min(0.16, Math.max(0.04, phraseDur * 0.18));
            const relSec = Math.min(0.36, Math.max(0.08, phraseDur * 0.30));
            const sustainEnd = Math.min(t + phraseDur - 0.04, Math.max(t + attackSec + 0.03, t + phraseDur - relSec));
            safeLinear(lp.frequency, Math.max(380, Math.min(2000, freq * 4.2) * bright), Math.min(sustainEnd - 0.01, t + attackSec * 1.1));
            safeExp(lp.frequency, Math.max(380, Math.min(1300, freq * 2.6) * bright), sustainEnd);
            safeExp(lp.frequency, 420, t + phraseDur);
          } else {
            safeLinear(lp.frequency, Math.max(380, Math.min(sustained ? 2500 : 2600, freq * 5.2) * bright), t + 0.055);
            safeExp(
              lp.frequency,
              Math.max(380, (sustained ? Math.max(520, Math.min(1550, freq * 3.0)) : Math.max(480, Math.min(1400, freq * 2.8))) * bright),
              t + (sustained ? 0.22 : 0.35)
            );
          }
          if (sustained) {
            releaseFilter = lp;
            releaseFilterTarget = 450;
          }
          mix.connect(lp);
          lp.connect(env);
        } else {
          mix.connect(env);
        }
        routeDry(bus, env, 0.22);
        routeWet(bus, env, sustained ? 0.34 : 0.32);
        sources.push(osc1, osc2, lfo);
      } else if (timbre === 'saxophone') {
        const saxFreq = freq * 0.5;
        releaseSec = 0.18;
        stopSec = isLegato ? phraseDur + 0.06 : tailDur + 0.08;
        safeSet(env.gain, 0.0001, t);
        if (isLegato) {
          const attackSec = Math.min(0.18, Math.max(0.045, phraseDur * 0.20));
          const relSec = Math.min(0.40, Math.max(0.09, phraseDur * 0.32));
          const sustainEnd = Math.min(t + phraseDur - 0.04, Math.max(t + attackSec + 0.03, t + phraseDur - relSec));
          safeLinear(env.gain, 0.22 * vel, t + attackSec);
          safeLinear(env.gain, 0.19 * vel, sustainEnd);
          safeExp(env.gain, 0.0001, t + phraseDur);
        } else {
          safeLinear(env.gain, 0.28 * vel, t + 0.055);
          if (sustained) {
            safeLinear(env.gain, 0.22 * vel, t + 0.15);
          } else {
            safeLinear(env.gain, 0.2 * vel, t + Math.min(0.18, tailDur * 0.35));
            safeExp(env.gain, 0.0001, t + tailDur);
          }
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
          safeSet(osc.frequency, saxFreq * (isLegato ? 0.992 : 0.988), t);
          safeLinear(osc.frequency, saxFreq, t + (isLegato ? 0.09 : 0.045));
          if (osc.detune) safeSet(osc.detune, microCents, t);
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
          safeSet(bp.frequency, Math.min(950, Math.max(420, saxFreq * 2.4)) * (0.90 + vel * 0.16), t);
          safeSet(bp.Q, 1.4, t);
          const lp = ac.createBiquadFilter();
          lp.type = 'lowpass';
          safeSet(lp.frequency, Math.max(480, 1350 * bright), t);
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
        if (!isLegato) {
          playNoiseBurst(bus, 'bandpass', Math.min(1800, saxFreq * 3.5), 2.0, t, 0.036, 0.035, -0.14);
        }
        routeDry(bus, env, -0.14);
        routeWet(bus, env, 0.38);
        sources.push(osc1, osc2, osc3, lfo);
      } else {
        // Flute
        releaseSec = 0.16;
        stopSec = isLegato ? phraseDur + 0.06 : tailDur + 0.08;
        safeSet(env.gain, 0.0001, t);
        if (isLegato) {
          const attackSec = Math.min(0.22, Math.max(0.05, phraseDur * 0.22));
          const relSec = Math.min(0.44, Math.max(0.10, phraseDur * 0.34));
          const sustainEnd = Math.min(t + phraseDur - 0.04, Math.max(t + attackSec + 0.03, t + phraseDur - relSec));
          safeLinear(env.gain, 0.21 * vel, t + attackSec);
          safeLinear(env.gain, 0.185 * vel, sustainEnd);
          safeExp(env.gain, 0.0001, t + phraseDur);
        } else if (sustained) {
          safeLinear(env.gain, 0.25 * vel, t + 0.06);
          safeLinear(env.gain, 0.22 * vel, t + 0.14);
        } else {
          safeLinear(env.gain, 0.25 * vel, t + 0.05);
          safeExp(env.gain, 0.0001, t + tailDur);
        }

        const osc1 = ac.createOscillator();
        const osc2 = ac.createOscillator();
        const g2 = ac.createGain();
        osc1.type = 'sine';
        osc2.type = 'triangle';
        safeSet(osc1.frequency, freq, t);
        safeSet(osc2.frequency, freq * 2, t);
        if (osc1.detune) safeSet(osc1.detune, microCents, t);
        if (osc2.detune) safeSet(osc2.detune, microCents, t);
        safeSet(g2.gain, 0.14 * (0.68 + vel * 0.48), t);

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
        if (!isLegato) {
          playNoiseBurst(bus, 'bandpass', Math.min(3200, freq * 2.2), 2.2, t, 0.055, 0.05, -0.22);
        }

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

        routeDry(bus, env, -0.22);
        routeWet(bus, env, 0.44);
        sources.push(osc1, osc2, lfo);
      }

      return { env, sources, releaseFilter, releaseFilterTarget, releaseSec, stopSec };
    }

    /**
     * @param {number} midi
     * @param {string} timbre
     * @param {number} [atTime]
     * @param {number} [velocity]
     * @param {number} [durSec]
     * @param {{ legato?: boolean }} [opts]
     */
    function playMelodyNote(midi, timbre = 'glucophone', atTime, velocity = 1, durSec, opts = {}) {
      const bus = ensureBus();
      if (!bus) return;
      wakeMasterGain();
      const { ac, master } = bus;
      const t = Math.max(ac.currentTime || 0, atTime ?? (ac.currentTime || 0));
      const vel = Math.max(0.15, Math.min(1, Number.isFinite(Number(velocity)) ? Number(velocity) : 1));
      const freq = midiToFreq(midi);

      if (timbre === 'trumpet' || timbre === 'saxophone' || timbre === 'flute') {
        const v = buildWindVoice(bus, timbre, freq, t, false, vel, durSec, Boolean(opts && opts.legato));
        for (const src of v.sources) {
          trackSolo(src, timbre);
          safeStart(src, t);
          safeStop(src, t + v.stopSec);
        }
        return;
      }

      if (timbre === 'xylophone') {
        const microCents = (Math.random() - 0.5) * 7;
        const env = ac.createGain();
        safeSet(env.gain, 0.0001, t);
        safeLinear(env.gain, 0.34 * vel, t + 0.004);
        safeExp(env.gain, 0.0001, t + 0.34);

        const osc1 = ac.createOscillator();
        osc1.type = 'sine';
        safeSet(osc1.frequency, freq, t);
        if (osc1.detune) safeSet(osc1.detune, microCents, t);
        osc1.connect(env);

        const ov1 = ac.createOscillator();
        const ov1g = ac.createGain();
        ov1.type = 'sine';
        safeSet(ov1.frequency, freq * 3.0, t);
        safeSet(ov1g.gain, 0.22 * (0.65 + vel * 0.5), t);
        safeExp(ov1g.gain, 0.0001, t + 0.055);
        ov1.connect(ov1g);
        ov1g.connect(env);

        const ov2 = ac.createOscillator();
        const ov2g = ac.createGain();
        ov2.type = 'sine';
        safeSet(ov2.frequency, freq * 3.98, t);
        safeSet(ov2g.gain, 0.1 * (0.55 + vel * 0.65), t);
        safeExp(ov2g.gain, 0.0001, t + 0.035);
        ov2.connect(ov2g);
        ov2g.connect(env);

        playNoiseBurst(bus, 'highpass', 1800, 1.0, t, 0.012, 0.06 * vel, 0.22);
        routeDry(bus, env, 0.22);
        routeWet(bus, env, 0.20);

        safeStart(osc1, t); safeStop(osc1, t + 0.36);
        safeStart(ov1, t); safeStop(ov1, t + 0.08);
        safeStart(ov2, t); safeStop(ov2, t + 0.06);
        return;
      }

      // Default: warm resonant glucophone (steel tongue drum) with bounded tail
      const microCents = (Math.random() - 0.5) * 7;
      const env = ac.createGain();
      safeSet(env.gain, 0.0001, t);
      safeLinear(env.gain, 0.34 * vel, t + 0.008);
      safeExp(env.gain, 0.0001, t + 0.95);

      const osc1 = ac.createOscillator();
      osc1.type = 'sine';
      safeSet(osc1.frequency, freq, t);
      if (osc1.detune) safeSet(osc1.detune, microCents, t);
      osc1.connect(env);

      const harm2 = ac.createOscillator();
      const harm2g = ac.createGain();
      harm2.type = 'sine';
      safeSet(harm2.frequency, freq * 2.0, t);
      safeSet(harm2g.gain, 0.14 * (0.65 + vel * 0.5), t);
      safeExp(harm2g.gain, 0.0001, t + 0.42);
      harm2.connect(harm2g);
      harm2g.connect(env);

      const metal = ac.createOscillator();
      const metalg = ac.createGain();
      metal.type = 'sine';
      safeSet(metal.frequency, freq * 2.76, t);
      safeSet(metalg.gain, 0.08 * (0.55 + vel * 0.65), t);
      safeExp(metalg.gain, 0.0001, t + 0.14);
      metal.connect(metalg);
      metalg.connect(env);

      playNoiseBurst(bus, 'bandpass', Math.min(2000, freq * 2.4), 1.8, t, 0.014, 0.035 * vel);
      env.connect(master);
      routeWet(bus, env, 0.38);

      safeStart(osc1, t); safeStop(osc1, t + 1.0);
      safeStart(harm2, t); safeStop(harm2, t + 0.46);
      safeStart(metal, t); safeStop(metal, t + 0.18);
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
      wakeMasterGain();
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
      wakeMasterGain();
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
      playNoiseBurst(bus, 'highpass', 4200 + vel * 1100, 1.2, t, 0.038 + vel * 0.014, 0.095 * vel, 0.16);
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
     * @param {string} preset
     * @param {string} pattern
     * @param {number} stepIdx
     * @param {number} [atTime]
     * @param {{ velScale?: number, isTurnaroundCell?: boolean, stepInCell?: number, stepsPerCell?: number, microOffset?: number }} [opts]
     */
    function triggerDrumStep(preset, pattern, stepIdx, atTime, opts = {}) {
      if (preset === 'off') return;
      const bus = ensureBus();
      if (!bus) return;
      wakeMasterGain();
      const now = bus.ac.currentTime || 0;
      const t = Math.max(now, atTime ?? now);
      const tShaker = Math.max(now, t + (opts.microOffset || 0));
      const baseScale = Number.isFinite(opts.velScale) ? Number(opts.velScale) : 1;
      const hum = (/** @type {number} */ v) => Math.max(0.15, Math.min(1.15, v * baseScale * (0.90 + Math.random() * 0.20)));
      const pat = DRUM_PATTERNS[pattern] || DRUM_PATTERNS.straight;
      const idx = stepIdx % pat.shaker.length;
      const sh = pat.shaker[idx];
      if (sh > 0) playShaker(bus, tShaker, hum(sh));
      let kHit = 0;
      if (preset === 'kick-shaker' || preset === 'beat') {
        const k = pat.kick[idx];
        if (k > 0 && (preset === 'beat' || idx !== 10)) {
          kHit = k;
          playKick(bus, t, hum(k));
        }
      }
      let slapHit = 0;
      let bassHit = 0;
      if (preset === 'beat') {
        const slap = pat.cajonSlap[idx];
        if (slap > 0) { slapHit = slap; playCajon(bus, tShaker, hum(slap), true); }
        const bass = pat.cajonBass[idx];
        if (bass > 0) { bassHit = bass; playCajon(bus, tShaker, hum(bass), false); }
      }
      // Subtle turnaround ghost fill / pickup breath on the final 2 steps of the 4th bar
      if (opts.isTurnaroundCell && typeof opts.stepsPerCell === 'number' && typeof opts.stepInCell === 'number') {
        const isPenult = opts.stepInCell === opts.stepsPerCell - 2;
        const isLast = opts.stepInCell === opts.stepsPerCell - 1;
        if ((isPenult || isLast) && sh === 0 && Math.random() < 0.65) {
          playShaker(bus, tShaker, Math.max(0.15, 0.30 * baseScale));
        }
        if (preset === 'beat' && isPenult && slapHit === 0 && bassHit === 0 && Math.random() < 0.55) {
          playCajon(bus, tShaker, Math.max(0.15, 0.26 * baseScale), false);
        }
        if ((preset === 'kick-shaker' || preset === 'beat') && isLast && kHit === 0 && Math.random() < 0.35) {
          playKick(bus, t, Math.max(0.15, 0.32 * baseScale));
        }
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
     * Normalize validated melody timbres in canonical MELODY_TIMBRES order.
     * @param {string[]} list
     */
    function normalizeMelodyTimbres(list) {
      const selected = new Set(Array.isArray(list) ? list : []);
      return MELODY_TIMBRES.map((t) => t.id).filter((id) => selected.has(id));
    }

    function getActiveMelodyTimbres() {
      return normalizeMelodyTimbres(cfg.melodyTimbres);
    }

    /**
     * @param {any} node
     * @param {string} timbre
     */
    function trackSolo(node, timbre) {
      let set = activeSoloNodesByTimbre.get(timbre);
      if (!set) {
        set = new Set();
        activeSoloNodesByTimbre.set(timbre, set);
      }
      set.add(node);
      if (node && typeof node === 'object') {
        node.onended = () => {
          set?.delete(node);
        };
      }
      return node;
    }

    /** @param {string} [timbre] @param {number} [stopAt] */
    function stopSoloVoices(timbre, stopAt = 0) {
      if (timbre) {
        const set = activeSoloNodesByTimbre.get(timbre);
        if (set) {
          for (const node of set) safeStop(node, 0);
          set.clear();
          activeSoloNodesByTimbre.delete(timbre);
        }
        soloPartStates.delete(timbre);
        return;
      }
      for (const set of activeSoloNodesByTimbre.values()) {
        for (const node of set) {
          safeStop(node, stopAt);
          if (stopAt > 0) {
            pendingStopNodes.add(node);
            if (node && typeof node === 'object') {
              node.onended = () => { pendingStopNodes.delete(node); };
            }
          }
        }
        set.clear();
      }
      activeSoloNodesByTimbre.clear();
      soloPartStates.clear();
    }

    /**
     * @param {string} timbre
     * @param {number} scaleLen
     * @param {number} startTime
     * @param {number} beatDurSec
     * @param {number} activeCount
     */
    function getOrCreatePartState(timbre, scaleLen, startTime, beatDurSec, activeCount) {
      const existing = soloPartStates.get(timbre);
      if (existing) {
        existing.lastIdx = scaleLen > 0 ? Math.max(0, Math.min(scaleLen - 1, existing.lastIdx)) : 0;
        return existing;
      }
      const profile = TIMBRE_PART_PROFILES[timbre] || { yBias: 0 };
      const effY = activeCount > 1
        ? Math.max(0, Math.min(1, cfg.autoSoloY + (profile.yBias || 0)))
        : cfg.autoSoloY;
      const lastIdx = scaleLen > 0 ? Math.max(0, Math.min(scaleLen - 1, Math.round(effY * (scaleLen - 1)))) : 0;
      const windNextNoteTime = (activeCount > 1 && profile.staggerBeats)
        ? startTime + beatDurSec * profile.staggerBeats
        : 0;
      const state = { lastIdx, windNextNoteTime, windHarmFreeTime: 0, initialized: true };
      soloPartStates.set(timbre, state);
      return state;
    }

    /**
     * @param {any} bus
     * @param {{ bassMidi: number, voicingMidi: number[] }} chord
     * @param {string} timbre
     * @param {number} t
     * @param {number} durSec
     * @param {boolean} [skank]
     * @param {number} [velScale]
     */
    function triggerChordPad(bus, chord, timbre, t, durSec, skank = false, velScale = 1) {
      const { ac, master } = bus;
      const safeDur = skank ? Math.max(0.12, durSec) : Math.max(0.25, durSec);
      const vs = Math.max(0.7, Math.min(1.2, Number.isFinite(velScale) ? velScale : 1));
      const lpScale = 0.88 + 0.18 * vs;
      const env = ac.createGain();

      if (timbre === 'choir') {
        safeSet(env.gain, 0.0001, t);
        if (skank) {
          safeLinear(env.gain, 0.22 * vs, t + 0.025);
          safeExp(env.gain, 0.0001, t + Math.min(0.24, safeDur) + 0.06);
        } else {
          safeLinear(env.gain, 0.24 * vs, t + Math.min(0.22, safeDur * 0.3));
          safeSet(env.gain, 0.22 * vs, t + Math.max(0.23, safeDur - 0.14));
          safeExp(env.gain, 0.0001, t + safeDur + 0.18);
        }

        const mix = ac.createGain();
        safeSet(mix.gain, 0.78, t);
        const stopAt = skank ? t + Math.min(0.24, safeDur) + 0.1 : t + safeDur + 0.22;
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
          safeSet(lp.frequency, 1900 * lpScale, t);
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
        routeDry(bus, env, -0.14);
        routeWet(bus, env, skank ? 0.32 : 0.52);
        return;
      }

      // Hammond organ pad (or crisp reggae skank chop when skank=true)
      safeSet(env.gain, 0.0001, t);
      if (skank) {
        safeLinear(env.gain, 0.11 * vs, t + 0.008);
        safeExp(env.gain, 0.0001, t + Math.min(0.18, safeDur) + 0.04);
      } else {
        safeLinear(env.gain, 0.085 * vs, t + Math.min(0.065, safeDur * 0.2));
        safeSet(env.gain, 0.075 * vs, t + Math.max(0.07, safeDur - 0.08));
        safeExp(env.gain, 0.0001, t + safeDur + 0.12);
      }

      const mix = ac.createGain();
      safeSet(mix.gain, 0.38, t);
      const stopAt = skank ? t + Math.min(0.18, safeDur) + 0.08 : t + safeDur + 0.16;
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
        safeSet(lp.frequency, (skank ? 2600 : 1800) * lpScale, t);
        mix.connect(lp);
        lp.connect(env);
      } else {
        mix.connect(env);
      }
      routeDry(bus, env, -0.14);
      routeWet(bus, env, skank ? 0.22 : 0.34);
    }

    /**
     * @param {any} bus
     * @param {number} midi
     * @param {string} timbre
     * @param {number} t
     * @param {number} dur
     * @param {number} [velScale]
     */
    function triggerAccompArpNote(bus, midi, timbre, t, dur, velScale = 1) {
      const { ac, master } = bus;
      const safeDur = Math.max(0.12, dur);
      const vs = Math.max(0.7, Math.min(1.2, Number.isFinite(velScale) ? velScale : 1));
      const lpScale = 0.88 + 0.18 * vs;
      const freq = midiToFreq(midi);
      const env = ac.createGain();

      if (timbre === 'choir') {
        safeSet(env.gain, 0.0001, t);
        safeLinear(env.gain, 0.095 * vs, t + Math.min(0.055, safeDur * 0.3));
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
          safeSet(lp.frequency, 1800 * lpScale, t);
          mix.connect(bp);
          bp.connect(lp);
          lp.connect(env);
        } else {
          mix.connect(env);
        }
        routeDry(bus, env, -0.14);
        routeWet(bus, env, 0.5);
        return;
      }

      // Hammond drawbar single-note arpeggio
      safeSet(env.gain, 0.0001, t);
      safeLinear(env.gain, 0.11 * vs, t + 0.015);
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
        safeSet(lp.frequency, 2100 * lpScale, t);
        mix.connect(lp);
        lp.connect(env);
      } else {
        mix.connect(env);
      }
      routeDry(bus, env, -0.14);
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
        safeSet(lp.frequency, Math.max(420, 620 + vel * 240), t);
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
      wakeMasterGain();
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

      const totalBars = cfg.loopBars && cfg.loopBars > 0 ? cfg.loopBars : 4;
      const barChordId = cfg.grid[cellIdx % totalBars];
      const barChord = getChordById(cfg.keyId, barChordId);
      const dyn = getHumanizeDynamics(cellIdx, stepInCell, stepsPerCell, totalBars);
      const isTurnaroundCell = totalBars >= 4 && (cellIdx % totalBars) === totalBars - 1;
      const now = busCtx?.currentTime || 0;

      if (cfg.drumPreset !== 'off') {
        triggerDrumStep(cfg.drumPreset, cfg.rhythmPattern, stepIdx, time, {
          velScale: dyn.breath,
          isTurnaroundCell,
          stepInCell,
          stepsPerCell,
          microOffset: getHumanizeTimeOffset(stepIdx, stepsPerBar, 'drums')
        });
      }

      if (cfg.accompEnabled && barChord) {
        const acompPat = cfg.accompPattern || 'pad';
        const accompTime = stepInCell === 0 && acompPat === 'pad'
          ? time
          : Math.max(now, time + getHumanizeTimeOffset(stepIdx, stepsPerBar, 'accomp'));
        if (acompPat === 'pad') {
          if (stepInCell === 0) {
            const bus = ensureBus();
            if (bus) triggerChordPad(bus, barChord, cfg.accompTimbre, accompTime, cellDurSec, false, dyn.breath);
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
            if (bus) triggerChordPad(bus, barChord, cfg.accompTimbre, accompTime, pulseDur, isSkank, dyn.velMul);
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
              if (bus) triggerAccompArpNote(bus, midi, cfg.accompTimbre, accompTime, arpDur, dyn.velMul);
            }
          }
        }
      }

      if (cfg.bassEnabled) {
        const hasGridChords = cfg.grid.slice(0, totalBars).some(Boolean);
        const bassChord = hasGridChords ? barChord : getChordById(cfg.keyId, 'III');
        if (bassChord) {
          const bassPat = cfg.bassPattern || 'groove';
          const bassTime = stepInCell === 0
            ? time
            : Math.max(now, time + getHumanizeTimeOffset(stepIdx, stepsPerBar, 'bass'));
          let bassHitPlayed = false;
          if (bassPat === 'drone') {
            if (stepInCell === 0) {
              const bus = ensureBus();
              if (bus) triggerBassNote(bus, bassChord.bassMidi, bassTime, 0.88 * dyn.breath, Math.max(0.45, cellDurSec * 0.96));
              bassHitPlayed = true;
            }
          } else if (bassPat === 'octave') {
            const octTable = isHalf ? BASS_OCTAVE_PATTERNS_HALF : BASS_OCTAVE_PATTERNS;
            const pat = octTable[cfg.rhythmPattern] || octTable.straight;
            const hit = pat.find((p) => p.step === stepInCell);
            if (hit) {
              const bus = ensureBus();
              if (bus) triggerBassNote(bus, bassChord.bassMidi + hit.interval, bassTime, Math.max(0.25, Math.min(1.1, hit.vel * dyn.velMul)), stepDurSec * 2.8);
              bassHitPlayed = true;
            }
          } else {
            const table = isHalf ? BASS_PATTERNS_HALF : BASS_PATTERNS;
            const pat = table[cfg.rhythmPattern] || table.straight;
            const hit = pat.find((p) => p.step === stepInCell);
            if (hit) {
              const bus = ensureBus();
              if (bus) triggerBassNote(bus, bassChord.bassMidi + hit.interval, bassTime, Math.max(0.25, Math.min(1.1, hit.vel * dyn.velMul)), stepDurSec * 3.1);
              bassHitPlayed = true;
            }
          }
          if (isTurnaroundCell && bassPat !== 'drone' && !bassHitPlayed && stepInCell === stepsPerCell - 2 && Math.random() < 0.40) {
            const bus = ensureBus();
            if (bus) triggerBassNote(bus, bassChord.bassMidi + 7, bassTime, 0.42 * dyn.breath, stepDurSec * 1.6);
          }
        }
      }

      if (cfg.autoSoloEnabled) {
        const activeTimbres = getActiveMelodyTimbres();
        const activeComp = cfg.accompEnabled ? findMatchingComposition(cfg.grid, totalBars) : null;
        const scale = activeComp && barChordId
          ? getCompositionSoloScale(cfg.keyId, barChordId)
          : getScaleNotes(cfg.keyId);
        const cellContourBias = activeComp?.id === 'battery' ? (BATTERY_CELL_Y_BIAS[cellIdx % 4] || 0) : 0;
        const phaseIdx = Math.min(3, Math.floor((stepInCell / Math.max(1, stepsPerCell)) * 4));
        if (activeTimbres.length > 0 && scale.length > 0) {
          const isTriplet = cfg.rhythmPattern === 'triplet';
          const stepsPerBeat = stepsPerBar / 4;
          const isBeat = stepIdx % stepsPerBeat === 0;
          const isEighth = isTriplet || stepIdx % 2 === 0;
          const activeCount = activeTimbres.length;
          const mixScale = activeCount > 1 ? 1 / Math.pow(activeCount, 0.42) : 1;
          const activeWindCount = activeTimbres.filter(isSustainTimbre).length;
          const activePercCount = activeCount - activeWindCount;
          const beatDurSec = 60 / Math.max(40, cfg.bpm);
          /** @type {{ noteIdx: number, midi: number, velocity: number, time: number, timbre: string } | null} */
          let triggeredInfo = null;

          for (const timbre of activeTimbres) {
            const profile = TIMBRE_PART_PROFILES[timbre] || { yBias: 0 };
            const part = getOrCreatePartState(timbre, scale.length, time, beatDurSec, activeCount);
            const baseEffY = activeCount > 1
              ? cfg.autoSoloY + (profile.yBias || 0)
              : cfg.autoSoloY;
            const effY = Math.max(0, Math.min(1, baseEffY + cellContourBias));

            if (isSustainTimbre(timbre)) {
              const forceChordStart = Boolean(activeComp && stepInCell === 0);
              if (forceChordStart || time >= part.windNextNoteTime - 0.005) {
                const baseParams = getWindPhraseParams(cfg.autoSoloX, beatDurSec);
                const beatMul = activeCount > 1 ? (profile.beatMul || 1) : 1;
                const minSteps = isTriplet ? 1 : 2;
                const spanSteps = activeComp
                  ? (cfg.autoSoloX < 0.35
                    ? stepsPerCell
                    : cfg.autoSoloX < 0.72
                      ? Math.max(minSteps, Math.round(stepsPerCell / 2))
                      : Math.max(minSteps, Math.round(stepsPerCell / 4)))
                  : Math.max(minSteps, Math.round(baseParams.phraseBeats * beatMul * stepsPerBeat));
                const intervalSec = spanSteps * stepDurSec;
                const crossfadeSec = Math.min(0.32, Math.max(0.08, intervalSec * 0.22));
                const noteDur = Math.min(5.2, intervalSec + crossfadeSec);
                const polyProb = activeWindCount > 1 ? baseParams.polyProb * 0.28 : baseParams.polyProb;
                let noteMidi;
                if (activeComp && barChordId) {
                  const picked = pickCompositionSoloNote(activeComp.id, cfg.keyId, barChordId, phaseIdx, effY);
                  part.lastIdx = picked.idx;
                  noteMidi = picked.midi;
                } else {
                  part.lastIdx = pickNextAutoSoloNote(part.lastIdx, effY, scale.length);
                  noteMidi = scale[part.lastIdx].midi;
                }
                const rawVel = Math.max(0.55, Math.min(0.88, 0.55 + (isBeat ? 0.12 : 0) + Math.random() * 0.21));
                const soloTime = Math.max(now, time + getHumanizeTimeOffset(stepIdx, stepsPerBar, 'solo-wind'));
                playMelodyNote(noteMidi, timbre, soloTime, Math.max(0.2, Math.min(1, rawVel * mixScale * dyn.breath)), noteDur, { legato: true });
                part.windNextNoteTime = time + intervalSec;
                if (scale.length >= 2 && time >= part.windHarmFreeTime - 0.005 && Math.random() < polyProb) {
                  const harmIdx = pickHarmonyNoteIdx(part.lastIdx, scale.length);
                  if (harmIdx >= 0 && harmIdx < scale.length && harmIdx !== part.lastIdx) {
                    const harmDelay = Math.min(0.14, noteDur * 0.08);
                    const harmDur = Math.max(0.24, Math.min(4.8, noteDur * 0.88));
                    const harmVel = Math.max(0.2, Math.min(1, Math.max(0.36, rawVel * 0.62) * mixScale * dyn.breath));
                    playMelodyNote(scale[harmIdx].midi, timbre, soloTime + harmDelay, harmVel, harmDur, { legato: true });
                    part.windHarmFreeTime = time + harmDelay + harmDur * 0.85;
                  }
                }
                if (!triggeredInfo) {
                  triggeredInfo = { noteIdx: part.lastIdx, midi: noteMidi, velocity: rawVel, time: soloTime, timbre };
                }
              }
            } else {
              const density = getAutoSoloDensity(cfg.autoSoloX);
              const triggerProb = activeComp && stepInCell === 0
                ? 1
                : activePercCount > 1 && profile.percRole === 'sparkle'
                  ? (isBeat ? density * 0.45 : (isEighth ? density * 0.85 : (cfg.autoSoloX > 0.65 ? (cfg.autoSoloX - 0.65) * 0.55 : 0)))
                  : (isEighth ? density : (cfg.autoSoloX > 0.65 ? (cfg.autoSoloX - 0.65) * 0.65 : 0));
              if (triggerProb > 0 && Math.random() < triggerProb) {
                let noteMidi;
                if (activeComp && barChordId) {
                  const picked = pickCompositionSoloNote(activeComp.id, cfg.keyId, barChordId, phaseIdx, effY);
                  part.lastIdx = picked.idx;
                  noteMidi = picked.midi;
                } else {
                  part.lastIdx = pickNextAutoSoloNote(part.lastIdx, effY, scale.length);
                  noteMidi = scale[part.lastIdx].midi;
                }
                const rawVel = Math.max(0.55, Math.min(0.95, 0.55 + (isBeat ? 0.16 : 0) + Math.random() * (isBeat ? 0.24 : 0.25)));
                const noteDur = Math.min(0.68, stepDurSec * (isEighth ? 2.2 : 1.5));
                const soloTime = Math.max(now, time + getHumanizeTimeOffset(stepIdx, stepsPerBar, 'solo'));
                playMelodyNote(noteMidi, timbre, soloTime, Math.max(0.2, Math.min(1, rawVel * mixScale * dyn.velMul)), noteDur);
                if (!triggeredInfo) {
                  triggeredInfo = { noteIdx: part.lastIdx, midi: noteMidi, velocity: rawVel, time: soloTime, timbre };
                }
              }
            }
          }

          if (triggeredInfo && typeof cfg.onSoloNote === 'function') {
            const ac = busCtx || (typeof getSharedAudioCtx === 'function' ? getSharedAudioCtx() : null);
            const delayMs = ac ? Math.max(0, Math.round((time - (ac.currentTime || 0)) * 1000)) : 0;
            const info = triggeredInfo;
            const tid = window.setTimeout(() => {
              uiTimers.delete(tid);
              cfg.onSoloNote?.(info);
            }, delayMs);
            uiTimers.add(tid);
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
      const stepsPerBar = getStepsPerBar(cfg.rhythmPattern);
      const isHalf = cfg.beatsPerCell === 2;
      const stepsPerCell = isHalf ? stepsPerBar / 2 : stepsPerBar;
      const stepDurSec = (60 / Math.max(40, cfg.bpm)) * (4 / stepsPerBar);
      const totalBars = cfg.loopBars && cfg.loopBars > 0 ? cfg.loopBars : 4;
      const now = bus.ac.currentTime || 0;
      if (nextStepTime < now - LOOKAHEAD_SEC) nextStepTime = now + 0.02;

      while (nextStepTime < now + LOOKAHEAD_SEC) {
        scheduleStep(stepCursor, cellCursor, nextStepTime);
        nextStepTime += stepDurSec;
        stepCursor = (stepCursor + 1) % stepsPerBar;
        if (stepCursor % stepsPerCell === 0) {
          cellCursor = (cellCursor + 1) % totalBars;
        }
      }
    }

    function shouldRun() {
      if ((cfg.autoSoloEnabled && getActiveMelodyTimbres().length > 0) || cfg.drumPreset !== 'off' || cfg.bassEnabled) return true;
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
        wakeMasterGain();
        isRunning = true;
        stepCursor = 0;
        cellCursor = 0;
        soloPartStates.clear();
        nextStepTime = (bus.ac.currentTime || 0) + 0.03;
        schedulerTick();
        schedulerTimer = window.setInterval(schedulerTick, SCHEDULER_TICK_MS);
      } else if (!want && isRunning) {
        stopAll();
      }
    }

    /** @param {{ fadeSec?: number }} [opts] */
    function stopAll(opts = {}) {
      isRunning = false;
      if (schedulerTimer !== undefined) {
        clearInterval(schedulerTimer);
        schedulerTimer = undefined;
      }
      for (const tid of uiTimers) clearTimeout(tid);
      uiTimers.clear();
      const fadeSec = Number.isFinite(opts?.fadeSec) ? Math.max(0, Number(opts.fadeSec)) : STOP_FADE_SEC;
      if (fadeSec > 0 && masterGain?.gain && busCtx && (activeAccompNodes.size > 0 || activeSoloNodesByTimbre.size > 0)) {
        const now = busCtx.currentTime || 0;
        const stopAt = now + fadeSec + 0.02;
        try {
          if (typeof masterGain.gain.cancelScheduledValues === 'function') masterGain.gain.cancelScheduledValues(now);
          const cur = Math.max(0.0001, typeof masterGain.gain.value === 'number' ? masterGain.gain.value : cfg.masterVolume);
          safeSet(masterGain.gain, cur, now);
          safeExp(masterGain.gain, 0.0001, now + fadeSec);
        } catch {
          masterGain.gain.value = 0;
        }
        masterMutedByStop = true;
        for (const node of activeAccompNodes) {
          safeStop(node, stopAt);
          pendingStopNodes.add(node);
          if (node && typeof node === 'object') {
            node.onended = () => { pendingStopNodes.delete(node); };
          }
        }
        activeAccompNodes.clear();
        stopSoloVoices(undefined, stopAt);
      } else {
        for (const node of activeAccompNodes) safeStop(node, 0);
        activeAccompNodes.clear();
        stopSoloVoices(undefined, 0);
      }
      for (const voice of Array.from(activeSustainVoices)) voice.release();
      activeSustainVoices.clear();
    }

    /** @param {Partial<typeof cfg>} patch */
    function setConfig(patch) {
      const prevKey = cfg.keyId;
      const prevTimbres = getActiveMelodyTimbres();
      const prevAutoSolo = cfg.autoSoloEnabled;
      cfg = { ...cfg, ...patch };
      if (Array.isArray(patch.melodyTimbres)) {
        cfg.melodyTimbres = normalizeMelodyTimbres(patch.melodyTimbres);
        cfg.melodyTimbre = cfg.melodyTimbres[0] || '';
      } else if (patch.melodyTimbre !== undefined) {
        cfg.melodyTimbres = patch.melodyTimbre && MELODY_TIMBRES.some((t) => t.id === patch.melodyTimbre)
          ? [patch.melodyTimbre]
          : [];
        cfg.melodyTimbre = cfg.melodyTimbres[0] || '';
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
      if (patch.masterVolume !== undefined) setMasterVolume(patch.masterVolume);
      if (patch.spatialMode !== undefined) setSpatialMode(patch.spatialMode);
      const nextTimbres = getActiveMelodyTimbres();
      if (prevAutoSolo && !cfg.autoSoloEnabled) {
        stopSoloVoices();
      } else {
        for (const t of prevTimbres) {
          if (!nextTimbres.includes(t)) stopSoloVoices(t);
        }
      }
      if (cfg.keyId !== prevKey) {
        const scaleLen = getScaleNotes(cfg.keyId).length;
        for (const st of soloPartStates.values()) {
          st.lastIdx = scaleLen > 0 ? Math.max(0, Math.min(scaleLen - 1, st.lastIdx)) : 0;
        }
      }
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
      setMasterVolume,
      setSpatialMode,
      setConfig,
      getConfig: () => ({ ...cfg, melodyTimbres: [...cfg.melodyTimbres], grid: [...cfg.grid] }),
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
    JAM_COMPOSITIONS,
    MELODY_TIMBRES,
    isSustainTimbre,
    DRUM_PRESETS,
    RHYTHM_PATTERNS,
    ACCOMP_TIMBRES,
    BASS_PATTERN_MODES,
    ACCOMP_PATTERNS,
    SPATIAL_MODES,
    midiToFreq,
    midiToNoteName,
    getTransposedPetals,
    getScaleNotes,
    findMatchingComposition,
    isBatteryProgression,
    getCompositionSoloScale,
    getBatteryCoverScale,
    pickCompositionSoloNote,
    pickBatteryCoverNote,
    getAutoSoloDensity,
    pickNextAutoSoloNote,
    pickHarmonyNoteIdx,
    getWindPhraseParams,
    getHumanizeDynamics,
    getHumanizeTimeOffset,
    getPetalIdxByKeyCode,
    getTransposedChords,
    getChordById,
    getStepsPerBar,
    computeTapTempoBpm,
    createJamAudioEngine
  };
})();
