// @ts-check
(() => {
  'use strict';

  const ns = /** @type {any} */ (window).TapeBeta = /** @type {any} */ (window).TapeBeta || {};

  const RATES = [1, 1.2, 1.4, 0.85];
  const DEFAULT_MAX_CHUNK_CHARS = 220;
  const DUCK_START_DELAY_MS = 180;
  const DUCK_FADE_OUT_MS = 1350;
  const SILENT_LEAD_IN_MS = 120;
  const SENTENCE_GAP_MS = 240;
  const SOFT_STOP_MUSIC_LEAD_MS = 280;
  const SOFT_STOP_MAX_MS = 260;
  const DUCK_FADE_IN_MS = 1350;

  /**
   * Detect strings that look like session links/hashes even if malformed,
   * so session paste validation still reports "Invalid session hash" instead of reading them aloud.
   * @param {string} raw
   */
  function looksLikeSessionHash(raw) {
    const s = String(raw || '').trim();
    if (!s || /\s/.test(s)) return false;
    if (/(?:^|[#?&])s=[A-Za-z0-9_-]+/.test(s)) return true;
    return /^[A-Za-z0-9_-]{24,}$/.test(s);
  }

  /**
   * Strip Markdown formatting, long code blocks, and bare URLs so TTS sounds natural.
   * @param {string} raw
   */
  function cleanTextForSpeech(raw) {
    let text = String(raw || '').replace(/\r\n?/g, '\n');

    // Drop long fenced code blocks; keep short snippets readable without backticks
    text = text.replace(/```[^\n]*\n?([\s\S]*?)```/g, (_, body) => {
      const inner = String(body || '').trim();
      return inner.length > 80 ? '\n' : ` ${inner.replace(/\s+/g, ' ')} `;
    });

    // Images and links -> keep label/alt text
    text = text.replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1');
    text = text.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');

    // Bare URLs
    text = text.replace(/https?:\/\/\S+/gi, '');

    const lines = text.split('\n').map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return '';
      // Skip markdown table divider rows like | --- | --- |
      if (/^\|?[\s:-]+\|[\s|:-]*$/.test(trimmed)) return '';
      let out = trimmed;
      // Strip table edge pipes and replace inner pipes with pauses
      if (/^\|.*\|$/.test(out)) {
        out = out.slice(1, -1).replace(/\|/g, ', ');
      }
      // Headings, blockquotes, list markers
      out = out.replace(/^#{1,6}\s+/, '');
      out = out.replace(/^>\s*/, '');
      out = out.replace(/^(?:[-*+•]|\d+[.)])\s+/, '');
      // Emphasis & inline code markers
      out = out.replace(/`([^`]+)`/g, '$1');
      out = out.replace(/(\*\*|__|~~)/g, '');
      out = out.replace(/\*([^*\n]+)\*/g, '$1');
      out = out.replace(/`/g, '');
      out = out.replace(/\s+/g, ' ').trim();
      return out;
    });

    return lines.filter(Boolean).join('\n').trim();
  }

  /**
   * @param {string} str
   * @param {number} maxChars
   * @returns {string[]}
   */
  function splitLongSegment(str, maxChars) {
    /** @type {string[]} */
    const out = [];
    let rest = str.trim();
    while (rest.length > maxChars) {
      const slice = rest.slice(0, maxChars + 1);
      let cut = -1;
      for (const sep of [' — ', '; ', ', ']) {
        const idx = slice.lastIndexOf(sep);
        if (idx >= Math.floor(maxChars * 0.4)) {
          cut = idx + sep.trimEnd().length;
          break;
        }
      }
      if (cut === -1) {
        const sp = slice.lastIndexOf(' ');
        cut = sp >= Math.floor(maxChars * 0.4) ? sp : maxChars;
      }
      const part = rest.slice(0, cut).trim();
      if (part) out.push(part);
      rest = rest.slice(cut).trim();
    }
    if (rest) out.push(rest);
    return out;
  }

  /**
   * Split cleaned text into sentence-sized chunks safe for Android Chrome speechSynthesis.
   * @param {string} text
   * @param {number} [maxChars]
   * @returns {string[]}
   */
  function splitIntoChunks(text, maxChars = DEFAULT_MAX_CHUNK_CHARS) {
    const cleaned = String(text || '').trim();
    if (!cleaned) return [];
    const limit = Math.max(40, Math.round(Number(maxChars) || DEFAULT_MAX_CHUNK_CHARS));
    /** @type {string[]} */
    const chunks = [];
    const paragraphs = cleaned.split(/\n+/);
    for (const para of paragraphs) {
      const p = para.trim();
      if (!p) continue;
      const sentences = p.split(/(?<=[.!?…])\s+/);
      for (const sent of sentences) {
        const s = sent.trim();
        if (!s || !/[\p{L}\p{N}]/u.test(s)) continue;
        if (s.length <= limit) {
          chunks.push(s);
        } else {
          for (const part of splitLongSegment(s, limit)) {
            if (part && /[\p{L}\p{N}]/u.test(part)) chunks.push(part);
          }
        }
      }
    }
    return chunks;
  }

  /**
   * Detect ru-RU vs en-US with tolerance for inline English terms inside Russian prose.
   * @param {string} text
   * @param {string} [fallback]
   */
  function detectLang(text, fallback = 'en-US') {
    const s = String(text || '');
    const cyr = (s.match(/[А-Яа-яЁё]/g) || []).length;
    const lat = (s.match(/[A-Za-z]/g) || []).length;
    if (cyr > 0 && cyr >= lat * 0.25) return 'ru-RU';
    if (lat > 0) return 'en-US';
    return fallback;
  }

  /**
   * @param {any} ctx
   */
  function createTtsController(ctx) {
    const { el, state: s, ui: { showToast } } = ctx;

    /** @type {string[]} */
    let chunks = [];
    let index = 0;
    let active = false;
    let paused = false;
    let ducking = false;
    let noiseDucking = false;
    let rateIdx = 0;
    let speechGen = 0;
    let baseLang = 'en-US';
    let resumeAfterChime = false;
    let suspendedByAlarm = false;
    /** @type {number | undefined} */
    let speakDelayTimer;
    /** @type {number | undefined} */
    let duckStartTimer;
    /** @type {number | undefined} */
    let softStopLeadTimer;
    /** @type {number | undefined} */
    let softStopTimer;
    /** @type {SpeechSynthesisUtterance | null} */
    let currentUtt = null;

    function renderToast() {
      if (!active || !chunks.length) return;
      ctx.ui?.showTtsToast?.({
        index,
        total: chunks.length,
        text: chunks[index] || '',
        paused,
        rate: RATES[rateIdx],
        clean: Boolean(s.appClean),
        onPrev: () => step(-1),
        onToggle: togglePause,
        onNext: () => step(1),
        onRate: cycleRate,
        onStop: stop
      });
    }

    function restoreDucking() {
      clearTimeout(duckStartTimer);
      duckStartTimer = undefined;
      const hadDuck = ducking;
      const hadNoiseDuck = noiseDucking;
      ducking = false;
      noiseDucking = false;
      if (hadDuck && !s.fadingToPause && el.audio && !el.audio.paused) {
        const targetVol = typeof ctx.player?.getTargetAudioVolume === 'function'
          ? ctx.player.getTargetAudioVolume()
          : s.curVolume;
        ctx.sound?.rampAudioVolume?.(el.audio.volume, targetVol, DUCK_FADE_IN_MS);
      }
      if (hadNoiseDuck) {
        ctx.sound?.syncBgNoiseVolume?.(0.45);
      }
    }

    function detachCurrentUtt() {
      if (!currentUtt) return;
      currentUtt.onboundary = null;
      currentUtt.onend = null;
      currentUtt.onerror = null;
      currentUtt = null;
    }

    function cancelSpeech() {
      speechGen += 1;
      clearTimeout(speakDelayTimer);
      speakDelayTimer = undefined;
      clearTimeout(duckStartTimer);
      duckStartTimer = undefined;
      clearTimeout(softStopLeadTimer);
      softStopLeadTimer = undefined;
      clearTimeout(softStopTimer);
      softStopTimer = undefined;
      detachCurrentUtt();
      try { window.speechSynthesis?.cancel?.(); } catch {}
    }

    /**
     * Wait for rising music (leadMs) then cancel at the next word boundary (or SOFT_STOP_MAX_MS fallback).
     * @param {{ leadMs?: number, onDone?: () => void }} [opts]
     */
    function softCancelSpeech({ leadMs = 0, onDone } = {}) {
      if (!currentUtt) {
        cancelSpeech();
        onDone?.();
        return;
      }
      speechGen += 1;
      clearTimeout(speakDelayTimer);
      speakDelayTimer = undefined;
      clearTimeout(softStopLeadTimer);
      softStopLeadTimer = undefined;
      clearTimeout(softStopTimer);
      softStopTimer = undefined;
      const utt = currentUtt;
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(softStopLeadTimer);
        softStopLeadTimer = undefined;
        clearTimeout(softStopTimer);
        softStopTimer = undefined;
        if (currentUtt === utt) detachCurrentUtt();
        else {
          utt.onboundary = null;
          utt.onend = null;
          utt.onerror = null;
        }
        try { window.speechSynthesis?.cancel?.(); } catch {}
        onDone?.();
      };
      const armBoundaryStop = () => {
        softStopLeadTimer = undefined;
        if (done) return;
        utt.onboundary = (/** @type {any} */ ev) => {
          if (!ev?.name || ev.name === 'word') finish();
        };
        softStopTimer = window.setTimeout(finish, SOFT_STOP_MAX_MS);
      };
      utt.onend = finish;
      utt.onerror = finish;
      if (leadMs > 0) {
        softStopLeadTimer = window.setTimeout(armBoundaryStop, leadMs);
      } else {
        armBoundaryStop();
      }
    }

    /** @param {{ userAction?: boolean, delayMs?: number, duckDelayMs?: number }} [opts] */
    function beginSpeakingCurrent({ userAction = false, delayMs, duckDelayMs } = {}) {
      if (!active || !chunks.length) return;
      const synth = window.speechSynthesis;
      const Utt = window.SpeechSynthesisUtterance;
      if (typeof synth?.speak !== 'function' || typeof Utt !== 'function') {
        showToast?.('TTS unavailable');
        stop({ immediate: true });
        return;
      }

      cancelSpeech();
      const gen = speechGen;
      paused = false;

      const hasPlayingMusic = Boolean(el.audio && !el.audio.paused && s.curVolume > 0.18);
      const needFreshDuck = !ducking && hasPlayingMusic;
      const startDuck = () => {
        duckStartTimer = undefined;
        if (gen !== speechGen || !active || paused) return;
        if (el.audio && !el.audio.paused && s.curVolume > 0.18) {
          ducking = true;
          const targetVol = typeof ctx.player?.getTargetAudioVolume === 'function'
            ? ctx.player.getTargetAudioVolume()
            : (s.bgNoiseOn ? 0.12 : 0.18);
          ctx.sound?.rampAudioVolume?.(el.audio.volume, targetVol, DUCK_FADE_OUT_MS);
        }
        if (s.bgNoiseOn && s.bgNoiseVol > 0.3) {
          noiseDucking = true;
          ctx.sound?.syncBgNoiseVolume?.(0.22);
        }
      };
      if (hasPlayingMusic) {
        const effDuckDelay = duckDelayMs !== undefined
          ? duckDelayMs
          : (needFreshDuck ? DUCK_START_DELAY_MS : 0);
        if (effDuckDelay > 0) {
          duckStartTimer = window.setTimeout(startDuck, effDuckDelay);
        } else {
          startDuck();
        }
      } else if (s.bgNoiseOn && s.bgNoiseVol > 0.3) {
        noiseDucking = true;
        ctx.sound?.syncBgNoiseVolume?.(0.22);
      }
      ctx.sound?.syncTtsKeepalive?.(true, userAction);
      renderToast();

      const waitMs = delayMs !== undefined
        ? delayMs
        : (hasPlayingMusic ? 0 : SILENT_LEAD_IN_MS);

      const launchUtterance = () => {
        speakDelayTimer = undefined;
        if (gen !== speechGen || !active || paused) return;
        const chunk = chunks[index] || '';
        const utt = new Utt(chunk);
        utt.lang = detectLang(chunk, baseLang);
        utt.rate = RATES[rateIdx];
        utt.volume = 1;
        currentUtt = utt;
        utt.onend = () => {
          if (currentUtt === utt) currentUtt = null;
          if (gen !== speechGen || !active || paused) return;
          if (index + 1 < chunks.length) {
            index += 1;
            beginSpeakingCurrent({ userAction: false, delayMs: SENTENCE_GAP_MS });
          } else {
            stop({ immediate: true });
          }
        };
        utt.onerror = (/** @type {any} */ ev) => {
          if (currentUtt === utt) currentUtt = null;
          if (gen !== speechGen || !active || paused) return;
          const err = String(ev?.error || '');
          if (err === 'interrupted' || err === 'canceled') return;
          if (err === 'not-allowed') {
            pause({ immediate: true });
            return;
          }
          if (index + 1 < chunks.length) {
            index += 1;
            beginSpeakingCurrent({ userAction: false, delayMs: SENTENCE_GAP_MS });
          } else {
            stop({ immediate: true });
          }
        };
        try {
          synth.speak(utt);
        } catch {
          pause({ immediate: true });
        }
      };

      if (waitMs > 0) {
        speakDelayTimer = window.setTimeout(launchUtterance, waitMs);
      } else {
        launchUtterance();
      }
    }

    /**
     * @param {string} raw
     * @param {{ autoStart?: boolean }} [opts]
     */
    function speakText(raw, { autoStart = true } = {}) {
      if (typeof window.speechSynthesis?.speak !== 'function' || typeof window.SpeechSynthesisUtterance !== 'function') {
        showToast?.('TTS unavailable');
        return false;
      }
      const cleaned = cleanTextForSpeech(raw);
      const nextChunks = splitIntoChunks(cleaned);
      if (!nextChunks.length) {
        showToast?.('Nothing to read');
        return false;
      }
      baseLang = detectLang(cleaned, 'en-US');
      chunks = nextChunks;
      index = 0;
      active = true;
      paused = !autoStart;
      resumeAfterChime = false;
      suspendedByAlarm = false;
      if (autoStart) {
        beginSpeakingCurrent({ userAction: true });
      } else {
        cancelSpeech();
        restoreDucking();
        ctx.sound?.syncTtsKeepalive?.(false);
        renderToast();
      }
      return true;
    }

    /** @param {{ immediate?: boolean }} [opts] */
    function pause({ immediate = false } = {}) {
      if (!active || paused) return;
      resumeAfterChime = false;
      suspendedByAlarm = false;
      paused = true;
      renderToast();
      const wasDucked = ducking;
      restoreDucking();
      const finish = () => {
        ctx.sound?.syncTtsKeepalive?.(false);
      };
      if (immediate || !currentUtt) {
        cancelSpeech();
        finish();
      } else {
        softCancelSpeech({ leadMs: wasDucked ? SOFT_STOP_MUSIC_LEAD_MS : 0, onDone: finish });
      }
    }

    function resume() {
      if (!active || !paused) return;
      resumeAfterChime = false;
      suspendedByAlarm = false;
      beginSpeakingCurrent({ userAction: true });
    }

    function togglePause() {
      if (!active) return;
      if (paused) resume();
      else pause();
    }

    /** @param {number} delta */
    function step(delta) {
      if (!active || !chunks.length) return;
      resumeAfterChime = false;
      suspendedByAlarm = false;
      const next = Math.max(0, Math.min(chunks.length - 1, index + (Number(delta) || 0)));
      index = next;
      if (paused) renderToast();
      else beginSpeakingCurrent({ userAction: true, delayMs: 0 });
    }

    function cycleRate() {
      rateIdx = (rateIdx + 1) % RATES.length;
      if (!active) return;
      if (paused) renderToast();
      else beginSpeakingCurrent({ userAction: true, delayMs: 0 });
    }

    /** Temporarily pause TTS while the half-hour chime plays (auto-resumes afterwards). */
    function suspendForChime() {
      if (!active || paused) return false;
      resumeAfterChime = true;
      paused = true;
      cancelSpeech();
      // Do not ramp volume up here — runChimeAudioSequence is fading music to 0 for the chime.
      ducking = false;
      noiseDucking = false;
      renderToast();
      return true;
    }

    /** Auto-resume TTS on the same sentence after the half-hour chime finishes. */
    function resumeFromChime() {
      if (!active || !resumeAfterChime) return false;
      resumeAfterChime = false;
      if (suspendedByAlarm) return false;
      beginSpeakingCurrent({ userAction: false, delayMs: 0, duckDelayMs: 0 });
      return true;
    }

    /** Pause TTS cleanly for a clock timer alarm without discarding the text or position. */
    function pauseForAlarm() {
      if (!active) return false;
      resumeAfterChime = false;
      suspendedByAlarm = true;
      paused = true;
      cancelSpeech();
      // Leave music ducking under clock.js alarm control.
      ducking = false;
      noiseDucking = false;
      ctx.sound?.syncTtsKeepalive?.(false);
      return true;
    }

    /** Restore the paused TTS toast when the clock timer alarm finishes. */
    function onAlarmEnded() {
      if (!active || !suspendedByAlarm) return false;
      suspendedByAlarm = false;
      renderToast();
      return true;
    }

    /** @param {{ immediate?: boolean }} [opts] */
    function stop({ immediate = false } = {}) {
      if (!active) return;
      active = false;
      paused = false;
      resumeAfterChime = false;
      suspendedByAlarm = false;
      chunks = [];
      index = 0;
      ctx.ui?.hideTtsToast?.();
      const wasDucked = ducking;
      restoreDucking();
      const finish = () => {
        ctx.sound?.syncTtsKeepalive?.(false);
      };
      if (immediate || !currentUtt) {
        cancelSpeech();
        finish();
      } else {
        softCancelSpeech({ leadMs: wasDucked ? SOFT_STOP_MUSIC_LEAD_MS : 0, onDone: finish });
      }
    }

    function getState() {
      return {
        active,
        paused,
        ducking,
        noiseDucking,
        resumeAfterChime,
        suspendedByAlarm,
        index,
        total: chunks.length,
        rate: RATES[rateIdx],
        lang: baseLang
      };
    }

    return {
      speakText,
      pause,
      resume,
      togglePause,
      step,
      cycleRate,
      suspendForChime,
      resumeFromChime,
      pauseForAlarm,
      onAlarmEnded,
      stop,
      refreshToast: renderToast,
      getState
    };
  }

  ns.tts = {
    cleanTextForSpeech,
    splitIntoChunks,
    detectLang,
    looksLikeSessionHash,
    createTtsController
  };
})();
