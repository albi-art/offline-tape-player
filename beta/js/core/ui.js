// @ts-check
(() => {
  'use strict';

  const ns = /** @type {any} */ (window).TapeBeta = /** @type {any} */ (window).TapeBeta || {};
  const { closestEl, clamp } = ns.utils;

  /**
   * @param {EventTarget | null} node
   * @param {{ onClick?: (e: MouseEvent) => void, onHold: () => void, holdClass?: boolean, canHold?: () => boolean, match?: (e: Event) => boolean, delayMs?: number }} opts
   */
  function bindHoldAction(node, { onClick, onHold, holdClass = true, canHold, match, delayMs = 280 }) {
    if (!node) return;
    const htmlNode = node instanceof Element ? node : null;
    /** @type {number | undefined} */
    let timer;
    let suppressClick = false;
    const cancel = () => {
      clearTimeout(timer);
      timer = undefined;
      if (holdClass && htmlNode) htmlNode.classList.remove('holding');
    };
    node.addEventListener('pointerdown', (ev) => {
      const e = /** @type {PointerEvent} */ (ev);
      if (e.button || (canHold && !canHold()) || (match && !match(e))) return;
      suppressClick = false;
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = undefined;
        suppressClick = true;
        if (holdClass && htmlNode) htmlNode.classList.remove('holding');
        onHold();
      }, delayMs);
      if (holdClass && htmlNode) htmlNode.classList.add('holding');
    });
    node.addEventListener('pointerup', () => {
      cancel();
      if (suppressClick) setTimeout(() => { suppressClick = false; }, 0);
    });
    const abort = () => { cancel(); suppressClick = false; };
    node.addEventListener('pointerleave', abort);
    node.addEventListener('pointercancel', abort);
    node.addEventListener('contextmenu', (e) => { if (!match || match(e)) e.preventDefault(); });
    if (onClick) {
      node.addEventListener('click', (ev) => {
        if (suppressClick) { suppressClick = false; return; }
        if (match && !match(ev)) return;
        onClick(/** @type {MouseEvent} */ (ev));
      });
    }
  }

  /**
   * @param {EventTarget} target
   * @param {(steps: number) => void} onStep
   * @param {(e: WheelEvent) => boolean} [guard]
   */
  function bindWheelSteps(target, onStep, guard) {
    let acc = 0;
    target.addEventListener('wheel', (ev) => {
      const e = /** @type {WheelEvent} */ (ev);
      if (guard && !guard(e)) return;
      e.preventDefault();
      const dy = e.deltaMode === 1 ? e.deltaY * 24 : (e.deltaMode === 2 ? e.deltaY * 120 : e.deltaY);
      if ((acc > 0 && dy < 0) || (acc < 0 && dy > 0)) acc = 0;
      acc += dy;
      const steps = Math.trunc(acc / 24);
      if (steps) { acc -= steps * 24; onStep(steps); }
    }, { passive: false });
  }

  /**
   * @param {HTMLElement | null} toastEl
   * @param {{ recallDotEl?: HTMLElement | null, canShowRecallDot?: (() => boolean) | null, recallWindowMs?: number, replayDurationMs?: number }} [opts]
   */
  function createToast(toastEl, opts = {}) {
    const { recallDotEl = null, canShowRecallDot = null, recallWindowMs = 30000, replayDurationMs = 3200 } = opts;
    const RECALL_HISTORY_MAX = 5;
    /** @type {number | undefined} */
    let toastTimer;
    /** @type {number | undefined} */
    let pendingSliderTimer;
    /** @type {number | undefined} */
    let ttsHideTimer;
    /** @type {number | undefined} */
    let recallDotTimer;
    /** @type {Array<{ msg: string, ts: number }>} */
    const recallHistory = [];
    let recallCursor = -1;
    let recallDotUntil = 0;
    let pendingRecallDot = false;
    let replayActive = false;
    let noticeUntil = 0;

    /** @param {number} elapsedMs */
    const formatRecallAge = (elapsedMs) => {
      if (elapsedMs < 10000) return 'just now';
      if (elapsedMs < 60000) return `${Math.floor(elapsedMs / 1000)}s ago`;
      const mins = Math.floor(elapsedMs / 60000);
      if (mins < 60) return `${mins}m ago`;
      const h = Math.floor(mins / 60);
      const m = mins % 60;
      return m > 0 ? `${h}h${m}m ago` : `${h}h ago`;
    };

    /** @param {boolean} [clearDeadline] */
    function hideRecallDot(clearDeadline = true) {
      clearTimeout(recallDotTimer);
      recallDotTimer = undefined;
      if (clearDeadline) {
        recallDotUntil = 0;
        pendingRecallDot = false;
      }
      if (!recallDotEl) return;
      recallDotEl.classList?.remove('show');
      recallDotEl.setAttribute?.('aria-hidden', 'true');
    }

    /** @param {number} [durationMs] */
    function showRecallDot(durationMs = recallWindowMs) {
      if (!recallDotEl || !recallHistory.length) return;
      if (canShowRecallDot && !canShowRecallDot()) {
        hideRecallDot(false);
        return;
      }
      const waitMs = Math.max(100, Number(durationMs) || recallWindowMs);
      clearTimeout(recallDotTimer);
      recallDotUntil = Date.now() + waitMs;
      recallDotEl.classList?.add('show');
      recallDotEl.setAttribute?.('aria-hidden', 'false');
      recallDotTimer = window.setTimeout(() => hideRecallDot(true), waitMs);
    }

    function onToastHostVisible() {
      if (!pendingRecallDot || !recallHistory.length) return;
      pendingRecallDot = false;
      if (!toastEl?.classList?.contains('show')) showRecallDot(recallWindowMs);
      else recallDotUntil = Date.now() + recallWindowMs;
    }

    /** @type {(() => void) | null} */
    let cleanupPromptMenu = null;
    const clearPromptMenu = () => {
      if (!cleanupPromptMenu) return;
      const fn = cleanupPromptMenu;
      cleanupPromptMenu = null;
      fn();
    };
    const BOOKMARK_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4h12a1 1 0 0 1 1 1v15l-7-4-7 4V5a1 1 0 0 1 1-1z"/></svg>';
    const TRASH_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>';
    const TTS_PLAY_SVG = '<svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><path d="M5.2 3.4c0-.72.78-1.16 1.4-.8l9.8 5.6c.62.36.62 1.24 0 1.6l-9.8 5.6c-.62.36-1.4-.08-1.4-.8V3.4z"/></svg>';
    const TTS_PAUSE_SVG = '<svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><rect x="4.5" y="3.5" width="3.8" height="13" rx="1.1"/><rect x="11.7" y="3.5" width="3.8" height="13" rx="1.1"/></svg>';
    /** @type {{ row: HTMLElement, meta: HTMLButtonElement, preview: HTMLSpanElement, prevBtn: HTMLButtonElement, toggleBtn: HTMLButtonElement, playIcon: HTMLSpanElement, pauseIcon: HTMLSpanElement, nextBtn: HTMLButtonElement, stopBtn: HTMLButtonElement } | null} */
    let ttsDom = null;
    /** @type {{ onPrev?: () => void, onToggle?: () => void, onNext?: () => void, onRate?: () => void, onStop?: () => void }} */
    let ttsHandlers = {};
    /**
     * @param {string} msg
     * @param {number} [durationMs]
     * @param {{ isReplay?: boolean, recallable?: boolean }} [toastOpts]
     */
    function showToast(msg, durationMs = 1500, { isReplay = false, recallable = false } = {}) {
      if (!toastEl) return;
      const text = String(msg ?? '');
      if (!isReplay && recallable && text) {
        recallHistory.push({ msg: text, ts: Date.now() });
        if (recallHistory.length > RECALL_HISTORY_MAX) recallHistory.shift();
        recallCursor = -1;
        if (typeof document !== 'undefined' && document.hidden) pendingRecallDot = true;
      }
      if (!isReplay) replayActive = false;
      hideRecallDot(Boolean(isReplay || recallable));
      clearPromptMenu();
      clearTimeout(ttsHideTimer);
      ttsHideTimer = undefined;
      ttsDom = null;
      toastEl.onclick = null;
      toastEl.classList.remove('interactive', 'toast-timer-note', 'toast-timer-prompt', 'has-saved-notes', 'note-menu-open', 'toast-tts', 'tts-clean');
      toastEl.textContent = text;
      toastEl.classList.add('show');
      clearTimeout(toastTimer);
      noticeUntil = Date.now() + durationMs;
      toastTimer = window.setTimeout(() => {
        toastEl.classList.remove('show');
        replayActive = false;
        if (recallable && text) {
          if (typeof document !== 'undefined' && document.hidden) pendingRecallDot = true;
          else showRecallDot(recallWindowMs);
        } else if (!isReplay && recallDotUntil > Date.now()) {
          showRecallDot(recallDotUntil - Date.now());
        }
      }, durationMs);
    }

    function replayLastToast() {
      if (!recallHistory.length) return false;
      if (toastEl?.classList?.contains('interactive') && toastEl.classList.contains('show')) return false;
      if (replayActive && toastEl?.classList?.contains('show') && recallHistory.length > 1) {
        recallCursor = (recallCursor + 1) % recallHistory.length;
      } else {
        recallCursor = 0;
      }
      const entry = recallHistory[recallHistory.length - 1 - recallCursor];
      const label = `${formatRecallAge(Math.max(0, Date.now() - entry.ts))}: ${entry.msg}`;
      hideRecallDot(true);
      replayActive = true;
      showToast(label, replayDurationMs, { isReplay: true });
      return true;
    }

    recallDotEl?.addEventListener?.('click', (e) => {
      e.stopPropagation();
      replayLastToast();
    });

    /**
     * @param {{ label: string, onNudge: (deltaMs: number) => void, onReset?: () => void, getLabel?: () => string, getValue?: () => number, minValue?: number, maxValue?: number, durationMs?: number, deferWhileToast?: boolean, shouldShow?: () => boolean }} opts
     */
    function showSliderToast(opts) {
      if (!toastEl) return;
      clearTimeout(pendingSliderTimer);
      if (opts.deferWhileToast && noticeUntil > Date.now()) {
        pendingSliderTimer = window.setTimeout(() => {
          if (!opts.shouldShow || opts.shouldShow()) showSliderToast(opts);
        }, noticeUntil - Date.now());
        return;
      }
      replayActive = false;
      hideRecallDot(false);
      const { label, onNudge, onReset, getLabel, getValue, minValue = -2000, maxValue = 2000, durationMs = 4000 } = opts;
      noticeUntil = 0;
      const labelBtn = document.createElement('button');
      labelBtn.type = 'button';
      labelBtn.className = 'toast-step-label';
      labelBtn.textContent = label;
      if (onReset) {
        labelBtn.setAttribute('aria-label', 'Reset offset');
        labelBtn.onclick = (e) => { e.stopPropagation(); onReset(); };
      }

      const control = document.createElement('div');
      control.className = 'toast-radio-control';
      const rangeWrap = document.createElement('div');
      rangeWrap.className = 'toast-radio-range-wrap';
      const plusLabel = document.createElement('span');
      plusLabel.className = 'toast-radio-end';
      plusLabel.textContent = '−';
      plusLabel.setAttribute('aria-hidden', 'true');
      const range = document.createElement('input');
      range.type = 'range';
      range.className = 'toast-radio-range';
      range.min = String(minValue);
      range.max = String(maxValue);
      range.step = '50';
      range.setAttribute('aria-label', 'Radio delay');
      const centerMark = document.createElement('span');
      centerMark.className = 'toast-radio-center';
      centerMark.setAttribute('aria-hidden', 'true');
      const minusLabel = document.createElement('span');
      minusLabel.className = 'toast-radio-end';
      minusLabel.textContent = '+';
      minusLabel.setAttribute('aria-hidden', 'true');

      const update = () => {
        if (getLabel) labelBtn.textContent = getLabel();
        if (getValue) {
          const value = clamp(Number(getValue()) || 0, minValue, maxValue);
          range.value = String(value);
          range.setAttribute('aria-valuetext', `${value > 0 ? '+' : ''}${value}ms`);
        }
      };
      update();

      const refreshTimer = () => {
        clearTimeout(toastTimer);
        toastTimer = window.setTimeout(() => toastEl.classList.remove('show', 'interactive'), durationMs);
      };
      range.addEventListener('input', () => {
        const nextOffset = Number(range.value);
        onNudge(nextOffset - (Number(getValue?.()) || 0));
        update();
        refreshTimer();
      });

      rangeWrap.append(plusLabel, range, centerMark, minusLabel);
      control.append(labelBtn, rangeWrap);
      toastEl.replaceChildren(control);
      clearPromptMenu();
      clearTimeout(ttsHideTimer);
      ttsHideTimer = undefined;
      ttsDom = null;
      toastEl.onclick = null;
      toastEl.classList.remove('toast-timer-note', 'toast-timer-prompt', 'has-saved-notes', 'note-menu-open', 'toast-tts', 'tts-clean');
      toastEl.classList.add('interactive', 'show');
      refreshTimer();
    }

    /**
     * Interactive timer toast with a `+ note` / `edit` prompt, save toggle, delete button, and upward saved-notes menu.
     * @param {{ label: string, note?: string, maxLen?: number, promptDurationMs?: number, editDurationMs?: number, savedNotes?: string[], isSaved?: boolean, onToggleSave?: (note: string) => boolean, onDeleteSaved?: (note: string) => string[] | void, onOpenEditor?: () => void, onSave?: (note: string) => void, onClear?: () => void }} opts
     */
    function showTimerNoteToast(opts) {
      if (!toastEl) return;
      replayActive = false;
      hideRecallDot(false);
      clearPromptMenu();
      clearTimeout(pendingSliderTimer);
      clearTimeout(toastTimer);
      clearTimeout(ttsHideTimer);
      ttsHideTimer = undefined;
      noticeUntil = 0;

      const {
        label,
        note = '',
        maxLen = 60,
        promptDurationMs = 6000,
        editDurationMs = 10000,
        savedNotes = [],
        isSaved = false,
        onToggleSave,
        onDeleteSaved,
        onOpenEditor,
        onSave,
        onClear
      } = opts;

      /** @param {string} str */
      const trimAtWord = (str) => {
        if (str.length <= maxLen) return str;
        const cut = str.slice(0, maxLen);
        const nextChar = str[maxLen];
        if (nextChar && nextChar !== ' ') {
          const sp = cut.lastIndexOf(' ');
          if (sp >= Math.floor(maxLen * 0.5)) return cut.slice(0, sp);
        }
        return cut;
      };
      /** @param {string} raw */
      const clampNote = (raw) => trimAtWord(String(raw || '').replace(/\s+/g, ' ').trimStart());
      /** @param {string} raw */
      const finalizeNote = (raw) => trimAtWord(String(raw || '').replace(/\s+/g, ' ').trim()).trim();

      const hideInteractiveToast = () => {
        replayActive = false;
        hideRecallDot(false);
        clearPromptMenu();
        clearTimeout(toastTimer);
        toastTimer = undefined;
        ttsDom = null;
        toastEl.onclick = null;
        toastEl.classList.remove('show', 'interactive', 'toast-timer-note', 'toast-timer-prompt', 'has-saved-notes', 'note-menu-open', 'toast-tts', 'tts-clean');
      };

      const renderEditor = () => {
        clearPromptMenu();
        clearTimeout(toastTimer);
        ttsDom = null;
        toastEl.onclick = null;
        toastEl.classList.remove('toast-timer-prompt', 'has-saved-notes', 'note-menu-open', 'toast-tts', 'tts-clean');
        const row = document.createElement('div');
        row.className = 'toast-note-row editing';

        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'toast-note-input';
        input.maxLength = maxLen;
        input.placeholder = 'reminder...';
        input.autocomplete = 'off';
        input.setAttribute('aria-label', 'Voice reminder text');
        input.value = clampNote(note);

        const okBtn = document.createElement('button');
        okBtn.type = 'button';
        okBtn.className = 'toast-note-btn primary';
        okBtn.textContent = 'ok';
        okBtn.setAttribute('aria-label', 'Save reminder');

        let settled = false;
        /** @param {string} val */
        const commit = (val) => {
          if (settled) return;
          settled = true;
          hideInteractiveToast();
          onSave?.(val);
        };
        const cancel = () => {
          if (settled) return;
          settled = true;
          hideInteractiveToast();
        };
        const refreshEditTimer = () => {
          clearTimeout(toastTimer);
          toastTimer = window.setTimeout(() => {
            if (settled) return;
            const next = finalizeNote(input.value);
            if (next) commit(next);
            else cancel();
          }, editDurationMs);
        };

        input.addEventListener('input', () => {
          const clamped = clampNote(input.value);
          if (input.value !== clamped) input.value = clamped;
          refreshEditTimer();
        });
        input.addEventListener('keydown', (e) => {
          e.stopPropagation();
          refreshEditTimer();
          if (e.key === 'Enter') {
            e.preventDefault();
            commit(finalizeNote(input.value));
          } else if (e.key === 'Escape') {
            e.preventDefault();
            cancel();
          }
        });
        input.addEventListener('blur', () => {
          if (settled) return;
          const next = finalizeNote(input.value);
          if (next && next !== finalizeNote(note)) commit(next);
          else if (next) commit(next);
          else cancel();
        });

        okBtn.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          e.stopPropagation();
        });
        okBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          commit(finalizeNote(input.value));
        });

        row.addEventListener('pointerdown', (e) => e.stopPropagation());
        row.addEventListener('click', (e) => e.stopPropagation());

        row.append(input, okBtn);
        toastEl.replaceChildren(row);
        toastEl.classList.add('interactive', 'toast-timer-note', 'show');
        refreshEditTimer();
        try {
          input.focus();
          if (note) input.select?.();
        } catch {}
      };

      const renderPrompt = () => {
        ttsDom = null;
        let currentSaved = Array.isArray(savedNotes) ? savedNotes.slice(0, 5) : [];
        let savedFlag = Boolean(isSaved);
        let menuOpen = false;
        let holdId = -1;
        let startY = 0;
        let movedToMenu = false;
        let suppressClick = false;
        /** @type {number | undefined} */
        let holdTimer;
        /** @type {HTMLElement | null} */
        let hovOpt = null;
        /** @type {HTMLElement | null} */
        let hovDel = null;

        const row = document.createElement('div');
        row.className = 'toast-note-row';

        const summary = document.createElement('span');
        summary.className = 'toast-note-summary';
        summary.textContent = note ? `${label} · ${note}` : label;

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'toast-note-btn';
        btn.textContent = note ? 'edit' : '+ note';
        btn.setAttribute('aria-label', note ? 'Edit reminder' : 'Add voice reminder');

        /** @type {HTMLButtonElement | null} */
        let saveBtn = null;

        const menuEl = document.createElement('div');
        menuEl.className = 'toast-note-menu';
        menuEl.setAttribute('role', 'menu');
        menuEl.setAttribute('aria-label', 'Saved reminders');

        const restartPromptTimer = () => {
          clearTimeout(toastTimer);
          toastTimer = window.setTimeout(hideInteractiveToast, promptDurationMs);
        };

        const closeMenu = () => {
          menuOpen = false;
          menuEl.classList.remove('open');
          toastEl.classList.remove('note-menu-open');
          row.classList.remove('holding');
          hovOpt?.classList.remove('hover-opt');
          hovOpt = null;
          hovDel?.classList.remove('hover-del');
          hovDel = null;
        };

        const openMenu = () => {
          if (!currentSaved.length) return;
          menuOpen = true;
          clearTimeout(toastTimer);
          toastTimer = undefined;
          menuEl.classList.add('open');
          toastEl.classList.add('note-menu-open');
          row.classList.add('holding');
        };

        /** @param {string} txt */
        const deleteSavedNote = (txt) => {
          const updated = onDeleteSaved?.(txt);
          if (Array.isArray(updated)) {
            currentSaved = updated.slice(0, 5);
          } else {
            const key = txt.toLowerCase();
            currentSaved = currentSaved.filter((item) => item.toLowerCase() !== key);
          }
          if (note && note.toLowerCase() === txt.toLowerCase() && saveBtn) {
            savedFlag = false;
            saveBtn.classList.remove('saved');
            saveBtn.setAttribute('aria-pressed', 'false');
            saveBtn.setAttribute('aria-label', 'Save reminder');
          }
          syncMenuRows();
          if (!currentSaved.length) {
            closeMenu();
            restartPromptTimer();
          }
        };

        const syncMenuRows = () => {
          toastEl.classList.toggle('has-saved-notes', currentSaved.length > 0);
          /** @type {HTMLElement[]} */
          const items = [];
          for (const txt of currentSaved) {
            const opt = document.createElement('div');
            opt.className = 'toast-note-opt';
            opt.setAttribute('role', 'menuitem');
            opt.setAttribute('data-note', txt);

            const txtSpan = document.createElement('span');
            txtSpan.className = 'toast-note-opt-text';
            txtSpan.textContent = txt;

            const delBtn = document.createElement('button');
            delBtn.type = 'button';
            delBtn.className = 'toast-note-del';
            delBtn.textContent = '×';
            delBtn.setAttribute('data-note', txt);
            delBtn.setAttribute('aria-label', 'Delete saved reminder');
            delBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
            delBtn.addEventListener('click', (e) => {
              e.stopPropagation();
              deleteSavedNote(txt);
            });

            opt.addEventListener('click', (e) => {
              e.stopPropagation();
              hideInteractiveToast();
              onSave?.(txt);
            });
            opt.append(txtSpan, delBtn);
            items.push(opt);
          }
          menuEl.replaceChildren(...items);
        };

        /** @param {PointerEvent} e */
        const targetAt = (e) => {
          const hit = typeof document.elementFromPoint === 'function'
            ? document.elementFromPoint(e.clientX, e.clientY)
            : null;
          if (!hit) return { opt: null, del: null };
          const del = closestEl(hit, '.toast-note-del');
          if (del && (!menuEl.contains || menuEl.contains(del))) return { opt: null, del };
          const opt = closestEl(hit, '.toast-note-opt');
          return { opt: opt && (!menuEl.contains || menuEl.contains(opt)) ? opt : null, del: null };
        };

        /** @param {PointerEvent} e */
        const onRowPointerDown = (e) => {
          if (e.pointerType === 'mouse' && e.button !== 0) return;
          if (closestEl(e.target, '.toast-note-menu, .toast-note-save-btn, .toast-note-clear-btn')) return;
          e.stopPropagation();
          if (!currentSaved.length) return;
          holdId = e.pointerId;
          startY = e.clientY;
          movedToMenu = false;
          suppressClick = false;
          try { row.setPointerCapture?.(e.pointerId); } catch {}
          clearTimeout(holdTimer);
          holdTimer = window.setTimeout(() => {
            holdTimer = undefined;
            if (holdId !== e.pointerId) return;
            openMenu();
          }, 280);
        };

        /** @param {PointerEvent} e */
        const onWinPointerMove = (e) => {
          if (holdId === -1 || e.pointerId !== holdId) return;
          if (!menuOpen && (startY - e.clientY) >= 16) {
            clearTimeout(holdTimer);
            holdTimer = undefined;
            openMenu();
          }
          if (!menuOpen) return;
          const { opt, del } = targetAt(e);
          if (opt || del) movedToMenu = true;
          if (opt !== hovOpt) {
            hovOpt?.classList.remove('hover-opt');
            hovOpt = opt;
            hovOpt?.classList.add('hover-opt');
          }
          if (del !== hovDel) {
            hovDel?.classList.remove('hover-del');
            hovDel = del;
            hovDel?.classList.add('hover-del');
          }
        };

        /** @param {TouchEvent} e */
        const onWinTouchMove = (e) => {
          if (menuOpen && holdId !== -1) e.preventDefault();
        };

        /** @param {PointerEvent | null} e */
        const finishHold = (e) => {
          if (e && e.pointerId !== holdId) return;
          clearTimeout(holdTimer);
          holdTimer = undefined;
          const pid = holdId;
          holdId = -1;
          try { if (pid !== -1 && row.hasPointerCapture?.(pid)) row.releasePointerCapture(pid); } catch {}
          row.classList.remove('holding');
          hovOpt?.classList.remove('hover-opt');
          hovOpt = null;
          hovDel?.classList.remove('hover-del');
          hovDel = null;
          if (!menuOpen) return;
          suppressClick = true;
          window.setTimeout(() => { suppressClick = false; }, 0);
          if (!e) {
            closeMenu();
            restartPromptTimer();
            return;
          }
          const { opt: pickedOpt, del: pickedDel } = targetAt(e);
          if (pickedDel) {
            const val = pickedDel.getAttribute('data-note') || '';
            if (val) deleteSavedNote(val);
          } else if (pickedOpt) {
            const val = pickedOpt.getAttribute('data-note') || '';
            hideInteractiveToast();
            if (val) onSave?.(val);
          } else if (movedToMenu && !closestEl(typeof document.elementFromPoint === 'function' ? document.elementFromPoint(e.clientX, e.clientY) : null, '.toast-timer-note')) {
            closeMenu();
            restartPromptTimer();
          }
          movedToMenu = false;
        };

        /** @param {PointerEvent} e */
        const onWinPointerUp = (e) => finishHold(e);
        /** @param {PointerEvent} e */
        const onWinPointerCancel = (e) => { if (e.pointerId === holdId) finishHold(null); };
        /** @param {PointerEvent} e */
        const onDocPointerDown = (e) => {
          if (!menuOpen) return;
          if (toastEl.contains?.(/** @type {any} */ (e.target))) return;
          hideInteractiveToast();
        };

        cleanupPromptMenu = () => {
          clearTimeout(holdTimer);
          holdTimer = undefined;
          window.removeEventListener?.('pointermove', onWinPointerMove);
          window.removeEventListener?.('touchmove', onWinTouchMove);
          window.removeEventListener?.('pointerup', onWinPointerUp);
          window.removeEventListener?.('pointercancel', onWinPointerCancel);
          document.removeEventListener?.('pointerdown', onDocPointerDown);
        };

        window.addEventListener?.('pointermove', onWinPointerMove);
        window.addEventListener?.('touchmove', onWinTouchMove, { passive: false });
        window.addEventListener?.('pointerup', onWinPointerUp);
        window.addEventListener?.('pointercancel', onWinPointerCancel);
        document.addEventListener?.('pointerdown', onDocPointerDown);

        let opened = false;
        const openEditor = (/** @type {Event} */ e) => {
          e.stopPropagation();
          if (opened || suppressClick || menuOpen) return;
          opened = true;
          toastEl.onclick = null;
          toastEl.classList.remove('toast-timer-prompt');
          onOpenEditor?.();
          renderEditor();
        };

        btn.addEventListener('click', openEditor);
        row.addEventListener('click', openEditor);
        toastEl.onclick = openEditor;
        row.addEventListener('pointerdown', onRowPointerDown);
        menuEl.addEventListener('pointerdown', (e) => e.stopPropagation());
        menuEl.addEventListener('click', (e) => e.stopPropagation());

        row.append(summary, btn);
        if (note && onToggleSave) {
          saveBtn = document.createElement('button');
          saveBtn.type = 'button';
          saveBtn.className = savedFlag ? 'toast-note-save-btn saved' : 'toast-note-save-btn';
          saveBtn.innerHTML = BOOKMARK_SVG;
          saveBtn.setAttribute('aria-pressed', String(savedFlag));
          saveBtn.setAttribute('aria-label', savedFlag ? 'Remove from saved reminders' : 'Save reminder');
          saveBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
          saveBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            savedFlag = Boolean(onToggleSave(note));
            if (saveBtn) {
              saveBtn.classList.toggle('saved', savedFlag);
              saveBtn.setAttribute('aria-pressed', String(savedFlag));
              saveBtn.setAttribute('aria-label', savedFlag ? 'Remove from saved reminders' : 'Save reminder');
            }
            const key = note.toLowerCase();
            currentSaved = currentSaved.filter((item) => item.toLowerCase() !== key);
            if (savedFlag) currentSaved = [note, ...currentSaved].slice(0, 5);
            syncMenuRows();
            if (!menuOpen) restartPromptTimer();
          });
          row.append(saveBtn);
        }
        if (note) {
          const clearBtn = document.createElement('button');
          clearBtn.type = 'button';
          clearBtn.className = 'toast-note-clear-btn';
          clearBtn.innerHTML = TRASH_SVG;
          clearBtn.setAttribute('aria-label', 'Delete reminder');
          clearBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
          clearBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            hideInteractiveToast();
            if (onClear) onClear();
            else onSave?.('');
          });
          row.append(clearBtn);
        }

        syncMenuRows();
        toastEl.replaceChildren(row, menuEl);
        toastEl.classList.add('interactive', 'toast-timer-note', 'toast-timer-prompt', 'show');
        restartPromptTimer();
      };

      renderPrompt();
    }

    /**
     * Interactive TTS reader toast with sentence progress, speed cycle, and playback controls.
     * Reuses DOM nodes in-place so toggling Clean Mode animates smoothly.
     * @param {{ index: number, total: number, text: string, paused: boolean, rate: number, clean?: boolean, onPrev: () => void, onToggle: () => void, onNext: () => void, onRate: () => void, onStop: () => void }} opts
     */
    function showTtsToast(opts) {
      if (!toastEl) return;
      replayActive = false;
      hideRecallDot(false);
      clearPromptMenu();
      clearTimeout(pendingSliderTimer);
      clearTimeout(toastTimer);
      clearTimeout(ttsHideTimer);
      ttsHideTimer = undefined;
      toastTimer = undefined;
      noticeUntil = 0;
      toastEl.onclick = null;

      const { index, total, text, paused, rate, clean = false, onPrev, onToggle, onNext, onRate, onStop } = opts;
      ttsHandlers = { onPrev, onToggle, onNext, onRate, onStop };

      const reuse = Boolean(ttsDom && toastEl.classList.contains('toast-tts') && toastEl.children?.[0] === ttsDom.row);
      if (!reuse) {
        const row = document.createElement('div');
        row.className = 'toast-tts-row';

        const meta = document.createElement('button');
        meta.type = 'button';
        meta.className = 'toast-tts-meta';
        meta.setAttribute('aria-label', 'Cycle speech rate');
        meta.addEventListener('click', (e) => { e.stopPropagation(); ttsHandlers.onRate?.(); });

        const preview = document.createElement('span');
        preview.className = 'toast-tts-text';

        const controls = document.createElement('div');
        controls.className = 'toast-tts-controls';

        /**
         * @param {string} glyph
         * @param {string} ariaLabel
         * @param {() => void} handler
         */
        const makeBtn = (glyph, ariaLabel, handler) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'toast-tts-btn';
          b.textContent = glyph;
          b.setAttribute('aria-label', ariaLabel);
          b.addEventListener('click', (e) => { e.stopPropagation(); if (!b.disabled) handler(); });
          return b;
        };

        const prevBtn = makeBtn('‹', 'Previous sentence', () => ttsHandlers.onPrev?.());
        const toggleBtn = makeBtn('', 'Pause reading', () => ttsHandlers.onToggle?.());
        toggleBtn.classList.add('toast-tts-toggle');
        const playIcon = document.createElement('span');
        playIcon.className = 'tts-ico tts-ico-play';
        playIcon.innerHTML = TTS_PLAY_SVG;
        playIcon.hidden = true;
        const pauseIcon = document.createElement('span');
        pauseIcon.className = 'tts-ico tts-ico-pause';
        pauseIcon.innerHTML = TTS_PAUSE_SVG;
        toggleBtn.append(playIcon, pauseIcon);
        const nextBtn = makeBtn('›', 'Next sentence', () => ttsHandlers.onNext?.());
        const stopBtn = makeBtn('×', 'Stop reading', () => ttsHandlers.onStop?.());

        controls.append(prevBtn, toggleBtn, nextBtn, stopBtn);
        row.append(meta, preview, controls);
        row.addEventListener('pointerdown', (e) => e.stopPropagation());
        row.addEventListener('click', (e) => e.stopPropagation());

        ttsDom = { row, meta, preview, prevBtn, toggleBtn, playIcon, pauseIcon, nextBtn, stopBtn };
        toastEl.replaceChildren(row);
      }

      if (ttsDom) {
        ttsDom.meta.textContent = rate !== 1 ? `${index + 1}/${total} ${rate}x` : `${index + 1}/${total}`;
        ttsDom.preview.textContent = text;
        ttsDom.preview.setAttribute('aria-hidden', String(Boolean(clean)));
        ttsDom.prevBtn.disabled = index <= 0;
        ttsDom.playIcon.hidden = !paused;
        ttsDom.pauseIcon.hidden = Boolean(paused);
        ttsDom.toggleBtn.classList.toggle('is-paused', Boolean(paused));
        ttsDom.toggleBtn.setAttribute('aria-label', paused ? 'Resume reading' : 'Pause reading');
        ttsDom.nextBtn.disabled = index >= total - 1;
      }

      toastEl.classList.remove('toast-timer-note', 'toast-timer-prompt', 'has-saved-notes', 'note-menu-open');
      toastEl.classList.toggle('tts-clean', Boolean(clean));
      toastEl.classList.add('interactive', 'toast-tts', 'show');
    }

    function hideTtsToast() {
      if (!toastEl?.classList?.contains('toast-tts')) return;
      replayActive = false;
      hideRecallDot(false);
      clearPromptMenu();
      clearTimeout(toastTimer);
      toastTimer = undefined;
      clearTimeout(ttsHideTimer);
      toastEl.onclick = null;
      toastEl.classList.remove('show');
      ttsHideTimer = window.setTimeout(() => {
        ttsHideTimer = undefined;
        if (toastEl.classList.contains('show')) return;
        ttsDom = null;
        toastEl.classList.remove('interactive', 'toast-tts', 'tts-clean');
      }, 300);
    }

    return { showToast, replayLastToast, hideRecallDot, onToastHostVisible, showSliderToast, showTimerNoteToast, showTtsToast, hideTtsToast };
  }

  /**
   * @param {HTMLElement | null} tooltipEl
   * @param {() => boolean} [isSuppressed]
   */
  function createTooltips(tooltipEl, isSuppressed) {
    /** @type {HTMLElement | null} */
    let activeTipTarget = null;
    /** @type {number | undefined} */
    let tipShowTimer;
    const TIP_DELAY_MS = 750;

    function hideTooltip() {
      clearTimeout(tipShowTimer);
      tipShowTimer = undefined;
      activeTipTarget = null;
      tooltipEl?.classList.remove('show');
    }

    /** @param {HTMLElement | null} target */
    function resolveTipText(target) {
      if (!target) return '';
      if ((target.classList?.contains('clock-crown') || target.classList?.contains('clock-pusher')) && !target.classList.contains('shown')) {
        return '';
      }
      if (isSuppressed?.()) return target.getAttribute('data-clean-tip') || '';
      return target.getAttribute('data-tip') || '';
    }

    /** @param {HTMLElement | null} target */
    function positionTooltip(target) {
      if (!tooltipEl || !target) { hideTooltip(); return; }
      const text = resolveTipText(target);
      if (!text) { hideTooltip(); return; }
      tooltipEl.textContent = text;
      const r = target.getBoundingClientRect();
      const tw = tooltipEl.offsetWidth;
      const th = tooltipEl.offsetHeight;
      const pad = 10;
      const left = clamp(r.left + r.width / 2 - tw / 2, pad, Math.max(pad, window.innerWidth - tw - pad));
      const aboveTop = r.top - th - 10;
      const top = aboveTop >= pad ? aboveTop : Math.min(window.innerHeight - th - pad, r.bottom + 10);
      tooltipEl.style.left = Math.round(left) + 'px';
      tooltipEl.style.top = Math.round(top) + 'px';
      tooltipEl.classList.add('show');
    }

    /** @param {HTMLElement | null} target */
    function scheduleTooltip(target) {
      clearTimeout(tipShowTimer);
      tipShowTimer = undefined;
      tooltipEl?.classList.remove('show');
      activeTipTarget = target;
      if (!resolveTipText(target)) return;
      tipShowTimer = window.setTimeout(() => {
        tipShowTimer = undefined;
        if (activeTipTarget === target && target.isConnected) positionTooltip(target);
      }, TIP_DELAY_MS);
    }

    /**
     * @param {HTMLElement | null} node
     * @param {string} text
     */
    function setTip(node, text) {
      if (!node) return;
      const val = String(text || '');
      if (val) node.setAttribute('data-tip', val);
      else node.removeAttribute('data-tip');
      if (activeTipTarget === node && tooltipEl?.classList.contains('show')) {
        if (resolveTipText(node)) positionTooltip(node);
        else hideTooltip();
      }
    }

    function bindTooltips() {
      document.addEventListener('pointerover', (e) => {
        if (e.pointerType === 'touch') return;
        const target = closestEl(e.target, '[data-tip]');
        if (!target) { if (activeTipTarget) hideTooltip(); return; }
        if (target === activeTipTarget) return;
        scheduleTooltip(target);
      });
      document.addEventListener('pointerout', (e) => {
        if (!activeTipTarget) return;
        const next = closestEl(e.relatedTarget, '[data-tip]');
        if (!next) hideTooltip();
        else if (next !== activeTipTarget) scheduleTooltip(next);
      });
      document.addEventListener('focusin', (e) => {
        const target = closestEl(e.target, '[data-tip]');
        if (target) scheduleTooltip(target);
      });
      document.addEventListener('focusout', hideTooltip);
      document.addEventListener('pointerdown', hideTooltip);
      window.addEventListener('scroll', hideTooltip, true);
      window.addEventListener('blur', hideTooltip);
    }

    return { setTip, hideTooltip, bindTooltips };
  }

  /**
   * @param {{ qrPopup: HTMLElement | null, qrCanvas: HTMLCanvasElement | null, qrLinkPreview: HTMLElement | null }} els
   */
  function createQrPopup({ qrPopup, qrCanvas, qrLinkPreview }) {
    let currentQrLink = '';

    /** @param {string} fullLink */
    function renderQrPopup(fullLink) {
      if (!qrPopup || !qrCanvas) return;
      currentQrLink = String(fullLink || '');
      const ctx = qrCanvas.getContext('2d');
      if (!ctx) return;

      const w = qrCanvas.width;
      const h = qrCanvas.height;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);

      const qrFactory = /** @type {any} */ (window).qrcode;
      if (typeof qrFactory === 'function') {
        try {
          const qr = qrFactory(0, 'L');
          qr.addData(currentQrLink);
          qr.make();
          const count = qr.getModuleCount();
          const quiet = 4;
          const cell = Math.max(1, Math.floor(w / (count + quiet * 2)));
          const pad = Math.floor((w - cell * count) / 2);
          ctx.fillStyle = '#000000';
          for (let r = 0; r < count; r++) {
            for (let c = 0; c < count; c++) {
              if (qr.isDark(r, c)) ctx.fillRect(pad + c * cell, pad + r * cell, cell, cell);
            }
          }
        } catch {
          ctx.fillStyle = '#181414';
          ctx.font = '12px ui-monospace, Menlo, monospace';
          ctx.textAlign = 'center';
          ctx.fillText('Link too long for QR', w / 2, h / 2);
        }
      } else {
        ctx.fillStyle = '#181414';
        ctx.font = '12px ui-monospace, Menlo, monospace';
        ctx.textAlign = 'center';
        ctx.fillText('QR script not loaded', w / 2, h / 2);
      }

      if (qrLinkPreview) qrLinkPreview.textContent = currentQrLink;
      qrPopup.classList.add('open');
    }

    function closeQrPopup() {
      qrPopup?.classList.remove('open');
    }

    return { renderQrPopup, closeQrPopup, getCurrentQrLink: () => currentQrLink };
  }

  /**
   * Reusable two-finger tap recognizer (touch start window, move tolerance, max duration).
   * @param {{ maxDurationMs?: number, maxMovePx?: number, onTrigger: () => void }} opts
   */
  function createTwoFingerTap({ maxDurationMs = 450, maxMovePx = 18, onTrigger }) {
    let active = false;
    let cancelled = false;
    let startMs = 0;
    /** @type {Map<number, { startX: number, startY: number }>} */
    const pointers = new Map();
    return {
      isActive: () => active,
      /** @param {number} id1 @param {number} x1 @param {number} y1 @param {number} id2 @param {number} x2 @param {number} y2 @param {number} [now] */
      start(id1, x1, y1, id2, x2, y2, now = performance.now()) {
        pointers.clear();
        pointers.set(id1, { startX: x1, startY: y1 });
        pointers.set(id2, { startX: x2, startY: y2 });
        active = true;
        cancelled = false;
        startMs = now;
      },
      /** @param {number} id @param {number} x @param {number} y */
      addExtra(id, x, y) {
        cancelled = true;
        pointers.set(id, { startX: x, startY: y });
      },
      /** @param {PointerEvent} e @returns {boolean} */
      onMove(e) {
        if (!active || !pointers.has(e.pointerId)) return false;
        const p = pointers.get(e.pointerId);
        if (p && Math.hypot((e.clientX || 0) - p.startX, (e.clientY || 0) - p.startY) > maxMovePx) {
          cancelled = true;
        }
        return true;
      },
      /** @param {PointerEvent} e @param {boolean} [isCancel] @returns {boolean} */
      finish(e, isCancel = false) {
        if (!active || !pointers.has(e.pointerId)) return false;
        if (isCancel) cancelled = true;
        pointers.delete(e.pointerId);
        if (pointers.size === 0) {
          const ok = !cancelled && (performance.now() - startMs) <= maxDurationMs;
          active = false;
          cancelled = false;
          if (ok) onTrigger();
        }
        return true;
      },
      reset() {
        active = false;
        cancelled = false;
        pointers.clear();
      }
    };
  }

  /**
   * Reusable long-press tracker with optional move cancellation and click suppression.
   * @param {{ delayMs: number, moveTolPx?: number, onHold: (pointerId: number) => void }} opts
   */
  function createHoldTracker({ delayMs, moveTolPx = 0, onHold }) {
    /** @type {number | undefined} */
    let timer;
    let pointerId = -1;
    let startX = 0;
    let startY = 0;
    let suppressed = false;
    function cancel() {
      if (timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
      }
      pointerId = -1;
    }
    return {
      isActive: () => pointerId !== -1,
      /** @param {number} id */
      isPointer: (id) => pointerId !== -1 && pointerId === id,
      getPointerId: () => pointerId,
      getStart: () => ({ x: startX, y: startY }),
      consumeSuppressed() {
        if (!suppressed) return false;
        suppressed = false;
        return true;
      },
      /** @param {PointerEvent} e @param {{ suppressClick?: boolean, delay?: number }} [opts2] */
      start(e, opts2 = {}) {
        cancel();
        pointerId = e.pointerId;
        startX = typeof e.clientX === 'number' ? e.clientX : 0;
        startY = typeof e.clientY === 'number' ? e.clientY : 0;
        suppressed = false;
        const pid = e.pointerId;
        timer = window.setTimeout(() => {
          timer = undefined;
          if (pointerId !== pid) return;
          pointerId = -1;
          if (opts2.suppressClick !== false) suppressed = true;
          onHold(pid);
        }, opts2.delay ?? delayMs);
      },
      /** @param {PointerEvent} e @returns {boolean} */
      move(e) {
        if (pointerId === -1 || e.pointerId !== pointerId) return false;
        if (moveTolPx > 0 && Math.hypot((e.clientX || 0) - startX, (e.clientY || 0) - startY) > moveTolPx) {
          cancel();
        }
        return true;
      },
      /** @param {number} id @returns {boolean} */
      end(id) {
        if (pointerId === -1 || id !== pointerId) return false;
        cancel();
        return true;
      },
      cancel,
      resetAll() {
        cancel();
        suppressed = false;
      }
    };
  }

  ns.ui = {
    bindHoldAction,
    bindWheelSteps,
    createTwoFingerTap,
    createHoldTracker,
    createToast,
    createTooltips,
    createQrPopup
  };
})();
