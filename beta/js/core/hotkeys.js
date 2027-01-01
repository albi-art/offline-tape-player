// @ts-check
(() => {
  'use strict';

  const ns = /** @type {any} */ (window).TapeBeta || (/** @type {any} */ (window).TapeBeta = {});
  const { isEditableEl } = ns.utils;

  /**
   * Bind global keyboard shortcuts (layout-independent via e.code).
   * @param {any} deps
   */
  function bindHotkeys(deps) {
    const { el, getState, actions } = deps;
    /** @type {number | undefined} */
    let wHoldTimer;
    const clearWHold = () => {
      clearTimeout(wHoldTimer);
      wHoldTimer = undefined;
    };

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (el.jamOverlay?.classList.contains('open')) {
          e.preventDefault();
          if (actions.isJamHotkeysOpen?.()) actions.closeJamHotkeys?.();
          else if (actions.isJamZenMode?.()) actions.exitJamZenMode?.();
          else actions.closeJamMode?.();
          return;
        }
        if (el.tapperOverlay?.classList.contains('open')) {
          e.preventDefault();
          actions.closeTapper?.();
          return;
        }
        if (el.obsPopup?.classList.contains('open')) { e.preventDefault(); actions.closeObsidianModal(); return; }
        if (el.qrPopup?.classList.contains('open')) { e.preventDefault(); actions.closeQrPopup(); return; }
        if (el.prefsPrompt?.classList.contains('open')) { e.preventDefault(); actions.closePrefsPrompt?.(); return; }
        if (el.pastePrompt?.classList.contains('open')) { e.preventDefault(); actions.closePastePrompt(); return; }
        if (actions.isTtsActive?.()) { e.preventDefault(); actions.stopTts?.(); return; }
        if (el.plSheet.classList.contains('open') || el.aboutSheet.classList.contains('open') || (el.hotkeysSheet && el.hotkeysSheet.classList.contains('open')) || (el.infoSheet && el.infoSheet.classList.contains('open'))) { e.preventDefault(); actions.setSheets(false, false, false, false); return; }
        if (!el.launcher.classList.contains('hidden') && getState().clock?.breathOn) { e.preventDefault(); actions.setClockBreath?.(false, true); return; }
        if (getState().uiHidden) { e.preventDefault(); actions.setUiHidden?.(false); return; }
      }
      const isMod = (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey;
      if (isMod && !isEditableEl(document.activeElement)) {
        if (e.code === 'KeyC') {
          e.preventDefault();
          if (e.repeat) return;
          if (el.qrPopup?.classList.contains('open')) actions.copyQrLink();
          else actions.openSessionQrPopup();
          return;
        }
        if (e.code === 'KeyX') { e.preventDefault(); actions.triggerSessionReset(true); return; }
        if (e.code === 'KeyV') {
          // Let the native `paste` event run (it sees files & images); fall back to async Clipboard API if it doesn't fire.
          actions.schedulePasteFallback();
          return;
        }
      }
      if ((e.altKey || e.metaKey) && !e.ctrlKey && !e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault();
        const delta = e.key === 'ArrowUp' ? 0.05 : -0.05;
        if (el.jamOverlay?.classList.contains('open') && actions.adjustJamVolume) {
          actions.adjustJamVolume(delta);
        } else {
          actions.setVolume(getState().curVolume + delta, true);
        }
        return;
      }
      if (!e.metaKey && !e.ctrlKey && !e.altKey && e.shiftKey && e.code === 'KeyJ' && !isEditableEl(document.activeElement) && !el.obsPopup?.classList.contains('open')) {
        e.preventDefault();
        actions.toggleJamMode?.();
        return;
      }
      if (!e.metaKey && !e.ctrlKey && !e.altKey && e.shiftKey && e.code === 'KeyP' && !isEditableEl(document.activeElement) && !el.obsPopup?.classList.contains('open')) {
        e.preventDefault();
        actions.toggleTapper?.();
        return;
      }
      if (el.tapperOverlay?.classList.contains('open')) {
        if (!e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey) {
          if (e.code === 'Space' || e.key === ' ') {
            e.preventDefault();
            if (!e.repeat) actions.tapTapper?.();
          } else if (e.code === 'Enter') {
            e.preventDefault();
            if (!e.repeat) actions.resetTapper?.();
          } else if (e.code === 'KeyS') {
            e.preventDefault();
            if (!e.repeat) actions.toggleTapperStats?.();
          }
        }
        return;
      }
      if (el.jamOverlay?.classList.contains('open')) {
        if (!e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey && (e.code === 'Period' || e.code === 'Slash')) {
          e.preventDefault();
          actions.toggleJamHotkeys?.();
          return;
        }
        if (actions.isJamHotkeysOpen?.()) return;
        if (!e.metaKey && !e.ctrlKey && !e.altKey && e.shiftKey) {
          if (e.code === 'KeyD') {
            e.preventDefault();
            if (actions.toggleJamDrums) actions.toggleJamDrums();
            else actions.disableJamDrums?.();
          } else if (e.code === 'KeyA') {
            e.preventDefault();
            if (actions.toggleJamAccomp) actions.toggleJamAccomp();
            else actions.disableJamAccomp?.();
          } else if (e.code === 'KeyI') {
            e.preventDefault();
            actions.toggleJamMelodyTimbres?.();
          } else if (e.code === 'KeyR') {
            e.preventDefault();
            actions.rerollJamRandomTimbre?.();
          } else if (e.code === 'KeyS') {
            e.preventDefault();
            actions.cycleJamSpatial?.();
          } else if (e.code === 'KeyN') {
            e.preventDefault();
            actions.toggleJamAmbient?.();
          } else if (e.code === 'KeyT') {
            e.preventDefault();
            actions.toggleChimeMode?.();
          }
        } else if (!e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey) {
          if (e.code === 'Space' || e.key === ' ') {
            e.preventDefault();
            if (!e.repeat) {
              if (actions.pressJamSpace) actions.pressJamSpace();
              else actions.tapJamCenter?.();
            }
          } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            actions.nudgeJamXy?.(0, e.key === 'ArrowUp' ? 0.1 : -0.1);
          } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
            e.preventDefault();
            actions.nudgeJamXy?.(e.key === 'ArrowRight' ? 0.1 : -0.1, 0);
          } else if (e.code === 'KeyK') {
            e.preventDefault();
            actions.cycleJamKey?.();
          } else if (e.code === 'KeyI') {
            e.preventDefault();
            actions.cycleJamMelodyTimbre?.();
          } else if (e.code === 'KeyM') {
            e.preventDefault();
            actions.nextJamMotif?.();
          } else if (e.code === 'KeyR') {
            e.preventDefault();
            if (actions.toggleJamRandomMotif) actions.toggleJamRandomMotif();
            else actions.randomizeJamMotif?.();
          } else if (e.code === 'KeyD') {
            e.preventDefault();
            actions.cycleJamDrumPreset?.();
          } else if (e.code === 'KeyG') {
            e.preventDefault();
            actions.cycleJamRhythmPattern?.();
          } else if (e.code === 'KeyA') {
            e.preventDefault();
            actions.cycleJamAccompTimbre?.();
          } else if (e.code === 'KeyS') {
            e.preventDefault();
            actions.toggleJamBass?.();
          } else if (e.code === 'KeyN') {
            e.preventDefault();
            actions.toggleJamNotes?.();
          } else if (e.code === 'KeyF') {
            e.preventDefault();
            actions.toggleJamPadFloat?.();
          } else if (e.code === 'KeyT') {
            e.preventDefault();
            if (!e.repeat) actions.replayLastToast?.();
          } else if (e.code === 'KeyZ') {
            e.preventDefault();
            if (!e.repeat) actions.toggleJamZenMode?.();
          } else if (e.code === 'Enter' || e.code === 'KeyP') {
            e.preventDefault();
            if (!e.repeat) actions.toggleJamGroove?.();
          }
        }
        return;
      }
      if (!e.metaKey && !e.ctrlKey && !e.altKey && e.shiftKey &&
          !isEditableEl(document.activeElement) && !e.isComposing &&
          !el.obsPopup?.classList.contains('open') && !el.qrPopup?.classList.contains('open') &&
          !el.prefsPrompt?.classList.contains('open') && !el.pastePrompt?.classList.contains('open') &&
          !el.ttsDialog?.open) {
        const action = { Digit1: actions.readClipboardToTts, Digit2: actions.openPlusminus, Digit3: actions.openEther }[e.code];
        if (action) {
          e.preventDefault();
          if (!e.repeat) action();
          return;
        }
      }
      if (!el.launcher.classList.contains('hidden')) {
        if (!e.metaKey && !e.ctrlKey && !e.altKey && e.shiftKey && e.code === 'KeyM' && !isEditableEl(document.activeElement) && !el.obsPopup?.classList.contains('open')) {
          e.preventDefault();
          const cs = getState().clock;
          if (!cs?.analogClockOn) actions.setAnalogClock?.(true, true);
          actions.setClockBreath?.(!cs?.breathOn, true);
          return;
        }
        if (e.key === 'Enter' && !getState().clock?.breathOn && document.activeElement !== el.openBtn) { e.preventDefault(); el.openBtn.click(); }
        return;
      }
      const ae = document.activeElement;
      if (isEditableEl(ae) || el.obsPopup?.classList.contains('open')) return;

      if (!e.metaKey && !e.ctrlKey && !e.altKey) {
        const sh = e.shiftKey;
        const st = getState();
        if (e.code === 'Enter') { e.preventDefault(); actions.openFolder(); return; }
        if (e.code === 'KeyR') { e.preventDefault(); if (sh) actions.toggleRandomPlusMode(); else actions.toggleRadioMode(); return; }
        if (e.code === 'KeyS') { e.preventDefault(); if (sh) actions.saveFreshStateSnapshot(); else actions.setShuffle(!st.shuffleOn); return; }
        if (e.code === 'KeyO') { e.preventDefault(); if (sh) actions.openFolder(); else actions.openObsidianNote(); return; }
        if (e.code === 'KeyC') {
          e.preventDefault();
          const cs = st.clock;
          if (sh) {
            if (!cs.analogClockOn) actions.showToast('Turn on Clock first');
            else actions.setCalendarScale(!cs.calendarOn, true);
          } else {
            if (cs.purrCatVisible) actions.setAnalogClock(true, true);
            else actions.setAnalogClock(!cs.analogClockOn, true);
          }
          return;
        }
        if (e.code === 'KeyT') {
          e.preventDefault();
          if (sh) actions.toggleChimeMode();
          else if (!e.repeat) actions.replayLastToast?.();
          return;
        }
        if (e.code === 'KeyW') {
          e.preventDefault();
          if (sh) {
            clearWHold();
            actions.toggleStopwatch();
          } else if (!e.repeat) {
            const wasRunning = Number(st.clock?.elapsedStartMs) > 0;
            actions.tapClockElapsed?.();
            clearWHold();
            if (wasRunning) {
              wHoldTimer = window.setTimeout(() => {
                wHoldTimer = undefined;
                actions.stopClockElapsed?.();
              }, 400);
            }
          }
          return;
        }
        if (e.code === 'KeyM') {
          e.preventDefault();
          if (sh) {
            const cs = st.clock;
            if (!cs.analogClockOn) actions.setAnalogClock(true, true);
            actions.setClockBreath(!cs.breathOn, true);
          } else {
            actions.toggleMute();
          }
          return;
        }
        if (e.code === 'KeyI') {
          e.preventDefault();
          if (sh) actions.setSheets(false, false, false, !el.infoSheet?.classList.contains('open'));
          else actions.setSheets(false, !el.aboutSheet.classList.contains('open'), false, false);
          return;
        }
        if (e.code === 'KeyL' && !sh) { e.preventDefault(); actions.setLoop(!st.loopOn); return; }
        if (e.code === 'KeyP' && !sh) { e.preventDefault(); actions.toggleFullPlaylist(); return; }
        if (e.code === 'KeyN') { e.preventDefault(); if (sh) actions.toggleAllAmbient?.(); else actions.setBgNoise(!st.bgNoiseOn); return; }
        if (e.code === 'KeyA') { e.preventDefault(); if (sh) actions.toggleVocalCut?.(); else actions.cycleSpatialMode(); return; }
        if (e.code === 'KeyE' && !sh) { e.preventDefault(); actions.toggleEqBypass?.(); return; }
        if (e.code === 'KeyH' && !sh) { e.preventDefault(); actions.setUiHidden?.(!st.uiHidden); return; }
        if (e.code === 'KeyV' && !sh) {
          e.preventDefault();
          if (st.uiHidden) actions.setUiHidden?.(false);
          actions.setMinimalView?.(!st.minimalView, true);
          return;
        }
        if (e.code === 'Period' || e.code === 'Slash') {
           e.preventDefault();
           actions.setSheets(false, false, !el.hotkeysSheet.classList.contains('open'));
           return; }
      }

      const tag = ae?.tagName?.toLowerCase();
      const role = ae?.getAttribute?.('role');
      if (tag === 'button' || role === 'button' || role === 'slider') return;

      if (e.code === 'Space' || e.key === ' ') { e.preventDefault(); actions.togglePlay(); }
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault(); actions.applySeekSec((el.audio.currentTime || 0) + (e.key === 'ArrowRight' ? 5 : -5), true);
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault(); actions.stepTrack(e.key === 'ArrowDown' ? 1 : -1, !el.audio.paused);
      }
    });

    window.addEventListener('keyup', (e) => {
      if (e.code === 'KeyW') clearWHold();
      if (!el.jamOverlay?.classList.contains('open')) return;
      if (e.code === 'Space' || e.key === ' ') {
        actions.releaseJamSpace?.();
      }
    });
    window.addEventListener('blur', clearWHold);
  }

  ns.hotkeys = { bindHotkeys };
})();
