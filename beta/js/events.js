// @ts-check
(() => {
  'use strict';

  const ns = /** @type {any} */ (window).TapeBeta || (/** @type {any} */ (window).TapeBeta = {});
  const {
    closestEl, isEditableEl, clamp, clampPlaybackPos,
    formatTime, formatCompactDuration, copyTextToClipboard, parseGrayLevel
  } = ns.utils;
  const { parseRawStateBase64 } = ns.session;
  const { bindHoldAction } = ns.ui;
  const { bindHotkeys } = ns.hotkeys;

  /**
   * Bind all DOM, audio, drag-and-drop, visibility, background-noise, and hotkey events.
   * @param {any} ctx
   */
  function bindEvents(ctx) {
    const { el, ICONS, MODES, state: s, ui } = ctx;
    const { MODE_NORMAL, MODE_RANDOM_PLUS, MODE_RADIO } = MODES;
    const { showToast, setTip, bindTooltips, renderQrPopup, closeQrPopup, getCurrentQrLink } = ui;
    /** @type {{ blob: Blob, file: File | null, name: string, title: string } | null} */
    let preparedZip = null;

    bindTooltips();
    ctx.gestures.bindVolumeControl();
    ctx.gestures.bindPlaySpeedMenu();
    ctx.gestures.bindSheetSleepBar();
    ctx.gestures.bindStepSeek(el.prevBtn, -1, ICONS.prev, ICONS.rew);
    ctx.gestures.bindStepSeek(el.nextBtn, 1, ICONS.next, ICONS.ffwd);

    let plHeaderSwipeId = -1;
    let plHeaderStartY = 0;
    let plHeaderCaptured = false;
    let suppressPlExpandClick = false;
    /** @type {number | undefined} */
    let plExpandHoldTimer;
    const cancelPlExpandHold = () => {
      clearTimeout(plExpandHoldTimer);
      plExpandHoldTimer = undefined;
      el.plExpandBtn.classList.remove('holding');
    };
    const plHeaderRow = el.plSheet.querySelector('.sheet-header-row');
    el.plSheet.addEventListener('pointerdown', (/** @type {PointerEvent} */ e) => {
      if ((e.pointerType === 'mouse' && e.button !== 0) || closestEl(e.target, '.count-btn, .hide-inactive-btn')) return;
      const inHeader = Boolean(closestEl(e.target, '.sheet-header-row')) ||
        (plHeaderRow ? e.clientY <= plHeaderRow.getBoundingClientRect().bottom + 10 : false);
      if (!inHeader) return;
      plHeaderSwipeId = e.pointerId;
      plHeaderStartY = e.clientY;
      plHeaderCaptured = false;
      suppressPlExpandClick = false;
      cancelPlExpandHold();
      if (!s.plExpanded && closestEl(e.target, '#playlistExpandBtn')) {
        el.plExpandBtn.classList.add('holding');
        plExpandHoldTimer = window.setTimeout(() => {
          plExpandHoldTimer = undefined;
          el.plExpandBtn.classList.remove('holding');
          plHeaderSwipeId = -1;
          suppressPlExpandClick = true;
          ctx.setSheets(false, false, false);
        }, 280);
      }
    });
    el.plSheet.addEventListener('pointermove', (/** @type {PointerEvent} */ e) => {
      if (plHeaderSwipeId === -1 || e.pointerId !== plHeaderSwipeId) return;
      const dy = e.clientY - plHeaderStartY;
      if (!plHeaderCaptured && Math.abs(dy) >= 8) {
        plHeaderCaptured = true;
        cancelPlExpandHold();
        try { el.plSheet.setPointerCapture(e.pointerId); } catch {}
      }
      if (dy <= -28 && !s.plExpanded) {
        plHeaderSwipeId = -1;
        suppressPlExpandClick = true;
        s.plExpanded = true;
        ctx.playlist.updatePlaylistExpandUI();
      } else if (dy >= 28) {
        plHeaderSwipeId = -1;
        suppressPlExpandClick = true;
        ctx.setSheets(false, false, false);
      }
    });
    const endPlHeaderSwipe = (/** @type {PointerEvent} */ e) => {
      cancelPlExpandHold();
      if (e.pointerId !== plHeaderSwipeId) return;
      plHeaderSwipeId = -1;
      if (plHeaderCaptured) {
        plHeaderCaptured = false;
        try { if (el.plSheet.hasPointerCapture?.(e.pointerId)) el.plSheet.releasePointerCapture(e.pointerId); } catch {}
      }
    };
    el.plSheet.addEventListener('pointerup', endPlHeaderSwipe);
    el.plSheet.addEventListener('pointercancel', endPlHeaderSwipe);
    el.plExpandBtn.addEventListener('pointerleave', cancelPlExpandHold);
    el.plExpandBtn.addEventListener('contextmenu', (/** @type {Event} */ e) => e.preventDefault());

    el.plExpandBtn.onclick = () => {
      if (suppressPlExpandClick) { suppressPlExpandClick = false; return; }
      if (!s.plExpanded) {
        s.plExpanded = true;
        ctx.playlist.updatePlaylistExpandUI();
      }
    };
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
      onClick: () => ctx.setSheets(false, !el.aboutSheet.classList.contains('open'), false),
      onHold: () => { window.open('https://github.com/albi-art/offline-tape-player', '_blank', 'noopener,noreferrer'); }
    });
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

    const buildSessionLink = () => `${location.href.split('#')[0]}#s=${ctx.library.buildRawStateBase64(ctx.library.getSyncedNowMs())}`;
    /** @param {number} bytes */
    const formatCompactBytes = (bytes) => {
      if (!(bytes > 0)) return '';
      const mb = bytes / (1024 * 1024);
      return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${Math.max(1, Math.round(mb))} MB`;
    };
    const isQrActiveOnly = () => (el.qrActiveOnlyWrap?.style.display !== 'none' ? Boolean(el.qrActiveOnlyChk?.checked) : false);
    const updateQrZipLabel = () => {
      if (!el.qrShareZipBtn) return;
      const sz = formatCompactBytes(ctx.library.getShareableTotalBytes?.(isQrActiveOnly()) || 0);
      el.qrShareZipBtn.textContent = sz ? `Prepare .zip (${sz})` : 'Prepare .zip';
    };
    const closeSessionQrPopup = () => {
      preparedZip = null;
      closeQrPopup();
    };
    const openSessionQrPopup = () => {
      preparedZip = null;
      const total = s.tracks.length;
      const activeCount = ctx.library.getShareableTracks?.(true).length ?? total;
      const hasInactive = total > 0 && activeCount < total;
      if (el.qrActiveOnlyWrap) {
        el.qrActiveOnlyWrap.style.display = hasInactive ? '' : 'none';
        if (el.qrActiveOnlyLabel) el.qrActiveOnlyLabel.textContent = `Active tracks only (${activeCount}/${total})`;
      }
      if (el.qrActionsRow) el.qrActionsRow.style.display = total ? '' : 'none';
      if (el.qrShareZipBtn) {
        updateQrZipLabel();
      }
      renderQrPopup(buildSessionLink());
    };

    /** @type {number | undefined} */
    let curCopyTimer;
    const copyQrLink = async () => {
      const ok = await copyTextToClipboard(getCurrentQrLink() || buildSessionLink());
      const msg = ok ? 'Link copied' : 'Failed to copy';
      showToast(msg);
      if (!el.launcher.classList.contains('hidden')) el.sub.textContent = msg;
      if (ok) {
        closeQrPopup();
        el.curTime.classList.add('copied');
        clearTimeout(curCopyTimer);
        curCopyTimer = window.setTimeout(() => el.curTime.classList.remove('copied'), 700);
      }
    };

    el.curTime.onpointerenter = () => { s.curTimeHovering = true; ctx.player.renderCurTime(); };
    el.curTime.onpointerleave = () => { s.curTimeHovering = false; ctx.player.renderCurTime(); };
    bindHoldAction(el.curTime, {
      holdClass: false,
      onClick: () => { s.curTimePinned = !s.curTimePinned; ctx.player.renderCurTime(); },
      onHold: openSessionQrPopup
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
      if (closestEl(e.target, '#volumeRail, #volumeStrip, #seekWrap, #playBtn')) return;
      cardSwipeId = e.pointerId;
      cardSwipeStartY = e.clientY;
      cardSwipeCaptured = false;
    });
    el.playerCard?.addEventListener('pointermove', (/** @type {PointerEvent} */ e) => {
      if (cardSwipeId === -1 || e.pointerId !== cardSwipeId) return;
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
        ctx.modes.showRadioHoverToast();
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

    bindHoldAction(el.modeBtn, {
      onClick: async () => {
        if (s.mode === MODE_RANDOM_PLUS) {
          ctx.modes.setMode(MODE_NORMAL);
          showToast('Random+ off');
        } else {
          await toggleRadioMode();
        }
      },
      onHold: toggleRandomPlusMode
    });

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

    if ('mediaSession' in navigator) {
      const resumeMainTrackFromKeepalive = () => {
        if (!el.audio.paused || !el.audio.src) return false;
        const ambientPaused = Boolean(ctx.sound.isAmbientPausedViaKeepalive?.());
        if (!ctx.sound.isAmbientKeepalivePlaying?.() && !ambientPaused) return false;
        if (ambientPaused) ctx.sound.disableAllAmbient?.({ persist: false, silent: true, fadeMs: 50 });
        ctx.sound.stopAmbientKeepalive?.();
        el.audio.play().then(() => { s.sleepWaitReturn = s.sleepPreset !== '0'; }).catch(() => {});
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
          el.audio.play().then(() => { s.sleepWaitReturn = s.sleepPreset !== '0'; }).catch(() => {});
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
      ctx.modes.scheduleRadioDriftReport();
      ctx.player.updatePlayUI();
      ctx.library.persistCurrentProgress();
      if ('mediaSession' in navigator) { navigator.mediaSession.playbackState = 'playing'; ctx.player.syncMediaPosition(); }
    };
    el.audio.onplaying = () => {
      ctx.sound.onMainAudioPlaying?.();
    };
    el.audio.onpause = () => {
      ctx.modes.cancelRadioDriftReport();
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
        ctx.player.updateSeekUI((ct / el.audio.duration) * 1000);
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
    el.seekWrap?.addEventListener('pointerenter', (/** @type {PointerEvent} */ e) => {
      if (e.pointerType !== 'touch' && s.radioOn && !s.seeking) {
        ctx.modes.showRadioHoverToast();
      }
    });
    el.seekWrap?.addEventListener('pointerleave', clearSeekHover);
    el.seekWrap?.addEventListener('pointercancel', clearSeekHover);

    el.seekBar.oninput = () => {
      clearSeekHover();
      ctx.modes.exitRadioIfActive();
      s.seeking = true;
      el.seekWrap.classList.add('dragging');
      el.cassetteWindow?.classList.add('dragging');
      ctx.player.updateSeekUI(el.seekBar.value);
      if (Number.isFinite(el.audio.duration)) ctx.player.renderCurTime((Number(el.seekBar.value) / 1000) * el.audio.duration, el.audio.duration);
    };
    el.seekBar.onchange = () => {
      if (Number.isFinite(el.audio.duration)) ctx.player.applySeekSec((Number(el.seekBar.value) / 1000) * el.audio.duration, true);
      s.seeking = false;
      el.seekWrap.classList.remove('dragging');
      el.cassetteWindow?.classList.remove('dragging');
    };

    /** @param {DragEvent} e */
    const hasDraggedFiles = (e) => Array.from(e.dataTransfer?.types || []).includes('Files');
    let dragDepth = 0;
    window.addEventListener('dragenter', (e) => {
      if (!hasDraggedFiles(e)) return;
      e.preventDefault();
      dragDepth++;
      document.body.classList.add('drop-active');
    });
    window.addEventListener('dragover', (e) => {
      if (!hasDraggedFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    });
    window.addEventListener('dragleave', () => {
      if (dragDepth > 0 && --dragDepth === 0) document.body.classList.remove('drop-active');
    });
    window.addEventListener('drop', (e) => {
      e.preventDefault();
      dragDepth = 0;
      document.body.classList.remove('drop-active');
      if (!hasDraggedFiles(e)) return;
      // Single dropped image → background
      const dropped = Array.from(e.dataTransfer?.files || []);
      if (dropped.length === 1 && dropped[0].type.startsWith('image/') && ctx.library.setPastedBackground(dropped[0])) return;
      ctx.library.handleFileDrop(e.dataTransfer);
    });

    // Away-duration reminder toast on return (active only when chime mode is ON, >= 15m)
    let awaySinceMs = 0;
    const markAway = () => {
      if (!awaySinceMs) awaySinceMs = Date.now();
    };
    const notifyReturnIfAway = () => {
      if (document.hidden) return;
      s.sleepWaitReturn = s.sleepPreset !== '0';
      ctx.clock.onReturnFocus();
      if (!awaySinceMs) return;
      const sec = Math.round((Date.now() - awaySinceMs) / 1000);
      awaySinceMs = 0;
      if (s.chimeOn && sec >= 900 && el.launcher.classList.contains('hidden')) {
        showToast(`Away · ${formatCompactDuration(sec)}`, 10000);
      }
    };
    window.addEventListener('blur', markAway);
    window.addEventListener('focus', notifyReturnIfAway);

    ['visibilitychange', 'pagehide', 'beforeunload'].forEach((ev) => {
      window.addEventListener(ev, () => {
        if (ev === 'visibilitychange') {
          document.body.classList.toggle('tab-hidden', document.hidden);
          ctx.ui?.syncBgColor?.();
          if (document.hidden) {
            markAway();
            ctx.player.stopReelLoop();
            ctx.clock.stopAnalogClockLoop();
          } else {
            notifyReturnIfAway();
            ctx.sound.scheduleHalfHourChime();
            ctx.timers.updateSleepBarUI();
            ctx.clock.onTabVisible();
            if (!el.audio.paused) ctx.player.startReelLoop();
          }
        }
        if (!s.pickingFolder && (ev !== 'visibilitychange' || document.hidden)) ctx.library.persistCurrentProgress();
      });
    });
    el.pasteApplyBtn.onclick = () => ctx.library.applyPendingPastePrompt();
    el.pasteCancelBtn.onclick = () => ctx.library.closePastePrompt();
    /** @type {number | undefined} */
    let pasteFallbackTimer;

    function schedulePasteFallback() {
      clearTimeout(pasteFallbackTimer);
      pasteFallbackTimer = window.setTimeout(runPasteFallback, 200);
    }

    async function runPasteFallback() {
      pasteFallbackTimer = undefined;
      const clip = /** @type {any} */ (navigator.clipboard);
      try {
        if (clip?.read) {
          const items = await clip.read();
          for (const item of items) {
            const type = item.types.find((/** @type {string} */ t) => t.startsWith('image/'));
            if (!type) continue;
            const blob = await item.getType(type);
            const file = new File([blob], `clipboard.${type.slice(6)}`, { type });
            if (ctx.library.setPastedBackground(file)) return;
          }
          for (const item of items) {
            if (!item.types.includes('text/plain')) continue;
            const txt = await (await item.getType('text/plain')).text();
            if (txt.trim()) { ctx.library.openPastePrompt(txt); return; }
          }
          showToast('Clipboard empty');
          return;
        }
        if (clip?.readText) {
          const txt = await clip.readText();
          if (txt && txt.trim()) ctx.library.openPastePrompt(txt);
          else showToast('Clipboard empty');
        }
      } catch {
        showToast('Clipboard access denied');
      }
    }

    window.addEventListener('paste', (e) => {
      clearTimeout(pasteFallbackTimer);
      pasteFallbackTimer = undefined;
      if (isEditableEl(document.activeElement)) return;
      const files = Array.from(e.clipboardData?.files || []);
      const imgFile = files.find((f) => f.type.startsWith('image/'));
      if (imgFile && ctx.library.setPastedBackground(imgFile)) {
        e.preventDefault();
        return;
      }
      // Copied file(s) from a file manager: text/plain is just the filename, not a session hash.
      if (files.length) {
        e.preventDefault();
        if (!imgFile) showToast('Not an image');
        return;
      }
      const text = e.clipboardData?.getData('text/plain') || '';
      if (text.trim()) {
        e.preventDefault();
        ctx.library.openPastePrompt(text);
      }
    });
    el.qrActiveOnlyChk?.addEventListener('change', () => {
      preparedZip = null;
      updateQrZipLabel();
    });
    el.qrCopyBtn?.addEventListener('click', copyQrLink);
    el.qrShareZipBtn?.addEventListener('click', async () => {
      if (!el.qrShareZipBtn) return;
      if (preparedZip) {
        if (ctx.library.downloadPreparedZip(preparedZip)) closeSessionQrPopup();
        return;
      }
      if (el.qrShareZipBtn.disabled) return;
      el.qrShareZipBtn.disabled = true;
      if (el.qrActiveOnlyChk) el.qrActiveOnlyChk.disabled = true;
      el.qrShareZipBtn.textContent = 'Preparing 0%...';
      try {
        const prepared = await ctx.library.prepareFolderZip({
          activeOnly: isQrActiveOnly(),
          onProgress: (pct) => { if (el.qrShareZipBtn) el.qrShareZipBtn.textContent = `Preparing ${pct}%...`; }
        });
        if (!prepared) return;
        preparedZip = prepared;
        el.qrShareZipBtn.textContent = 'Download ZIP';
      } catch {
        showToast('Failed to prepare .zip');
      } finally {
        el.qrShareZipBtn.disabled = false;
        if (el.qrActiveOnlyChk) el.qrActiveOnlyChk.disabled = false;
        if (!preparedZip) updateQrZipLabel();
      }
    });
    el.qrCloseBtn?.addEventListener('click', closeSessionQrPopup);
    el.qrPopup?.addEventListener('click', (/** @type {MouseEvent} */ e) => {
      if (e.target === el.qrPopup) closeSessionQrPopup();
    });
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
    const isBgTarget = (/** @type {Event} */ e) =>
      el.launcher.classList.contains('hidden') && !el.qrPopup?.classList.contains('open')
      && !el.obsPopup?.classList.contains('open')
      && !el.pastePrompt?.classList.contains('open')
      && (e.target === document.body || e.target === document.documentElement);
    const isLauncherBgTarget = (/** @type {Event} */ e) =>
      !el.launcher.classList.contains('hidden')
      && !el.openBtn?.classList.contains('loading')
      && !el.qrPopup?.classList.contains('open')
      && !el.obsPopup?.classList.contains('open')
      && !el.pastePrompt?.classList.contains('open')
      && (e.target === el.launcher || e.target === el.openBtn || Boolean(closestEl(e.target, '#fullscreenOpenBtn')));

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

    const BG_COLOR_RESET_RATIO = 0.07;
    const BG_COLOR_LAST_RATIO = 0.105;
    const BG_COLOR_GRAY_WIDTH = 0.14;
    const BG_COLOR_BLACK_START_RATIO = 0.93;
    const BG_COLOR_STRIP_FALLBACK_W = 204;
    let bgDragId = -1;
    /** @type {number | undefined} */
    let bgHoldTimer;
    let bgStartX = 0;
    let bgStartY = 0;
    let bgStartVol = s.bgNoiseVol;
    /** @type {'idle' | 'vol' | 'color'} */
    let bgMode = 'idle';
    let bgColorStripLeft = 0;
    let bgColorStripWidth = BG_COLOR_STRIP_FALLBACK_W;
    /** @type {number | string | null} */
    let bgColorStartHue = null;
    /** @type {'color' | 'black' | 'custom' | 'folder'} */
    let bgThemeModeStart = 'color';
    /** @type {'purr' | 'noise' | 'fire'} */
    let bgKind = 'noise';
    const bgIsOn = () => bgKind === 'noise' ? s.bgNoiseOn : s.ambient[bgKind].on;
    const bgVolume = () => bgKind === 'noise' ? s.bgNoiseVol : s.ambient[bgKind].vol;
    const bgLabel = () => bgKind === 'noise' ? 'Noise' : bgKind === 'purr' ? 'Purr' : 'Fire';
    /** @param {boolean} on */
    const setBg = (on) => bgKind === 'noise' ? ctx.sound.setBgNoise(on) : ctx.sound.setAmbient(bgKind, on);
    /** @param {number} volume */
    const setBgVolume = (volume) => bgKind === 'noise'
      ? ctx.sound.setBgNoiseVolume(volume, false) : ctx.sound.setAmbientVolume(bgKind, volume, false);
    /** @param {number} clientX */
    const applyBgColorAtX = (clientX) => {
      const ratio = clamp((clientX - bgColorStripLeft) / bgColorStripWidth, 0, 1);
      const hasLast = typeof s.bgLastColorHue === 'number' && Number.isFinite(s.bgLastColorHue);
      const hasCustomImg = Boolean(s.bgCustomImageUrl);
      const hasFolderImg = Boolean(s.bgFolderImageUrl);
      const resetEnd = BG_COLOR_RESET_RATIO;
      const lastEnd = hasLast ? resetEnd + 0.035 : resetEnd;
      const customImgEnd = hasCustomImg ? lastEnd + 0.035 : lastEnd;
      const specStart = customImgEnd;
      const imgStart = hasFolderImg ? 0.93 : 1;
      const blackStart = hasFolderImg ? 0.895 : BG_COLOR_BLACK_START_RATIO;
      const grayStart = blackStart - BG_COLOR_GRAY_WIDTH;
      const specSpan = grayStart - specStart;
      if (ratio <= resetEnd) {
        ctx.ui?.setBgMode?.('color', false);
        ctx.ui?.setBgColor?.(null, false);
        el.bgColorPop?.classList.add('resetting');
        el.bgColorPop?.classList.remove('blacking', 'graying', 'lasting', 'custom-imaging', 'imaging');
        if (el.bgColorThumb) el.bgColorThumb.style.left = `${(resetEnd * 50).toFixed(1)}%`;
      } else if (hasLast && ratio <= lastEnd) {
        ctx.ui?.setBgMode?.(bgThemeModeStart, false);
        ctx.ui?.setBgColor?.(s.bgLastColorHue, false);
        el.bgColorPop?.classList.add('lasting');
        el.bgColorPop?.classList.remove('resetting', 'blacking', 'graying', 'custom-imaging', 'imaging');
        if (el.bgColorThumb) el.bgColorThumb.style.left = `${(((resetEnd + lastEnd) / 2) * 100).toFixed(1)}%`;
      } else if (hasCustomImg && ratio <= customImgEnd) {
        ctx.ui?.setBgColor?.(bgColorStartHue, false);
        ctx.ui?.setBgMode?.('custom', false);
        el.bgColorPop?.classList.add('custom-imaging');
        el.bgColorPop?.classList.remove('resetting', 'blacking', 'graying', 'lasting', 'imaging');
        if (el.bgColorThumb) el.bgColorThumb.style.left = `${(((lastEnd + customImgEnd) / 2) * 100).toFixed(1)}%`;
      } else if (hasFolderImg && ratio >= imgStart) {
        ctx.ui?.setBgColor?.(bgColorStartHue, false);
        ctx.ui?.setBgMode?.('folder', false);
        el.bgColorPop?.classList.add('imaging');
        el.bgColorPop?.classList.remove('resetting', 'blacking', 'graying', 'lasting', 'custom-imaging');
        if (el.bgColorThumb) el.bgColorThumb.style.left = `${(((imgStart + 1) / 2) * 100).toFixed(1)}%`;
      } else if (ratio >= blackStart) {
        ctx.ui?.setBgColor?.(bgColorStartHue, false);
        ctx.ui?.setBgMode?.('black', false);
        el.bgColorPop?.classList.add('blacking');
        el.bgColorPop?.classList.remove('resetting', 'graying', 'lasting', 'custom-imaging', 'imaging');
        if (el.bgColorThumb) el.bgColorThumb.style.left = `${(((blackStart + imgStart) / 2) * 100).toFixed(1)}%`;
      } else if (ratio >= grayStart) {
        const grayLevel = clamp(Math.round(((ratio - grayStart) / (blackStart - grayStart)) * 100), 0, 100);
        ctx.ui?.setBgMode?.(bgThemeModeStart, false);
        ctx.ui?.setBgColor?.(grayLevel === 0 ? 'gray' : `gray:${grayLevel}`, false);
        el.bgColorPop?.classList.add('graying');
        el.bgColorPop?.classList.remove('resetting', 'blacking', 'lasting', 'custom-imaging', 'imaging');
        if (el.bgColorThumb) el.bgColorThumb.style.left = `${(ratio * 100).toFixed(1)}%`;
      } else {
        const hue = Math.round(((ratio - specStart) / specSpan) * 360) % 360;
        ctx.ui?.setBgMode?.(bgThemeModeStart, false);
        ctx.ui?.setBgColor?.(hue, false);
        el.bgColorPop?.classList.remove('resetting', 'blacking', 'graying', 'lasting', 'custom-imaging', 'imaging');
        if (el.bgColorThumb) el.bgColorThumb.style.left = `${(ratio * 100).toFixed(1)}%`;
      }
    };
    let bgDownMs = 0;
    let bgWasOn = false;
    let bgHeld = false;
    let bgDragged = false;
    let bgFromLauncher = false;

    /** @param {boolean} cancelled */
    const finishBgGesture = (cancelled) => {
      if (bgDragId === -1) return;
      clearTimeout(bgHoldTimer);
      bgHoldTimer = undefined;
      const gestureMode = bgMode;
      const wasHeld = bgHeld;
      const wasDragged = bgDragged;
      const wasAlreadyOn = bgWasOn;
      const wasFromLauncher = bgFromLauncher;
      const downMs = bgDownMs;
      const pointerId = bgDragId;
      bgDragId = -1;
      bgMode = 'idle';
      bgHeld = false;
      bgDragged = false;
      bgFromLauncher = false;
      document.body.classList.remove('noise-dragging', 'color-dragging');
      el.bgColorPop?.classList.remove('open', 'resetting', 'blacking', 'graying', 'lasting', 'custom-imaging', 'imaging');
      try { if (document.body.hasPointerCapture(pointerId)) document.body.releasePointerCapture(pointerId); } catch {}
      if (gestureMode === 'color') {
        if (wasFromLauncher) suppressLauncherClickUntil = performance.now() + 450;
        ctx.sound.resetPulseTaps();
        if (cancelled) {
          ctx.ui?.setBgMode?.(bgThemeModeStart, false);
          ctx.ui?.setBgColor?.(bgColorStartHue, false);
        } else {
          if (s.bgColorHue !== bgColorStartHue) ctx.ui?.setBgColor?.(s.bgColorHue, true);
          if (s.bgMode !== bgThemeModeStart) ctx.ui?.setBgMode?.(s.bgMode, true);
          if (s.bgColorHue === null && s.bgMode === 'color' && (bgColorStartHue !== null || bgThemeModeStart !== 'color')) showToast('Background: Default');
        }
        return;
      }
      if (wasFromLauncher) return;
      if (cancelled) { ctx.sound.resetPulseTaps(); return; }
      if (wasDragged) {
        ctx.sound.resetPulseTaps();
        ctx.library.savePrefs();
      } else if (wasHeld) {
        ctx.sound.resetPulseTaps();
        if (wasAlreadyOn) setBg(false);
      } else if (el.plSheet.classList.contains('open')) {
        ctx.sound.resetPulseTaps();
        ctx.setSheets(false, false, false);
      } else {
        ctx.sound.handleBgTap(downMs || performance.now());
      }
    };

    document.addEventListener('pointerdown', (e) => {
      const fromLauncher = isLauncherBgTarget(e);
      if (bgDragId !== -1 || (e.pointerType === 'mouse' && e.button !== 0) || (!fromLauncher && !isBgTarget(e))) return;
      bgDragId = e.pointerId;
      bgMode = 'idle';
      bgFromLauncher = fromLauncher;
      bgKind = e.clientX < window.innerWidth / 3 ? 'purr'
        : e.clientX < window.innerWidth * 2 / 3 ? 'noise' : 'fire';
      bgStartX = e.clientX;
      bgStartY = e.clientY;
      bgStartVol = bgVolume();
      bgColorStartHue = parseGrayLevel(s.bgColorHue) !== null || typeof s.bgColorHue === 'number' ? s.bgColorHue : null;
      bgThemeModeStart = (s.bgMode === 'black' || s.bgMode === 'custom' || s.bgMode === 'folder') ? s.bgMode : 'color';
      bgDownMs = performance.now();
      bgWasOn = bgIsOn();
      bgHeld = false;
      bgDragged = false;
      clearTimeout(bgHoldTimer);
      if (!fromLauncher) {
        try { document.body.setPointerCapture(e.pointerId); } catch {}
        bgHoldTimer = window.setTimeout(() => {
          if (bgDragId !== e.pointerId || bgMode !== 'idle') return;
          bgHeld = true;
          document.body.classList.add('noise-dragging');
          if (!bgIsOn()) {
            setBg(true);
          } else {
            showToast(`${bgLabel()}: ${Math.round(bgVolume() * 100)}%`);
          }
        }, 280);
      }
    });
    document.addEventListener('contextmenu', (e) => { if (isBgTarget(e)) e.preventDefault(); });
    document.addEventListener('webkitmouseforcewillbegin', (e) => {
      if (!isEditableEl(e.target instanceof Element ? e.target : null)) e.preventDefault();
    });

    window.addEventListener('pointermove', (e) => {
      if (bgDragId === -1 || e.pointerId !== bgDragId) return;
      const dx = e.clientX - bgStartX;
      const dy = bgStartY - e.clientY;
      if (bgMode === 'idle') {
        if (!bgHeld && Math.abs(dx) >= 10 && Math.abs(dx) > Math.abs(dy) * 1.25) {
          bgMode = 'color';
          clearTimeout(bgHoldTimer);
          bgHoldTimer = undefined;
          if (bgFromLauncher) {
            try { document.body.setPointerCapture(e.pointerId); } catch {}
          }
          document.body.classList.add('color-dragging');
          bgColorStripWidth = Math.min(el.bgColorPop?.offsetWidth || BG_COLOR_STRIP_FALLBACK_W, Math.max(120, window.innerWidth - 24));
          const hasLast = typeof s.bgLastColorHue === 'number' && Number.isFinite(s.bgLastColorHue);
          const hasCustomImg = Boolean(s.bgCustomImageUrl);
          const hasFolderImg = Boolean(s.bgFolderImageUrl);
          const resetEnd = BG_COLOR_RESET_RATIO;
          const lastEnd = hasLast ? resetEnd + 0.035 : resetEnd;
          const customImgEnd = hasCustomImg ? lastEnd + 0.035 : lastEnd;
          const specStart = customImgEnd;
          const imgStart = hasFolderImg ? 0.93 : 1;
          const blackStart = hasFolderImg ? 0.895 : BG_COLOR_BLACK_START_RATIO;
          const grayStart = blackStart - BG_COLOR_GRAY_WIDTH;
          const specSpan = grayStart - specStart;
          const startGrayLevel = parseGrayLevel(bgColorStartHue);
          const startRatio = (hasFolderImg && bgThemeModeStart === 'folder')
            ? (imgStart + 1) / 2
            : (hasCustomImg && bgThemeModeStart === 'custom')
              ? (lastEnd + customImgEnd) / 2
              : bgThemeModeStart === 'black'
                ? (blackStart + imgStart) / 2
                : startGrayLevel !== null
                  ? grayStart + (startGrayLevel / 100) * (blackStart - grayStart)
                  : typeof bgColorStartHue === 'number'
                    ? specStart + (bgColorStartHue / 360) * specSpan
                    : (dx < 0 ? grayStart - 0.05 : BG_COLOR_RESET_RATIO);
          bgColorStripLeft = clamp(bgStartX - startRatio * bgColorStripWidth, 12, Math.max(12, window.innerWidth - bgColorStripWidth - 12));
          const stripTop = clamp(bgStartY, 28, Math.max(28, window.innerHeight - 28));
          if (el.bgColorPop) {
            el.bgColorPop.style.left = `${Math.round(bgColorStripLeft)}px`;
            el.bgColorPop.style.top = `${Math.round(stripTop)}px`;
            el.bgColorPop.classList.add('open');
          }
          applyBgColorAtX(e.clientX);
          return;
        }
        if (bgFromLauncher || Math.abs(dy) < 8 || (!bgHeld && !bgWasOn)) return;
        bgMode = 'vol';
        bgDragged = true;
        bgHeld = true;
        clearTimeout(bgHoldTimer);
        bgHoldTimer = undefined;
        document.body.classList.add('noise-dragging');
        bgStartY = e.clientY;
        bgStartVol = bgVolume();
      }
      if (bgMode === 'color') {
        applyBgColorAtX(e.clientX);
        return;
      }
      const rangePx = Math.max(180, Math.min(300, window.innerHeight * 0.35));
      setBgVolume(bgStartVol + (bgStartY - e.clientY) / rangePx);
    });

    window.addEventListener('pointerup', (e) => {
      if (e.pointerId === bgDragId) finishBgGesture(false);
    });
    window.addEventListener('pointercancel', (e) => {
      if (e.pointerId === bgDragId) finishBgGesture(true);
    });
    document.addEventListener('touchmove', (e) => {
      if (bgDragId !== -1 && (!bgFromLauncher || bgMode === 'color')) e.preventDefault();
    }, { passive: false });
    window.addEventListener('resize', () => { ctx.player.syncLayout(); ctx.clock.syncCompactClockSlot(); });

    bindHotkeys({
      el,
      getState: () => ({ curVolume: s.curVolume, shuffleOn: s.shuffleOn, loopOn: s.loopOn, bgNoiseOn: s.bgNoiseOn, clock: ctx.clock.getState() }),
      actions: {
        closeObsidianModal: () => ctx.obsidian.closeObsidianModal(),
        closeQrPopup: closeSessionQrPopup,
        closePastePrompt: () => ctx.library.closePastePrompt(),
        setSheets: ctx.setSheets,
        openSessionQrPopup,
        copyQrLink,
        triggerSessionReset: (viaKey) => ctx.library.triggerSessionReset(viaKey),
        openPastePrompt: (txt) => {
          ctx.library.openPastePrompt(txt);
        },
        schedulePasteFallback,
        showToast,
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
        toggleStopwatch: () => ctx.timers.toggleStopwatch(),
        setClockBreath: (v, p) => ctx.clock.setClockBreath(v, p),
        toggleMute,
        setLoop: (v) => ctx.modes.setLoop(v),
        toggleFullPlaylist,
        setBgNoise: (v) => ctx.sound.setBgNoise(v),
        cycleSpatialMode: () => ctx.sound.cycleSpatialMode(),
        togglePlay: () => ctx.player.togglePlay(),
        applySeekSec: (sec, p) => ctx.player.applySeekSec(sec, p),
        stepTrack: (dir, p) => ctx.player.stepTrack(dir, p)
      }
    });
  }

  ns.events = { bindEvents };
})();
