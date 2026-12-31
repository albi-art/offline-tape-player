// @ts-check
(() => {
  'use strict';

  const ns = /** @type {any} */ (window).TapeBeta = /** @type {any} */ (window).TapeBeta || {};
  const { createSilentWavUrl } = ns.ambientSynth;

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

  /**
   * @param {{
   *   el: any,
   *   state: any,
   *   getAudioCtx: () => AudioContext | null,
   *   hasAnyAmbientOn: () => boolean,
   *   isTtsActive?: () => boolean,
   *   isJamActive?: () => boolean,
   *   syncAmbientLayerGains: (fadeMs: number, noiseTau: number) => void,
   *   setBgNoise: (enable: boolean, opts?: { persist?: boolean, silent?: boolean, fadeMs?: number }) => void,
   *   setAmbient: (kind: 'purr' | 'fire', enable: boolean, opts?: { persist?: boolean, silent?: boolean, fadeMs?: number }) => void
   * }} deps
   */
  function createKeepaliveController(deps) {
    const { el, state: s, getAudioCtx, hasAnyAmbientOn, isTtsActive, isJamActive, syncAmbientLayerGains, setBgNoise, setAmbient } = deps;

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

    function isChimeKeepaliveMode() {
      return Boolean(s.chimeOn && !keepaliveSleepSuppressed);
    }

    function shouldHoldKeepalive() {
      return !keepaliveSleepSuppressed && (hasAnyAmbientOn() || Boolean(s.chimeOn) || Boolean(isTtsActive?.()) || Boolean(isJamActive?.()));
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
      const target = { ...getAmbientRestoreSet() };
      if (target.noise) setBgNoise(true, { persist, silent });
      if (target.purr) setAmbient('purr', true, { persist, silent });
      if (target.fire) setAmbient('fire', true, { persist, silent });
      return target;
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

    /**
     * @param {boolean} muted
     * @param {number} [fadeMs]
     */
    function applyAmbientMuteState(muted, fadeMs = 80) {
      ambientExternallyMuted = Boolean(muted);
      clearTimeout(ambientSuspendTimer);
      ambientSuspendTimer = undefined;
      const ac = getAudioCtx();
      if (!ambientExternallyMuted && ac && ac.state === 'suspended') {
        ac.resume().catch(() => {});
      }
      syncAmbientLayerGains(fadeMs, ambientExternallyMuted ? 0.02 : 0.08);
      if (ambientExternallyMuted) {
        ambientSuspendTimer = window.setTimeout(() => {
          ambientSuspendTimer = undefined;
          const curAc = getAudioCtx();
          if (ambientExternallyMuted && isMainAudioPaused() && curAc && typeof curAc.suspend === 'function') {
            curAc.suspend().catch(() => {});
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

    /**
     * @param {boolean} active
     * @param {boolean} [userAction]
     */
    function onTtsChange(active, userAction = false) {
      if (active) keepaliveSleepSuppressed = false;
      syncAmbientKeepalive({ userAction: Boolean(active && userAction) });
    }

    /** @param {boolean} [active] */
    function onJamChange(active = true) {
      if (active) keepaliveSleepSuppressed = false;
      syncAmbientKeepalive({ userAction: Boolean(active) });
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

    return {
      isGainSuppressed: () => ambientExternallyMuted || ambientTrackSwitchDucked,
      isExternallyMuted: () => ambientExternallyMuted,
      isDisablingAll: () => disablingAllAmbient,
      clearSleepSuppression: () => { keepaliveSleepSuppressed = false; },
      clearExternalMute: (fadeMs = 200) => {
        ambientPausedSource = null;
        applyAmbientMuteState(false, fadeMs);
      },
      captureAmbientSet,
      sync: syncAmbientKeepalive,
      markLocalMainPause,
      prime: primeAmbientKeepalive,
      prepare: prepareAmbientKeepalive,
      beginTrackSwitchFade: beginTrackSwitchAmbientFade,
      endTrackSwitchFade: endTrackSwitchAmbientFade,
      stop: stopAmbientKeepalive,
      onMainAudioPlay,
      onMainAudioPlaying,
      onMainAudioPause,
      isPlaying: isAmbientKeepalivePlaying,
      isPausedViaKeepalive: isAmbientPausedViaKeepalive,
      pauseExternal: pauseAmbientKeepaliveExternal,
      resume: resumeAmbientKeepalive,
      disableAllAmbient,
      restoreAmbientSet,
      onChimeChange,
      onTtsChange,
      onJamChange,
      suppressForSleep: suppressKeepaliveForSleep,
      toggleAmbientFromHeadset
    };
  }

  ns.keepalive = { createKeepaliveController };
})();
