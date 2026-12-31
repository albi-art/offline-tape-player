// @ts-check
(() => {
  'use strict';

  const ns = /** @type {any} */ (window).TapeBeta = /** @type {any} */ (window).TapeBeta || {};
  const { getScaleNotes, getStepsPerBar } = ns.jamAudioTheory;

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
   * @param {{ keyId?: string, x?: number, y?: number, zenMode?: boolean, zenSeed?: number }} [opts]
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

    /** @type {Array<{ step: number, noteIdx: number, midi: number, velocity: number, durSteps: number, priority?: number, rubatoSec?: number }>} */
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

  ns.jamAudioPatterns = {
    getAutoSoloDensity,
    SOLO_MOTIF_LIBRARY,
    buildCuratedMotif,
    generateSoloMotif,
    resolveMotifEvents,
    DRUM_PATTERNS,
    BASS_PATTERNS,
    BASS_PATTERNS_HALF,
    BASS_OCTAVE_PATTERNS,
    BASS_OCTAVE_PATTERNS_HALF,
    ACCOMP_PULSE_STEPS,
    ACCOMP_PULSE_STEPS_HALF,
    getHumanizeDynamics
  };
})();
