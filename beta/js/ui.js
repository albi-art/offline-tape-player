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
    /**
     * @param {string} msg
     * @param {number} [durationMs]
     */
    function showToast(msg, durationMs = 1500) {
      if (!toastEl) return;
      toastEl.classList.remove('interactive');
      toastEl.textContent = msg;
      toastEl.classList.add('show');
      clearTimeout(toastTimer);
      toastTimer = window.setTimeout(() => toastEl.classList.remove('show'), durationMs);
    }

    /**
     * @param {{ label: string, onNudge: (deltaMs: number) => void, onReset?: () => void, getLabel?: () => string, getValue?: () => number, minValue?: number, maxValue?: number, durationMs?: number }} opts
     */
    function showDialToast({ label, onNudge, onReset, getLabel, getValue, minValue = -2000, maxValue = 2000, durationMs = 4000 }) {
      if (!toastEl) return;
      const labelBtn = document.createElement('button');
      labelBtn.type = 'button';
      labelBtn.className = 'toast-step-label';
      labelBtn.textContent = label;
      if (onReset) {
        labelBtn.setAttribute('aria-label', 'Reset offset');
        labelBtn.onclick = (e) => { e.stopPropagation(); onReset(); };
      }

      const dial = document.createElement('button');
      dial.type = 'button';
      dial.className = 'toast-radio-dial';
      dial.setAttribute('role', 'slider');
      dial.setAttribute('aria-label', 'Radio delay dial');
      dial.setAttribute('aria-valuemin', String(minValue));
      dial.setAttribute('aria-valuemax', String(maxValue));
      dial.innerHTML = '<span class="toast-dial-indicator"></span>';

      const update = () => {
        if (getLabel) labelBtn.textContent = getLabel();
        if (getValue) {
          const value = clamp(Number(getValue()) || 0, minValue, maxValue);
          dial.setAttribute('aria-valuenow', String(value));
          const ratio = (value - minValue) / (maxValue - minValue || 1);
          dial.style.setProperty('--dial-angle', `${(-135 + ratio * 270).toFixed(1)}deg`);
        }
      };
      update();

      let pointerId = null;
      let startX = 0;
      let lastX = 0;
      let dragAcc = 0;
      let moved = false;
      let holdTriggered = false;
      let holdTimer;
      let holdInterval;

      const clearHold = () => {
        clearTimeout(holdTimer);
        clearInterval(holdInterval);
        holdTimer = undefined;
        holdInterval = undefined;
      };
      const refreshTimer = () => {
        clearTimeout(toastTimer);
        toastTimer = window.setTimeout(() => toastEl.classList.remove('show', 'interactive'), durationMs);
      };
      const nudge = (deltaMs) => {
        onNudge(deltaMs);
        update();
        refreshTimer();
      };

      dial.addEventListener('pointerdown', (ev) => {
        const e = /** @type {PointerEvent} */ (ev);
        if (e.button !== 0) return;
        e.preventDefault();
        pointerId = e.pointerId;
        startX = lastX = e.clientX;
        dragAcc = 0;
        moved = false;
        holdTriggered = false;
        dial.setPointerCapture(e.pointerId);
        dial.classList.add('dragging');
        clearHold();
        holdTimer = window.setTimeout(() => {
          holdTimer = undefined;
          const rect = dial.getBoundingClientRect();
          const direction = e.clientX < rect.left + rect.width / 2 ? 1 : -1;
          holdTriggered = true;
          nudge(direction * 50);
          holdInterval = window.setInterval(() => nudge(direction * 50), 100);
        }, 350);
      });
      dial.addEventListener('pointermove', (ev) => {
        const e = /** @type {PointerEvent} */ (ev);
        if (pointerId !== e.pointerId) return;
        const dx = e.clientX - lastX;
        lastX = e.clientX;
        if (Math.abs(e.clientX - startX) >= 6) {
          moved = true;
          clearHold();
          dial.classList.add('dragging');
        }
        if (!moved) return;
        dragAcc += dx;
        const steps = Math.trunc(dragAcc / 12);
        if (steps !== 0) {
          dragAcc -= steps * 12;
          nudge(-steps * 50);
        }
      });
      const finishPointer = (ev) => {
        const e = /** @type {PointerEvent} */ (ev);
        if (pointerId !== e.pointerId) return;
        clearHold();
        if (!moved && !holdTriggered) {
          const rect = dial.getBoundingClientRect();
          nudge(e.clientX < rect.left + rect.width / 2 ? 50 : -50);
        }
        pointerId = null;
        dial.classList.remove('dragging');
        if (dial.hasPointerCapture(e.pointerId)) dial.releasePointerCapture(e.pointerId);
      };
      dial.addEventListener('pointerup', finishPointer);
      dial.addEventListener('pointercancel', (ev) => {
        const e = /** @type {PointerEvent} */ (ev);
        if (pointerId !== e.pointerId) return;
        clearHold();
        pointerId = null;
        dial.classList.remove('dragging');
      });
      dial.addEventListener('wheel', (ev) => {
        const e = /** @type {WheelEvent} */ (ev);
        e.preventDefault();
        nudge(e.deltaY > 0 ? -50 : 50);
      }, { passive: false });
      dial.addEventListener('keydown', (ev) => {
        const e = /** @type {KeyboardEvent} */ (ev);
        if (e.key === 'ArrowLeft') { e.preventDefault(); nudge(50); }
        else if (e.key === 'ArrowRight') { e.preventDefault(); nudge(-50); }
        else if (e.key === 'Home' && onReset) { e.preventDefault(); onReset(); update(); }
      });

      toastEl.replaceChildren(dial, labelBtn);
      toastEl.classList.add('interactive', 'show');
      refreshTimer();
    }

    return { showToast, showStepperToast: showDialToast, showDialToast };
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
    function positionTooltip(target) {
      if (!tooltipEl || !target || isSuppressed?.()) { hideTooltip(); return; }
      const text = target.getAttribute('data-tip');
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
      if (isSuppressed?.()) { activeTipTarget = null; return; }
      activeTipTarget = target;
      if (!target || !target.getAttribute('data-tip')) return;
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
        if (val) positionTooltip(node);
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
