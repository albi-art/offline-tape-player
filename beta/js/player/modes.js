// @ts-check
(() => {
  'use strict';

  const ns = /** @type {any} */ (window).TapeBeta || (/** @type {any} */ (window).TapeBeta = {});
  const { encodeInitSnapshotB64, parseRawStateBase64 } = ns.session;

  // 0 = normal, 1 = random+, 2 = radio (loop + synced timestamp drift)
  const MODE_NORMAL = 0;
  const MODE_RANDOM_PLUS = 1;
  const MODE_RADIO = 2;

  const RADIO_DRIFT_REPORT_MS = 800;
  /**
   * Shortest signed circular difference (a - b) on a looped track of length dur.
   * For (actual, target, dur): positive means playback is ahead of target; negative means behind.
   * @param {number} a
   * @param {number} b
   * @param {number} dur
   */
  function computeCircularErrorSec(a, b, dur) {
    if (!(dur > 0)) return a - b;
    let err = ((a - b) % dur + dur) % dur;
    if (err > dur / 2) err -= dur;
    return err;
  }

  /**
   * Create playback modes controller: Normal / Random+ / Radio, Shuffle, Loop,
   * and Radio live-position / snapshot syncing.
   * @param {any} ctx
   */
  function createModesController(ctx) {
    const { el, ICONS, state: s, ui: { setTip, showToast, showSliderToast } } = ctx;

    /** @type {number | undefined} */
    let radioDriftTimer;

    function cancelRadioDriftReport() {
      clearTimeout(radioDriftTimer);
      radioDriftTimer = undefined;
    }

    /** @param {string} label @param {boolean} [deferWhileToast] */
    function showRadioOffsetToast(label, deferWhileToast = false) {
      if (typeof showSliderToast === 'function') {
        showSliderToast({
          label,
          onNudge: (deltaMs) => nudgeRadioOffset(deltaMs),
          onReset: resetRadioOffset,
          getLabel: () => `Radio · ${s.radioOffsetMs > 0 ? '+' : ''}${s.radioOffsetMs}ms`,
          getValue: () => s.radioOffsetMs,
          minValue: -2000,
          maxValue: 2000,
          durationMs: 4000,
          deferWhileToast,
          shouldShow: () => s.radioOn && !el.audio.paused
        });
      } else {
        showToast(label);
      }
    }

    /** @param {number} deltaMs */
    function nudgeRadioOffset(deltaMs) {
      if (!s.radioOn) return;
      const next = (Number(s.radioOffsetMs) || 0) + deltaMs;
      ctx.library.saveRadioOffset(next);
      syncRadioLivePos();
    }

    function resetRadioOffset() {
      if (!s.radioOn) return;
      ctx.library.saveRadioOffset(0);
      syncRadioLivePos();
      showRadioOffsetToast('Radio · 0ms');
      scheduleRadioDriftReport();
    }

    /** @param {boolean} [deferWhileToast] */
    function reportRadioDrift(deferWhileToast = false) {
      if (!s.radioOn || !el.audio.src || el.audio.seeking || s.seeking) return false;
      const tr = s.curIdx >= 0 ? s.tracks[s.curIdx] : null;
      const radioTs = ctx.library.getRadioRefTs();
      const dur = ctx.player.getTrackDuration(s.curIdx);
      if (!tr || radioTs === null || !(dur > 1)) return false;

      const baseT = ctx.library.getInitTrackOffset(tr);
      const actual = Number(el.audio.currentTime) || 0;
      const rawTarget = ctx.library.resolveEffectivePos(baseT, dur, radioTs, { useDeviceOffset: false });
      const totalDriftMs = Math.round(computeCircularErrorSec(actual, rawTarget, dur) * 1000);
      showRadioOffsetToast(`Radio · ${totalDriftMs > 0 ? '+' : ''}${totalDriftMs}ms`, deferWhileToast);
      return true;
    }

    function showRadioHoverToast() {
      if (!s.radioOn || s.seeking) return;
      if (el.audio.src && !el.audio.paused && reportRadioDrift()) return;
      const off = Number(s.radioOffsetMs) || 0;
      showRadioOffsetToast(`Radio · ${off > 0 ? '+' : ''}${off}ms`);
    }

    function scheduleRadioDriftReport() {
      cancelRadioDriftReport();
      if (!s.radioOn || !el.audio.src || el.audio.paused) return;
      radioDriftTimer = window.setTimeout(() => {
        radioDriftTimer = undefined;
        if (!el.audio.paused) reportRadioDrift(true);
      }, RADIO_DRIFT_REPORT_MS);
    }

    function syncAudioLoopToRadio() {
      el.audio.loop = (s.radioOn || s.loopOn) && !s.sleepEndOfTrack;
    }

    /**
     * @param {boolean} next
     * @param {boolean} [persist]
     */
    function setLoop(next, persist = true) {
      s.loopOn = Boolean(next);
      syncAudioLoopToRadio();
      ctx.player.renderDuration();
      if (persist) {
        ctx.library.savePrefs();
        showToast(s.loopOn ? 'Loop: ON' : 'Loop: OFF');
      }
    }

    function updateModeAndShuffleUI() {
      const isRndPlus = s.mode === MODE_RANDOM_PLUS;
      const isRadio = s.mode === MODE_RADIO;
      el.modeBtn.classList.toggle('active-toggle', isRadio);
      el.modeBtn.classList.toggle('random-plus-mode', isRndPlus);
      el.modeBtn.setAttribute('aria-pressed', String(s.mode !== MODE_NORMAL));
      el.modeBtn.innerHTML = isRndPlus ? ICONS.dice : ICONS.radio;

      /** @type {Record<number, string>} */
      const titles = {
        [MODE_NORMAL]: 'Mode 0: Off · Click: Radio · Hold: Random+',
        [MODE_RANDOM_PLUS]: 'Mode 1: Random+ · Click: Off · Hold: Off',
        [MODE_RADIO]: 'Mode 2: Radio · Click: Off · Hold: Random+'
      };
      setTip(el.modeBtn, titles[s.mode] || titles[MODE_NORMAL]);

      el.shuffleBtn.classList.toggle('active-toggle', s.shuffleOn);
      el.shuffleBtn.setAttribute('aria-pressed', String(s.shuffleOn));
      setTip(el.shuffleBtn, s.shuffleOn ? 'Shuffle: ON' : 'Shuffle: OFF');

      if (el.launcherModeBar) {
        el.launcherModeBar.querySelectorAll('.launcher-mode-btn').forEach((/** @type {Element} */ btn) => {
          const active = Number(btn.getAttribute('data-mode')) === s.mode;
          btn.classList.toggle('active', active);
          btn.setAttribute('aria-pressed', String(active));
        });
      }
    }

    /** @param {number} nextMode */
    function setMode(nextMode) {
      const prevMode = s.mode;
      s.mode = [MODE_NORMAL, MODE_RANDOM_PLUS, MODE_RADIO].includes(nextMode) ? nextMode : MODE_NORMAL;
      if (s.mode === MODE_RANDOM_PLUS && prevMode !== MODE_RANDOM_PLUS) {
        s.shuffleOn = true;
      } else if (prevMode === MODE_RANDOM_PLUS && s.mode !== MODE_RANDOM_PLUS) {
        s.shuffleOn = false;
      }
      if (s.mode === MODE_RADIO && prevMode !== MODE_RADIO) {
        s.loopOn = true;
      } else if (prevMode === MODE_RADIO && s.mode !== MODE_RADIO) {
        s.loopOn = false;
      }
      s.radioOn = s.mode === MODE_RADIO;
      if (s.radioOn && s.curSpeed !== 1) ctx.player.setSpeed(1);
      if (!s.radioOn) cancelRadioDriftReport();
      syncAudioLoopToRadio();
      ctx.library.savePrefs();
      updateModeAndShuffleUI();
      ctx.playlist.updateHideInactiveUI();
      ctx.player.renderDuration();
    }

    /** @param {boolean} nextShuffle */
    function setShuffle(nextShuffle) {
      s.shuffleOn = Boolean(nextShuffle);
      ctx.library.savePrefs();
      updateModeAndShuffleUI();
    }

    function exitRadioIfActive() {
      if (s.radioOn) setMode(MODE_NORMAL);
    }

    function syncRadioLivePos() {
      if (!s.radioOn || !el.audio.src) return;
      const tr = s.curIdx >= 0 ? s.tracks[s.curIdx] : null;
      const radioTs = ctx.library.getRadioRefTs();
      if (!tr || radioTs === null) return;
      const baseT = ctx.library.getInitTrackOffset(tr);
      const dur = ctx.player.getTrackDuration(s.curIdx);
      ctx.player.applySeekSec(ctx.library.resolveEffectivePos(baseT, dur, radioTs), false);
    }

    /** @param {boolean | null} [shouldPlay] */
    function syncToRadioSnapshotTrack(shouldPlay = null) {
      const snap = s.initSnapshot;
      const snapActiveId = snap?.active_track || null;
      const radioTs = ctx.library.getRadioRefTs();
      if (!snap || radioTs === null) return false;

      const preferredId = (s.activeTrackId && s.trackIndexById[s.activeTrackId] !== undefined)
        ? s.activeTrackId
        : snapActiveId;
      if (!preferredId) return false;

      const targetIdx = s.trackIndexById[preferredId];
      if (targetIdx === undefined || targetIdx < 0 || !s.tracks[targetIdx]) return false;

      const playNow = shouldPlay !== null ? shouldPlay : (!el.audio.paused || !el.audio.src);
      if (targetIdx !== s.curIdx) {
        ctx.player.selectTrack(targetIdx, playNow, false);
      } else if (el.audio.src) {
        const baseT = ctx.library.getInitTrackOffset(s.tracks[targetIdx]);
        const dur = ctx.player.getTrackDuration(targetIdx);
        ctx.player.applySeekSec(ctx.library.resolveEffectivePos(baseT, dur, radioTs), false);
        if (playNow && el.audio.paused) el.audio.play().catch(() => {});
      }
      if (snapActiveId && snapActiveId !== preferredId) {
        ctx.playlist.flashTapeArcTrack?.(snapActiveId);
      }
      return true;
    }

    async function activateRadioMode() {
      const wasUninitialized = !s.initSnapshot;
      if (!s.initSnapshot) {
        const rawB64 = ctx.library.buildRawStateBase64(ctx.library.getSyncedNowMs());
        ctx.library.setTapeInit(rawB64, parseRawStateBase64(rawB64));
      }
      setMode(MODE_RADIO);

      const tr = s.curIdx >= 0 ? s.tracks[s.curIdx] : null;
      const radioTs = ctx.library.getRadioRefTs();
      if (tr && el.audio.src && radioTs !== null) {
        const baseT = ctx.library.getInitTrackOffset(tr);
        const dur = ctx.player.getTrackDuration(s.curIdx);
        ctx.player.applySeekSec(ctx.library.resolveEffectivePos(baseT, dur, radioTs), false);
        if (el.audio.paused) el.audio.play().catch(() => {});
        else scheduleRadioDriftReport();
      } else {
        const synced = syncToRadioSnapshotTrack(true);
        if (!synced && el.audio.src && el.audio.paused) el.audio.play().catch(() => {});
      }

      if (wasUninitialized && s.tracks.length > 0 && s.initSnapshot) {
        const savedDirectly = await ctx.library.writeStateB64File(encodeInitSnapshotB64(s.initSnapshot));
        showToast(savedDirectly ? '_state.b64 saved' : '_state.b64 downloaded');
      }
    }

    return {
      syncAudioLoopToRadio,
      setLoop,
      updateModeAndShuffleUI,
      setMode,
      setShuffle,
      exitRadioIfActive,
      syncRadioLivePos,
      syncToRadioSnapshotTrack,
      activateRadioMode,
      scheduleRadioDriftReport,
      cancelRadioDriftReport,
      reportRadioDrift,
      showRadioHoverToast,
      nudgeRadioOffset,
      resetRadioOffset
    };
  }

  ns.modes = {
    MODE_NORMAL,
    MODE_RANDOM_PLUS,
    MODE_RADIO,
    computeCircularErrorSec,
    createModesController
  };
})();
