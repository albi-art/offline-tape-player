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
      return Boolean(s.bgNoiseOn);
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
        if (!hasAnyAmbientOn() || (!isMainAudioPaused() && !s.fadingToPause)) {
          keepaliveWantPlay = false;
          return;
        }
        ambientPausedSource = 'keepalive';
        applyAmbientMuteState(true, 60);
        setMediaSessionPlaybackState('paused');
      });
      audio.addEventListener('play', () => {
        if (!keepaliveWantPlay || !hasAnyAmbientOn() || (!isMainAudioPaused() && !s.fadingToPause)) {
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
      if (!isMobileDevice() || keepalivePrimed || !hasAnyAmbientOn()) return;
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
      if (!isMobileDevice() || !hasAnyAmbientOn() || s.applyingFolder) return;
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
      if (hasAnyAmbientOn()) {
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
      if (!hasAnyAmbientOn()) return;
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
      if (s.applyingFolder || !hasAnyAmbientOn() || !isMobileDevice()) return;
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
      if (!hasAnyAmbientOn() || !isMainAudioPaused()) return;
      ambientPausedSource = null;
      applyAmbientMuteState(false, 220);
      startAmbientKeepalive();
    }

    /** @param {{ persist?: boolean, silent?: boolean, fadeMs?: number }} [opts] */
    function disableAllAmbient({ persist = false, silent = true, fadeMs = 50 } = {}) {
      if (s.bgNoiseOn) setBgNoise(false, { persist, silent, fadeMs });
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
      s.bgNoiseOn = Boolean(enable);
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
     * @param {Date | null} [displayOverride]
     */
    function triggerHalfHourChime(force = false, forceFullHour = null, displayOverride = null) {
      let suppressChime = s.sleepWaitReturn;
      if (!force && !s.chimeOn || suppressChime) return;
      if (!el.launcher.classList.contains('hidden')) return;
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
