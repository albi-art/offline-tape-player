// @ts-check
(() => {
  'use strict';

  const ns = /** @type {any} */ (window).TapeBeta || (/** @type {any} */ (window).TapeBeta = {});
  const { isEditableEl, formatCompactDuration, copyTextToClipboard, isMobileDevice } = ns.utils;

  /**
   * Bind session QR/ZIP sharing, drag-and-drop, clipboard paste,
   * and tab visibility/away lifecycle events.
   * @param {any} ctx
   */
  function bindShareAndLifecycleEvents(ctx) {
    const { el, state: s, ui: { showToast, renderQrPopup, closeQrPopup, getCurrentQrLink } } = ctx;

    /** @type {{ blob: Blob, file: File | null, name: string, title: string } | null} */
    let preparedZip = null;
    /** @type {Record<string, any> | null} */
    let pendingPrefs = null;

    /** @param {Record<string, any>} prefsObj */
    function openPrefsPrompt(prefsObj) {
      if (!prefsObj) return false;
      pendingPrefs = prefsObj;
      const present = new Set(ns.prefs?.getPrefsSections?.(prefsObj) || []);
      const labels = el.prefsCheckGrid?.querySelectorAll?.('[data-pref-sec]') || [];
      labels.forEach((/** @type {any} */ lbl) => {
        const sec = lbl.getAttribute?.('data-pref-sec') || '';
        const has = present.has(sec);
        if (lbl.style) lbl.style.display = has ? '' : 'none';
        const chk = lbl.querySelector?.('input[type="checkbox"]');
        if (chk) chk.checked = has;
      });
      closeQrPopup();
      el.prefsPrompt?.classList?.add('open');
      return true;
    }

    function closePrefsPrompt() {
      pendingPrefs = null;
      el.prefsPrompt?.classList?.remove('open');
    }

    function applyPendingPrefsPrompt() {
      const toApply = pendingPrefs;
      if (!toApply) { closePrefsPrompt(); return false; }
      const labels = el.prefsCheckGrid?.querySelectorAll?.('[data-pref-sec]');
      /** @type {string[] | null} */
      let sections = null;
      if (labels && labels.length) {
        sections = [];
        labels.forEach((/** @type {any} */ lbl) => {
          if (lbl.style?.display === 'none') return;
          const chk = lbl.querySelector?.('input[type="checkbox"]');
          if (chk?.checked) sections?.push(lbl.getAttribute?.('data-pref-sec') || '');
        });
        if (!sections.length) {
          closePrefsPrompt();
          return false;
        }
      }
      ctx.library?.applyImportedPrefs?.(toApply, { sections });
      closePrefsPrompt();
      showToast('Prefs applied');
      return true;
    }

    const buildAppLink = () => location.href.split('#')[0].split('?')[0];
    const buildSessionLink = () => `${location.href.split('#')[0]}#s=${ctx.library.buildRawStateBase64(ctx.library.getSyncedNowMs())}`;
    const buildPrefsLink = () => `${buildAppLink()}#p=${ctx.library.buildPrefsBase64()}`;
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
      if (el.qrPopupTitle) el.qrPopupTitle.textContent = 'Session QR';
      el.qrPopup?.setAttribute('aria-label', 'Session QR Code');
      const total = s.tracks.length;
      const activeCount = ctx.library.getShareableTracks?.(true).length ?? total;
      const hasInactive = total > 0 && activeCount < total;
      if (el.qrActiveOnlyWrap) {
        el.qrActiveOnlyWrap.style.display = hasInactive ? '' : 'none';
        if (el.qrActiveOnlyLabel) el.qrActiveOnlyLabel.textContent = `Active tracks only (${activeCount}/${total})`;
      }
      if (el.qrShareSessionBtn) el.qrShareSessionBtn.style.display = 'none';
      if (el.qrSharePrefsBtn) el.qrSharePrefsBtn.style.display = 'none';
      if (el.qrShareZipBtn) {
        el.qrShareZipBtn.style.display = '';
        updateQrZipLabel();
      }
      if (el.qrActionsRow) el.qrActionsRow.style.display = total ? '' : 'none';
      renderQrPopup(buildSessionLink());
    };
    const openAppQrPopup = () => {
      preparedZip = null;
      if (el.qrPopupTitle) el.qrPopupTitle.textContent = 'App QR';
      el.qrPopup?.setAttribute('aria-label', 'App QR Code');
      if (el.qrActiveOnlyWrap) el.qrActiveOnlyWrap.style.display = 'none';
      if (el.qrShareZipBtn) el.qrShareZipBtn.style.display = 'none';
      if (el.qrShareSessionBtn) el.qrShareSessionBtn.style.display = '';
      if (el.qrSharePrefsBtn) el.qrSharePrefsBtn.style.display = '';
      if (el.qrActionsRow) el.qrActionsRow.style.display = '';
      renderQrPopup(buildAppLink());
    };
    const openPrefsQrPopup = () => {
      preparedZip = null;
      if (el.qrPopupTitle) el.qrPopupTitle.textContent = 'Prefs QR';
      el.qrPopup?.setAttribute('aria-label', 'Prefs QR Code');
      if (el.qrActiveOnlyWrap) el.qrActiveOnlyWrap.style.display = 'none';
      if (el.qrShareZipBtn) el.qrShareZipBtn.style.display = 'none';
      if (el.qrShareSessionBtn) el.qrShareSessionBtn.style.display = 'none';
      if (el.qrSharePrefsBtn) el.qrSharePrefsBtn.style.display = 'none';
      if (el.qrActionsRow) el.qrActionsRow.style.display = 'none';
      renderQrPopup(buildPrefsLink());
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
      ctx.timers?.updateSleepBarUI?.();
      ctx.sound?.scheduleHalfHourChime?.();
      s.sleepWaitReturn = s.sleepPreset !== '0';
      ctx.clock.onReturnFocus();
      if (!awaySinceMs) return;
      const sec = Math.round((Date.now() - awaySinceMs) / 1000);
      awaySinceMs = 0;
      ctx.clock?.recordAwayDuration?.(sec);
      ctx.ui?.onToastHostVisible?.();
    };
    window.addEventListener('blur', markAway);
    window.addEventListener('focus', notifyReturnIfAway);

    ['visibilitychange', 'pagehide', 'beforeunload'].forEach((ev) => {
      window.addEventListener(ev, () => {
        if (ev === 'visibilitychange') {
          document.body.classList.toggle('tab-hidden', document.hidden);
          ctx.ui?.syncBgColor?.();
          ctx.jam?.onVisibilityChange?.(Boolean(document.hidden));
          if (document.hidden) {
            markAway();
            ctx.player.stopReelLoop(true);
            ctx.clock.stopAnalogClockLoop();
          } else {
            notifyReturnIfAway();
            ctx.ui?.onToastHostVisible?.();
            ctx.clock.onTabVisible();
            if (!el.audio.paused) ctx.player.startReelLoop();
          }
        }
        if (!s.pickingFolder && (ev !== 'visibilitychange' || document.hidden)) ctx.library.persistCurrentProgress();
        if (ev === 'pagehide') ctx.jam?.onVisibilityChange?.(true);
        if (ev === 'pagehide' || ev === 'beforeunload') ctx.tts?.stop?.({ immediate: true });
      });
    });

    el.pasteApplyBtn.onclick = () => ctx.library.applyPendingPastePrompt();
    el.pasteCancelBtn.onclick = () => ctx.library.closePastePrompt();
    /** @type {number | undefined} */
    let pasteFallbackTimer;

    /**
     * Route pasted plain text: session links/hashes ALWAYS go to openPastePrompt;
     * prose/Markdown goes to the TTS reader without touching session state.
     * @param {string} rawText
     */
    function handlePastedText(rawText) {
      const txt = String(rawText || '').trim();
      if (!txt) return false;
      const importedPrefs = ns.prefs?.parseRawPrefsBase64?.(txt);
      if (importedPrefs && ctx.library?.applyImportedPrefs) {
        if (el.prefsPrompt) return openPrefsPrompt(importedPrefs);
        ctx.library.applyImportedPrefs(importedPrefs);
        showToast('Prefs applied');
        return true;
      }
      if (ns.session?.parseRawStateBase64?.(txt) || ns.tts?.looksLikeSessionHash?.(txt)) {
        return Boolean(ctx.library.openPastePrompt(txt));
      }
      if (!/\s/.test(txt)) {
        let url;
        try {
          url = new URL(txt);
        } catch { /* Not a URL; keep the existing paste behavior. */ }
        if (url?.protocol === 'https:' && !url.username && !url.password && ns.openEtherSource) {
          return Boolean(ns.openEtherSource(url.href, showToast));
        }
      }
      if (isMobileDevice?.()) return false;
      if (ctx.tts?.speakText) {
        return Boolean(ctx.tts.speakText(txt, { autoStart: true }));
      }
      return Boolean(ctx.library.openPastePrompt(txt));
    }

    async function readClipboardToTts() {
      if (!navigator.clipboard?.readText) {
        showToast('Clipboard unavailable · Hold TTS to enter text');
        return false;
      }
      let raw;
      try {
        raw = await navigator.clipboard.readText();
      } catch {
        showToast('Clipboard access denied · Hold TTS to enter text');
        return false;
      }
      const txt = String(raw || '').trim();
      if (!txt) {
        showToast('Clipboard empty');
        return false;
      }
      if (!ctx.tts?.speakText) {
        showToast('TTS unavailable');
        return false;
      }
      return Boolean(ctx.tts.speakText(txt, { autoStart: true }));
    }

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
            if (txt.trim()) { handlePastedText(txt); return; }
          }
          showToast('Clipboard empty');
          return;
        }
        if (clip?.readText) {
          const txt = await clip.readText();
          if (txt && txt.trim()) handlePastedText(txt);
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
        handlePastedText(text);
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
    el.qrShareSessionBtn?.addEventListener('click', openSessionQrPopup);
    el.qrSharePrefsBtn?.addEventListener('click', openPrefsQrPopup);
    el.qrCloseBtn?.addEventListener('click', closeSessionQrPopup);
    el.qrPopup?.addEventListener('click', (/** @type {MouseEvent} */ e) => {
      if (e.target === el.qrPopup) closeSessionQrPopup();
    });
    el.prefsApplyBtn?.addEventListener('click', applyPendingPrefsPrompt);
    el.prefsCancelBtn?.addEventListener('click', closePrefsPrompt);
    el.prefsCloseBtn?.addEventListener('click', closePrefsPrompt);
    el.prefsPrompt?.addEventListener('click', (/** @type {MouseEvent} */ e) => {
      if (e.target === el.prefsPrompt) closePrefsPrompt();
    });

    return {
      openAppQrPopup,
      openSessionQrPopup,
      openPrefsQrPopup,
      openPrefsPrompt,
      closePrefsPrompt,
      applyPendingPrefsPrompt,
      closeSessionQrPopup,
      copyQrLink,
      schedulePasteFallback,
      handlePastedText,
      readClipboardToTts
    };
  }

  ns.shareIo = { bindShareAndLifecycleEvents };
})();
