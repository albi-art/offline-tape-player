// @ts-check
(() => {
  'use strict';

  const ns = /** @type {any} */ (window).TapeBeta || (/** @type {any} */ (window).TapeBeta = {});
  const { closestEl, storage, isMobileDevice } = ns.utils;

  const TAPPER_CYCLE = 10;
  const PENTATONIC_SEMITONES = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21];
  const BASE_MIDI = 60;
  const MIN_MS = 60000;
  const HOUR_MS = 3600000;
  const DAY_MS = 86400000;
  const SESSION_MAX_MS = DAY_MS;
  const RESET_ARM_MS = 2500;
  const WIDGET_HOLD_MS = 400;
  const DEFAULT_STORAGE_KEY = 'tape_tapper';
  const EXIT_DOOR_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 5h4.5a1 1 0 0 1 1 1v14"/><line x1="3.5" y1="20" x2="6" y2="20"/><line x1="13" y1="20" x2="20.5" y2="20"/><path d="M13 4.4V20.6a.9.9 0 0 1-1.1.88L6 20V5.4a1.2 1.2 0 0 1 .92-1.17l4.9-1.1A1 1 0 0 1 13 4.4z"/><circle cx="10.4" cy="12.5" r="0.85" fill="currentColor" stroke="none"/></svg>';
  const RESET_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><polyline points="3 3 3 8 8 8"/></svg>';

  /**
   * Return the 2-octave C-major pentatonic frequency (mod 10).
   * @param {number} step
   * @returns {number}
   */
  function noteFreqForStep(step) {
    const idx = ((Math.trunc(step) % TAPPER_CYCLE) + TAPPER_CYCLE) % TAPPER_CYCLE;
    const midi = BASE_MIDI + PENTATONIC_SEMITONES[idx];
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  /**
   * Compute average inter-tap interval in ms across the measurement window (does not decay while idle).
   * @param {number} count
   * @param {number} firstMs
   * @param {number} lastMs
   * @returns {number}
   */
  function computeAvgIntervalMs(count, firstMs, lastMs) {
    if (!(count >= 2) || !Number.isFinite(firstMs) || !Number.isFinite(lastMs) || !(lastMs > firstMs)) return 0;
    return (lastMs - firstMs) / (count - 1);
  }

  /**
   * Format average inter-tap interval cleanly with human rounding and '~' for approximations.
   * @param {number} avgMs
   * @returns {string}
   */
  function formatTapperInterval(avgMs) {
    if (!Number.isFinite(avgMs) || avgMs <= 0) return '—';
    if (avgMs < 1000) return '<1s';
    const sec = avgMs / 1000;
    if (sec < 59.5) return `${Math.round(sec)}s`;
    const min = sec / 60;
    if (min < 59.5) {
      const roundedMin = Math.round(min);
      const diffSec = Math.abs(sec - roundedMin * 60);
      return `${diffSec > 5 ? '~' : ''}${roundedMin}m`;
    }
    const hours = min / 60;
    const halfH = Math.ceil(hours * 2 - 0.5) / 2;
    const diffMin = Math.abs(min - halfH * 60);
    const label = Number.isInteger(halfH) ? `${halfH}h` : `${halfH.toFixed(1)}h`;
    return `${diffMin > 2 ? '~' : ''}${label}`;
  }

  /**
   * Format elapsed measurement duration within a 24h session.
   * @param {number} elapsedMs
   * @returns {string}
   */
  function formatTapperElapsed(elapsedMs) {
    if (!Number.isFinite(elapsedMs) || elapsedMs <= 0) return '—';
    if (elapsedMs < MIN_MS) return '<1m';
    if (elapsedMs < 10 * MIN_MS) return `${Math.floor(elapsedMs / MIN_MS)}m`;
    if (elapsedMs < HOUR_MS) return `${Math.floor(elapsedMs / (10 * MIN_MS)) * 10}m`;
    const halfH = Math.floor(Math.min(elapsedMs, SESSION_MAX_MS - 1) / (30 * MIN_MS)) / 2;
    return Number.isInteger(halfH) ? `${halfH}h` : `${halfH.toFixed(1)}h`;
  }

  /**
   * Compute tap frequency (taps/sec) from { count, firstMs, lastMs } strictly across taps (no idle decay).
   * @param {number} count
   * @param {number} firstMs
   * @param {number} lastMs
   * @returns {number}
   */
  function computeLiveRatePerSec(count, firstMs, lastMs) {
    if (!(count >= 2) || !Number.isFinite(firstMs) || !Number.isFinite(lastMs) || !(lastMs > firstMs)) return 0;
    return ((count - 1) * 1000) / (lastMs - firstMs);
  }

  /**
   * Format a floored rate: exact up to 100, then coarse order-of-magnitude buckets (>100..>900, >1k..>900k, >1m..>900m, >1b).
   * @param {number} v
   * @returns {string}
   */
  function formatRateInt(v) {
    const n = Math.floor(v);
    if (!(n > 0)) return '0';
    if (n <= 100) return String(n);
    if (n >= 1e9) return '>1b';
    const step = 10 ** (String(n).length - 1);
    const bucket = Math.floor(n / step) * step;
    if (bucket >= 1e6) return `>${bucket / 1e6}m`;
    if (bucket >= 1e3) return `>${bucket / 1e3}k`;
    return `>${bucket}`;
  }

  /**
   * Check whether a saved/active tapper session has expired (24h from the first tap).
   * @param {number} firstMs
   * @param {number} now
   * @returns {boolean}
   */
  function isTapperExpired(firstMs, now) {
    return Number.isFinite(firstMs) && firstMs > 0 && Number.isFinite(now) && (now - firstMs) >= SESSION_MAX_MS;
  }

  /**
   * Return visible rate units left-to-right based on measurement span (max 24h session).
   * <1h: ['m'], 1-2h: ['h','m'], 2-6h: ['h'], >=6h: ['d','h'].
   * @param {number} spanMs
   * @returns {('m' | 'h' | 'd')[]}
   */
  function getVisibleTapperUnits(spanMs) {
    const s = Number.isFinite(spanMs) && spanMs > 0 ? spanMs : 0;
    if (s < HOUR_MS) return ['m'];
    if (s < 2 * HOUR_MS) return ['h', 'm'];
    if (s < 6 * HOUR_MS) return ['h'];
    return ['d', 'h'];
  }

  /**
   * Format taps/sec into floored /m, /h, /d strings plus the dominant active unit.
   * @param {number} ratePerSec
   * @returns {{ perMin: string, perHour: string, perDay: string, activeUnit: 'm' | 'h' | 'd' }}
   */
  function formatTapperRate(ratePerSec) {
    const r = Number.isFinite(ratePerSec) && ratePerSec > 0 ? ratePerSec : 0;
    const m = r * 60;
    const h = r * 3600;
    const d = r * 86400;
    /** @type {'m' | 'h' | 'd'} */
    const activeUnit = Math.floor(m) >= 1 ? 'm' : (Math.floor(h) >= 1 ? 'h' : 'd');
    return {
      perMin: formatRateInt(m),
      perHour: formatRateInt(h),
      perDay: formatRateInt(d),
      activeUnit
    };
  }

  const nowMs = () => Date.now();

  /**
   * Create the standalone persistent Presence counter / rhythm meter overlay controller.
   * Zero requestAnimationFrame.
   * @param {any} ctx
   */
  function createTapperController(ctx) {
    const { el } = ctx;
    const storageKey = ctx.KEYS?.tapper || DEFAULT_STORAGE_KEY;
    let initialized = false;
    let loaded = false;
    let openState = false;
    let widgetOpen = false;
    let widgetStatsOpen = false;
    let statsOpen = false;
    let count = 0;
    let firstTapMs = 0;
    let lastTapMs = 0;
    let lastStep = -1;
    let pulseFlip = false;
    let resetArmed = false;
    /** @type {{ id: number, x: number, y: number, swiped: boolean } | null} */
    let swipe = null;
    /** @type {number | undefined} */
    let resetArmTimer;

    /** @type {HTMLElement | null} */
    let rippleEl = null;
    /** @type {{ el: HTMLElement, cols: { col: HTMLElement, slots: HTMLElement[] }[] }[]} */
    let abacusViews = [];
    /** @type {ReturnType<typeof buildStatsContent>[]} */
    let statsViews = [];
    /** @type {HTMLElement | null} */
    let statsEl = null;
    /** @type {HTMLElement | null} */
    let hintEl = null;
    /** @type {HTMLButtonElement | null} */
    let resetBtn = null;
    /** @type {HTMLButtonElement | null} */
    let closeBtn = null;
    /** @type {HTMLElement | null} */
    let widgetRippleEl = null;
    /** @type {HTMLElement | null} */
    let widgetAbacusEl = null;
    /** @type {HTMLElement | null} */
    let widgetStatsEl = null;
    /** @type {number | undefined} */
    let widgetHoldTimer;
    /** @type {{ id: number, x: number, y: number, held: boolean, swiped: boolean } | null} */
    let widgetPress = null;

    function loadSaved() {
      loaded = true;
      const raw = storage?.get?.(storageKey);
      if (!raw) {
        count = 0;
        firstTapMs = 0;
        lastTapMs = 0;
        lastStep = -1;
        return;
      }
      try {
        const parsed = JSON.parse(raw);
        const c = Number(parsed?.c);
        if (!Number.isInteger(c) || c <= 0) {
          count = 0;
          firstTapMs = 0;
          lastTapMs = 0;
          lastStep = -1;
          return;
        }
        const fRaw = Number(parsed?.f);
        const lRaw = Number(parsed?.l);
        const validF = Number.isFinite(fRaw) && fRaw > 0 ? fRaw : 0;
        const validL = Number.isFinite(lRaw) && lRaw > 0 ? lRaw : 0;
        count = c;
        if (validF > 0 && validL >= validF) {
          firstTapMs = validF;
          lastTapMs = validL;
        } else if (validL > 0) {
          firstTapMs = validL;
          lastTapMs = validL;
        } else if (validF > 0) {
          firstTapMs = validF;
          lastTapMs = validF;
        } else {
          firstTapMs = 0;
          lastTapMs = 0;
        }
        if (firstTapMs > 0 && isTapperExpired(firstTapMs, nowMs())) {
          count = 0;
          firstTapMs = 0;
          lastTapMs = 0;
          lastStep = -1;
          storage?.del?.(storageKey);
          return;
        }
        lastStep = (count - 1) % TAPPER_CYCLE;
      } catch {
        count = 0;
        firstTapMs = 0;
        lastTapMs = 0;
        lastStep = -1;
      }
    }

    function expireIfStale() {
      if (count > 0 && isTapperExpired(firstTapMs, nowMs())) {
        count = 0;
        firstTapMs = 0;
        lastTapMs = 0;
        lastStep = -1;
        clearVisualPulse();
        saveState();
        return true;
      }
      return false;
    }

    function saveState() {
      if (count > 0) {
        storage?.setJson?.(storageKey, { c: count, f: firstTapMs, l: lastTapMs });
      } else {
        storage?.del?.(storageKey);
      }
    }

    function disarmReset() {
      resetArmed = false;
      if (resetArmTimer !== undefined) {
        clearTimeout(resetArmTimer);
        resetArmTimer = undefined;
      }
      if (resetBtn) {
        resetBtn.classList.remove('armed');
        resetBtn.setAttribute('aria-label', 'Reset Counter (Enter)');
        resetBtn.setAttribute('data-tip', 'Reset (Enter)');
      }
    }

    /** @param {number} stepIdx */
    function playTapNote(stepIdx) {
      const ac = ctx.sound?.getSharedAudioCtx?.();
      if (!ac || typeof ac.createOscillator !== 'function' || typeof ac.createGain !== 'function') return;
      try {
        if (ac.state === 'suspended') ac.resume?.().catch?.(() => {});
        const freq = noteFreqForStep(stepIdx);
        const upper = stepIdx >= 5;
        const now = Number.isFinite(ac.currentTime) ? ac.currentTime : 0;
        const peak = upper ? 0.115 : 0.15;
        const decay = upper ? 0.31 : 0.36;

        const osc1 = ac.createOscillator();
        const g1 = ac.createGain();
        osc1.type = 'sine';
        osc1.frequency.setValueAtTime(freq, now);
        g1.gain.setValueAtTime(0.0001, now);
        g1.gain.linearRampToValueAtTime?.(peak, now + 0.004);
        g1.gain.exponentialRampToValueAtTime?.(0.0001, now + decay);
        osc1.connect(g1);
        g1.connect(ac.destination);
        osc1.start(now);
        osc1.stop(now + decay + 0.03);

        const osc2 = ac.createOscillator();
        const g2 = ac.createGain();
        osc2.type = 'triangle';
        osc2.frequency.setValueAtTime(freq * 2, now);
        g2.gain.setValueAtTime(0.0001, now);
        g2.gain.linearRampToValueAtTime?.(peak * 0.22, now + 0.004);
        g2.gain.exponentialRampToValueAtTime?.(0.0001, now + decay * 0.55);
        osc2.connect(g2);
        g2.connect(ac.destination);
        osc2.start(now);
        osc2.stop(now + decay * 0.55 + 0.03);
      } catch {}
    }

    function renderHint() {
      if (hintEl) hintEl.textContent = isMobileDevice?.() ? 'tap anywhere' : 'tap anywhere · space · s stats · enter reset · esc';
    }

    function renderStatsVisibility() {
      if (statsEl) {
        statsEl.classList.toggle('open', statsOpen);
        statsEl.setAttribute('aria-hidden', statsOpen ? 'false' : 'true');
      }
    }

    /** @param {boolean} next */
    function setStatsOpen(next) {
      const target = Boolean(next);
      const changed = target !== statsOpen;
      statsOpen = target;
      renderStatsVisibility();
      return changed;
    }

    function toggleStats() {
      return setStatsOpen(!statsOpen);
    }

    function renderWidgetStatsVisibility() {
      el.tapperWidget?.classList?.toggle('stats-mode', widgetStatsOpen);
      widgetStatsEl?.setAttribute('aria-hidden', widgetStatsOpen ? 'false' : 'true');
      widgetAbacusEl?.setAttribute('aria-hidden', widgetStatsOpen ? 'true' : 'false');
    }

    /** @param {boolean} next */
    function setWidgetStatsOpen(next) {
      const target = Boolean(next);
      const changed = target !== widgetStatsOpen;
      widgetStatsOpen = target;
      renderWidgetStatsVisibility();
      return changed;
    }

    function renderRates() {
      const rate = computeLiveRatePerSec(count, firstTapMs, lastTapMs);
      const formatted = formatTapperRate(rate);
      const spanMs = (count >= 1 && firstTapMs > 0 && lastTapMs >= firstTapMs) ? (lastTapMs - firstTapMs) : 0;
      const visibleUnits = getVisibleTapperUnits(spanMs);
      const valByUnit = { m: formatted.perMin, h: formatted.perHour, d: formatted.perDay };
      const activeUnit = /** @type {('m' | 'h' | 'd')[]} */ (['m', 'h', 'd']).find(
        (u) => visibleUnits.includes(u) && valByUnit[u] !== '0'
      ) || null;
      for (const view of statsViews) {
        for (const unit of /** @type {const} */ (['d', 'h', 'm'])) {
          view.rateValEls[unit].textContent = valByUnit[unit];
          const node = view.rateWrapEls[unit];
          if (!node) continue;
          const vis = visibleUnits.includes(unit);
          node.classList.toggle('hidden', !vis);
          node.classList.toggle('active', vis && activeUnit === unit);
        }
      }
      return rate;
    }

    function renderInterval() {
      const avgMs = computeAvgIntervalMs(count, firstTapMs, lastTapMs);
      const label = formatTapperInterval(avgMs);
      for (const view of statsViews) {
        view.intervalValEl.textContent = label;
        view.intervalEl.classList.toggle('active', avgMs > 0);
      }
      return avgMs;
    }

    function renderElapsed() {
      const hasSpan = count >= 1 && firstTapMs > 0 && lastTapMs >= firstTapMs;
      const spanMs = hasSpan ? Math.max(1, lastTapMs - firstTapMs) : 0;
      const label = hasSpan ? formatTapperElapsed(spanMs) : '—';
      for (const view of statsViews) {
        view.elapsedValEl.textContent = label;
        view.elapsedEl.classList.toggle('active', hasSpan);
      }
      return hasSpan ? (lastTapMs - firstTapMs) : 0;
    }

    /** @param {HTMLElement[]} slots @param {number} filledCount */
    function syncAbacusCol(slots, filledCount) {
      for (let i = 0; i < slots.length; i++) {
        slots[i].classList.toggle('filled', i < filledCount);
      }
    }

    /** @param {number} place */
    function buildAbacusCol(place) {
      const col = document.createElement('div');
      col.className = place === 0 ? 'tapper-col tapper-col-ones visible' : 'tapper-col';
      col.setAttribute('data-place', String(place));
      col.setAttribute('aria-hidden', place === 0 ? 'false' : 'true');
      col.style?.setProperty?.('--place', String(place));
      /** @type {HTMLElement[]} */
      const slots = [];
      for (let g = 0; g < 2; g++) {
        const grp = document.createElement('div');
        grp.className = 'tapper-group';
        for (let i = 0; i < 5; i++) {
          const unit = document.createElement('span');
          unit.className = 'tapper-unit';
          grp.append(unit);
          slots.push(unit);
        }
        col.append(grp);
      }
      return { col, slots };
    }

    /** @param {HTMLElement | null} containerEl @param {{ col: HTMLElement, slots: HTMLElement[] }[]} colsArr @param {number} numCols */
    function ensureAbacusColsFor(containerEl, colsArr, numCols) {
      if (!containerEl) return;
      while (colsArr.length < numCols) {
        const built = buildAbacusCol(colsArr.length);
        colsArr.push(built);
        containerEl.append(built.col);
      }
    }

    /** @param {HTMLElement | null} containerEl @param {{ col: HTMLElement, slots: HTMLElement[] }[]} colsArr */
    function renderAbacusTarget(containerEl, colsArr) {
      if (!containerEl) return;
      const numCols = count > 0 ? String(count).length : 1;
      ensureAbacusColsFor(containerEl, colsArr, numCols + 1);
      containerEl.setAttribute('aria-label', String(count));
      let rem = count;
      for (let p = 0; p < colsArr.length; p++) {
        const visible = p < numCols;
        const digit = visible ? (rem % 10) : 0;
        if (visible) rem = Math.floor(rem / 10);
        colsArr[p].col.classList.toggle('visible', visible);
        colsArr[p].col.setAttribute('aria-hidden', visible ? 'false' : 'true');
        syncAbacusCol(colsArr[p].slots, digit);
      }
    }

    function renderAbacus() {
      for (const view of abacusViews) {
        renderAbacusTarget(view.el, view.cols);
      }
    }

    function renderAll() {
      renderAbacus();
      renderRates();
      renderInterval();
      renderElapsed();
      renderStatsVisibility();
      renderWidgetStatsVisibility();
      renderHint();
    }

    function triggerPulseVisual() {
      pulseFlip = !pulseFlip;
      const clsAdd = pulseFlip ? 'pulse-a' : 'pulse-b';
      const clsRem = pulseFlip ? 'pulse-b' : 'pulse-a';
      if (openState && rippleEl) {
        rippleEl.classList.remove(clsRem);
        rippleEl.classList.add(clsAdd);
      }
      if (widgetOpen && widgetRippleEl) {
        widgetRippleEl.classList.remove(clsRem);
        widgetRippleEl.classList.add(clsAdd);
      }
    }

    function clearVisualPulse() {
      rippleEl?.classList.remove('pulse-a', 'pulse-b');
      widgetRippleEl?.classList.remove('pulse-a', 'pulse-b');
    }

    function buildStatsContent() {
      const ratesEl = document.createElement('div');
      ratesEl.className = 'tapper-rates';
      /** @param {'m' | 'h' | 'd'} unit */
      const makeRate = (unit) => {
        const item = document.createElement('div');
        item.className = 'tapper-rate';
        item.setAttribute('data-unit', unit);
        const val = document.createElement('span');
        val.className = 'tapper-rate-val';
        val.textContent = '0';
        const lbl = document.createElement('span');
        lbl.className = 'tapper-rate-unit';
        lbl.textContent = `/${unit}`;
        item.append(val, lbl);
        ratesEl.append(item);
        return { item, val };
      };
      const rd = makeRate('d');
      const rh = makeRate('h');
      const rm = makeRate('m');

      const intervalEl = document.createElement('div');
      intervalEl.className = 'tapper-interval';
      const intervalLbl = document.createElement('span');
      intervalLbl.className = 'tapper-interval-label';
      intervalLbl.textContent = 'avg';
      const intervalVal = document.createElement('span');
      intervalVal.className = 'tapper-interval-val';
      intervalVal.textContent = '—';
      intervalEl.append(intervalLbl, intervalVal);

      const elapsedEl = document.createElement('div');
      elapsedEl.className = 'tapper-elapsed';
      const elapsedVal = document.createElement('span');
      elapsedVal.className = 'tapper-elapsed-val';
      elapsedVal.textContent = '—';
      elapsedEl.append(elapsedVal);

      return {
        ratesEl,
        rateWrapEls: /** @type {Record<'m' | 'h' | 'd', HTMLElement | null>} */ ({ m: rm.item, h: rh.item, d: rd.item }),
        rateValEls: /** @type {Record<'m' | 'h' | 'd', HTMLElement>} */ ({ m: rm.val, h: rh.val, d: rd.val }),
        intervalEl,
        intervalValEl: intervalVal,
        elapsedEl,
        elapsedValEl: elapsedVal
      };
    }

    function buildWidgetDom() {
      const widget = el.tapperWidget;
      if (!widget) return;
      /** @type {{ col: HTMLElement, slots: HTMLElement[] }[]} */
      const widgetCols = [];

      widgetRippleEl = document.createElement('div');
      widgetRippleEl.className = 'tapper-widget-ripple';
      widgetRippleEl.setAttribute('aria-hidden', 'true');

      widgetAbacusEl = document.createElement('div');
      widgetAbacusEl.className = 'tapper-abacus';
      widgetAbacusEl.setAttribute('role', 'status');
      widgetAbacusEl.setAttribute('aria-live', 'polite');
      widgetAbacusEl.setAttribute('aria-label', '0');
      ensureAbacusColsFor(widgetAbacusEl, widgetCols, 2);
      abacusViews.push({ el: widgetAbacusEl, cols: widgetCols });

      widgetStatsEl = document.createElement('div');
      widgetStatsEl.className = 'tapper-widget-stats';
      widgetStatsEl.setAttribute('aria-hidden', 'true');
      const ws = buildStatsContent();
      statsViews.push(ws);
      widgetStatsEl.append(ws.ratesEl, ws.intervalEl, ws.elapsedEl);

      widget.replaceChildren(widgetRippleEl, widgetAbacusEl, widgetStatsEl);
    }

    function cancelWidgetHold() {
      if (widgetHoldTimer !== undefined) {
        clearTimeout(widgetHoldTimer);
        widgetHoldTimer = undefined;
      }
    }

    function cancelWidgetPress() {
      cancelWidgetHold();
      widgetPress = null;
    }

    function buildDom() {
      const overlay = el.tapperOverlay;
      if (!overlay) return;

      abacusViews = [];
      statsViews = [];
      /** @type {{ col: HTMLElement, slots: HTMLElement[] }[]} */
      const abacusCols = [];

      closeBtn = /** @type {HTMLButtonElement} */ (document.createElement('button'));
      closeBtn.type = 'button';
      closeBtn.className = 'tapper-ctrl-btn tapper-exit-btn';
      closeBtn.id = 'tapperCloseBtn';
      closeBtn.setAttribute('aria-label', 'Exit Presence (Esc)');
      closeBtn.setAttribute('data-tip', 'Exit Presence (Esc)');
      closeBtn.innerHTML = EXIT_DOOR_SVG;

      resetBtn = /** @type {HTMLButtonElement} */ (document.createElement('button'));
      resetBtn.type = 'button';
      resetBtn.className = 'tapper-ctrl-btn tapper-reset-btn';
      resetBtn.id = 'tapperResetBtn';
      resetBtn.setAttribute('aria-label', 'Reset Counter (Enter)');
      resetBtn.setAttribute('data-tip', 'Reset (Enter)');
      resetBtn.innerHTML = RESET_SVG;

      const stage = document.createElement('div');
      stage.className = 'tapper-stage';
      stage.id = 'tapperStage';

      const heroEl = document.createElement('div');
      heroEl.className = 'tapper-hero';

      rippleEl = document.createElement('div');
      rippleEl.className = 'tapper-ripple';
      rippleEl.setAttribute('aria-hidden', 'true');

      const abacusEl = document.createElement('div');
      abacusEl.className = 'tapper-abacus';
      abacusEl.setAttribute('role', 'status');
      abacusEl.setAttribute('aria-live', 'polite');
      abacusEl.setAttribute('aria-label', '0');
      ensureAbacusColsFor(abacusEl, abacusCols, 2);
      abacusViews.push({ el: abacusEl, cols: abacusCols });

      heroEl.append(rippleEl, abacusEl);

      statsEl = document.createElement('div');
      statsEl.className = 'tapper-stats';
      statsEl.setAttribute('aria-hidden', 'true');
      const statsInnerEl = document.createElement('div');
      statsInnerEl.className = 'tapper-stats-inner';

      const st = buildStatsContent();
      statsViews.push(st);

      statsInnerEl.append(st.ratesEl, st.intervalEl, st.elapsedEl);
      statsEl.append(statsInnerEl);

      hintEl = document.createElement('div');
      hintEl.className = 'tapper-hint';

      stage.append(heroEl, statsEl, hintEl);
      overlay.replaceChildren(stage, closeBtn, resetBtn);
      buildWidgetDom();
    }

    function init() {
      if (initialized) return;
      const overlay = el.tapperOverlay;
      if (!overlay) return;
      initialized = true;
      loadSaved();
      buildDom();
      renderAll();

      el.tapperWidget?.addEventListener('pointerdown', (/** @type {PointerEvent} */ e) => {
        if (!widgetOpen) return;
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        e.preventDefault();
        cancelWidgetPress();
        const press = { id: e.pointerId ?? 0, x: e.clientX ?? 0, y: e.clientY ?? 0, held: false, swiped: false };
        widgetPress = press;
        try { el.tapperWidget.setPointerCapture?.(e.pointerId); } catch {}
        widgetHoldTimer = window.setTimeout(() => {
          widgetHoldTimer = undefined;
          if (!widgetOpen || widgetPress !== press || press.swiped) return;
          press.held = true;
          ns.clockMeditation?.pulseHaptic?.(10);
          open();
        }, WIDGET_HOLD_MS);
      });
      el.tapperWidget?.addEventListener('pointermove', (/** @type {PointerEvent} */ e) => {
        if (!widgetPress || (e.pointerId ?? 0) !== widgetPress.id || widgetPress.held || widgetPress.swiped) return;
        const dx = (e.clientX ?? widgetPress.x) - widgetPress.x;
        const dy = (e.clientY ?? widgetPress.y) - widgetPress.y;
        if (Math.hypot(dx, dy) >= 10) cancelWidgetHold();
        if (Math.abs(dy) >= 28 && Math.abs(dy) > Math.abs(dx) * 1.25) {
          widgetPress.swiped = true;
          cancelWidgetHold();
          if (dy < 0) {
            disarmReset();
            if (setWidgetStatsOpen(true)) ns.clockMeditation?.pulseHaptic?.(5);
          } else if (widgetStatsOpen) {
            disarmReset();
            if (setWidgetStatsOpen(false)) ns.clockMeditation?.pulseHaptic?.(5);
          } else if (count > 0) {
            if (!requestReset('Swipe again to reset')) ns.clockMeditation?.pulseHaptic?.(5);
          }
        }
      });
      el.tapperWidget?.addEventListener('pointerup', (/** @type {PointerEvent} */ e) => {
        if (!widgetPress || (e.pointerId ?? 0) !== widgetPress.id) return;
        const wasHeld = widgetPress.held;
        const wasSwiped = widgetPress.swiped;
        const moved = Math.hypot((e.clientX ?? widgetPress.x) - widgetPress.x, (e.clientY ?? widgetPress.y) - widgetPress.y);
        cancelWidgetPress();
        if (widgetOpen && !wasHeld && !wasSwiped && moved < 16) tap();
      });
      el.tapperWidget?.addEventListener('pointercancel', cancelWidgetPress);
      el.tapperWidget?.addEventListener('contextmenu', (/** @type {Event} */ e) => e.preventDefault());
      resetBtn?.addEventListener('click', (/** @type {MouseEvent} */ e) => {
        e.stopPropagation();
        requestReset();
      });
      closeBtn?.addEventListener('click', (/** @type {MouseEvent} */ e) => {
        e.stopPropagation();
        close();
      });
      overlay.addEventListener('pointerdown', (/** @type {PointerEvent} */ e) => {
        if (!openState) return;
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        if (closestEl(e.target, '.tapper-ctrl-btn')) return;
        e.preventDefault();
        swipe = { id: e.pointerId ?? 0, x: e.clientX ?? 0, y: e.clientY ?? 0, swiped: false };
        try { overlay.setPointerCapture?.(e.pointerId); } catch {}
      });
      overlay.addEventListener('pointermove', (/** @type {PointerEvent} */ e) => {
        if (!swipe || (e.pointerId ?? 0) !== swipe.id || swipe.swiped) return;
        const dx = (e.clientX ?? swipe.x) - swipe.x;
        const dy = (e.clientY ?? swipe.y) - swipe.y;
        if (Math.abs(dy) >= 34 && Math.abs(dy) > Math.abs(dx) * 1.25) {
          swipe.swiped = true;
          if (setStatsOpen(dy < 0)) ns.clockMeditation?.pulseHaptic?.(5);
        }
      });
      overlay.addEventListener('pointerup', (/** @type {PointerEvent} */ e) => {
        if (!swipe || (e.pointerId ?? 0) !== swipe.id) return;
        const wasSwiped = swipe.swiped;
        const moved = Math.hypot((e.clientX ?? swipe.x) - swipe.x, (e.clientY ?? swipe.y) - swipe.y);
        swipe = null;
        if (openState && !wasSwiped && moved < 20) tap();
      });
      overlay.addEventListener('pointercancel', (/** @type {PointerEvent} */ e) => {
        if (swipe && (e.pointerId ?? 0) === swipe.id) swipe = null;
      });
    }

    function open() {
      if (!el.tapperOverlay) return;
      if (!initialized) init();
      else if (!loaded) loadSaved();
      ctx.ui?.hideTooltip?.();
      openState = true;
      if (el.jamOverlay?.classList?.contains('open')) ctx.jam?.close?.();
      if (ctx.clock?.getState?.().breathOn) ctx.clock?.setClockBreath?.(false, false);
      ctx.setSheets?.(false, false, false, false);
      cancelWidgetPress();
      disarmReset();
      expireIfStale();
      renderAll();
      document.body?.classList?.add('tapper-open');
      el.tapperOverlay.classList.add('open');
      el.tapperOverlay.setAttribute('aria-hidden', 'false');
      for (const btn of [el.launcherTapperBtn, el.infoTapperBtn]) {
        if (!btn) continue;
        btn.classList.add('active');
        btn.setAttribute('aria-pressed', 'true');
      }
      ctx.syncRoomHash?.();
    }

    function close() {
      if (!openState && !el.tapperOverlay?.classList?.contains('open')) return;
      openState = false;
      swipe = null;
      disarmReset();
      clearVisualPulse();
      document.body?.classList?.remove('tapper-open');
      el.tapperOverlay?.classList?.remove('open');
      el.tapperOverlay?.setAttribute?.('aria-hidden', 'true');
      for (const btn of [el.launcherTapperBtn, el.infoTapperBtn]) {
        if (!btn) continue;
        btn.classList.remove('active');
        btn.setAttribute('aria-pressed', 'false');
      }
      ctx.syncRoomHash?.();
    }

    function toggle() {
      if (openState) close();
      else open();
    }

    function reset() {
      disarmReset();
      count = 0;
      firstTapMs = 0;
      lastTapMs = 0;
      lastStep = -1;
      clearVisualPulse();
      saveState();
      renderAll();
    }

    /** @param {string} [toastMsg] */
    function requestReset(toastMsg = 'Tap again to reset') {
      if (count === 0) return false;
      if (resetArmed) {
        reset();
        ns.clockMeditation?.pulseHaptic?.(10);
        return true;
      }
      resetArmed = true;
      if (resetBtn) {
        resetBtn.classList.add('armed');
        resetBtn.setAttribute('aria-label', 'Tap again to reset');
        resetBtn.setAttribute('data-tip', 'Tap again to reset');
      }
      ctx.ui?.showToast?.(toastMsg, 2000);
      resetArmTimer = window.setTimeout(disarmReset, RESET_ARM_MS);
      return false;
    }

    function openWidget() {
      if (!el.tapperWidget) {
        open();
        return;
      }
      if (!initialized) init();
      else if (!loaded) loadSaved();
      ctx.ui?.hideTooltip?.();
      ctx.sound?.resetPulseTaps?.();
      expireIfStale();
      widgetOpen = true;
      renderAll();
      ctx.clock?.syncAmbientClockShell?.();
    }

    /** @param {boolean} [silent] */
    function closeWidget(silent = false) {
      if (!widgetOpen) return;
      cancelWidgetPress();
      disarmReset();
      widgetOpen = false;
      widgetStatsOpen = false;
      renderWidgetStatsVisibility();
      widgetRippleEl?.classList?.remove('pulse-a', 'pulse-b');
      if (!silent) ctx.clock?.syncAmbientClockShell?.();
    }

    function toggleWidget() {
      if (widgetOpen) closeWidget();
      else openWidget();
    }

    function tap() {
      if (!openState && !widgetOpen) return null;
      disarmReset();
      expireIfStale();
      const ts = nowMs();
      count += 1;
      if (firstTapMs === 0) firstTapMs = ts;
      lastTapMs = ts;
      const stepIdx = (count - 1) % TAPPER_CYCLE;
      lastStep = stepIdx;
      saveState();

      const freq = noteFreqForStep(stepIdx);
      playTapNote(stepIdx);
      ns.clockMeditation?.pulseHaptic?.(stepIdx === 0 && count > 1 ? 12 : 6);

      renderAbacus();
      const ratePerSec = renderRates();
      const avgIntervalMs = renderInterval();
      renderElapsed();
      triggerPulseVisual();
      return { count, stepIdx, freq, ratePerSec, avgIntervalMs };
    }

    return {
      init,
      open,
      close,
      toggle,
      reset,
      requestReset,
      tap,
      openWidget,
      closeWidget,
      toggleWidget,
      setStatsOpen,
      setWidgetStatsOpen,
      toggleStats,
      isOpen: () => openState,
      isWidgetOpen: () => widgetOpen,
      getState: () => ({
        open: openState,
        widgetOpen,
        widgetStatsOpen,
        statsOpen,
        count,
        firstTapMs,
        lastTapMs,
        elapsedMs: (count >= 1 && firstTapMs > 0 && lastTapMs >= firstTapMs) ? (lastTapMs - firstTapMs) : 0,
        stepIdx: lastStep,
        resetArmed,
        ratePerSec: computeLiveRatePerSec(count, firstTapMs, lastTapMs),
        avgIntervalMs: computeAvgIntervalMs(count, firstTapMs, lastTapMs)
      })
    };
  }

  ns.tapper = {
    TAPPER_CYCLE,
    noteFreqForStep,
    computeAvgIntervalMs,
    formatTapperInterval,
    formatTapperElapsed,
    isTapperExpired,
    getVisibleTapperUnits,
    computeLiveRatePerSec,
    formatTapperRate,
    createTapperController
  };
})();
