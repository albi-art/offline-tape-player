// @ts-check
(() => {
  'use strict';

  const ns = /** @type {any} */ (window).TapeBeta || (/** @type {any} */ (window).TapeBeta = {});
  const { closestEl, clamp, clampPlaybackPos, copyTextToClipboard } = ns.utils;
  const { parseRawStateBase64 } = ns.session;
  const { bindHoldAction } = ns.ui;
  const { bindHotkeys } = ns.hotkeys;
  const { bindBgGestures } = ns.bgGestures;
  const { bindMediaEvents } = ns.mediaEvents;
  const { bindShareAndLifecycleEvents } = ns.shareIo;

  /**
   * Bind all DOM, audio, drag-and-drop, visibility, background-noise, and hotkey events.
   * @param {any} ctx
   */
  function bindEvents(ctx) {
    const { el, ICONS, MODES, state: s, ui } = ctx;
    const { MODE_NORMAL, MODE_RANDOM_PLUS, MODE_RADIO } = MODES;
    const { showToast, bindTooltips } = ui;

    bindTooltips();
    ctx.gestures.bindVolumeControl();
    ctx.gestures.bindPlaySpeedMenu();
    ctx.gestures.bindSheetSleepBar();
    ctx.gestures.bindStepSeek(el.prevBtn, -1, ICONS.prev, ICONS.rew);
    ctx.gestures.bindStepSeek(el.nextBtn, 1, ICONS.next, ICONS.ffwd);

    /** @param {{sheet: any, button: any, headerSelector: string, excludedSelector: string, expandSelector: string, isExpanded: () => boolean, expand: () => void, headerSlop?: number}} config */
    function bindExpandableSheet({ sheet, button, headerSelector, excludedSelector, expandSelector, isExpanded, expand, headerSlop = 0 }) {
      if (!sheet || !button) return;
      const header = sheet.querySelector(headerSelector);
      let pointerId = -1;
      let startY = 0;
      let captured = false;
      let suppressClick = false;
      /** @type {number | undefined} */
      let holdTimer;
      const cancelHold = () => {
        clearTimeout(holdTimer);
        holdTimer = undefined;
        button.classList.remove('holding');
      };
      const endSwipe = (/** @type {PointerEvent} */ e) => {
        cancelHold();
        if (e.pointerId !== pointerId) return;
        pointerId = -1;
        if (captured) {
          captured = false;
          try { if (sheet.hasPointerCapture?.(e.pointerId)) sheet.releasePointerCapture(e.pointerId); } catch {}
        }
      };
      sheet.addEventListener('pointerdown', (/** @type {PointerEvent} */ e) => {
        if ((e.pointerType === 'mouse' && e.button !== 0) || closestEl(e.target, excludedSelector)) return;
        const inHeader = Boolean(closestEl(e.target, headerSelector)) ||
          (headerSlop > 0 && header ? e.clientY <= header.getBoundingClientRect().bottom + headerSlop : false);
        if (!inHeader) return;
        pointerId = e.pointerId;
        startY = e.clientY;
        captured = false;
        suppressClick = false;
        cancelHold();
        if (!isExpanded() && closestEl(e.target, expandSelector)) {
          button.classList.add('holding');
          holdTimer = window.setTimeout(() => {
            holdTimer = undefined;
            button.classList.remove('holding');
            pointerId = -1;
            suppressClick = true;
            ctx.setSheets(false, false, false);
          }, 280);
        }
      });
      sheet.addEventListener('pointermove', (/** @type {PointerEvent} */ e) => {
        if (pointerId === -1 || e.pointerId !== pointerId) return;
        if (e.pointerType === 'mouse' && typeof e.buttons === 'number' && e.buttons === 0) {
          endSwipe(e);
          return;
        }
        const dy = e.clientY - startY;
        if (!captured && Math.abs(dy) >= 8) {
          captured = true;
          cancelHold();
          try { sheet.setPointerCapture(e.pointerId); } catch {}
        }
        if (dy <= -28 && !isExpanded()) {
          endSwipe(e);
          suppressClick = true;
          expand();
        } else if (dy >= 28) {
          endSwipe(e);
          suppressClick = true;
          ctx.setSheets(false, false, false);
        }
      });
      sheet.addEventListener('pointerup', endSwipe);
      sheet.addEventListener('pointercancel', endSwipe);
      window.addEventListener('pointerup', endSwipe);
      window.addEventListener('pointercancel', endSwipe);
      window.addEventListener('blur', () => {
        cancelHold();
        pointerId = -1;
        captured = false;
      });
      button.addEventListener('pointerleave', cancelHold);
      button.addEventListener('contextmenu', (/** @type {Event} */ e) => e.preventDefault());
      button.addEventListener('click', () => {
        if (suppressClick) { suppressClick = false; return; }
        if (!isExpanded()) expand();
      });
    }
    bindExpandableSheet({
      sheet: el.plSheet, button: el.plExpandBtn, headerSelector: '.sheet-header-row',
      excludedSelector: '.count-btn, .hide-inactive-btn', expandSelector: '#playlistExpandBtn', headerSlop: 10,
      isExpanded: () => s.plExpanded,
      expand: () => { s.plExpanded = true; ctx.playlist.updatePlaylistExpandUI(); }
    });
    bindExpandableSheet({
      sheet: el.hotkeysSheet, button: el.hotkeysExpandBtn, headerSelector: '.sheet-modal-header',
      excludedSelector: '#hotkeysCloseBtn', expandSelector: '#hotkeysExpandBtn',
      isExpanded: () => el.hotkeysSheet.classList.contains('expanded'),
      expand: () => {
        el.hotkeysSheet.classList.add('expanded');
        el.hotkeysExpandBtn.setAttribute('aria-expanded', 'true');
      }
    });
    el.hideInactiveBtn.onclick = () => {
      s.hideInactive = !s.hideInactive;
      ctx.playlist.updateHideInactiveUI();
      s.tracks.forEach((/** @type {any} */ _, /** @type {number} */ i) => ctx.playlist.updatePlaylistItem(i));
    };
    bindHoldAction(el.resetSessionBtn, {
      delayMs: 800,
      onClick: () => ctx.library.triggerSessionReset(false),
      onHold: async () => {
        try { localStorage.clear(); } catch {}
        try {
          if ('caches' in window) {
            const keys = await caches.keys();
            await Promise.all(keys.map((k) => caches.delete(k)));
          }
        } catch {}
        try {
          if ('serviceWorker' in navigator) {
            const regs = await navigator.serviceWorker.getRegistrations();
            await Promise.all(regs.map((r) => r.unregister()));
          }
        } catch {}
        try { history.replaceState(null, '', location.pathname + location.search); } catch {}
        location.reload();
      }
    });
    bindHoldAction(el.aboutBtn, {
      onClick: () => {
        if (el.infoSheet?.classList.contains('open') || el.hotkeysSheet?.classList.contains('open')) {
          ctx.setSheets(false, false, false, false);
        } else {
          ctx.setSheets(false, !el.aboutSheet.classList.contains('open'), false, false);
        }
      },
      onHold: () => ctx.setSheets(false, false, false, !el.infoSheet?.classList.contains('open'))
    });
    el.hotkeysCloseBtn?.addEventListener('click', () => ctx.setSheets(false, false, false, false));
    el.infoCloseBtn?.addEventListener('click', () => ctx.setSheets(false, false, false, false));
    el.infoJamBtn?.addEventListener('click', () => {
      ctx.setSheets(false, false, false, false);
      if (el.jamOverlay?.classList.contains('open')) ctx.jam?.close?.();
      else ctx.jam?.open?.();
    });
    el.infoMeditationBtn?.addEventListener('click', () => {
      ctx.setSheets(false, false, false, false);
      const cs = ctx.clock.getState();
      if (!cs.analogClockOn) ctx.clock.setAnalogClock(true, true);
      ctx.clock.setClockBreath(!cs.breathOn, true);
    });
    el.infoTapperBtn?.addEventListener('click', () => {
      ctx.setSheets(false, false, false, false);
      ctx.tapper?.toggle?.();
    });
    el.infoGuideBtn?.addEventListener('click', () => ctx.setSheets(false, false, true, false));
    let suppressLauncherClickUntil = 0;
    el.openBtn.onclick = () => {
      if (performance.now() < suppressLauncherClickUntil) return;
      ctx.library.openFolder();
    };

    const saveFreshStateSnapshot = async () => {
      ctx.library.persistCurrentProgress();
      const freshB64 = ctx.library.buildRawStateBase64(ctx.library.getSyncedNowMs());
      const freshSnap = parseRawStateBase64(freshB64);
      if (!freshSnap) { showToast('Failed to build state'); return; }
      ctx.library.setTapeInit(freshSnap.b64, freshSnap, { autoRadio: s.radioOn });
      const savedDirectly = await ctx.library.writeStateB64File(freshSnap.b64);
      showToast(savedDirectly ? '_state.b64 saved' : '_state.b64 downloaded');
    };
    bindHoldAction(el.pickBtn, { onClick: () => ctx.library.openFolder(), onHold: saveFreshStateSnapshot });
    el.launcherModeBar?.addEventListener('click', (/** @type {MouseEvent} */ e) => {
      const btn = closestEl(e.target, '.launcher-mode-btn');
      if (!btn) return;
      const nextMode = Number(btn.getAttribute('data-mode'));
      ctx.modes.setMode(nextMode);
      if (nextMode === MODE_RADIO) ctx.modes.syncToRadioSnapshotTrack();
    });
    el.launcherJamBtn?.addEventListener('click', (/** @type {MouseEvent} */ e) => {
      e.stopPropagation();
      ctx.jam?.open?.();
    });
    el.launcherMeditationBtn?.addEventListener('click', (/** @type {MouseEvent} */ e) => {
      e.stopPropagation();
      const cs = ctx.clock.getState();
      if (!cs.analogClockOn) ctx.clock.setAnalogClock(true, true);
      ctx.clock.setClockBreath(!cs.breathOn, true);
    });
    el.launcherMeditationExitBtn?.addEventListener('click', (/** @type {MouseEvent} */ e) => {
      e.stopPropagation();
      ctx.clock.setClockBreath(false, true);
    });
    el.launcherTapperBtn?.addEventListener('click', (/** @type {MouseEvent} */ e) => {
      e.stopPropagation();
      ctx.tapper?.toggle?.();
    });
    el.folderIn.onchange = () => {
      s.pickingFolder = false;
      if (el.folderIn.files?.length) ctx.library.applyFiles(el.folderIn.files, { dirHandle: null });
      else { ctx.library.setFolderLoading(false); el.sub.textContent = '!'; }
    };
    el.folderIn.addEventListener('cancel', () => {
      s.pickingFolder = false;
      ctx.library.setFolderLoading(false);
    });
    window.addEventListener('focus', () => {
      if (s.pickingFolder) {
        setTimeout(() => {
          if (s.pickingFolder && !el.folderIn.files?.length) {
            s.pickingFolder = false;
            ctx.library.setFolderLoading(false);
          }
        }, 800);
      }
    });

    /** @param {HTMLElement} node */
    const bindKeyClick = (node) => {
      node.onkeydown = (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); node.click(); }
      };
    };

    const shareIo = ctx.shareIo = bindShareAndLifecycleEvents(ctx);
    /** @type {HTMLElement | undefined} */
    let ttsOpener;
    const closeTtsDialog = () => {
      el.ttsDialog.close();
      ttsOpener?.focus();
    };
    const openTtsDialog = (/** @type {HTMLElement} */ opener) => {
      ttsOpener = opener;
      el.ttsDialogError.textContent = '';
      el.ttsDialog.showModal();
      el.ttsTextInput.focus();
    };
    [el.infoTtsBtn, el.launcherTtsBtn].forEach((button) => {
      bindHoldAction(button, {
        onClick: () => shareIo.readClipboardToTts(),
        onHold: () => openTtsDialog(button)
      });
      button?.addEventListener('keydown', (e) => {
        if (e.shiftKey && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          openTtsDialog(button);
        }
      });
    });
    let ttsBackdropPressed = false;
    const isTtsBackdrop = (e) => {
      if (e.target !== el.ttsDialog) return false;
      const rect = el.ttsDialog.getBoundingClientRect();
      return e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom;
    };
    el.ttsDialog?.addEventListener('pointerdown', (e) => {
      ttsBackdropPressed = isTtsBackdrop(e);
    });
    el.ttsDialog?.addEventListener('pointercancel', () => { ttsBackdropPressed = false; });
    el.ttsDialog?.addEventListener('click', (e) => {
      if (ttsBackdropPressed && isTtsBackdrop(e)) closeTtsDialog();
      ttsBackdropPressed = false;
    });
    el.ttsDialog?.addEventListener('cancel', (e) => {
      e.preventDefault();
      closeTtsDialog();
    });
    const readTtsText = () => {
      if (ctx.tts?.speakText?.(el.ttsTextInput.value, { autoStart: true })) closeTtsDialog();
      else el.ttsDialogError.textContent = 'Unable to read text. Check the text and browser speech support.';
    };
    el.ttsForm?.addEventListener('submit', (e) => {
      e.preventDefault();
      readTtsText();
    });
    window.addEventListener('keydown', (e) => {
      if (!el.ttsDialog?.open) return;
      if (e.target === el.ttsTextInput && e.key === 'Enter' && e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && !e.isComposing && !e.repeat) {
        e.preventDefault();
        readTtsText();
      }
      e.stopImmediatePropagation();
    }, true);
    el.infoShareBtn?.addEventListener('click', () => {
      ctx.setSheets(false, false, false, false);
      shareIo.openAppQrPopup();
    });

    el.curTime.onpointerenter = () => { s.curTimeHovering = true; ctx.player.renderCurTime(); };
    el.curTime.onpointerleave = () => { s.curTimeHovering = false; ctx.player.renderCurTime(); };
    bindHoldAction(el.curTime, {
      holdClass: false,
      onClick: () => { s.curTimePinned = !s.curTimePinned; ctx.player.renderCurTime(); },
      onHold: shareIo.openSessionQrPopup
    });
    bindKeyClick(el.curTime);

    let suppressNextCardClick = false;
    /** @type {number | undefined} */
    let titleCopyTimer;
    bindHoldAction(el.title, {
      holdClass: false,
      canHold: () => s.curIdx >= 0 && Boolean(s.tracks[s.curIdx]),
      onHold: async () => {
        suppressNextCardClick = true;
        const txt = el.title.textContent || '';
        if (!txt) return;
        const ok = await copyTextToClipboard(txt);
        showToast(ok ? 'Title copied' : 'Failed to copy');
        if (ok) {
          el.title.classList.add('copied');
          clearTimeout(titleCopyTimer);
          titleCopyTimer = window.setTimeout(() => el.title.classList.remove('copied'), 700);
        }
      }
    });

    ctx.clock.bindEvents();
    ctx.obsidian.bindEvents();

    let cardSwipeId = -1;
    let cardSwipeStartY = 0;
    let cardSwipeCaptured = false;
    el.playerCard?.addEventListener('pointerdown', (/** @type {PointerEvent} */ e) => {
      suppressNextCardClick = false;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      // Ignore swipe over interactive elements
      if (closestEl(e.target, '#volumeRail, #volumeStrip, #seekWrap, #playBtn, #curTime, #durTime, #reelL, #reelR')) return;
      cardSwipeId = e.pointerId;
      cardSwipeStartY = e.clientY;
      cardSwipeCaptured = false;
    });
    el.playerCard?.addEventListener('pointermove', (/** @type {PointerEvent} */ e) => {
      if (cardSwipeId === -1 || e.pointerId !== cardSwipeId) return;
      if (e.pointerType === 'mouse' && typeof e.buttons === 'number' && e.buttons === 0) {
        endCardSwipe(e);
        return;
      }
      const dy = e.clientY - cardSwipeStartY;
      if (!cardSwipeCaptured && (dy <= -10 || dy >= 10)) {
        cardSwipeCaptured = true;
        try { el.playerCard.setPointerCapture(e.pointerId); } catch {}
      }
      if (dy <= -32) {
        cardSwipeId = -1;
        suppressNextCardClick = true;
        s.plExpanded = true;
        ctx.playlist.updatePlaylistExpandUI();
        ctx.setSheets(true, false, false);
      }
      if (dy >= 64) {
        cardSwipeId = -1;
        suppressNextCardClick = true;
        ctx.player.setMinimalView(!s.minimalView, true);
      }
    });
    const endCardSwipe = (/** @type {PointerEvent} */ e) => {
      if (e.pointerId !== cardSwipeId) return;
      cardSwipeId = -1;
      if (cardSwipeCaptured) {
        cardSwipeCaptured = false;
        try { if (el.playerCard?.hasPointerCapture?.(e.pointerId)) el.playerCard.releasePointerCapture(e.pointerId); } catch {}
      }
    };
    el.playerCard?.addEventListener('pointerup', endCardSwipe);
    el.playerCard?.addEventListener('pointercancel', endCardSwipe);
    window.addEventListener('pointerup', endCardSwipe);
    window.addEventListener('pointercancel', endCardSwipe);
    window.addEventListener('blur', () => {
      cardSwipeId = -1;
      cardSwipeCaptured = false;
    });
    el.cassetteWindow?.addEventListener('pointerleave', () => {
      el.playerCard?.classList.remove('app-clean-just-on');
    });
    el.playerCard?.addEventListener('pointerleave', () => {
      el.playerCard?.classList.remove('app-clean-just-on', 'minimal-just-unpinned');
    });
    el.playerCard?.addEventListener('click', (/** @type {MouseEvent} */ e) => {
      if (suppressNextCardClick) { suppressNextCardClick = false; return; }
      if (closestEl(e.target, 'button, #seekWrap, #curTime, #durTime, #volumeRail, .tape-arc-hit, #reelL, #reelR, #analogClock')) return;
      if (s.minimalView) ctx.player.toggleMinimalPin();
      else ctx.player.toggleDeckInfo();
    });

    el.durTime.onpointerenter = () => { s.durHovering = true; ctx.player.renderDuration(); };
    el.durTime.onpointerleave = () => { s.durHovering = false; ctx.player.renderDuration(); };
    bindHoldAction(el.durTime, {
      holdClass: false,
      onClick: () => { s.durPinned = !s.durPinned; ctx.player.renderDuration(); },
      onHold: () => ctx.modes.setLoop(!s.loopOn)
    });
    bindKeyClick(el.durTime);

    const toggleRadioMode = async () => {
      if (s.mode === MODE_RADIO) {
        const tr = s.curIdx >= 0 ? s.tracks[s.curIdx] : null;
        const dur = ctx.player.getTrackDuration(s.curIdx);
        ctx.modes.setMode(MODE_NORMAL);
        if (tr && el.audio.src) {
          const baseT = s.progressCache[tr.id]?.t ?? s.activeTrackOffset ?? 0;
          ctx.player.applySeekSec(clampPlaybackPos(baseT, dur, false), false);
        }
        showToast('Radio mode off');
      } else {
        ctx.library.persistCurrentProgress();
        await ctx.modes.activateRadioMode();
        showToast(ctx.modes.formatRadioOffsetLabel());
      }
    };
    const toggleRandomPlusMode = () => {
      if (s.mode === MODE_RANDOM_PLUS) {
        ctx.modes.setMode(MODE_NORMAL);
        showToast('Random+ off');
      } else {
        ctx.modes.setMode(MODE_RANDOM_PLUS);
        if (s.tracks.length > 0) ctx.player.pickRandomTrackAndPos(!el.audio.paused || !el.audio.src);
        showToast('Random+ on');
      }
    };
    const toggleChimeMode = () => {
      s.chimeOn = !s.chimeOn;
      ctx.sound.onChimeChange?.(s.chimeOn);
      ctx.library.savePrefs();
      ctx.timers.updateSleepBarUI();
      if (s.chimeOn) { showToast('Chime: ON'); ctx.sound.triggerHalfHourChime(true); }
      else { ctx.sound.clearSheetChime(); ctx.sound.cancelAudioDuck(); showToast('Chime: OFF'); }
    };
    const toggleFullPlaylist = () => {
      const closingExpanded = el.plSheet.classList.contains('open') && s.plExpanded;
      if (closingExpanded) {
        ctx.setSheets(false, false, false);
      } else {
        s.plExpanded = true;
        ctx.playlist.updatePlaylistExpandUI();
        ctx.setSheets(true, false, false);
      }
    };
    const toggleMute = () => {
      if (s.curVolume > 0) {
        s.preMuteVol = s.curVolume;
        ctx.player.setVolume(0, false);
        s.isMuted = true;
        showToast('Muted');
      } else {
        const nextVol = s.preMuteVol > 0 ? s.preMuteVol : 1;
        ctx.player.setVolume(nextVol, false);
        showToast(`Volume: ${Math.round(nextVol * 100)}%`);
      }
    };

    (() => {
      const btn = el.modeBtn;
      if (!btn) return;
      let active = false;
      let popOpen = false;
      let dragged = false;
      let held = false;
      let suppressClick = false;
      let startX = 0;
      let startY = 0;
      let startOffset = 0;
      /** @type {number | undefined} */
      let holdTimer;
      const clearHold = () => {
        clearTimeout(holdTimer);
        holdTimer = undefined;
      };
      const resetSuppressClick = () => {
        window.setTimeout(() => { suppressClick = false; }, 0);
      };

      btn.addEventListener('pointerdown', (/** @type {PointerEvent} */ e) => {
        if (e.button) return;
        active = true;
        popOpen = false;
        dragged = false;
        held = false;
        suppressClick = false;
        startX = e.clientX;
        startY = e.clientY;
        startOffset = Number(s.radioOffsetMs) || 0;
        btn.classList.add('holding');
        try { btn.setPointerCapture(e.pointerId); } catch {}
        clearHold();
        holdTimer = window.setTimeout(() => {
          holdTimer = undefined;
          if (!active || held || popOpen) return;
          if (s.mode === MODE_RADIO) {
            popOpen = true;
            btn.classList.remove('holding');
            ctx.modes.updateRadioOffsetUI();
            if (el.radioOffsetPop) {
              const r = btn.getBoundingClientRect ? btn.getBoundingClientRect() : { left: startX, width: 0, top: startY };
              const halfW = (el.radioOffsetPop.offsetWidth || 124) / 2;
              const cx = r.width > 0 ? r.left + r.width / 2 : startX;
              const py = r.top > 0 ? r.top - 14 : startY - 14;
              const px = clamp(cx, halfW + 10, Math.max(halfW + 10, window.innerWidth - halfW - 10));
              const clampedY = clamp(py, 24, Math.max(24, window.innerHeight - 24));
              el.radioOffsetPop.style.left = `${Math.round(px)}px`;
              el.radioOffsetPop.style.top = `${Math.round(clampedY)}px`;
            }
            el.radioOffsetPop?.classList.add('open');
            showToast(ctx.modes.formatRadioOffsetLabel(), 900);
          } else {
            held = true;
            suppressClick = true;
            btn.classList.remove('holding');
            toggleRandomPlusMode();
          }
        }, 380);
      });

      btn.addEventListener('pointermove', (/** @type {PointerEvent} */ e) => {
        if (!active) return;
        if (popOpen) {
          const dx = e.clientX - startX;
          if (!dragged && Math.abs(dx) >= 8) dragged = true;
          if (dragged) {
            const adjDx = dx > 0 ? dx - 8 : dx + 8;
            const next = startOffset + Math.round(adjDx / 4) * 50;
            ctx.modes.setRadioOffset(next, false);
            showToast(ctx.modes.formatRadioOffsetLabel(), 900);
          }
          return;
        }
        if (!held && Math.hypot(e.clientX - startX, e.clientY - startY) > 10) {
          clearHold();
          btn.classList.remove('holding');
        }
      });

      /** @param {PointerEvent} e */
      const endModeDrag = (e) => {
        clearHold();
        if (!active) return;
        active = false;
        btn.classList.remove('holding');
        try { if (e) btn.releasePointerCapture(e.pointerId); } catch {}
        if (popOpen) {
          popOpen = false;
          el.radioOffsetPop?.classList.remove('open');
          suppressClick = true;
          resetSuppressClick();
          if (dragged) {
            dragged = false;
            ctx.modes.setRadioOffset(s.radioOffsetMs || 0, true);
            showToast(ctx.modes.formatRadioOffsetLabel(), 1100);
          }
          return;
        }
        if (held) {
          held = false;
          resetSuppressClick();
        }
      };

      btn.addEventListener('pointerup', endModeDrag);
      btn.addEventListener('pointercancel', endModeDrag);
      btn.addEventListener('contextmenu', (/** @type {Event} */ e) => e.preventDefault());
      btn.addEventListener('click', async () => {
        if (suppressClick) { suppressClick = false; return; }
        if (s.mode === MODE_RANDOM_PLUS) {
          ctx.modes.setMode(MODE_NORMAL);
          showToast('Random+ off');
        } else {
          await toggleRadioMode();
        }
      });
    })();

    el.shuffleBtn.onclick = () => {
      ctx.modes.setShuffle(!s.shuffleOn);
    };

    el.countBtn.onclick = () => {
      if (s.tracks.length) ctx.playlist.setTrackActiveState(s.tracks.map((/** @type {any} */ _, /** @type {number} */ i) => i), !ctx.playlist.areAllActive());
    };
    el.plEl.onclick = (/** @type {MouseEvent} */ e) => {
      const row = closestEl(e.target, '.track-item');
      if (!row) return;
      const idx = Number(row.getAttribute('data-idx'));
      if (closestEl(e.target, '.active-dot-btn')) { ctx.playlist.setTrackActiveState([idx], !ctx.playlist.isTrackActive(s.tracks[idx])); return; }
      if (idx === s.curIdx) {
        const dur = ctx.player.getTrackDuration(s.curIdx), rect = row.getBoundingClientRect();
        if (dur > 0 && rect.width > 0) ctx.player.applySeekSec(clamp((e.clientX - rect.left) / rect.width, 0, 1) * dur, true);
      } else {
        ctx.player.selectTrack(idx, true, s.mode === MODE_RANDOM_PLUS);
      }
    };

    el.aboutBody.onclick = (/** @type {MouseEvent} */ e) => {
      const ts = closestEl(e.target, '.md-ts-btn');
      if (ts) {
        const sec = Number(ts.getAttribute('data-sec'));
        if (Number.isFinite(sec) && sec >= 0) {
          if (s.curIdx >= 0 && el.audio.src) { ctx.player.applySeekSec(sec, true); ctx.setSheets(false, false, false); }
          else ctx.player.renderCurTime(sec, 0);
        }
        return;
      }
      if (closestEl(e.target, 'a')) return;
      const h = closestEl(e.target, '.about-heading');
      if (h) ctx.toggleAboutHeading(h);
    };
    el.aboutBody.onkeydown = (/** @type {KeyboardEvent} */ e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const h = closestEl(e.target, '.about-heading');
      if (h) { e.preventDefault(); ctx.toggleAboutHeading(h); }
    };

    bindMediaEvents(ctx);

    el.tapeArcSvg?.addEventListener('pointerover', (/** @type {PointerEvent} */ e) => {
      const hit = closestEl(e.target, '.tape-arc-hit');
      if (!hit) return;
      el.tapeArcSvg.classList.add('hovering');
      el.tapeArcSvg.querySelectorAll('.tape-arc-seg.hovered').forEach((/** @type {Element} */ n) => n.classList.remove('hovered'));
      const idx = hit.getAttribute('data-idx');
      if (idx !== null) el.tapeArcSvg.querySelector(`.tape-arc-seg[data-seg-idx="${idx}"]`)?.classList.add('hovered');
    });
    el.tapeArcSvg?.addEventListener('pointerout', (/** @type {PointerEvent} */ e) => {
      const next = closestEl(e.relatedTarget, '.tape-arc-hit');
      if (!next) {
        el.tapeArcSvg.classList.remove('hovering');
        el.tapeArcSvg.querySelectorAll('.tape-arc-seg.hovered').forEach((/** @type {Element} */ n) => n.classList.remove('hovered'));
      }
    });
    bindHoldAction(el.tapeArcSvg, {
      holdClass: false,
      match: (/** @type {Event} */ e) => Boolean(closestEl(e.target, '.tape-arc-hit')),
      onHold: () => {
        s.plExpanded = false;
        ctx.playlist.updatePlaylistExpandUI();
        ctx.setSheets(true, false, false);
      },
      onClick: (/** @type {MouseEvent} */ e) => {
        const hit = closestEl(e.target, '.tape-arc-hit');
        const idx = hit ? Number(hit.getAttribute('data-idx')) : -1;
        if (!Number.isInteger(idx) || idx < 0 || idx >= s.tracks.length) return;
        if (idx !== s.curIdx) ctx.player.selectTrack(idx, true, s.mode === MODE_RANDOM_PLUS);
        else if (s.mode === MODE_RANDOM_PLUS && el.audio.src) {
          const dur = ctx.player.getTrackDuration(s.curIdx);
          if (dur > 0) ctx.player.applySeekSec(ctx.player.computeRandomPos(dur), true);
        }
      }
    });

    bindBgGestures(ctx, {
      onSuppressLauncherClick: (untilMs) => { suppressLauncherClickUntil = untilMs; }
    });

    window.addEventListener('resize', () => { ctx.player.syncLayout(); ctx.clock.syncCompactClockSlot(); });

    bindHotkeys({
      el,
      getState: () => ({ curVolume: s.curVolume, shuffleOn: s.shuffleOn, loopOn: s.loopOn, bgNoiseOn: s.bgNoiseOn, uiHidden: s.uiHidden, minimalView: s.minimalView, clock: ctx.clock.getState() }),
      actions: {
        closeObsidianModal: () => ctx.obsidian.closeObsidianModal(),
        closeJamMode: () => ctx.jam?.close?.(),
        isJamZenMode: () => Boolean(ctx.jam?.isZenMode?.()),
        exitJamZenMode: () => ctx.jam?.exitZenMode?.(true),
        toggleJamZenMode: () => ctx.jam?.toggleZenMode?.(),
        isJamHotkeysOpen: () => Boolean(ctx.jam?.isHotkeysOpen?.()),
        toggleJamHotkeys: () => ctx.jam?.toggleHotkeys?.(),
        closeJamHotkeys: () => ctx.jam?.closeHotkeys?.(),
        readClipboardToTts: () => { void shareIo.readClipboardToTts(); },
        openPlusminus: () => document.getElementById('calculatorOpenBtn')?.click(),
        openEther: () => document.getElementById('etherOpenBtn')?.click(),
        toggleJamMode: () => ctx.jam?.toggle?.(),
        toggleTapper: () => ctx.tapper?.toggle?.(),
        closeTapper: () => ctx.tapper?.close?.(),
        tapTapper: () => ctx.tapper?.tap?.(),
        resetTapper: () => ctx.tapper?.requestReset?.(),
        toggleTapperStats: () => ctx.tapper?.toggleStats?.(),
        toggleJamGroove: () => ctx.jam?.toggleGroove?.(),
        nudgeJamXy: (dx, dy) => ctx.jam?.nudgeXy?.(dx, dy),
        cycleJamKey: () => ctx.jam?.cycleKey?.(),
        cycleJamMelodyTimbre: () => ctx.jam?.cycleMelodyTimbre?.(),
        toggleJamMelodyTimbres: () => ctx.jam?.toggleMelodyTimbres?.(),
        nextJamMotif: () => ctx.jam?.nextMotif?.(true),
        toggleJamRandomMotif: () => ctx.jam?.toggleRandomMotifMode?.(true),
        rerollJamRandomTimbre: () => ctx.jam?.rerollRandomTimbre?.(true),
        randomizeJamMotif: () => ctx.jam?.randomizeMotif?.(true),
        cycleJamDrumPreset: () => ctx.jam?.cycleDrumPreset?.(),
        disableJamDrums: () => ctx.jam?.disableDrums?.(),
        toggleJamDrums: () => ctx.jam?.toggleDrums?.(),
        cycleJamRhythmPattern: () => ctx.jam?.cycleRhythmPattern?.(),
        cycleJamAccompTimbre: () => ctx.jam?.cycleAccompTimbre?.(),
        disableJamAccomp: () => ctx.jam?.disableAccomp?.(),
        toggleJamAccomp: () => ctx.jam?.toggleAccomp?.(),
        toggleJamBass: () => ctx.jam?.toggleBass?.(true),
        cycleJamSpatial: () => ctx.jam?.cycleSpatialMode?.(),
        toggleJamAmbient: () => ctx.jam?.toggleAmbientAll?.(),
        adjustJamVolume: (delta) => ctx.jam?.adjustMasterVolume?.(delta),
        toggleJamNotes: () => ctx.jam?.toggleNotesHidden?.(),
        toggleJamPadFloat: () => ctx.jam?.togglePadFloat?.(true),
        tapJamCenter: () => ctx.jam?.tapCenter?.(),
        pressJamSpace: () => ctx.jam?.pressSpaceTempo?.(),
        releaseJamSpace: () => ctx.jam?.releaseSpaceTempo?.(),
        closeQrPopup: shareIo.closeSessionQrPopup,
        closePrefsPrompt: shareIo.closePrefsPrompt,
        closePastePrompt: () => ctx.library.closePastePrompt(),
        isTtsActive: () => Boolean(ctx.tts?.getState?.().active),
        stopTts: () => ctx.tts?.stop?.(),
        setSheets: ctx.setSheets,
        openSessionQrPopup: shareIo.openSessionQrPopup,
        copyQrLink: shareIo.copyQrLink,
        triggerSessionReset: (viaKey) => ctx.library.triggerSessionReset(viaKey),
        openPastePrompt: (txt) => {
          ctx.library.openPastePrompt(txt);
        },
        schedulePasteFallback: shareIo.schedulePasteFallback,
        showToast,
        replayLastToast: () => ui.replayLastToast?.(),
        setVolume: (v, p) => ctx.player.setVolume(v, p),
        toggleRandomPlusMode,
        toggleRadioMode,
        saveFreshStateSnapshot,
        setShuffle: (v) => ctx.modes.setShuffle(v),
        openFolder: () => ctx.library.openFolder(),
        openObsidianNote: () => ctx.obsidian.openObsidianNote(),
        setCalendarScale: (v, p) => ctx.clock.setCalendarScale(v, p),
        setAnalogClock: (v, p) => ctx.clock.setAnalogClock(v, p),
        toggleChimeMode,
        tapClockElapsed: () => ctx.clock.tapElapsedPusher(),
        stopClockElapsed: () => ctx.clock.stopElapsedInterval(true),
        toggleStopwatch: () => ctx.timers.toggleStopwatch(),
        setClockBreath: (v, p) => ctx.clock.setClockBreath(v, p),
        toggleMute,
        setLoop: (v) => ctx.modes.setLoop(v),
        toggleFullPlaylist,
        setBgNoise: (v) => ctx.sound.setBgNoise(v),
        toggleAllAmbient: () => ctx.sound.toggleAllAmbient(),
        cycleSpatialMode: () => ctx.sound.cycleSpatialMode(),
        toggleVocalCut: () => ctx.sound.toggleVocalCut(),
        toggleEqBypass: () => ctx.sound.toggleEqBypass(),
        setUiHidden: (v) => ctx.player.setUiHidden(v),
        setMinimalView: (v, p) => ctx.player.setMinimalView(v, p),
        togglePlay: () => ctx.player.togglePlay(),
        applySeekSec: (sec, p) => ctx.player.applySeekSec(sec, p),
        stepTrack: (dir, p) => ctx.player.stepTrack(dir, p)
      }
    });
  }

  ns.events = { bindEvents };
})();
