import test from 'node:test';
import assert from 'node:assert/strict';
import { loadPlayerModule } from '../../tests/harness.mjs';

test('[beta/index.html] jamAudio solo motif engine, X/Y shaping, strictly two instruments, and OfflineAudioContext seamless loop', async () => {
  const { window, advanceTime } = loadPlayerModule('beta/index.html');
  const ja = window.TapeBeta.jamAudio;
  assert.ok(ja, 'TapeBeta.jamAudio should be defined');

  // Three radio-logic percussion solo instruments (glucophone, xylophone, guided random timbre), no winds, no choir, no compositions
  assert.deepEqual(Array.from(ja.MELODY_TIMBRES.map((t) => t.id)), ['glucophone', 'xylophone', 'random']);
  const rt = ja.generateRandomTimbre(() => 0.42);
  assert.ok(rt && typeof rt.name === 'string' && rt.name.length > 0);
  assert.ok(rt.wave === 'sine' || rt.wave === 'triangle');
  assert.ok(rt.attack >= 0.003 && rt.attack <= 0.02);
  assert.ok(rt.decay >= 0.28 && rt.decay <= 1.05);
  assert.ok([1.5, 2.0, 2.76, 3.0, 4.0].includes(rt.ov1Ratio));
  assert.deepEqual(Array.from(ja.ACCOMP_TIMBRES.map((a) => a.id)), ['hammond']);
  assert.equal(ja.JAM_COMPOSITIONS, undefined);
  assert.deepEqual(Array.from(ja.CHORD_PRESETS.map((p) => p.id)), ['circle', 'square', 'diamond', 'oval']);
  assert.strictEqual(ja.ACCOMP_PRESETS, ja.CHORD_PRESETS);
  assert.deepEqual(Array.from(ja.ACCOMP_PATTERNS.map((p) => p.id)), ['pad', 'pulse', 'arp']);

  // Transposition across F#m / Am / C#m
  assert.deepEqual(Array.from(ja.JAM_KEYS.map((k) => k.id)), ['F#m', 'Am', 'C#m']);
  assert.equal(ja.getTransposedPetals('Am')[0].midi, 57);
  assert.equal(ja.getTransposedPetals('C#m')[0].midi, 61);
  assert.equal(ja.getTransposedPetals('F#m')[0].midi, 54);
  assert.equal(ja.getChordById('Am', 'i').name, '6m');
  assert.equal(ja.getChordById('Am', 'III').name, '1');

  // Tap-tempo BPM math
  assert.equal(ja.computeTapTempoBpm([0, 500, 1000, 1500]), 120);
  assert.equal(ja.computeTapTempoBpm([0, 1500, 3000]), 40);
  assert.equal(ja.computeTapTempoBpm([0, 1800, 3600]), 40);
  assert.equal(ja.computeTapTempoBpm([0, 200]), 160);
  assert.equal(ja.computeTapTempoBpm([0, 2500]), null);

  // Curated library of 12 recognizable motif archetypes (16-step & 12-step triplet)
  assert.equal(ja.SOLO_MOTIF_LIBRARY.length, 12);
  assert.equal(new Set(ja.SOLO_MOTIF_LIBRARY.map((m) => m.id)).size, 12);
  for (let i = 0; i < 12; i++) {
    const cm16 = ja.buildCuratedMotif(i, { loopBars: 4, beatsPerCell: 2, rhythmPattern: 'straight' });
    assert.equal(cm16.curated, true);
    assert.equal(cm16.barsInLoop, 2);
    assert.equal(cm16.totalSteps, 32);
    assert.ok(cm16.events.length >= 6);
    const cm12 = ja.buildCuratedMotif(i, { loopBars: 4, beatsPerCell: 4, rhythmPattern: 'triplet' });
    assert.equal(cm12.barsInLoop, 4);
    assert.equal(cm12.totalSteps, 48);
    assert.ok(ja.resolveMotifEvents(cm16, { keyId: 'Am', x: 0, y: 0.5 }).length >= 1);
  }

  // Deterministic solo motif generation (2-bar at half-bar/chord, 4-bar at 1 bar/chord)
  let s = 42;
  const rand = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  const m2 = ja.generateSoloMotif({ loopBars: 4, beatsPerCell: 2, rhythmPattern: 'straight', randFn: rand });
  assert.equal(m2.barsInLoop, 2);
  assert.equal(m2.totalSteps, 32);
  assert.ok(m2.events.length >= 4);

  const m4 = ja.generateSoloMotif({ loopBars: 4, beatsPerCell: 4, rhythmPattern: 'straight', randFn: rand });
  assert.equal(m4.barsInLoop, 4);
  assert.equal(m4.totalSteps, 64);

  // X/Y corrector: X controls density (sparse left <= dense right), Y shifts register (low <= high)
  const sparse = ja.resolveMotifEvents(m2, { keyId: 'Am', x: 0.0, y: 0.5 });
  const dense = ja.resolveMotifEvents(m2, { keyId: 'Am', x: 1.0, y: 0.5 });
  assert.ok(sparse.length >= 1, 'Even at X=0 skeleton stays alive');
  assert.ok(dense.length >= sparse.length, 'Higher X keeps more motif notes');
  assert.equal(dense.length, m2.events.length, 'X=1 plays full motif');

  const lowReg = ja.resolveMotifEvents(m2, { keyId: 'Am', x: 1.0, y: 0.0 });
  const highReg = ja.resolveMotifEvents(m2, { keyId: 'Am', x: 1.0, y: 1.0 });
  const avgLow = lowReg.reduce((a, e) => a + e.midi, 0) / lowReg.length;
  const avgHigh = highReg.reduce((a, e) => a + e.midi, 0) / highReg.length;
  assert.ok(avgHigh > avgLow, 'Higher Y shifts motif register up in key');

  // OfflineAudioContext seamless loop render with tail wrap-around + loop=true source swap
  const makeAudioBuffer = (channels, length, sampleRate) => {
    const chData = Array.from({ length: channels }, () => new Float32Array(length));
    return { numberOfChannels: channels, length, sampleRate, getChannelData: (c) => chData[c] };
  };
  const makeParam = (val = 0) => ({
    value: val,
    setValueAtTime(v) { this.value = v; },
    linearRampToValueAtTime(v) { this.value = v; },
    exponentialRampToValueAtTime(v) { this.value = v; },
    cancelScheduledValues() {}
  });
  const makeNode = () => ({ connect() {}, disconnect() {}, start() {}, stop() {} });
  const startedSources = [];
  const scheduledOscs = [];
  let offlineRenders = 0;

  window.OfflineAudioContext = class FakeOfflineCtx {
    constructor(channels, length, sampleRate) {
      this.channels = channels;
      this.length = length;
      this.sampleRate = sampleRate;
      this.currentTime = 0;
      this.destination = {};
    }
    createBuffer(c, l, sr) { return makeAudioBuffer(c, l, sr); }
    createGain() { return { ...makeNode(), gain: makeParam(1) }; }
    createOscillator() {
      const osc = { ...makeNode(), type: 'sine', frequency: makeParam(440), detune: makeParam(0) };
      scheduledOscs.push(osc);
      return osc;
    }
    createBiquadFilter() { return { ...makeNode(), type: 'lowpass', frequency: makeParam(1000), Q: makeParam(1) }; }
    createBufferSource() { return { ...makeNode(), buffer: null, loop: false }; }
    createStereoPanner() { return { ...makeNode(), pan: makeParam(0) }; }
    createDynamicsCompressor() { return { ...makeNode(), threshold: makeParam(-10), knee: makeParam(18), ratio: makeParam(4) }; }
    createConvolver() { return { ...makeNode(), buffer: null }; }
    async startRendering() {
      offlineRenders += 1;
      const buf = makeAudioBuffer(this.channels, this.length, this.sampleRate);
      // Put a known tail impulse past loop boundary to confirm foldTailIntoLoopBuffer wraps it into index 0
      const loopSamples = Math.round(8 * 8000);
      if (this.length > loopSamples) buf.getChannelData(0)[loopSamples] = 0.25;
      buf.getChannelData(0)[0] = 0.5;
      return buf;
    }
  };

  const liveAcGains = [];
  const liveAc = {
    sampleRate: 8000,
    currentTime: 0,
    destination: {},
    createBuffer: (c, l, sr) => makeAudioBuffer(c, l, sr),
    createGain: () => {
      const g = { ...makeNode(), gain: makeParam(1) };
      liveAcGains.push(g);
      return g;
    },
    createStereoPanner: () => ({ ...makeNode(), pan: makeParam(0) }),
    createDynamicsCompressor: () => ({ ...makeNode(), threshold: makeParam(-10), knee: makeParam(18), ratio: makeParam(4) }),
    createBufferSource: () => {
      const src = {
        buffer: null,
        loop: false,
        startedAt: -1,
        stopped: false,
        connect() {},
        disconnect() {},
        start(when, offset) { this.startedAt = when; this.offset = offset; startedSources.push(src); },
        stop() { this.stopped = true; }
      };
      return src;
    }
  };

  const eng = ja.createJamAudioEngine(() => liveAc);
  eng.setConfig({
    bpm: 60,
    keyId: 'Am',
    beatsPerCell: 2,
    loopBars: 4,
    drumPreset: 'shaker',
    bassEnabled: true,
    accompEnabled: true,
    accompPattern: 'pad',
    grid: ['i', 'VI', 'III', 'VII'],
    autoSoloEnabled: true,
    melodyTimbre: 'glucophone',
    soloMotif: m2,
    autoSoloX: 0.7,
    autoSoloY: 0.6
  });
  const flushMicrotasks = () => new Promise((r) => setImmediate(r));
  eng.syncRunning();
  await flushMicrotasks();
  assert.equal(offlineRenders, 1);
  assert.equal(startedSources.length, 1);
  assert.equal(startedSources[0].loop, true);
  assert.ok(Math.abs(startedSources[0].buffer.getChannelData(0)[0] - 0.75) < 0.001, 'Tail overhang must fold cleanly into loop start');
  assert.equal(eng.isPlaying(), true);

  // Second render swaps buffer smoothly and stops old source
  liveAc.currentTime = 2.0;
  eng.setConfig({ melodyTimbre: 'xylophone', autoSoloY: 0.8 });
  eng.syncRunning();
  await flushMicrotasks();
  assert.equal(offlineRenders, 2);
  assert.equal(startedSources.length, 2);
  assert.equal(startedSources[0].stopped, true);
  assert.equal(startedSources[1].loop, true);

  // Turning accompaniment off resets Bass to single tonic anchor (III / degree 1) even with leftover grid chords
  scheduledOscs.length = 0;
  eng.setConfig({
    bpm: 60,
    keyId: 'Am',
    drumPreset: 'off',
    bassEnabled: true,
    bassPattern: 'drone',
    accompEnabled: false,
    autoSoloEnabled: false,
    grid: ['III', 'i', 'VI', 'VII']
  });
  eng.syncRunning();
  await flushMicrotasks();
  const tonicFreq = ja.midiToFreq(48 - 12);
  assert.ok(scheduledOscs.length >= 4);
  assert.ok(scheduledOscs.every((o) => Math.abs(o.frequency.value - tonicFreq) < 0.01), 'Bass anchors to tonic root when accomp is off');

  // Quantized Accompaniment entry: enabling Accomp mid-loop waits for loop start (t = 8.0, offset = 0)
  eng.stopAll({ fadeSec: 0 });
  startedSources.length = 0;
  liveAc.currentTime = 0;
  eng.setConfig({
    bpm: 60,
    keyId: 'Am',
    beatsPerCell: 2,
    loopBars: 4,
    drumPreset: 'shaker',
    bassEnabled: false,
    accompEnabled: false,
    autoSoloEnabled: false
  });
  eng.syncRunning();
  await flushMicrotasks();
  assert.equal(startedSources.length, 1);
  assert.equal(eng.isAccompPending(), false);
  const drumsSrc = startedSources[0];

  // Enable Accomp at t = 3.0 -> queued for next loop boundary (8.0s, offset 0)
  liveAc.currentTime = 3.0;
  eng.setConfig({ accompEnabled: true, grid: ['III', 'i', 'VI', 'VII'] });
  eng.syncRunning();
  await flushMicrotasks();
  assert.equal(startedSources.length, 2);
  assert.equal(eng.isAccompPending(), true);
  assert.equal(drumsSrc.stopped, false, 'Active drums loop continues until boundary');
  assert.equal(startedSources[1].startedAt, 8.0);
  assert.equal(startedSources[1].offset, 0);

  // Turning Accomp off at t = 4.0 cancels pending swap without interrupting drums
  liveAc.currentTime = 4.0;
  eng.setConfig({ accompEnabled: false });
  eng.syncRunning();
  await flushMicrotasks();
  assert.equal(eng.isAccompPending(), false);
  assert.equal(startedSources[1].stopped, true);
  assert.equal(drumsSrc.stopped, false);

  // Re-enabling Accomp at t = 5.0 queues for 8.0s, and advancing promotes cleanly
  liveAc.currentTime = 5.0;
  eng.setConfig({ accompEnabled: true, grid: ['III', 'i', 'VI', 'VII'] });
  eng.syncRunning();
  await flushMicrotasks();
  assert.equal(startedSources.length, 3);
  assert.equal(eng.isAccompPending(), true);
  assert.equal(startedSources[2].startedAt, 8.0);
  assert.equal(startedSources[2].offset, 0);
  advanceTime(3100);
  assert.equal(eng.isAccompPending(), false);
  assert.equal(drumsSrc.stopped, true);
  assert.equal(eng.isPlaying(), true);
  assert.equal(eng.getActiveKeyId(), 'Am');

  // Quantized Key switch: changing Key mid-loop with pitched layers waits for loop start (t = 16.0, offset = 0)
  liveAc.currentTime = 11.0;
  eng.setConfig({ keyId: 'C#m' });
  eng.syncRunning();
  assert.deepEqual({ ...eng.getPendingState() }, { active: true, accomp: false, key: true, keyId: 'C#m' });
  await flushMicrotasks();
  assert.equal(startedSources.length, 4);
  assert.deepEqual({ ...eng.getPendingState() }, { active: true, accomp: false, key: true, keyId: 'C#m' });
  assert.equal(eng.getActiveKeyId(), 'Am');
  assert.equal(startedSources[2].stopped, false, 'Active loop continues in previous key until boundary');
  assert.equal(startedSources[3].startedAt, 16.0);
  assert.equal(startedSources[3].offset, 0);
  advanceTime(5100);
  assert.equal(eng.getActiveKeyId(), 'C#m');
  assert.deepEqual({ ...eng.getPendingState() }, { active: false, accomp: false, key: false, keyId: null });
  assert.equal(startedSources[2].stopped, true);

  // Switching Key mid-loop and reverting before boundary cancels pending swap cleanly
  liveAc.currentTime = 19.0;
  eng.setConfig({ keyId: 'F#m' });
  eng.syncRunning();
  await flushMicrotasks();
  assert.equal(startedSources.length, 5);
  assert.deepEqual({ ...eng.getPendingState() }, { active: true, accomp: false, key: true, keyId: 'F#m' });
  liveAc.currentTime = 20.0;
  eng.setConfig({ keyId: 'C#m' });
  eng.syncRunning();
  await flushMicrotasks();
  assert.deepEqual({ ...eng.getPendingState() }, { active: false, accomp: false, key: false, keyId: null });
  assert.equal(startedSources[4].stopped, true);
  assert.equal(startedSources[3].stopped, false);
  assert.equal(eng.getActiveKeyId(), 'C#m');

  // Unpitched Drums only: switching Key applies immediately without waiting
  eng.stopAll({ fadeSec: 0 });
  startedSources.length = 0;
  liveAc.currentTime = 0;
  eng.setConfig({
    bpm: 60,
    keyId: 'Am',
    drumPreset: 'shaker',
    bassEnabled: false,
    accompEnabled: false,
    autoSoloEnabled: false
  });
  eng.syncRunning();
  await flushMicrotasks();
  liveAc.currentTime = 3.0;
  eng.setConfig({ keyId: 'F#m' });
  eng.syncRunning();
  await flushMicrotasks();
  assert.deepEqual({ ...eng.getPendingState() }, { active: false, accomp: false, key: false, keyId: null });
  assert.equal(eng.getActiveKeyId(), 'F#m');
  assert.equal(startedSources[1].startedAt, 3.0);

  // Chime duck multiplier ramps masterGain smoothly and survives unchanged setConfig({ masterVolume })
  const masterNode = liveAcGains[0];
  const baseMasterVol = eng.getConfig().masterVolume;
  eng.setDuckGain(0, 1400);
  assert.equal(masterNode.gain.value, 0, 'Ducking ramps masterGain to 0');
  eng.setConfig({ masterVolume: baseMasterVol });
  assert.equal(masterNode.gain.value, 0, 'Unchanged setConfig({ masterVolume }) does not clobber active chime duck');
  eng.setDuckGain(1, 1500);
  assert.equal(masterNode.gain.value, baseMasterVol, 'Restoring ramps masterGain back to masterVolume');

  eng.stopAll({ fadeSec: 0 });
  assert.equal(eng.isPlaying(), false);
  assert.equal(startedSources[startedSources.length - 1].stopped, true);
});
