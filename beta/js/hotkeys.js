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

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (el.obsPopup?.classList.contains('open')) { e.preventDefault(); actions.closeObsidianModal(); return; }
        if (el.weatherPopup?.classList.contains('open')) { e.preventDefault(); actions.closeWeatherModal(); return; }
        if (el.qrPopup?.classList.contains('open')) { e.preventDefault(); actions.closeQrPopup(); return; }
        if (el.pastePrompt?.classList.contains('open')) { e.preventDefault(); actions.closePastePrompt(); return; }
        if (el.plSheet.classList.contains('open') || el.aboutSheet.classList.contains('open')) { e.preventDefault(); actions.setSheets(false, false); return; }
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
          if (navigator.clipboard?.readText) {
            e.preventDefault();
            navigator.clipboard.readText()
              .then((txt) => (txt && txt.trim() ? actions.openPastePrompt(txt) : actions.showToast('Clipboard empty')))
              .catch(() => actions.showToast('Paste hash with Ctrl/Cmd+V'));
          }
          return;
        }
      }
      if ((e.altKey || e.metaKey) && !e.ctrlKey && !e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault();
        actions.setVolume(getState().curVolume + (e.key === 'ArrowUp' ? 0.05 : -0.05), true);
        return;
      }
      if (!el.launcher.classList.contains('hidden')) {
        if (e.key === 'Enter' && document.activeElement !== el.openBtn) { e.preventDefault(); el.openBtn.click(); }
        return;
      }
      const ae = document.activeElement;
      if (isEditableEl(ae) || el.obsPopup?.classList.contains('open') || el.weatherPopup?.classList.contains('open')) return;

      if (!e.metaKey && !e.ctrlKey && !e.altKey) {
        const sh = e.shiftKey;
        const st = getState();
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
            actions.setAnalogClock(!cs.analogClockOn, true);
          }
          return;
        }
        if (e.code === 'KeyT' && sh) { e.preventDefault(); actions.toggleChimeMode(); return; }
        if (e.code === 'KeyW' && sh) { e.preventDefault(); actions.toggleStopwatch(); return; }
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
          if (sh) window.open('https://github.com/albi-art/offline-tape-player', '_blank', 'noopener,noreferrer');
          else actions.setSheets(false, !el.aboutSheet.classList.contains('open'));
          return;
        }
        if (e.code === 'KeyL' && !sh) { e.preventDefault(); actions.setLoop(!st.loopOn); return; }
        if (e.code === 'KeyP' && !sh) { e.preventDefault(); actions.toggleFullPlaylist(); return; }
        if (e.code === 'KeyN' && !sh) { e.preventDefault(); actions.setBgNoise(!st.bgNoiseOn); return; }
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
  }

  ns.hotkeys = { bindHotkeys };
})();
