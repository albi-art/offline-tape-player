// @ts-check
(() => {
  'use strict';

  const ns = /** @type {any} */ (window).TapeBeta || (/** @type {any} */ (window).TapeBeta = {});
  const { isEditableEl, formatCompactDuration, copyTextToClipboard } = ns.utils;

  /**
   * Bind session QR/ZIP sharing, drag-and-drop, clipboard paste,
   * and tab visibility/away lifecycle events.
   * @param {any} ctx
   */
  function bindShareAndLifecycleEvents(ctx) {
    const { el, state: s, ui: { showToast, renderQrPopup, closeQrPopup, getCurrentQrLink } } = ctx;

    /** @type {{ blob: Blob, file: File | null, name: string, title: string } | null} */
    let preparedZip = null;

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

    return {
      openSessionQrPopup,
      closeSessionQrPopup,
      copyQrLink,
      schedulePasteFallback
    };
  }

  ns.shareIo = { bindShareAndLifecycleEvents };
})();
