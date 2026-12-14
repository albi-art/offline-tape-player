// @ts-check
(() => {
  'use strict';

  const ns = /** @type {any} */ (window).TapeBeta = /** @type {any} */ (window).TapeBeta || {};
  const { clamp, computeTapBpm } = ns.utils;

  /** @param {Date} date */
  function formatLocalClockParts(date) {
    try {
      const parts = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' }).formatToParts(date);
      const hh = parts.find((p) => p.type === 'hour')?.value || String(date.getHours()).padStart(2, '0');
      const mm = parts.find((p) => p.type === 'minute')?.value || String(date.getMinutes()).padStart(2, '0');
      return { hh, mm };
    } catch {
      return {
        hh: String(date.getHours()).padStart(2, '0'),
        mm: String(date.getMinutes()).padStart(2, '0')
      };
    }
  }

  /**
   * @param {any} ctx
   */
  function createSoundController(ctx) {
    const { el, ICONS, state: s, ui: { showToast } } = ctx;

    /** @type {number | undefined} */
    let chimeNextTimer;
    /** @type {number | undefined} */
    let chimeHideTimer;
    /** @type {number | undefined} */
    let duckTimer;
    /** @type {number | undefined} */
    let duckRestoreTimer;
    /** @type {number | undefined} */
    let chimeSoundTimer;
    /** @type {number[]} */
    let rainVoiceTimers = [];
    /** @type {AudioContext | null} */
    let chimeAudioCtx = null;
    /** @type {AudioBufferSourceNode | null} */
    let bgNoiseSrc = null;
    /** @type {GainNode | null} */
    let bgNoiseGain = null;
    /** @type {number | undefined} */
    let bgNoiseStopTimer;

    const PULSE_TARGET = 10;
    const PULSE_RESET_MS = 2200;
    const PULSE_COOLDOWN_MS = 4000;
    /** @type {number[]} */
    let pulseTaps = [];
    let pulseCooldownUntil = 0;

    function clearRainVoice() {
      for (const id of rainVoiceTimers) clearTimeout(id);
      rainVoiceTimers = [];
      try { window.speechSynthesis?.cancel?.(); } catch {}
    }

    function speakRainWarning() {
      clearRainVoice();
      if (typeof window.speechSynthesis === 'undefined' || typeof SpeechSynthesisUtterance === 'undefined') return;
      const vol = clamp(s.curVolume > 0.01 ? s.curVolume : 0.7, 0.25, 1);
      [0, 800, 1600].forEach((delay) => {
        rainVoiceTimers.push(window.setTimeout(() => {
          try {
            const u = new SpeechSynthesisUtterance('Rain');
            u.lang = 'en-US';
            u.rate = 0.85;
            u.volume = vol;
            window.speechSynthesis.speak(u);
          } catch {}
        }, delay));
      });
    }

    function cancelAudioDuck() {
      clearInterval(duckTimer);
      duckTimer = undefined;
      clearTimeout(duckRestoreTimer);
      duckRestoreTimer = undefined;
      clearTimeout(chimeSoundTimer);
      chimeSoundTimer = undefined;
      clearRainVoice();
      el.audio.volume = s.curVolume;
    }

    /**
     * @param {number} fromVol
     * @param {number} toVol
     * @param {number} ms
     */
    function rampAudioVolume(fromVol, toVol, ms) {
      clearInterval(duckTimer);
      duckTimer = undefined;
      if (ms <= 0) {
        el.audio.volume = clamp(toVol, 0, 1);
        return;
      }
      const start = performance.now();
      const tick = () => {
        const p = clamp((performance.now() - start) / ms, 0, 1);
        const eased = 0.5 - 0.5 * Math.cos(Math.PI * p);
        el.audio.volume = clamp(fromVol + (toVol - fromVol) * eased, 0, 1);
        if (p >= 1) {
          clearInterval(duckTimer);
          duckTimer = undefined;
        }
      };
      tick();
      duckTimer = window.setInterval(tick, 25);
    }

    function getSharedAudioCtx() {
      const Ctx = window.AudioContext || /** @type {any} */ (window).webkitAudioContext;
      if (!Ctx) return null;
      if (!chimeAudioCtx) chimeAudioCtx = new Ctx();
      if (chimeAudioCtx.state === 'suspended') chimeAudioCtx.resume().catch(() => {});
      return chimeAudioCtx;
    }

    function getBgNoiseTargetGain() {
      let effVol = s.bgNoiseVol;
      const cs = ctx.clock.getState();
      if (cs.breathNoiseDucking) effVol = Math.min(effVol, 0.5);
      if (cs.clockTimerNoiseDucking) effVol = Math.min(effVol, 0.3);
      return Math.pow(effVol, 1.6) * 0.9;
    }

    /** @param {number} [tau] */
    function syncBgNoiseVolume(tau = 0.08) {
      if (!s.bgNoiseOn || !bgNoiseGain || !chimeAudioCtx) return;
      try {
        const now = chimeAudioCtx.currentTime;
        bgNoiseGain.gain.cancelScheduledValues(now);
        bgNoiseGain.gain.setTargetAtTime(getBgNoiseTargetGain(), now, tau);
      } catch {}
    }

    /**
     * @param {number} nextVol
     * @param {boolean} [persist]
     */
    function setBgNoiseVolume(nextVol, persist = true) {
      ctx.clock.clearNoiseDuckFlags();
      s.bgNoiseVol = Math.round(clamp(nextVol, 0.05, 1) * 100) / 100;
      syncBgNoiseVolume();
      if (persist) ctx.library.savePrefs();
      showToast(`Noise: ${Math.round(s.bgNoiseVol * 100)}%`);
    }

    /**
     * @param {boolean} enable
     * @param {{ persist?: boolean, silent?: boolean, fadeMs?: number }} [opts]
     */
    function setBgNoise(enable, { persist = true, silent = false, fadeMs = 1400 } = {}) {
      s.bgNoiseOn = Boolean(enable);
      document.body.classList.toggle('noise-on', s.bgNoiseOn);
      if (persist) ctx.library.savePrefs();
      clearTimeout(bgNoiseStopTimer);
      bgNoiseStopTimer = undefined;

      if (s.bgNoiseOn) {
        try {
          const audioCtx = getSharedAudioCtx();
          if (!audioCtx) { s.bgNoiseOn = false; document.body.classList.remove('noise-on'); return; }
          let isNew = false;
          if (!bgNoiseSrc || !bgNoiseGain) {
            isNew = true;
            const sampleRate = audioCtx.sampleRate;
            const length = sampleRate * 4;
            const buf = audioCtx.createBuffer(2, length, sampleRate);
            for (let ch = 0; ch < 2; ch++) {
              const data = buf.getChannelData(ch);
              let b0 = 0, b1 = 0, b2 = 0;
              for (let i = 0; i < length; i++) {
                const white = Math.random() * 2 - 1;
                b0 = 0.997 * b0 + white * 0.029;
                b1 = 0.985 * b1 + white * 0.032;
                b2 = 0.950 * b2 + white * 0.048;
                data[i] = clamp((b0 + b1 + b2 + white * 0.05) * 0.28, -1, 1);
              }
            }
            const src = audioCtx.createBufferSource();
            src.buffer = buf;
            src.loop = true;

            const filter = audioCtx.createBiquadFilter();
            filter.type = 'lowpass';
            filter.frequency.value = 1100;

            const gain = audioCtx.createGain();
            gain.gain.value = 0.0001;
            gain.gain.setValueAtTime(0.0001, audioCtx.currentTime);

            src.connect(filter);
            filter.connect(gain);
            gain.connect(audioCtx.destination);
            src.start();

            bgNoiseSrc = src;
            bgNoiseGain = gain;
          }
          const scheduleRampIn = () => {
            if (!s.bgNoiseOn || !bgNoiseGain || !chimeAudioCtx) return;
            const now = chimeAudioCtx.currentTime;
            const startGain = isNew ? 0.0001 : Math.max(0.0001, bgNoiseGain.gain.value);
            bgNoiseGain.gain.cancelScheduledValues(now);
            bgNoiseGain.gain.setValueAtTime(startGain, now);
            bgNoiseGain.gain.setTargetAtTime(Math.max(0.0002, getBgNoiseTargetGain()), now, 0.55);
          };
          if (audioCtx.state === 'suspended') {
            audioCtx.resume().then(scheduleRampIn).catch(() => {});
          } else {
            scheduleRampIn();
          }
          if (!silent) showToast(`Noise: ON (${Math.round(s.bgNoiseVol * 100)}%)`);
        } catch {
          s.bgNoiseOn = false;
          document.body.classList.remove('noise-on');
        }
        return;
      }

      const offMs = Math.max(50, Number(fadeMs) || 1400);
      if (bgNoiseGain && chimeAudioCtx) {
        try {
          const now = chimeAudioCtx.currentTime;
          const curG = Math.max(0.0001, bgNoiseGain.gain.value);
          bgNoiseGain.gain.cancelScheduledValues(now);
          bgNoiseGain.gain.setValueAtTime(curG, now);
          bgNoiseGain.gain.setTargetAtTime(0.0001, now, (offMs / 1000) * 0.25);
        } catch {}
      }
      bgNoiseStopTimer = window.setTimeout(() => {
        bgNoiseStopTimer = undefined;
        if (s.bgNoiseOn) return;
        try { bgNoiseSrc?.stop(); } catch {}
        bgNoiseSrc = null;
        bgNoiseGain = null;
      }, offMs + 50);
      if (!silent) showToast('Noise: OFF');
    }

    /** @param {boolean} isFullHour */
    function playChimeSound(isFullHour) {
      try {
        const audioCtx = getSharedAudioCtx();
        if (!audioCtx) return;

        const now = audioCtx.currentTime + 0.08;
        const gainScale = Math.max(0.08, s.curVolume * 0.22);
        const seq = isFullHour
          ? [
              { f: 392.0, at: 0 },
              { f: 523.25, at: 0.48 },
              { f: 659.25, at: 0.96 },
              { f: 587.33, at: 1.56 },
              { f: 523.25, at: 2.08 }
            ]
          : [
              { f: 392.0, at: 0 },
              { f: 523.25, at: 0.45 },
              { f: 659.25, at: 0.9 }
            ];

        seq.forEach(({ f, at }, i) => {
          const t = now + at;
          const decay = i === seq.length - 1 ? 2.6 : 1.75;
          const osc1 = audioCtx.createOscillator();
          const osc2 = audioCtx.createOscillator();
          const g = audioCtx.createGain();
          const g2 = audioCtx.createGain();

          osc1.type = 'sine';
          osc1.frequency.setValueAtTime(f, t);
          osc2.type = 'triangle';
          osc2.frequency.setValueAtTime(f * 2, t);

          g.gain.setValueAtTime(0.0001, t);
          g.gain.linearRampToValueAtTime(gainScale, t + 0.06);
          g.gain.exponentialRampToValueAtTime(0.0001, t + decay);

          g2.gain.setValueAtTime(0.0001, t);
          g2.gain.linearRampToValueAtTime(gainScale * 0.1, t + 0.05);
          g2.gain.exponentialRampToValueAtTime(0.0001, t + decay * 0.55);

          osc1.connect(g);
          osc2.connect(g2);
          g2.connect(g);
          g.connect(audioCtx.destination);

          osc1.start(t);
          osc2.start(t);
          osc1.stop(t + decay + 0.05);
          osc2.stop(t + decay * 0.6);
        });
      } catch {}
    }

    /**
     * @param {boolean} isFullHour
     * @param {{ rainVoice?: boolean }} [opts]
     */
    function runChimeAudioSequence(isFullHour, { rainVoice = false } = {}) {
      clearTimeout(duckRestoreTimer);
      clearTimeout(chimeSoundTimer);
      clearRainVoice();
      const isPlayingMusic = Boolean(el.audio.src && !el.audio.paused && s.curVolume > 0.01);
      const fadeOutMs = isPlayingMusic ? 1400 : 0;
      const chimeTailMs = rainVoice ? 4800 : (isFullHour ? 3800 : 2500);

      if (isPlayingMusic) {
        rampAudioVolume(el.audio.volume, 0, fadeOutMs);
      }

      chimeSoundTimer = window.setTimeout(() => {
        chimeSoundTimer = undefined;
        if (isPlayingMusic) {
          clearInterval(duckTimer);
          duckTimer = undefined;
          el.audio.volume = 0;
        }
        playChimeSound(isFullHour);
        if (rainVoice) {
          rainVoiceTimers.push(window.setTimeout(speakRainWarning, 1500));
        }
      }, fadeOutMs + 80);

      if (isPlayingMusic) {
        duckRestoreTimer = window.setTimeout(() => {
          duckRestoreTimer = undefined;
          rampAudioVolume(el.audio.volume, s.curVolume, 1500);
        }, fadeOutMs + chimeTailMs);
      }
    }

    function clearSheetChimeTimer() {
      clearTimeout(chimeHideTimer);
      chimeHideTimer = undefined;
    }

    /**
     * @param {Node} node
     * @param {number} visMs
     */
    function showSheetOverlay(node, visMs) {
      clearTimeout(chimeHideTimer);
      el.sheetBtn.classList.add('chime');
      el.chevron.replaceChildren(node);
      chimeHideTimer = window.setTimeout(clearSheetChime, visMs);
    }

    function clearSheetChime() {
      clearSheetChimeTimer();
      if (ctx.timers?.isStopwatchRunning()) {
        ctx.timers.renderStopwatchRunning();
        return;
      }
      if (!el.sheetBtn.classList.contains('chime')) return;
      el.sheetBtn.classList.remove('chime');
      el.chevron.innerHTML = (el.plSheet.classList.contains('open') && s.plExpanded) ? ICONS.down : ICONS.up;
    }

    /**
     * @param {Date} date
     * @param {number} visMs
     */
    function showSheetClock(date, visMs) {
      clearTimeout(chimeHideTimer);
      const { hh, mm } = formatLocalClockParts(date);
      el.sheetBtn.classList.add('chime');
      const clockEl = document.createElement('span');
      clockEl.className = 'sheet-chime-clock';
      clockEl.style.animationDuration = `${visMs}ms`;
      const hEl = document.createElement('span');
      hEl.textContent = hh;
      const cEl = document.createElement('span');
      cEl.className = 'sheet-chime-colon';
      cEl.textContent = ':';
      const mEl = document.createElement('span');
      mEl.textContent = mm;
      clockEl.append(hEl, cEl, mEl);
      el.chevron.replaceChildren(clockEl);
      chimeHideTimer = window.setTimeout(clearSheetChime, visMs);
    }

    /**
     * @param {string} mainText
     * @param {{ visMs: number, unit?: string, counting?: boolean }} opts
     */
    function showSheetPulse(mainText, { visMs, unit = '', counting = false }) {
      clearTimeout(chimeHideTimer);
      el.sheetBtn.classList.add('chime');
      const wrap = document.createElement('span');
      wrap.className = counting ? 'sheet-pulse-readout counting' : 'sheet-pulse-readout';
      if (!counting) wrap.style.animationDuration = `${visMs}ms`;
      const mainEl = document.createElement('span');
      mainEl.textContent = mainText;
      wrap.append(mainEl);
      if (unit) {
        const unitEl = document.createElement('span');
        unitEl.className = 'sheet-pulse-unit';
        unitEl.textContent = unit;
        wrap.append(unitEl);
      }
      el.chevron.replaceChildren(wrap);
      chimeHideTimer = window.setTimeout(clearSheetChime, visMs);
    }

    /** @param {number} tapMs */
    function handleBgTap(tapMs) {
      if (tapMs < pulseCooldownUntil) return;
      if (pulseTaps.length && (tapMs - pulseTaps[pulseTaps.length - 1]) > PULSE_RESET_MS) {
        pulseTaps = [];
      }
      pulseTaps.push(tapMs);
      if (pulseTaps.length >= PULSE_TARGET) {
        const bpm = computeTapBpm(pulseTaps);
        pulseTaps = [];
        pulseCooldownUntil = performance.now() + PULSE_COOLDOWN_MS;
        if (bpm > 0) showSheetPulse(`♥ ${bpm}`, { visMs: 6000, unit: 'bpm' });
        return;
      }
      if (pulseTaps.length >= 3) {
        showSheetPulse(`♥ ${pulseTaps.length}/${PULSE_TARGET}`, { visMs: 2500, counting: true });
        return;
      }
      showSheetClock(new Date(), 4500);
    }

    /**
     * @param {boolean} [force]
     * @param {boolean | null} [forceFullHour]
     * @param {boolean | null} [forceRainVoice]
     */
    function triggerHalfHourChime(force = false, forceFullHour = null, forceRainVoice = null) {
      if (!force && !s.chimeOn) return;
      if (!el.launcher.classList.contains('hidden')) return;
      const now = new Date();
      const isFullHour = forceFullHour !== null ? forceFullHour : now.getMinutes() === 0;
      const displayDate = (forceFullHour === true && now.getMinutes() === 59) ? new Date(now.getTime() + 60000) : new Date(now.getTime());
      if (forceFullHour === true) displayDate.setMinutes(0, 0, 0);
      else if (forceFullHour === false) displayDate.setMinutes(30, 0, 0);
      const visMs = isFullHour ? 8200 : 7000;
      const rainVoice = forceRainVoice !== null
        ? Boolean(forceRainVoice)
        : Boolean(!force && !isFullHour && s.chimeOn && ctx.weather?.shouldAnnounceRainSoon(displayDate));
      showSheetClock(displayDate, visMs);
      runChimeAudioSequence(isFullHour, { rainVoice });
    }

    function scheduleHalfHourChime() {
      clearTimeout(chimeNextTimer);
      const now = new Date();
      const mins = now.getMinutes();
      const nextMin = mins < 30 ? 30 : 60;
      const targetIsFullHour = nextMin === 60;
      const delayMs = ((nextMin - mins) * 60 - now.getSeconds()) * 1000 - now.getMilliseconds() + 50;
      chimeNextTimer = window.setTimeout(() => {
        triggerHalfHourChime(false, targetIsFullHour);
        scheduleHalfHourChime();
      }, Math.max(1000, delayMs));
    }

    return {
      formatLocalClockParts,
      cancelAudioDuck,
      rampAudioVolume,
      getSharedAudioCtx,
      syncBgNoiseVolume,
      setBgNoiseVolume,
      setBgNoise,
      runChimeAudioSequence,
      clearSheetChime,
      clearSheetChimeTimer,
      showSheetOverlay,
      isSheetChimeActive: () => chimeHideTimer !== undefined,
      showSheetPulse,
      handleBgTap,
      resetPulseTaps: () => { pulseTaps = []; },
      triggerHalfHourChime,
      scheduleHalfHourChime
    };
  }

  ns.sound = { createSoundController };
})();
