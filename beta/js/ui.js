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

  /** @param {HTMLElement | null} toastEl */
  function createToast(toastEl) {
    /** @type {number | undefined} */
    let toastTimer;
    /** @type {number | undefined} */
    let pendingSliderTimer;
    /** @type {number | undefined} */
    let ttsHideTimer;
    let noticeUntil = 0;
    /** @type {{ row: HTMLElement, meta: HTMLButtonElement, preview: HTMLSpanElement, prevBtn: HTMLButtonElement, toggleBtn: HTMLButtonElement, nextBtn: HTMLButtonElement, stopBtn: HTMLButtonElement } | null} */
    let ttsDom = null;
    /** @type {{ onPrev?: () => void, onToggle?: () => void, onNext?: () => void, onRate?: () => void, onStop?: () => void }} */
    let ttsHandlers = {};
    /**
     * @param {string} msg
     * @param {number} [durationMs]
     */
    function showToast(msg, durationMs = 1500) {
      if (!toastEl) return;
      clearTimeout(ttsHideTimer);
      ttsHideTimer = undefined;
      ttsDom = null;
      toastEl.onclick = null;
      toastEl.classList.remove('interactive', 'toast-timer-note', 'toast-timer-prompt', 'toast-tts', 'tts-clean');
      toastEl.textContent = msg;
      toastEl.classList.add('show');
      clearTimeout(toastTimer);
      noticeUntil = Date.now() + durationMs;
      toastTimer = window.setTimeout(() => toastEl.classList.remove('show'), durationMs);
    }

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
      clearTimeout(ttsHideTimer);
      ttsHideTimer = undefined;
      ttsDom = null;
      toastEl.onclick = null;
      toastEl.classList.remove('toast-timer-note', 'toast-timer-prompt', 'toast-tts', 'tts-clean');
      toastEl.classList.add('interactive', 'show');
      refreshTimer();
    }

    /**
     * Interactive timer toast with a `+ note` / `edit` prompt that expands into an auto-focused input.
     * @param {{ label: string, note?: string, maxLen?: number, promptDurationMs?: number, editDurationMs?: number, onOpenEditor?: () => void, onSave?: (note: string) => void }} opts
     */
    function showTimerNoteToast(opts) {
      if (!toastEl) return;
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
        onOpenEditor,
        onSave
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
        clearTimeout(toastTimer);
        toastTimer = undefined;
        ttsDom = null;
        toastEl.onclick = null;
        toastEl.classList.remove('show', 'interactive', 'toast-timer-note', 'toast-timer-prompt', 'toast-tts', 'tts-clean');
      };

      const renderEditor = () => {
        clearTimeout(toastTimer);
        ttsDom = null;
        toastEl.onclick = null;
        toastEl.classList.remove('toast-timer-prompt', 'toast-tts', 'tts-clean');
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

        let opened = false;
        const openEditor = (/** @type {Event} */ e) => {
          e.stopPropagation();
          if (opened) return;
          opened = true;
          toastEl.onclick = null;
          toastEl.classList.remove('toast-timer-prompt');
          onOpenEditor?.();
          renderEditor();
        };

        btn.addEventListener('click', openEditor);
        row.addEventListener('click', openEditor);
        toastEl.onclick = openEditor;

        row.addEventListener('pointerdown', (e) => e.stopPropagation());

        row.append(summary, btn);
        toastEl.replaceChildren(row);
        toastEl.classList.add('interactive', 'toast-timer-note', 'toast-timer-prompt', 'show');
        toastTimer = window.setTimeout(hideInteractiveToast, promptDurationMs);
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
        const toggleBtn = makeBtn('⏸', 'Pause reading', () => ttsHandlers.onToggle?.());
        const nextBtn = makeBtn('›', 'Next sentence', () => ttsHandlers.onNext?.());
        const stopBtn = makeBtn('×', 'Stop reading', () => ttsHandlers.onStop?.());

        controls.append(prevBtn, toggleBtn, nextBtn, stopBtn);
        row.append(meta, preview, controls);
        row.addEventListener('pointerdown', (e) => e.stopPropagation());
        row.addEventListener('click', (e) => e.stopPropagation());

        ttsDom = { row, meta, preview, prevBtn, toggleBtn, nextBtn, stopBtn };
        toastEl.replaceChildren(row);
      }

      if (ttsDom) {
        ttsDom.meta.textContent = rate !== 1 ? `${index + 1}/${total} ${rate}x` : `${index + 1}/${total}`;
        ttsDom.preview.textContent = text;
        ttsDom.preview.setAttribute('aria-hidden', String(Boolean(clean)));
        ttsDom.prevBtn.disabled = index <= 0;
        ttsDom.toggleBtn.textContent = paused ? '▶' : '⏸';
        ttsDom.toggleBtn.setAttribute('aria-label', paused ? 'Resume reading' : 'Pause reading');
        ttsDom.nextBtn.disabled = index >= total - 1;
      }

      toastEl.classList.remove('toast-timer-note', 'toast-timer-prompt');
      toastEl.classList.toggle('tts-clean', Boolean(clean));
      toastEl.classList.add('interactive', 'toast-tts', 'show');
    }

    function hideTtsToast() {
      if (!toastEl?.classList?.contains('toast-tts')) return;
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

    return { showToast, showSliderToast, showTimerNoteToast, showTtsToast, hideTtsToast };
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

  ns.ui = {
    bindHoldAction,
    bindWheelSteps,
    createToast,
    createTooltips,
    createQrPopup
  };
})();
