// @ts-check
(() => {
  'use strict';

  const ns = /** @type {any} */ (window).TapeBeta || (/** @type {any} */ (window).TapeBeta = {});
  const { clamp, formatTime } = ns.utils;

  /**
   * Bind MediaSession action handlers, HTMLAudioElement lifecycle events,
   * and seek bar hover/drag interactions.
   * @param {any} ctx
   */
  function bindMediaEvents(ctx) {
    const { el, MODES, state: s } = ctx;
    const { MODE_RANDOM_PLUS } = MODES;

    if ('mediaSession' in navigator) {
      const clearSleepWaitOnResume = () => {
        if (s.sleepWaitReturn && s.sleepPreset === '0') ctx.sound?.scheduleHalfHourChime?.();
        s.sleepWaitReturn = s.sleepPreset !== '0';
      };
      const resumeMainTrackFromKeepalive = () => {
        if (!el.audio.paused || !el.audio.src) return false;
        const ambientPaused = Boolean(ctx.sound.isAmbientPausedViaKeepalive?.());
        if (!ctx.sound.isAmbientKeepalivePlaying?.() && !ambientPaused) return false;
        if (ambientPaused) ctx.sound.disableAllAmbient?.({ persist: false, silent: true, fadeMs: 50 });
        ctx.sound.stopAmbientKeepalive?.();
        el.audio.play().then(clearSleepWaitOnResume).catch(() => {});
        return true;
      };
      /** @type {[MediaSessionAction, MediaSessionActionHandler][]} */
      const handlers = [
        ['play', () => {
          if (el.audio.paused && ctx.sound.isAmbientPausedViaKeepalive?.()) {
            ctx.sound.resumeAmbientKeepalive();
            return;
          }
          if (el.audio.paused && ctx.sound.isAmbientKeepalivePlaying?.()) {
            ctx.sound.toggleAmbientFromHeadset?.();
            return;
          }
          el.audio.play().then(clearSleepWaitOnResume).catch(() => {});
        }],
        ['pause', () => {
          if (!el.audio.paused) {
            ctx.sound.markLocalMainPause?.();
            el.audio.pause();
            ctx.sound.prepareAmbientKeepalive?.();
          } else if (ctx.sound.isAmbientKeepalivePlaying?.()) {
            ctx.sound.toggleAmbientFromHeadset?.();
          }
        }],
        ['previoustrack', () => {
          if (resumeMainTrackFromKeepalive()) return;
          ctx.player.stepTrack(-1, true);
        }],
        ['nexttrack', () => {
          if (resumeMainTrackFromKeepalive()) return;
          ctx.player.stepTrack(1, true);
        }],
        ['seekbackward', (d) => ctx.player.applySeekSec((el.audio.currentTime || 0) - (d?.seekOffset || 15), true)],
        ['seekforward', (d) => ctx.player.applySeekSec((el.audio.currentTime || 0) + (d?.seekOffset || 15), true)],
        ['seekto', (d) => { if (d?.seekTime !== undefined && Number.isFinite(d.seekTime)) ctx.player.applySeekSec(d.seekTime, true); }]
      ];
      for (const [k, fn] of handlers) {
        try { navigator.mediaSession.setActionHandler(k, fn); } catch {}
      }
    }

    el.audio.onplay = () => {
      if (s.radioOn && s.radioPausedAtMs > 0) {
        s.radioPausedAtMs = 0;
        ctx.modes.syncRadioLivePos();
      }
      ctx.sound.onMainAudioPlay?.();
      ctx.sound.resumeSpatialIfActive();
      ctx.player.updatePlayUI();
      ctx.library.persistCurrentProgress();
      if ('mediaSession' in navigator) { navigator.mediaSession.playbackState = 'playing'; ctx.player.syncMediaPosition(); }
    };
    el.audio.onplaying = () => {
      ctx.sound.onMainAudioPlaying?.();
    };
    el.audio.onpause = () => {
      if (s.radioOn && !s.applyingFolder && !el.audio.ended) s.radioPausedAtMs = Date.now();
      ctx.player.updatePlayUI();
      ctx.library.persistCurrentProgress();
      if (s.curIdx >= 0) ctx.playlist.updatePlaylistItem(s.curIdx);
      if ('mediaSession' in navigator) {
        if (!ctx.sound.isAmbientKeepalivePlaying?.()) navigator.mediaSession.playbackState = 'paused';
        ctx.player.syncMediaPosition();
      }
      ctx.sound.onMainAudioPause?.();
    };
    el.audio.ontimeupdate = () => {
      if (!s.seeking && el.audio.duration > 0) {
        const ct = el.audio.currentTime || 0;
        ctx.player.updateSeekUI((ct / el.audio.duration) * 1000, { animateWrap: true });
        ctx.player.renderCurTime(ct, el.audio.duration);
      }
    };
    el.audio.onended = () => {
      if (s.sleepEndOfTrack) {
        const ended = s.curIdx;
        if (ended >= 0) { ctx.library.saveLastTrack(s.tracks[ended].id, 0); ctx.playlist.updatePlaylistItem(ended); }
        ctx.timers.finishSleepTimer({ immediate: true });
        return;
      }
      if (s.radioOn || s.loopOn) return;
      const ended = s.curIdx;
      if (ended >= 0) { ctx.library.saveLastTrack(s.tracks[ended].id, 0); ctx.playlist.updatePlaylistItem(ended); }
      const next = ctx.player.getNextTrackIndex(1);
      if (next >= 0 && (s.shuffleOn || next > ended || ended + 1 < s.tracks.length)) {
        ctx.player.selectTrack(next, true, s.mode === MODE_RANDOM_PLUS);
      }
    };

    /** @type {number | undefined} */
    let seekHoverTimer;
    let seekHoverShown = false;
    const clearSeekHover = () => {
      clearTimeout(seekHoverTimer);
      seekHoverTimer = undefined;
      seekHoverShown = false;
      el.seekWrap?.classList.remove('hovering');
    };
    el.seekWrap?.addEventListener('pointermove', (/** @type {PointerEvent} */ e) => {
      if (e.pointerType === 'touch' || s.seeking) return;
      const dur = el.audio.duration;
      if (!Number.isFinite(dur) || dur <= 0 || !el.seekHoverMark || !el.seekHoverTime) {
        clearSeekHover();
        return;
      }
      const r = el.seekWrap.getBoundingClientRect();
      if (r.width <= 0) return;
      const ratio = clamp((e.clientX - r.left) / r.width, 0, 1);
      el.seekHoverMark.style.left = `${(ratio * 100).toFixed(2)}%`;
      el.seekHoverTime.textContent = formatTime(ratio * dur);
      const halfW = (el.seekHoverTime.offsetWidth || 36) / 2;
      const clampedX = clamp(ratio * r.width, halfW, Math.max(halfW, r.width - halfW));
      el.seekHoverTime.style.left = `${clampedX.toFixed(1)}px`;
      if (!seekHoverShown) {
        clearTimeout(seekHoverTimer);
        seekHoverTimer = window.setTimeout(() => {
          seekHoverTimer = undefined;
          if (!s.seeking) {
            seekHoverShown = true;
            el.seekWrap?.classList.add('hovering');
          }
        }, 380);
      }
    });
    el.seekWrap?.addEventListener('pointerleave', clearSeekHover);
    el.seekWrap?.addEventListener('pointercancel', clearSeekHover);

    let seekBarDragging = false;
    el.seekBar.oninput = () => {
      clearSeekHover();
      ctx.modes.exitRadioIfActive();
      const wasSeeking = s.seeking;
      s.seeking = true;
      el.seekWrap.classList.add('dragging');
      el.cassetteWindow?.classList.add('dragging');
      if (wasSeeking) {
        seekBarDragging = true;
        ctx.player.updateSeekUI(el.seekBar.value);
      } else {
        seekBarDragging = false;
        const c = clamp(Number(el.seekBar.value) || 0, 0, 1000);
        el.seekFill.style.width = (c / 10) + '%';
      }
      if (Number.isFinite(el.audio.duration)) ctx.player.renderCurTime((Number(el.seekBar.value) / 1000) * el.audio.duration, el.audio.duration);
    };
    el.seekBar.onchange = () => {
      const wasDragging = seekBarDragging;
      seekBarDragging = false;
      s.seeking = false;
      el.seekWrap.classList.remove('dragging');
      el.cassetteWindow?.classList.remove('dragging');
      if (Number.isFinite(el.audio.duration)) {
        ctx.player.applySeekSec((Number(el.seekBar.value) / 1000) * el.audio.duration, true, { animate: !wasDragging });
      }
    };
  }

  ns.mediaEvents = { bindMediaEvents };
})();
