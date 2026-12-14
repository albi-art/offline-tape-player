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
    const setSheets = (/** @type {boolean} */ plOpen, /** @type {boolean} */ abOpen) => ctx.setSheets(plOpen, abOpen);
    let obsidianNote = '';
    let obsidianHeading = '';
    let obsArmed = false;
    /** @type {number | undefined} */
    let obsArmTimer;

    function disarmObsidianOpen() {
      obsArmed = false;
      clearTimeout(obsArmTimer);
      obsArmTimer = undefined;
    }

    function updateReelRTip() {
      if (!el.reelR) return;
      if (obsidianNote) {
        const target = obsidianHeading ? `${obsidianNote} #${obsidianHeading}` : obsidianNote;
        setTip(el.reelR, `Click: Open "${target}" · Hold: Edit`);
      } else {
        setTip(el.reelR, 'Click ×2: Open Obsidian · Hold: Set Note');
      }
    }

    function loadObsidianConfig() {
      const raw = storage.getJson(storageKey);
      if (isObj(raw)) {
        obsidianNote = typeof raw.note === 'string' ? raw.note.trim() : '';
        obsidianHeading = typeof raw.heading === 'string' ? raw.heading.trim().replace(/^#+\s*/, '') : '';
      } else {
        obsidianNote = '';
        obsidianHeading = '';
      }
      updateReelRTip();
    }

    /**
     * @param {string} note
     * @param {string} [heading]
     */
    function saveObsidianConfig(note, heading = '') {
      disarmObsidianOpen();
      obsidianNote = String(note || '').trim();
      obsidianHeading = String(heading || '').trim().replace(/^#+\s*/, '');
      if (obsidianNote) {
        storage.setJson(storageKey, { note: obsidianNote, heading: obsidianHeading });
      } else {
        storage.del(storageKey);
      }
      updateReelRTip();
    }

    function openObsidianModal() {
      if (!el.obsPopup) return;
      disarmObsidianOpen();
      setSheets(false, false);
      el.weatherPopup?.classList.remove('open');
      if (el.obsNoteInput) el.obsNoteInput.value = obsidianNote;
      if (el.obsHeadingInput) el.obsHeadingInput.value = obsidianHeading;
      el.obsPopup.classList.add('open');
      el.playerSheet?.classList.add('covered');
      window.setTimeout(() => el.obsNoteInput?.focus(), 0);
    }

    function closeObsidianModal() {
      el.obsPopup?.classList.remove('open');
      if (!el.plSheet.classList.contains('open')
        && !el.aboutSheet.classList.contains('open')
        && !el.weatherPopup?.classList.contains('open')) {
        el.playerSheet?.classList.remove('covered');
      }
    }

    function openObsidianNote() {
      if (!obsidianNote && !obsArmed) {
        obsArmed = true;
        showToast('Click again to open Obsidian · Hold to set note');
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
        onClick: () => openObsidianNote(),
        onHold: () => openObsidianModal()
      });
      el.obsCloseBtn?.addEventListener('click', closeObsidianModal);
      el.obsCancelBtn?.addEventListener('click', closeObsidianModal);
      el.obsForm?.addEventListener('submit', (e) => {
        e.preventDefault();
        saveObsidianConfig(el.obsNoteInput?.value || '', el.obsHeadingInput?.value || '');
        closeObsidianModal();
      });
    }

    return {
      buildObsidianOpenUrl,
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
