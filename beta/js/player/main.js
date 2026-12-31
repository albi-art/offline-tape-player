// @ts-check
(() => {
  'use strict';

  const ns = /** @type {any} */ (window).TapeBeta || (/** @type {any} */ (window).TapeBeta = {});
  const {
    clamp, round3, formatTime, formatCompactDuration, stripExtension
  } = ns.utils;
  const { createCassetteDeck } = ns.cassette;

  /**
   * Create the core player controller: playback, track selection, seeking,
   * volume, speed, time/duration display, minimal view, and cassette deck.
   * @param {any} ctx
   */
  function createPlayerController(ctx) {
    const { el, ICONS, MODES, state: s, ui } = ctx;
    const { MODE_RANDOM_PLUS } = MODES;
    const { setTip, showToast } = ui;

    const PLAY_FADE_MS = 200;

    /** @type {string | null} */
    let currentAudioUrl = null;
    /** @type {number | undefined} */
    let playFadeTimer;
    /** @type {number | undefined} */
    let minimalTimeFlashTimer;
    /** @type {number | undefined} */
    let minimalMorphTimer;
    /** @type {(() => void) | null} */
    let cleanupMorphListener = null;
    /** @type {number | undefined} */
    let deckInfoFlashTimer;
    let prevShuffleIdx = -1;
    let nextShuffleIdx = -1;
    let pendingDir = 0;

    /** @param {number} [durationMs] */
    function flashMinimalTime(durationMs = 2200) {
      clearTimeout(minimalTimeFlashTimer);
      minimalTimeFlashTimer = undefined;
      if (!s.minimalView) {
        el.playerCard?.classList.remove('minimal-time-flash');
        return;
      }
      el.playerCard?.classList.add('minimal-time-flash');
      minimalTimeFlashTimer = window.setTimeout(() => {
        minimalTimeFlashTimer = undefined;
        el.playerCard?.classList.remove('minimal-time-flash');
      }, durationMs);
    }

    /** @param {number} [durationMs] */
    function flashDeckInfo(durationMs = 2200) {
      clearTimeout(deckInfoFlashTimer);
      deckInfoFlashTimer = undefined;
      if (s.minimalView || !s.appClean) {
        el.playerCard?.classList.remove('deck-info-flash');
        return;
      }
      el.playerCard?.classList.add('deck-info-flash');
      deckInfoFlashTimer = window.setTimeout(() => {
        deckInfoFlashTimer = undefined;
        el.playerCard?.classList.remove('deck-info-flash');
      }, durationMs);
    }

    function toggleMinimalPin() {
      if (!s.minimalView) return;
      s.minimalPinned = !s.minimalPinned;
      el.playerCard?.classList.toggle('minimal-pinned', s.minimalPinned);
      el.playerCard?.classList.toggle('minimal-just-unpinned', !s.minimalPinned);
      ctx.library.savePrefs();
      const tr = s.curIdx >= 0 ? s.tracks[s.curIdx] : null;
      const cleanTitle = tr ? stripExtension(tr.name) : '';
      if (cleanTitle) showToast(cleanTitle, 2200);
    }

    function toggleDeckInfo() {
      if (s.minimalView) return;
      clearTimeout(deckInfoFlashTimer);
      deckInfoFlashTimer = undefined;
      el.playerCard?.classList.remove('deck-info-flash');
      s.appClean = !s.appClean;
      el.playerCard?.classList.toggle('app-clean', s.appClean);
      el.playerCard?.classList.toggle('app-clean-just-on', s.appClean);
      if (s.appClean) ui.hideTooltip?.();
      if (el.aboutSheet?.classList?.contains('open') && el.aboutBody) {
        ns.markdown?.applyAboutCleanTimestamps?.(el.aboutBody, Boolean(s.appClean));
      }
      ctx.library.savePrefs();
      if (ctx.tts?.getState?.().active) ctx.tts.refreshToast?.();
      else showToast(s.appClean ? 'Clean mode: ON' : 'Clean mode: OFF', 1400);
    }

    const { renderCassetteTape, startReelLoop, stopReelLoop } = createCassetteDeck(
      el,
      () => ({ seeking: s.seeking, curSpeed: s.curSpeed, minimalView: s.minimalView, uiHidden: s.uiHidden })
    );

    function getTargetAudioVolume() {
      let target = s.curVolume;
      const cs = ctx.clock.getState();
      if (cs.breathDucking) target = Math.min(target, s.bgNoiseOn ? 0.1 : 0.2);
      if (cs.clockTimerDucking) target = Math.min(target, 0.15);
      if (ctx.tts?.getState?.().ducking) target = Math.min(target, s.bgNoiseOn ? 0.12 : 0.18);
      return target;
    }

    function cancelPlayFade() {
      clearTimeout(playFadeTimer);
      playFadeTimer = undefined;
      s.fadingToPause = false;
    }

    function togglePlay() {
      if (!el.audio.src) return;
      const targetVol = getTargetAudioVolume();
      if (el.audio.paused || s.fadingToPause) {
        const wasPaused = el.audio.paused;
        cancelPlayFade();
        if (s.radioOn) {
          s.radioPausedAtMs = 0;
          ctx.modes.syncRadioLivePos();
        }
        if (wasPaused) {
          ctx.sound.primeAmbientKeepalive?.();
          el.audio.volume = 0;
          const p = el.audio.play();
          if (p && typeof p.then === 'function') {
            p.then(() => ctx.sound.rampAudioVolume(0, targetVol, PLAY_FADE_MS))
              .catch(() => { el.audio.volume = targetVol; });
          } else {
            ctx.sound.rampAudioVolume(0, targetVol, PLAY_FADE_MS);
          }
        } else {
          ctx.sound.stopAmbientKeepalive?.();
          ctx.sound.rampAudioVolume(el.audio.volume, targetVol, PLAY_FADE_MS);
        }
      } else {
        cancelPlayFade();
        if (targetVol <= 0.01) {
          ctx.sound.markLocalMainPause?.();
          el.audio.pause();
          ctx.sound.prepareAmbientKeepalive?.();
          return;
        }
        s.fadingToPause = true;
        ctx.sound.prepareAmbientKeepalive?.();
        ctx.sound.rampAudioVolume(el.audio.volume, 0, PLAY_FADE_MS);
        playFadeTimer = window.setTimeout(() => {
          playFadeTimer = undefined;
          s.fadingToPause = false;
          ctx.sound.markLocalMainPause?.();
          el.audio.pause();
          el.audio.volume = getTargetAudioVolume();
        }, PLAY_FADE_MS + 10);
      }
    }

    /** @param {number} dir */
    function getNextTrackIndex(dir) {
      if (!s.tracks.length) return -1;
      if (s.shuffleOn) {
        if (dir < 0 && prevShuffleIdx >= 0 && prevShuffleIdx !== s.curIdx && s.tracks[prevShuffleIdx] && ctx.playlist.isTrackActive(s.tracks[prevShuffleIdx])) {
          return prevShuffleIdx;
        }
        if (dir >= 0 && nextShuffleIdx >= 0 && nextShuffleIdx !== s.curIdx && s.tracks[nextShuffleIdx] && ctx.playlist.isTrackActive(s.tracks[nextShuffleIdx])) {
          return nextShuffleIdx;
        }
        let pool = s.tracks.map((/** @type {any} */ _, /** @type {number} */ i) => i).filter((/** @type {number} */ i) => ctx.playlist.isTrackActive(s.tracks[i]) && i !== s.curIdx);
        if (!pool.length) pool = s.tracks.map((/** @type {any} */ _, /** @type {number} */ i) => i).filter((/** @type {number} */ i) => ctx.playlist.isTrackActive(s.tracks[i]));
        return pool.length ? pool[Math.floor(Math.random() * pool.length)] : -1;
      }
      prevShuffleIdx = -1;
      nextShuffleIdx = -1;
      const step = dir >= 0 ? 1 : -1;
      const start = s.curIdx >= 0 ? s.curIdx : (step > 0 ? -1 : 0);
      for (let i = 1; i <= s.tracks.length; i++) {
        const idx = (start + step * i + s.tracks.length * 100) % s.tracks.length;
        if (ctx.playlist.isTrackActive(s.tracks[idx])) return idx;
      }
      return -1;
    }

    /**
     * @param {number} dir
     * @param {boolean} shouldPlay
     */
    function stepTrack(dir, shouldPlay) {
      pendingDir = dir;
      const n = getNextTrackIndex(dir);
      if (n >= 0) selectTrack(n, shouldPlay, s.mode === MODE_RANDOM_PLUS);
      pendingDir = 0;
    }

    function pickRandomTrackAndPos(shouldPlay = true) {
      const pool = s.tracks.map((/** @type {any} */ _, /** @type {number} */ i) => i).filter((/** @type {number} */ i) => ctx.playlist.isTrackActive(s.tracks[i]));
      if (!pool.length) return;
      const targetIdx = pool[Math.floor(Math.random() * pool.length)];
      selectTrack(targetIdx, shouldPlay, true);
    }

    /** @param {number} duration */
    function computeRandomPos(duration) {
      if (!Number.isFinite(duration) || duration <= 2) return 1;
      const maxS = duration - 300;
      return maxS >= 1
        ? Math.floor(1 + Math.random() * maxS)
        : clamp(Math.floor(1 + Math.random() * (duration - 1)), 1, duration - 1);
    }

    /** @param {File | null} file */
    function setAudioFile(file) {
      if (currentAudioUrl) { URL.revokeObjectURL(currentAudioUrl); currentAudioUrl = null; }
      if (file) { currentAudioUrl = URL.createObjectURL(file); el.audio.src = currentAudioUrl; }
      else el.audio.removeAttribute('src');
    }

    /**
     * @param {number} index
     * @param {boolean} shouldPlay
     * @param {boolean} [randomStart]
     */
    function selectTrack(index, shouldPlay, randomStart = false) {
      if (index < 0 || index >= s.tracks.length) return;
      cancelPlayFade();
      el.audio.volume = getTargetAudioVolume();
      const prevIdx = s.curIdx;
      const swapSelect = !s.applyingFolder && prevIdx >= 0 && prevIdx !== index;
      if (!s.shuffleOn) {
        prevShuffleIdx = -1;
        nextShuffleIdx = -1;
      } else if (prevIdx >= 0 && prevIdx !== index) {
        if (pendingDir < 0) {
          nextShuffleIdx = prevIdx;
          if (index === prevShuffleIdx) prevShuffleIdx = -1;
        } else if (pendingDir > 0) {
          prevShuffleIdx = prevIdx;
          if (index === nextShuffleIdx) nextShuffleIdx = -1;
        } else {
          prevShuffleIdx = prevIdx;
          nextShuffleIdx = -1;
        }
      }
      if (!s.applyingFolder && !s.radioOn && prevIdx >= 0 && prevIdx !== index) {
        ctx.library.saveLastTrack(s.tracks[prevIdx].id, el.audio.currentTime || 0);
      }

      s.curIdx = index;
      s.curTimePinned = false;
      s.durPinned = false;

      const tr = s.tracks[index];
      if (s.progressCache[tr.id]?.a === false) {
        s.progressCache[tr.id].a = true;
        ctx.playlist.updateCountUI();
      }
      const sv = s.progressCache[tr.id];
      const origTs = ctx.library.getRadioRefTs();
      const hasRadio = s.radioOn && origTs !== null;
      const savedT = sv?.t > 0 ? sv.t : 0;
      const savedD = getTrackDuration(index);
      const baseT = hasRadio ? ctx.library.getInitTrackOffset(tr) : savedT;
      const initPos = (!randomStart && (hasRadio || savedT > 0))
        ? ctx.library.resolveEffectivePos(baseT, savedD, origTs)
        : 0;
      if (!s.applyingFolder) {
        ctx.library.saveLastTrack(tr.id, s.radioOn ? savedT : initPos, { updateCache: false });
      }

      ctx.sound.markLocalMainPause?.();
      if (shouldPlay && !s.applyingFolder) ctx.sound.beginTrackSwitchAmbientFade?.();
      if (!el.audio.paused) el.audio.pause();
      setAudioFile(tr.file);
      ctx.modes.syncAudioLoopToRadio();
      el.audio.playbackRate = s.curSpeed;
      el.audio.volume = s.curVolume;
      const cleanTitle = stripExtension(tr.name);
      const applyTitle = () => {
        el.title.textContent = cleanTitle;
        setTip(el.title, `${tr.name} · Hold: Copy`);
      };
      if (!swapSelect) applyTitle();
      if (!s.applyingFolder) {
        if (s.minimalView) {
          if (cleanTitle) showToast(cleanTitle, 2200);
          flashMinimalTime(2200);
        } else if (s.appClean) {
          flashDeckInfo(2200);
        }
      }
      renderCurTime(initPos, savedD);
      updateSeekUI(savedD > 0 ? (initPos / savedD) * 1000 : 0, swapSelect ? { swap: true, onSwap: applyTitle } : undefined);
      renderDuration();

      if ('mediaSession' in navigator) {
        try {
          navigator.mediaSession.metadata = new MediaMetadata({
            title: stripExtension(tr.name),
            artist: `${s.curIdx + 1} / ${s.tracks.length}`,
            album: 'Offline Tape Player'
          });
        } catch {}
      }

      el.audio.onloadedmetadata = () => {
        if (Number.isFinite(el.audio.duration) && el.audio.duration > 0) {
          tr.duration = round3(el.audio.duration);
        }
        renderDuration();
        const pos = randomStart
          ? computeRandomPos(el.audio.duration)
          : (hasRadio
            ? ctx.library.resolveEffectivePos(ctx.library.getInitTrackOffset(tr), el.audio.duration, origTs)
            : (savedT > 0 ? ctx.library.resolveEffectivePos(savedT, el.audio.duration, origTs) : (el.audio.currentTime || 0)));
        el.audio.currentTime = pos;
        renderCurTime(pos, el.audio.duration);
        updateSeekUI(el.audio.duration > 0 ? (pos / el.audio.duration) * 1000 : 0, swapSelect ? { swapUpdate: true } : undefined);
        if (!s.applyingFolder) {
          if (s.radioOn) ctx.library.saveLastTrack(tr.id, savedT, { updateCache: false });
          else ctx.library.saveLastTrack(tr.id, pos);
        }
        ctx.playlist.updatePlaylistItem(index);
        syncMediaPosition();
        syncLayout();
        if (shouldPlay) el.audio.play().catch(() => { ctx.sound.endTrackSwitchAmbientFade?.(); });
      };

      if (prevIdx >= 0 && prevIdx !== index) ctx.playlist.updatePlaylistItem(prevIdx);
      ctx.playlist.updatePlaylistItem(index);
      ctx.playlist.renderTapeArc();
    }

    function syncLayout() {
      const h = Math.round(el.playerCard.getBoundingClientRect().height);
      if (h > 0) el.app.style.setProperty('--player-h', h + 'px');
      ctx.playlist.renderTapeArc();
    }

    /**
     * @param {boolean} next
     * @param {boolean} [persist]
     */
    function setMinimalView(next, persist = true) {
      const nextBool = Boolean(next);
      const changed = nextBool !== Boolean(s.minimalView);
      s.minimalView = nextBool;
      el.ambientWidgets?.classList.toggle('minimal-drop', s.minimalView);
      el.cassetteWindow?.classList.toggle('minimal', s.minimalView);
      el.playerCard?.classList.toggle('minimal', s.minimalView);
      el.playerCard?.classList.toggle('app-clean', Boolean(s.appClean));
      el.playerCard?.classList.toggle('minimal-pinned', Boolean(s.minimalPinned));
      el.sheetBtn?.setAttribute('aria-pressed', String(s.minimalView));
      if (el.chevron && !ctx.timers.isStopwatchRunning() && !el.sheetBtn?.classList.contains('chime')) {
        el.chevron.innerHTML = s.minimalView ? ICONS.up : ICONS.down;
      }
      ctx.clock.syncCompactClockSlot();
      if (s.minimalView) {
        clearTimeout(deckInfoFlashTimer);
        deckInfoFlashTimer = undefined;
        el.playerCard?.classList.remove('deck-info-flash');
        stopReelLoop(true);
      } else {
        clearTimeout(minimalTimeFlashTimer);
        minimalTimeFlashTimer = undefined;
        el.playerCard?.classList.remove('minimal-time-flash');
        const val = Number(el.seekBar.value) || 0;
        renderCassetteTape(val / 1000);
        if (!el.audio.paused) startReelLoop();
      }
      clearTimeout(minimalMorphTimer);
      minimalMorphTimer = undefined;
      cleanupMorphListener?.();
      cleanupMorphListener = null;
      if (changed && el.playerCard) {
        el.playerCard.classList.add('minimal-morphing');
        const deckEl = el.cassetteWindow?.querySelector?.('.cassette-deck') || null;
        const finishMorph = () => {
          clearTimeout(minimalMorphTimer);
          minimalMorphTimer = undefined;
          cleanupMorphListener?.();
          cleanupMorphListener = null;
          el.playerCard?.classList.remove('minimal-morphing');
          syncLayout();
        };
        if (deckEl && typeof deckEl.addEventListener === 'function') {
          const onEnd = (/** @type {TransitionEvent} */ e) => {
            if (e.propertyName === 'grid-template-rows') finishMorph();
          };
          deckEl.addEventListener('transitionend', onEnd);
          cleanupMorphListener = () => deckEl.removeEventListener?.('transitionend', onEnd);
        }
        minimalMorphTimer = window.setTimeout(finishMorph, 440);
      } else {
        el.playerCard?.classList.remove('minimal-morphing');
        syncLayout();
      }
      if (persist) {
        ctx.library.savePrefs();
        showToast(s.minimalView ? 'Minimal view' : 'Cassette view');
      }
    }

    /** @param {boolean} next */
    function setUiHidden(next) {
      const hidden = Boolean(next);
      s.uiHidden = hidden;
      el.app?.classList.toggle('ui-hidden', hidden);
      if (hidden) {
        if (el.plSheet?.classList.contains('open') || el.aboutSheet?.classList.contains('open') || el.hotkeysSheet?.classList.contains('open')) {
          ctx.setSheets?.(false, false, false);
        }
        el.obsPopup?.classList.remove('open');
        ui.hideTooltip?.();
        stopReelLoop(true);
      } else if (!s.minimalView && !el.audio.paused) {
        startReelLoop();
      }
      el.sheetBtn?.setAttribute('aria-label', hidden ? 'Show Player' : 'Toggle Minimal View');
      ctx.timers?.updateSleepBarUI?.();
    }

    /**
     * @param {number | string} permille
     * @param {{ animate?: boolean, animateWrap?: boolean, swap?: boolean, swapUpdate?: boolean, onSwap?: () => void }} [opts]
     */
    function updateSeekUI(permille, opts) {
      const c = clamp(Number(permille) || 0, 0, 1000);
      el.seekBar.value = String(Math.round(c));
      el.seekFill.style.width = (c / 10) + '%';
      renderCassetteTape(c / 1000, opts);
    }

    /** @param {number} idx */
    function getTrackDuration(idx) {
      if (idx < 0 || !s.tracks[idx]) return 0;
      if (idx === s.curIdx && Number.isFinite(el.audio.duration) && el.audio.duration > 0) return el.audio.duration;
      return s.tracks[idx].duration > 0 ? s.tracks[idx].duration : 0;
    }

    function renderDuration() {
      const d = getTrackDuration(s.curIdx);
      el.durTime.classList.toggle('pinned', s.durPinned);
      const timeStr = d > 0 ? ((s.durHovering || s.durPinned) ? formatTime(d) : formatCompactDuration(d)) : '--';
      el.durTime.textContent = s.loopOn ? `↻ ${timeStr}` : timeStr;
      const tipBase = d > 0 ? formatTime(d) : 'Duration';
      setTip(el.durTime, `${tipBase} · Hold: Loop ${s.loopOn ? 'Off' : 'On'}`);
    }

    /**
     * @param {number} [pos]
     * @param {number} [dur]
     */
    function renderCurTime(pos, dur) {
      if (pos !== undefined && Number.isFinite(pos)) s.curDisplayedPos = Math.max(0, pos);
      el.curTime.classList.toggle('pinned', s.curTimePinned);
      setTip(el.curTime, (s.curTimePinned ? 'Click: Show %' : 'Click: Show Time') + ' · Hold: Share QR');
      const d = (dur !== undefined && Number.isFinite(dur) && dur > 0) ? dur : getTrackDuration(s.curIdx);
      const label = (s.curTimeHovering || s.curTimePinned)
        ? formatTime(s.curDisplayedPos)
        : (d > 0 ? clamp(Math.round((s.curDisplayedPos / d) * 100), 0, 100) : 0) + '%';
      if (label !== s.lastCurLabel) {
        s.lastCurLabel = label;
        el.curTime.textContent = label;
      }
    }

    function syncMediaPosition() {
      if (!navigator.mediaSession?.setPositionState || !(el.audio.duration > 0)) return;
      try {
        navigator.mediaSession.setPositionState({
          duration: el.audio.duration,
          playbackRate: el.audio.playbackRate || 1,
          position: Math.min(el.audio.currentTime || 0, el.audio.duration)
        });
      } catch {}
    }

    /**
     * @param {number} sec
     * @param {boolean} [persist]
     * @param {{ animate?: boolean }} [seekOpts]
     */
    function applySeekSec(sec, persist = true, seekOpts) {
      if (s.curIdx < 0 || !s.tracks[s.curIdx] || !el.audio.src) return;
      if (persist) ctx.modes.exitRadioIfActive();
      const dur = getTrackDuration(s.curIdx);
      const pos = dur > 0 ? clamp(sec, 0, dur) : Math.max(0, sec);
      el.audio.currentTime = pos;
      renderCurTime(pos, dur);
      if (dur > 0) updateSeekUI((pos / dur) * 1000, { animate: seekOpts?.animate !== false });
      if (persist) ctx.library.saveLastTrack(s.tracks[s.curIdx].id, pos);
      ctx.playlist.updatePlaylistItem(s.curIdx);
      syncMediaPosition();
    }

    /**
     * @param {number | string} val
     * @param {boolean} [persist]
     */
    function setVolume(val, persist = false) {
      const num = Number.isFinite(Number(val)) ? Number(val) : 1;
      s.curVolume = Math.round(clamp(num, 0, 1) * 100) / 100;
      s.isMuted = false;
      ctx.clock.clearAudioDuckFlags();
      ctx.sound.cancelAudioDuck();
      const pct = Math.round(s.curVolume * 100);
      el.volFill.style.height = pct + '%';
      el.volStrip.setAttribute('aria-valuenow', String(pct));
      ctx.sound.updateSpatialUI?.();
      ctx.jam?.syncVolumeFromPlayer?.(s.curVolume);
      if (persist) ctx.library.savePrefs();
    }

    function updatePlayUI() {
      const playing = !el.audio.paused;
      el.playGlyph.innerHTML = playing ? ICONS.pause : ICONS.play;
      el.speedTag.style.display = s.curSpeed !== 1 ? 'inline' : 'none';
      el.speedTag.textContent = s.curSpeed !== 1 ? (s.curSpeed < 1 ? 'Slower' : 'Faster') : '';
      el.playerCard?.classList.toggle('playing', playing);
      if (playing) startReelLoop();
      else stopReelLoop();
    }

    /** @param {number | string | null} val */
    function setSpeed(val) {
      s.curSpeed = Number(val) || 1;
      if (s.curSpeed !== 1) ctx.modes.exitRadioIfActive();
      el.audio.playbackRate = s.curSpeed;
      el.speedMenu.querySelectorAll('.speed-opt').forEach((/** @type {Element} */ opt) => {
        opt.classList.toggle('active', Number(opt.getAttribute('data-speed')) === s.curSpeed);
        opt.classList.remove('hover-opt');
      });
      updatePlayUI();
      syncMediaPosition();
    }

    return {
      renderCassetteTape,
      startReelLoop,
      stopReelLoop,
      getTargetAudioVolume,
      togglePlay,
      getNextTrackIndex,
      stepTrack,
      pickRandomTrackAndPos,
      computeRandomPos,
      setAudioFile,
      selectTrack,
      syncLayout,
      setMinimalView,
      setUiHidden,
      toggleMinimalPin,
      toggleDeckInfo,
      updateSeekUI,
      getTrackDuration,
      renderDuration,
      renderCurTime,
      syncMediaPosition,
      applySeekSec,
      setVolume,
      updatePlayUI,
      setSpeed
    };
  }

  ns.player = { createPlayerController };
})();