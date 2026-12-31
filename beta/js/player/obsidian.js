// @ts-check
(() => {
  'use strict';

  const ns = /** @type {any} */ (window).TapeBeta = /** @type {any} */ (window).TapeBeta || {};
  const { isObj, storage } = ns.utils;

  /**
   * @param {string} note
   * @param {string} [heading]
   */
  function buildObsidianOpenUrl(note, heading = '') {
    const n = String(note || '').trim();
    if (!n) return 'obsidian://open';
    const h = String(heading || '').trim().replace(/^#+\s*/, '');
    return `obsidian://open?file=${encodeURIComponent(h ? `${n}#${h}` : n)}`;
  }

  /**
   * @param {any} ctx
   */
  function createObsidianController(ctx) {
    const { el, KEYS, ui: { setTip, showToast } } = ctx;
    const { bindHoldAction } = ns.ui;
    const storageKey = KEYS.obsidian;
    const prefsKey = KEYS.prefs;
    const setSheets = (/** @type {boolean} */ plOpen, /** @type {boolean} */ abOpen) => ctx.setSheets(plOpen, abOpen);
    let obsidianNote = '';
    let obsidianHeading = '';
    let obsArmed = false;
    let obsExplicitEmpty = false;
    /** @type {number | undefined} */
    let obsArmTimer;
    /** @type {number | undefined} */
    let singleClickTimer;
    const DOUBLE_TAP_MS = 300;

    function clearSingleClickTimer() {
      clearTimeout(singleClickTimer);
      singleClickTimer = undefined;
    }

    function disarmObsidianOpen() {
      obsArmed = false;
      clearTimeout(obsArmTimer);
      obsArmTimer = undefined;
    }

    function updateReelRTip() {
      if (!el.reelR) return;
      if (obsidianNote) {
        const target = obsidianHeading ? `${obsidianNote} #${obsidianHeading}` : obsidianNote;
        setTip(el.reelR, `Click: "${target}" · 2×: Edit · Hold: Jam · Swipe ↑: Presence`);
      } else {
        setTip(el.reelR, 'Click: Obsidian · 2×: Set Note · Hold: Jam · Swipe ↑: Presence');
      }
    }

    function getObsidianConfig() {
      if (obsidianNote) return obsidianHeading ? { note: obsidianNote, heading: obsidianHeading } : { note: obsidianNote };
      if (obsExplicitEmpty) return { empty: true };
      return null;
    }

    function loadObsidianConfig() {
      const fromState = ctx.state?.obsidian;
      const fromPrefs = prefsKey ? storage.getJson(prefsKey)?.obsidian : null;
      const fromLegacy = storageKey ? storage.getJson(storageKey) : null;
      const raw = isObj(fromState) ? fromState : (isObj(fromPrefs) ? fromPrefs : fromLegacy);
      if (isObj(raw)) {
        obsidianNote = typeof raw.note === 'string' ? raw.note.trim() : '';
        obsidianHeading = typeof raw.heading === 'string' ? raw.heading.trim().replace(/^#+\s*/, '') : '';
        obsExplicitEmpty = Boolean(!obsidianNote && raw.empty);
      } else {
        obsidianNote = '';
        obsidianHeading = '';
        obsExplicitEmpty = false;
      }
      if (ctx.state) ctx.state.obsidian = getObsidianConfig();
      updateReelRTip();
    }

    /**
     * @param {string} note
     * @param {string} [heading]
     * @param {{ explicit?: boolean }} [opts]
     */
    function saveObsidianConfig(note, heading = '', opts = {}) {
      clearSingleClickTimer();
      disarmObsidianOpen();
      obsidianNote = String(note || '').trim();
      obsidianHeading = String(heading || '').trim().replace(/^#+\s*/, '');
      obsExplicitEmpty = Boolean(!obsidianNote && opts?.explicit);
      const next = getObsidianConfig();
      if (ctx.state) ctx.state.obsidian = next;
      if (ctx.library?.buildPrefsObject) {
        ctx.library.savePrefs();
      } else if (prefsKey) {
        const prev = isObj(storage.getJson(prefsKey)) ? { ...storage.getJson(prefsKey) } : {};
        if (next) prev.obsidian = next;
        else delete prev.obsidian;
        if (Object.keys(prev).length) storage.setJson(prefsKey, prev);
        else storage.del(prefsKey);
        if (storageKey) storage.del(storageKey);
      } else if (storageKey) {
        if (next) storage.setJson(storageKey, next);
        else storage.del(storageKey);
      }
      updateReelRTip();
    }

    function openObsidianModal() {
      if (!el.obsPopup) return;
      clearSingleClickTimer();
      disarmObsidianOpen();
      setSheets(false, false);
      if (el.obsNoteInput) el.obsNoteInput.value = obsidianNote;
      if (el.obsHeadingInput) el.obsHeadingInput.value = obsidianHeading;
      el.obsPopup.classList.add('open');
      el.playerSheet?.classList.add('covered');
      window.setTimeout(() => el.obsNoteInput?.focus(), 0);
    }

    function closeObsidianModal() {
      el.obsPopup?.classList.remove('open');
      if (!el.plSheet.classList.contains('open')
        && !el.aboutSheet.classList.contains('open')) {
        el.playerSheet?.classList.remove('covered');
      }
    }

    function openObsidianNote() {
      const isCleanMode = Boolean(ctx.state?.appClean || el.playerCard?.classList?.contains?.('app-clean'));
      if (!obsidianNote && !obsArmed && !obsExplicitEmpty && !isCleanMode) {
        obsArmed = true;
        showToast('Click again to open Obsidian · Double-click to set note');
        clearTimeout(obsArmTimer);
        obsArmTimer = window.setTimeout(disarmObsidianOpen, 2500);
        return '';
      }
      disarmObsidianOpen();
      const url = buildObsidianOpenUrl(obsidianNote, obsidianHeading);
      const a = document.createElement('a');
      a.href = url;
      if (typeof a.click === 'function') a.click();
      return url;
    }

    function bindEvents() {
      bindHoldAction(el.reelR, {
        delayMs: 400,
        holdClass: false,
        onClick: () => {
          if (singleClickTimer !== undefined) {
            clearSingleClickTimer();
            openObsidianModal();
            return;
          }
          singleClickTimer = window.setTimeout(() => {
            singleClickTimer = undefined;
            openObsidianNote();
          }, DOUBLE_TAP_MS);
        },
        onHold: () => {
          clearSingleClickTimer();
          disarmObsidianOpen();
          ctx.jam?.open?.();
        },
        onSwipeUp: () => {
          clearSingleClickTimer();
          disarmObsidianOpen();
          ctx.tapper?.toggleWidget?.();
        }
      });
      el.obsCloseBtn?.addEventListener('click', closeObsidianModal);
      el.obsCancelBtn?.addEventListener('click', closeObsidianModal);
      el.obsForm?.addEventListener('submit', (e) => {
        e.preventDefault();
        saveObsidianConfig(el.obsNoteInput?.value || '', el.obsHeadingInput?.value || '', { explicit: true });
        closeObsidianModal();
      });
    }

    return {
      buildObsidianOpenUrl,
      getObsidianConfig,
      loadObsidianConfig,
      saveObsidianConfig,
      openObsidianModal,
      closeObsidianModal,
      openObsidianNote,
      bindEvents
    };
  }

  ns.obsidian = {
    buildObsidianOpenUrl,
    createObsidianController
  };
})();
