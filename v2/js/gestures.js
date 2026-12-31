// @ts-check
(() => {
  'use strict';

  const ns = /** @type {any} */ (window).TapeBeta || (/** @type {any} */ (window).TapeBeta = {});
  const { closestEl, clamp } = ns.utils;
  const { bindWheelSteps } = ns.ui;

  /**
   * Create gesture & input helpers for player controls:
   * volume drag/wheel/keys, play-hold speed menu, sheet sleep/chime/stopwatch bar, and prev/next hold-seek.
   * @param {any} ctx
   */
  function createGesturesController(ctx) {
    const { el, ICONS, state: s, ui: { setTip, showToast } } = ctx;

    function bindVolumeControl() {
      const volTarget = el.volRail || el.volStrip;
      let drag = false;
      let moved = false;
      let balOpen = false;
      let balDragged = false;
      let spatialCycled = false;
      let startX = 0;
      let startY = 0;
      let startBal = 0;
      /** @type {number | undefined} */
      let holdTimer;
      const clearHold = () => {
        clearTimeout(holdTimer);
        holdTimer = undefined;
      };
      /** @param {PointerEvent} e */
      const setFromY = (e) => {
        const r = el.volStrip.getBoundingClientRect();
        if (r.height > 0) ctx.player.setVolume((r.bottom - e.clientY) / r.height, false);
      };
      /** @param {PointerEvent} e */
      const endDrag = (e) => {
        clearHold();
        if (!drag) return;
        drag = false;
        el.volStrip.classList.remove('dragging');
        try { if (e) volTarget.releasePointerCapture(e.pointerId); } catch {}
        if (balOpen) {
          balOpen = false;
          el.balancePop?.classList.remove('open');
          if (balDragged) {
            ctx.sound.setAudioBalance(s.audioBalance || 0, true);
          } else {
            ctx.sound.cycleSpatialMode();
          }
          return;
        }
        if (spatialCycled) { spatialCycled = false; return; }
        if (!moved && e) setFromY(e);
        ctx.player.setVolume(s.curVolume, true);
      };

      volTarget.onpointerdown = (/** @type {PointerEvent} */ e) => {
        if (e.button) return;
        e.preventDefault();
        drag = true;
        moved = false;
        balOpen = false;
        balDragged = false;
        spatialCycled = false;
        startX = e.clientX;
        startY = e.clientY;
        startBal = Number(s.audioBalance) || 0;
        el.volStrip.classList.add('dragging');
        try { volTarget.setPointerCapture(e.pointerId); } catch {}
        clearHold();
        holdTimer = window.setTimeout(() => {
          holdTimer = undefined;
          if (!drag || moved) return;
          const sm = s.spatialMode || 0;
          if (sm === 0 || sm === 3) {
            balOpen = true;
            ctx.sound.updateSpatialUI();
            if (el.balancePop) {
              const halfW = (el.balancePop.offsetWidth || 128) / 2;
              const px = clamp(startX, halfW + 10, Math.max(halfW + 10, window.innerWidth - halfW - 10));
              const py = clamp(startY, 24, Math.max(24, window.innerHeight - 24));
              el.balancePop.style.left = `${Math.round(px)}px`;
              el.balancePop.style.top = `${Math.round(py)}px`;
            }
            el.balancePop?.classList.add('open');
          } else {
            spatialCycled = true;
            ctx.sound.cycleSpatialMode();
          }
        }, 380);
      };
      volTarget.onpointermove = (/** @type {PointerEvent} */ e) => {
        if (!drag || spatialCycled) return;
        if (balOpen) {
          const dx = e.clientX - startX;
          if (!balDragged && Math.abs(dx) >= 8) balDragged = true;
          if (balDragged) {
            ctx.sound.setAudioBalance(startBal + dx / 64, false);
            showToast(ctx.sound.formatBalanceLabel(s.audioBalance), 900);
          }
          return;
        }
        if (!moved && Math.abs(e.clientY - startY) >= 5) {
          moved = true;
          clearHold();
        }
        if (moved) setFromY(e);
      };
      volTarget.onpointerup = volTarget.onpointercancel = endDrag;
      volTarget.addEventListener('contextmenu', (/** @type {Event} */ e) => e.preventDefault());
      bindWheelSteps(volTarget, (/** @type {number} */ steps) => ctx.player.setVolume(s.curVolume - steps * 0.05, true));
      el.volStrip.onkeydown = (/** @type {KeyboardEvent} */ e) => {
        const delta = /** @type {Record<string, number>} */ ({ ArrowUp: 0.05, ArrowRight: 0.05, ArrowDown: -0.05, ArrowLeft: -0.05 })[e.key];
        if (delta !== undefined) { e.preventDefault(); ctx.player.setVolume(s.curVolume + delta, true); }
        else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); ctx.player.setVolume(e.key === 'End' ? 1 : 0, true); }
      };
    }

    function bindPlaySpeedMenu() {
      /** @type {number | undefined} */
      let timer;
      let holdId = -1;
      let holding = false, movedToMenu = false, suppressClick = false;
      /** @type {HTMLElement | null} */
      let hov = null;
      /** @param {PointerEvent} e */
      const speedOptAt = (e) => {
        const opt = closestEl(document.elementFromPoint(e.clientX, e.clientY), '.speed-opt');
        return (opt && el.speedMenu.contains(opt)) ? opt : null;
      };
      const close = () => {
        el.speedMenu.classList.remove('open');
        el.playBtn.classList.remove('holding');
        hov?.classList.remove('hover-opt');
        hov = null;
      };

      el.playBtn.onpointerdown = (/** @type {PointerEvent} */ e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        holdId = e.pointerId;
        holding = false;
        movedToMenu = false;
        suppressClick = false;
        try { el.playBtn.setPointerCapture(e.pointerId); } catch {}
        clearTimeout(timer);
        timer = window.setTimeout(() => {
          if (holdId !== e.pointerId) return;
          holding = true;
          suppressClick = true;
          el.speedMenu.classList.add('open');
          el.playBtn.classList.add('holding');
        }, 280);
      };
      el.playBtn.oncontextmenu = (/** @type {Event} */ e) => e.preventDefault();
      window.addEventListener('pointermove', (e) => {
        if (!holding || e.pointerId !== holdId) return;
        const opt = speedOptAt(e);
        if (opt) movedToMenu = true;
        if (opt !== hov) { hov?.classList.remove('hover-opt'); hov = opt; hov?.classList.add('hover-opt'); }
      });
      window.addEventListener('touchmove', (e) => {
        if (holding) e.preventDefault();
      }, { passive: false });
      const endHold = (/** @type {PointerEvent | null} */ e) => {
        if (e && e.pointerId !== holdId) return;
        clearTimeout(timer);
        const pid = holdId;
        holdId = -1;
        try { if (pid !== -1 && el.playBtn.hasPointerCapture(pid)) el.playBtn.releasePointerCapture(pid); } catch {}
        if (!holding) return;
        holding = false;
        const opt = e ? speedOptAt(e) : null;
        if (opt) {
          ctx.player.setSpeed(opt.getAttribute('data-speed'));
          close();
        } else if (movedToMenu || !e) {
          close();
        } else {
          el.playBtn.classList.remove('holding');
        }
        movedToMenu = false;
        setTimeout(() => { suppressClick = false; }, 0);
      };
      window.addEventListener('pointerup', endHold);
      window.addEventListener('pointercancel', (e) => { if (e.pointerId === holdId) endHold(null); });

      el.playBtn.onclick = () => {
        if (suppressClick) { suppressClick = false; return; }
        el.speedMenu.classList.contains('open') ? close() : ctx.player.togglePlay();
      };
      el.speedMenu.onclick = (/** @type {MouseEvent} */ e) => {
        const opt = closestEl(e.target, '.speed-opt');
        if (opt) { ctx.player.setSpeed(opt.getAttribute('data-speed')); close(); }
      };
      document.addEventListener('pointerdown', (e) => {
        if (el.speedMenu.classList.contains('open') && !(e.target instanceof Node && el.playWrap.contains(e.target))) close();
      });
    }

    function bindSheetSleepBar() {
      if (!el.sheetBtn || !el.sheetSleepFill) return;
      const DBL_TAP_MS = 280;
      const CLOCK_SWIPE_PX = 24;
      let dragId = -1;
      /** @type {number | undefined} */
      let holdTimer;
      /** @type {number | undefined} */
      let singleTapTimer;
      let lastTapMs = 0;
      let ignoreTapUntil = 0;
      let startX = 0;
      let startY = 0;
      /** @type {'' | 'x' | 'y'} */
      let dragAxis = '';
      let clockSwiped = false;
      let startEdge = false;
      let held = false;
      let dragged = false;
      let previewPreset = '0';
      const clearSingleTap = () => {
        clearTimeout(singleTapTimer);
        singleTapTimer = undefined;
      };

      const presetMeta = (/** @type {number} */ ratio) => {
        if (ratio < 0.1) return { key: '0', pct: 0, label: 'Off' };
        if (ratio < 0.42) return { key: '15', pct: 33.33, label: '15m' };
        if (ratio < 0.74) return { key: '30', pct: 66.67, label: '30m' };
        return { key: 'end', pct: 100, label: 'End' };
      };

      const restoreChevron = () => {
        if (ctx.timers.isStopwatchRunning()) {
          ctx.timers.renderStopwatchRunning();
          return;
        }
        if (!el.sheetBtn.classList.contains('chime')) {
          el.chevron.innerHTML = s.minimalView ? ICONS.up : ICONS.down;
        }
      };

      const finish = (/** @type {boolean} */ cancelled) => {
        if (dragId === -1) return;
        clearTimeout(holdTimer);
        holdTimer = undefined;
        const pid = dragId;
        const wasHeld = held;
        const wasEdge = startEdge;
        const wasDragged = dragged;
        const wasVertical = dragAxis === 'y';
        const chosen = previewPreset;
        dragId = -1;
        held = false;
        startEdge = false;
        dragged = false;
        dragAxis = '';
        clockSwiped = false;
        el.sheetBtn.classList.remove('holding', 'sleep-dragging');
        try { if (el.sheetBtn.hasPointerCapture(pid)) el.sheetBtn.releasePointerCapture(pid); } catch {}
        restoreChevron();
        if (cancelled || wasVertical) { lastTapMs = 0; ctx.timers.updateSleepBarUI(); return; }
        if (wasDragged) {
          lastTapMs = 0;
          ctx.timers.setSleepTimer(chosen);
        } else if (wasHeld) {
          lastTapMs = 0;
          if (wasEdge) {
            ctx.timers.toggleStopwatch();
          } else {
            s.chimeOn = !s.chimeOn;
            ctx.sound.onChimeChange?.(s.chimeOn);
            ctx.library.savePrefs();
            ctx.timers.updateSleepBarUI();
            if (s.chimeOn) { showToast('Chime: ON'); ctx.sound.triggerHalfHourChime(true); }
            else { ctx.sound.clearSheetChime(); ctx.sound.cancelAudioDuck(); showToast('Chime: OFF'); }
          }
        } else {
          if (el.plSheet.classList.contains('open') || el.aboutSheet.classList.contains('open') || el.hotkeysSheet?.classList.contains('open')) {
            lastTapMs = 0;
            ctx.setSheets(false, false, false);
          } else {
            const now = performance.now();
            if (s.uiHidden) {
              lastTapMs = 0;
              clearSingleTap();
              ignoreTapUntil = now + DBL_TAP_MS;
              ctx.player.setUiHidden?.(false);
            } else if (now < ignoreTapUntil) {
              lastTapMs = 0;
              clearSingleTap();
            } else if (lastTapMs > 0 && (now - lastTapMs) <= DBL_TAP_MS) {
              lastTapMs = 0;
              clearSingleTap();
              ctx.player.setUiHidden?.(true);
            } else {
              lastTapMs = now;
              clearSingleTap();
              singleTapTimer = window.setTimeout(() => {
                singleTapTimer = undefined;
                lastTapMs = 0;
                ctx.player.setMinimalView(!s.minimalView, true);
              }, DBL_TAP_MS);
            }
          }
        }
      };

      el.sheetBtn.addEventListener('pointerdown', (/** @type {PointerEvent} */ e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        clearSingleTap();
        dragId = e.pointerId;
        startX = e.clientX;
        startY = e.clientY;
        dragAxis = '';
        clockSwiped = false;
        const r = el.sheetBtn.getBoundingClientRect();
        const startRatio = r.width > 0 ? (e.clientX - r.left) / r.width : 0.5;
        startEdge = startRatio < 0.25 || startRatio > 0.75;
        held = false;
        dragged = false;
        previewPreset = s.sleepEndOfTrack ? 'end' : (s.sleepEndMs > 0 ? s.sleepPreset : '0');
        el.sheetBtn.classList.add('holding');
        try { el.sheetBtn.setPointerCapture(e.pointerId); } catch {}
        clearTimeout(holdTimer);
        holdTimer = window.setTimeout(() => {
          if (dragId !== e.pointerId || dragAxis) return;
          held = true;
          el.sheetBtn.classList.remove('holding');
        }, 280);
      });

      const updateEdgeHover = (/** @type {PointerEvent} */ e) => {
        if (dragId !== -1 || e.pointerType !== 'mouse') return;
        const r = el.sheetBtn.getBoundingClientRect();
        const ratio = r.width > 0 ? (e.clientX - r.left) / r.width : 0.5;
        const left = ratio < 0.25;
        const right = ratio > 0.75;
        const wasEdge = el.sheetBtn.classList.contains('edge-left') || el.sheetBtn.classList.contains('edge-right');
        el.sheetBtn.classList.toggle('edge-left', left);
        el.sheetBtn.classList.toggle('edge-right', right);
        if (left || right) {
          setTip(el.sheetBtn, ctx.timers.isStopwatchRunning() ? 'Hold Edge: Stop Stopwatch' : 'Hold Edge: Start Stopwatch');
        } else if (wasEdge) {
          ctx.timers.updateSleepBarUI();
        }
      };
      const clearEdgeHover = () => {
        if (!el.sheetBtn.classList.contains('edge-left') && !el.sheetBtn.classList.contains('edge-right')) return;
        el.sheetBtn.classList.remove('edge-left', 'edge-right');
        ctx.timers.updateSleepBarUI();
      };

      el.sheetBtn.addEventListener('pointerenter', updateEdgeHover);
      el.sheetBtn.addEventListener('pointerleave', clearEdgeHover);
      el.sheetBtn.addEventListener('pointermove', (/** @type {PointerEvent} */ e) => {
        if (dragId === -1) { updateEdgeHover(e); return; }
        if (e.pointerId !== dragId) return;
        const dx = e.clientX - startX;
        const dy = e.clientY - startY;
        if (!dragAxis) {
          if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
          held = false;
          clearTimeout(holdTimer);
          holdTimer = undefined;
          el.sheetBtn.classList.remove('holding');
          dragAxis = Math.abs(dy) > Math.abs(dx) ? 'y' : 'x';
          if (dragAxis === 'x') {
            dragged = true;
            el.sheetBtn.classList.add('sleep-dragging');
          }
        }
        if (dragAxis === 'y') {
          if (!clockSwiped && dy <= -CLOCK_SWIPE_PX) {
            clockSwiped = true;
            const cs = ctx.clock?.getState?.();
            if (cs && !cs.analogClockOn && !cs.purrCatVisible && cs.purrCatResume) {
              ctx.clock?.showPurrCat?.();
            } else if (!cs || !cs.analogClockOn || cs.purrCatVisible) {
              ctx.clock?.setAnalogClock?.(true, true);
            } else {
              ctx.clock?.setCalendarScale?.(!cs.calendarOn, true);
            }
          } else if (!clockSwiped && dy >= CLOCK_SWIPE_PX) {
            clockSwiped = true;
            const cs = ctx.clock?.getState?.();
            if (!cs || cs.analogClockOn || cs.purrCatVisible) {
              if (ctx.clock?.hideClockSlot) ctx.clock.hideClockSlot(true);
              else ctx.clock?.setAnalogClock?.(false, true);
            }
          }
          return;
        }
        const r = el.sheetBtn.getBoundingClientRect();
        const ratio = r.width > 0 ? clamp((e.clientX - r.left) / r.width, 0, 1) : 0;
        const m = presetMeta(ratio);
        previewPreset = m.key;
        el.sheetSleepFill.style.width = `${m.pct}%`;
        el.chevron.innerHTML = `<span class="sheet-sleep-label">${m.label}</span>`;
      });

      el.sheetBtn.addEventListener('pointerup', (/** @type {PointerEvent} */ e) => { if (e.pointerId === dragId) finish(false); });
      el.sheetBtn.addEventListener('pointercancel', (/** @type {PointerEvent} */ e) => { if (e.pointerId === dragId) finish(true); });
      el.sheetBtn.addEventListener('contextmenu', (/** @type {Event} */ e) => e.preventDefault());
      el.sheetBtn.addEventListener('keydown', (/** @type {KeyboardEvent} */ e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          if (el.plSheet.classList.contains('open') || el.aboutSheet.classList.contains('open') || el.hotkeysSheet?.classList.contains('open')) {
            ctx.setSheets(false, false, false);
          } else if (s.uiHidden) {
            ctx.player.setUiHidden?.(false);
          } else {
            ctx.player.setMinimalView(!s.minimalView, true);
          }
        }
      });
    }

    /**
     * @param {HTMLElement} btn
     * @param {number} dir
     * @param {string} idleSvg
     * @param {string} seekSvg
     */
    function bindStepSeek(btn, dir, idleSvg, seekSvg) {
      /** @type {number | undefined} */
      let timer;
      /** @type {number | undefined} */
      let iv;
      let holding = false, ticks = 0, wasPausedBeforeHold = false;
      btn.innerHTML = idleSvg;

      const step = () => {
        if (!el.audio.src) return;
        ctx.modes.exitRadioIfActive();
        ticks++;
        ctx.player.applySeekSec((el.audio.currentTime || 0) + dir * (ticks > 10 ? 15 : 5), false);
      };
      btn.onpointerdown = (e) => {
        if (e.button) return;
        holding = false; ticks = 0; wasPausedBeforeHold = false;
        clearTimeout(timer); clearInterval(iv);
        timer = window.setTimeout(() => {
          holding = true; btn.classList.add('holding'); btn.innerHTML = seekSvg;
          step();
          if (el.audio.src && el.audio.paused) {
            wasPausedBeforeHold = true;
            el.audio.play().catch(() => {});
          }
          iv = window.setInterval(step, 150);
        }, 280);
      };
      /** @param {boolean} fire */
      const end = (fire) => {
        clearTimeout(timer); clearInterval(iv);
        btn.classList.remove('holding'); btn.innerHTML = idleSvg;
        if (holding) {
          holding = false;
          if (wasPausedBeforeHold) {
            wasPausedBeforeHold = false;
            ctx.sound.markLocalMainPause?.();
            el.audio.pause();
          }
          if (s.curIdx >= 0) { ctx.library.saveLastTrack(s.tracks[s.curIdx].id, el.audio.currentTime); ctx.playlist.updatePlaylistItem(s.curIdx); }
        } else if (fire) {
          ctx.player.stepTrack(dir, !el.audio.paused);
        }
      };
      btn.onpointerup = () => end(true);
      btn.onpointerleave = btn.onpointercancel = () => end(false);
    }

    return {
      bindVolumeControl,
      bindPlaySpeedMenu,
      bindSheetSleepBar,
      bindStepSeek
    };
  }

  ns.gestures = { createGesturesController };
})();
