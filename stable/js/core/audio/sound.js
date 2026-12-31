// @ts-check
(() => {
  'use strict';

  const ns = /** @type {any} */ (window).TapeBeta = /** @type {any} */ (window).TapeBeta || {};
  const { clamp, computeTapBpm } = ns.utils;
  const { createNoiseBuffer, createPurrBuffer, createFireBuffer } = ns.ambientSynth;
  const { createKeepaliveController } = ns.keepalive;
  const { createEqController } = ns.eq;
  const { createSpatialController } = ns.spatial;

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

  /**
   * @param {any} ctx
   */
  function createSoundController(ctx) {
    const { el, ICONS, state: s, ui: { showToast } } = ctx;

    const CHIME_MAX_LATE_MS = 75 * 1000;
    const CHIME_MAX_EARLY_MS = 5 * 1000;
    /** @type {number | undefined} */
    let chimeNextTimer;
    let lastChimeTargetMs = 0;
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
    /** @type {MediaElementAudioSourceNode | null} */
    let mediaSource = null;
    /** @type {AudioBufferSourceNode | null} */
    let bgNoiseSrc = null;
    /** @type {GainNode | null} */
    let bgNoiseGain = null;
    /** @type {number | undefined} */
    let bgNoiseStopTimer;

    /** @type {Record<'purr' | 'fire', { label: string, build: (ctx: AudioContext) => AudioBuffer, buffer: AudioBuffer | null, src: AudioBufferSourceNode | null, gain: GainNode | null, stopTimer: number | undefined, generation: number }>} */
    const ambientNodes = {
      purr: { label: 'Purr', build: createPurrBuffer, buffer: null, src: null, gain: null, stopTimer: undefined, generation: 0 },
      fire: { label: 'Fire', build: createFireBuffer, buffer: null, src: null, gain: null, stopTimer: undefined, generation: 0 }
    };

    const PULSE_TARGET = 10;
    const PULSE_RESET_MS = 2200;
    const PULSE_COOLDOWN_MS = 4000;
    /** @type {number[]} */
    let pulseTaps = [];
    let pulseCooldownUntil = 0;

    /** @type {{ noise: boolean, purr: boolean, fire: boolean } | null} */
    let stashedAmbientSet = null;

    function hasAnyAmbientOn() {
      return Boolean(s.bgNoiseOn || s.ambient?.purr?.on || s.ambient?.fire?.on);
    }

    function hasRunningAmbient() {
      return Boolean(
        (s.bgNoiseOn && bgNoiseSrc) ||
        (s.ambient?.purr?.on && ambientNodes.purr.src) ||
        (s.ambient?.fire?.on && ambientNodes.fire.src)
      );
    }

    function stashUnstartedAmbient() {
      if (!hasAnyAmbientOn() || hasRunningAmbient()) return false;
      keepalive.captureAmbientSet();
      stashedAmbientSet = {
        noise: Boolean(s.bgNoiseOn),
        purr: Boolean(s.ambient?.purr?.on),
        fire: Boolean(s.ambient?.fire?.on)
      };
      s.bgNoiseOn = false;
      document.body.classList.remove('noise-on');
      if (s.ambient?.purr) s.ambient.purr.on = false;
      if (s.ambient?.fire) s.ambient.fire.on = false;
      return true;
    }

    function restoreUnstartedAmbientPrefs() {
      if (!stashedAmbientSet || hasAnyAmbientOn() || hasRunningAmbient()) {
        stashedAmbientSet = null;
        return;
      }
      const saved = stashedAmbientSet;
      stashedAmbientSet = null;
      s.bgNoiseOn = saved.noise;
      if (s.ambient?.purr) s.ambient.purr.on = saved.purr;
      if (s.ambient?.fire) s.ambient.fire.on = saved.fire;
    }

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
     * @param {number} fadeMs
     * @param {number} noiseTau
     */
    function syncAmbientLayerGains(fadeMs, noiseTau) {
      if (s.bgNoiseOn && bgNoiseGain && chimeAudioCtx) {
        syncBgNoiseVolume(noiseTau);
      }
      for (const kind of /** @type {const} */ (['purr', 'fire'])) {
        if (s.ambient?.[kind]?.on && ambientNodes[kind].gain && chimeAudioCtx) {
          rampGainNode(ambientNodes[kind].gain, keepalive.isGainSuppressed() ? 0 : s.ambient[kind].vol, fadeMs);
        }
      }
    }

    const keepalive = createKeepaliveController({
      el,
      state: s,
      getAudioCtx: () => chimeAudioCtx,
      hasAnyAmbientOn,
      isTtsActive: () => Boolean(ctx.tts?.getState?.().active && !ctx.tts?.getState?.().paused),
      isJamActive: () => Boolean(ctx.jam?.isPlaying?.()),
      syncAmbientLayerGains,
      setBgNoise,
      setAmbient
    });

    const audioGraphDeps = {
      ensureMainAudioGraph,
      getAudioCtx: () => chimeAudioCtx,
      hasMediaSource: () => Boolean(mediaSource)
    };

    const eq = createEqController(ctx, audioGraphDeps);
    const spatial = createSpatialController(ctx, audioGraphDeps);

    function ensureMainAudioGraph() {
      if (mediaSource) {
        getSharedAudioCtx();
        return true;
      }
      const ac = getSharedAudioCtx();
      if (!ac || typeof ac.createMediaElementSource !== 'function' || !el.audio) return false;
      try {
        mediaSource = ac.createMediaElementSource(el.audio);
        const eqOut = eq.attach(ac, mediaSource);
        spatial.attach(ac, eqOut);
        eq.applyEqParams(true);
        spatial.applyCurrent();
        return true;
      } catch {
        mediaSource = null;
        return false;
      }
    }

    function resumeSpatialIfActive() {
      if (!(s.spatialMode > 0) && !s.audioBalance && !eq.isEqActive()) {
        if (mediaSource && chimeAudioCtx && chimeAudioCtx.state === 'suspended') {
          chimeAudioCtx.resume().catch(() => {});
        }
        return;
      }
      if (ensureMainAudioGraph()) {
        eq.applyEqParams(true);
        spatial.applyCurrent();
      }
    }

    /**
     * @param {'purr' | 'fire'} kind
     * @param {boolean} enable
     * @param {{persist?: boolean, silent?: boolean, fadeMs?: number}} [opts]
     */
    function setAmbient(kind, enable, { persist = true, silent = false, fadeMs = 1400 } = {}) {
      stashedAmbientSet = null;
      const node = ambientNodes[kind];
      const state = s.ambient[kind];
      if (!enable && !keepalive.isDisablingAll() && state.on) keepalive.captureAmbientSet();
      state.on = Boolean(enable);
      if (state.on) keepalive.clearSleepSuppression();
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
          keepalive.sync();
          ctx.library.savePrefs();
          console.error(`Unable to play ${node.label.toLowerCase()} audio`, error);
          showToast(`${node.label}: playback failed`, 2500, { recallable: true });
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
          if (keepalive.isExternallyMuted() && persist) {
            keepalive.clearExternalMute(200);
          }
          const scheduleRampIn = () => {
            if (generation !== node.generation || !state.on || !node.gain || !chimeAudioCtx) return;
            rampGainNode(node.gain, keepalive.isGainSuppressed() ? 0 : state.vol, 550);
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
        keepalive.captureAmbientSet();
        keepalive.sync({ userAction: persist });
      } else {
        if (kind === 'purr') ctx.clock?.onPurrChange?.(false);
        keepalive.sync();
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
      if (state.on && keepalive.isExternallyMuted()) {
        keepalive.clearExternalMute(200);
      }
      if (state.on && node.gain && chimeAudioCtx) rampGainNode(node.gain, keepalive.isGainSuppressed() ? 0 : state.vol, 80);
      if (state.on) keepalive.sync({ userAction: true });
      if (persist) ctx.library.savePrefs();
      showToast(`${node.label}: ${Math.round(state.vol * 100)}%`);
    }

    function cancelAudioDuck() {
      clearInterval(duckTimer);
      duckTimer = undefined;
      clearTimeout(duckRestoreTimer);
      duckRestoreTimer = undefined;
      clearTimeout(chimeSoundTimer);
      chimeSoundTimer = undefined;
      el.audio.volume = s.curVolume;
      ctx.jam?.restoreFromChime?.(80);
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
      if (keepalive.isGainSuppressed()) return 0;
      let effVol = s.bgNoiseVol;
      const cs = ctx.clock.getState();
      if (cs.breathNoiseDucking) effVol = Math.min(effVol, 0.5);
      if (cs.clockTimerNoiseDucking) effVol = Math.min(effVol, 0.3);
      if (ctx.tts?.getState?.().noiseDucking) effVol = Math.min(effVol, 0.35);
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
      if (s.bgNoiseOn) keepalive.sync({ userAction: true });
      syncBgNoiseVolume();
      if (persist) ctx.library.savePrefs();
      showToast(`Noise: ${Math.round(s.bgNoiseVol * 100)}%`);
    }

    /**
     * @param {boolean} enable
     * @param {{ persist?: boolean, silent?: boolean, fadeMs?: number }} [opts]
     */
    function setBgNoise(enable, { persist = true, silent = false, fadeMs = 1400 } = {}) {
      stashedAmbientSet = null;
      if (!enable && !keepalive.isDisablingAll() && s.bgNoiseOn) keepalive.captureAmbientSet();
      s.bgNoiseOn = Boolean(enable);
      if (s.bgNoiseOn) keepalive.clearSleepSuppression();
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
            const buf = createNoiseBuffer(audioCtx);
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
          if (keepalive.isExternallyMuted() && persist) {
            keepalive.clearExternalMute(200);
          }
          const scheduleRampIn = () => {
            if (!s.bgNoiseOn || !bgNoiseGain || !chimeAudioCtx) return;
            const now = chimeAudioCtx.currentTime;
            const startGain = isNew ? 0.0001 : Math.max(0.0001, bgNoiseGain.gain.value);
            const targetGain = keepalive.isGainSuppressed() ? 0 : Math.max(0.0002, getBgNoiseTargetGain());
            bgNoiseGain.gain.cancelScheduledValues(now);
            bgNoiseGain.gain.setValueAtTime(startGain, now);
            bgNoiseGain.gain.setTargetAtTime(targetGain, now, 0.55);
          };
          if (audioCtx.state === 'suspended') {
            audioCtx.resume().then(scheduleRampIn).catch(() => {});
          } else {
            scheduleRampIn();
          }
          keepalive.captureAmbientSet();
          keepalive.sync({ userAction: persist });
          if (!silent) showToast(`Noise: ON (${Math.round(s.bgNoiseVol * 100)}%)`);
        } catch {
          s.bgNoiseOn = false;
          document.body.classList.remove('noise-on');
          keepalive.sync();
        }
        return;
      }

      keepalive.sync();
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
      const isPlayingJam = Boolean(ctx.jam?.isPlaying?.() && (ctx.jam?.getState?.().masterVolume ?? 0.85) > 0.01);
      const suspendedTts = Boolean(ctx.tts?.suspendForChime?.());
      const shouldDuck = isPlayingMusic || isPlayingJam;
      const fadeOutMs = shouldDuck ? 1400 : 0;
      const chimeTailMs = isFullHour ? 3800 : 2500;

      if (isPlayingMusic) {
        rampAudioVolume(el.audio.volume, 0, fadeOutMs);
      }
      if (isPlayingJam) {
        ctx.jam?.duckForChime?.(fadeOutMs);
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

      if (shouldDuck || suspendedTts) {
        duckRestoreTimer = window.setTimeout(() => {
          duckRestoreTimer = undefined;
          if (suspendedTts) ctx.tts?.resumeFromChime?.();
          if (isPlayingMusic) {
            const targetVol = typeof ctx.player?.getTargetAudioVolume === 'function'
              ? ctx.player.getTargetAudioVolume()
              : s.curVolume;
            rampAudioVolume(el.audio.volume, targetVol, 1500);
          }
          if (isPlayingJam) {
            ctx.jam?.restoreFromChime?.(1500);
          }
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

    /** @param {{ fadeMs?: number }} [opts] */
    function toggleAllAmbient({ fadeMs = 600 } = {}) {
      if (hasAnyAmbientOn()) {
        keepalive.disableAllAmbient({ persist: true, silent: true, fadeMs });
        showToast('Ambient: OFF');
        return false;
      }
      const restored = keepalive.restoreAmbientSet({ persist: true, silent: true });
      const names = [];
      if (restored.purr) names.push('Purr');
      if (restored.noise) names.push('Noise');
      if (restored.fire) names.push('Fire');
      showToast(names.length ? `Ambient: ${names.join(' + ')}` : 'Ambient: ON');
      return true;
    }

    /**
     * @param {boolean} [force]
     * @param {boolean | null} [forceFullHour]
     * @param {Date | null} [displayOverride]
     */
    function triggerHalfHourChime(force = false, forceFullHour = null, displayOverride = null) {
      let suppressChime = s.sleepWaitReturn;
      if (!force && !s.chimeOn || suppressChime) return;
      const jamOpen = Boolean(ctx.jam?.isOpen?.());
      if (!jamOpen && !el.launcher.classList.contains('hidden')) return;
      const now = new Date();
      const isFullHour = forceFullHour !== null ? forceFullHour : now.getMinutes() === 0;
      let displayDate;
      if (displayOverride instanceof Date) {
        displayDate = new Date(displayOverride.getTime());
      } else {
        displayDate = (forceFullHour === true && now.getMinutes() === 59) ? new Date(now.getTime() + 60000) : new Date(now.getTime());
        if (forceFullHour === true) displayDate.setMinutes(0, 0, 0);
        else if (forceFullHour === false) displayDate.setMinutes(30, 0, 0);
      }
      const visMs = isFullHour ? 8200 : 7000;
      showSheetClock(displayDate, visMs);
      if (jamOpen) ctx.jam?.onChime?.(displayDate, visMs);
      runChimeAudioSequence(isFullHour);
    }

    function scheduleHalfHourChime() {
      clearTimeout(chimeNextTimer);
      const now = new Date();
      const mins = now.getMinutes();
      let nextMin = mins < 30 ? 30 : 60;
      let targetDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), now.getHours(), nextMin, 0, 0);
      if (targetDate.getTime() <= lastChimeTargetMs) {
        nextMin += 30;
        targetDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), now.getHours(), nextMin, 0, 0);
      }
      const targetMs = targetDate.getTime();
      const targetIsFullHour = targetDate.getMinutes() === 0;
      const delayMs = targetMs - now.getTime() + 50;
      chimeNextTimer = window.setTimeout(() => {
        const driftMs = Date.now() - targetMs;
        if (targetMs > lastChimeTargetMs && driftMs >= -CHIME_MAX_EARLY_MS && driftMs <= CHIME_MAX_LATE_MS) {
          lastChimeTargetMs = targetMs;
          triggerHalfHourChime(false, targetIsFullHour, targetDate);
        }
        scheduleHalfHourChime();
      }, Math.max(1000, delayMs));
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
      markLocalMainPause: keepalive.markLocalMainPause,
      primeAmbientKeepalive: keepalive.prime,
      prepareAmbientKeepalive: keepalive.prepare,
      beginTrackSwitchAmbientFade: keepalive.beginTrackSwitchFade,
      endTrackSwitchAmbientFade: keepalive.endTrackSwitchFade,
      stopAmbientKeepalive: keepalive.stop,
      onMainAudioPlay: keepalive.onMainAudioPlay,
      onMainAudioPlaying: keepalive.onMainAudioPlaying,
      onMainAudioPause: keepalive.onMainAudioPause,
      isAmbientKeepalivePlaying: keepalive.isPlaying,
      isAmbientPausedViaKeepalive: keepalive.isPausedViaKeepalive,
      pauseAmbientKeepaliveExternal: keepalive.pauseExternal,
      resumeAmbientKeepalive: keepalive.resume,
      disableAllAmbient: keepalive.disableAllAmbient,
      toggleAllAmbient,
      hasRunningAmbient,
      stashUnstartedAmbient,
      restoreUnstartedAmbientPrefs,
      getStashedAmbientSet: () => stashedAmbientSet,
      onChimeChange: keepalive.onChimeChange,
      syncTtsKeepalive: keepalive.onTtsChange,
      syncJamKeepalive: keepalive.onJamChange,
      suppressKeepaliveForSleep: keepalive.suppressForSleep,
      toggleAmbientFromHeadset: keepalive.toggleAmbientFromHeadset,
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
      setEq: eq.setEq,
      resetEq: eq.resetEq,
      toggleEqBypass: eq.toggleEqBypass,
      formatEqLabel: eq.formatEqLabel,
      updateEqUI: eq.updateEqUI,
      isEqActive: eq.isEqActive,
      setSpatialMode: spatial.setSpatialMode,
      cycleSpatialMode: spatial.cycleSpatialMode,
      toggleVocalCut: spatial.toggleVocalCut,
      setAudioBalance: spatial.setAudioBalance,
      formatBalanceLabel: spatial.formatBalanceLabel,
      resumeSpatialIfActive,
      updateSpatialUI: spatial.updateSpatialUI
    };
  }

  ns.sound = { createSoundController };
})();
