// @ts-check
(() => {
  'use strict';

  const ns = /** @type {any} */ (window).TapeBeta = /** @type {any} */ (window).TapeBeta || {};
  const { isObj, storage, escapeHtml, closestEl } = ns.utils;

  const STALE_MS = 60 * 60 * 1000;
  const MAX_RECENT_LOCATIONS = 8;
  const RAIN_PROB_MIN = 50;
  const RAIN_MM_MIN = 0.3;

  /**
   * Format a local ISO timestamp ("YYYY-MM-DDTHH:MM") for a given UTC offset in seconds.
   * @param {number} nowMs
   * @param {number} utcOffsetSec
   * @returns {string}
   */
  function getNowIsoAtOffset(nowMs, utcOffsetSec) {
    const d = new Date(nowMs + (Number(utcOffsetSec) || 0) * 1000);
    const y = d.getUTCFullYear();
    const mo = String(d.getUTCMonth() + 1).padStart(2, '0');
    const day = String(d.getUTCDate()).padStart(2, '0');
    const h = String(d.getUTCHours()).padStart(2, '0');
    const m = String(d.getUTCMinutes()).padStart(2, '0');
    return `${y}-${mo}-${day}T${h}:${m}`;
  }

  /**
   * Binary rain check for WMO weather codes (rain, showers, thunderstorm; ignores drizzle & snow).
   * @param {number} code
   * @returns {boolean}
   */
  function isRainCode(code) {
    const c = Number(code);
    if (!Number.isFinite(c)) return false;
    return (c >= 61 && c <= 67) || (c >= 80 && c <= 82) || c >= 95;
  }

  /**
   * Extract rainy clock hours (0..23) for the next 12 hours from Open-Meteo hourly arrays.
   * Ignores low-probability (< 50%) and trace (< 0.3 mm/h) precipitation when those arrays are provided.
   * @param {string[]} times
   * @param {number[]} codes
   * @param {string} [nowIso]
   * @param {number[]} [probs]
   * @param {number[]} [precs]
   * @returns {number[]}
   */
  function extractRainHours(times, codes, nowIso = '', probs = undefined, precs = undefined) {
    if (!Array.isArray(times) || !Array.isArray(codes)) return [];
    let startIdx = 0;
    if (nowIso) {
      const hourPrefix = String(nowIso).slice(0, 13);
      const found = times.findIndex((t) => String(t || '').startsWith(hourPrefix));
      if (found >= 0) startIdx = found;
    }
    const endIdx = Math.min(startIdx + 12, times.length, codes.length);
    const hasProbs = Array.isArray(probs) && probs.length > 0;
    const hasPrecs = Array.isArray(precs) && precs.length > 0;
    /** @type {number[]} */
    const out = [];
    for (let i = startIdx; i < endIdx; i++) {
      if (!isRainCode(codes[i])) continue;
      if (hasProbs && typeof probs[i] === 'number' && Number.isFinite(probs[i]) && probs[i] < RAIN_PROB_MIN) continue;
      if (hasPrecs && typeof precs[i] === 'number' && Number.isFinite(precs[i]) && precs[i] < RAIN_MM_MIN) continue;
      const t = String(times[i] || '');
      const m = t.match(/T(\d{2})/);
      if (!m) continue;
      const h = Number(m[1]);
      if (Number.isInteger(h) && h >= 0 && h <= 23) out.push(h);
    }
    return out;
  }

  /**
   * Extract [sunrise, daytime-peak] rounded temperatures for today (or tomorrow if past sunset).
   * @param {string} nowIso
   * @param {string[]} times
   * @param {number[]} temps
   * @param {string[]} sunrises
   * @param {string[]} sunsets
   * @returns {number[] | null}
   */
  function extractDayTemps(nowIso, times, temps, sunrises, sunsets) {
    if (!Array.isArray(times) || !Array.isArray(temps) || !Array.isArray(sunrises) || !Array.isArray(sunsets)) return null;
    const dayIdx = (nowIso && sunsets[0] && String(nowIso) > String(sunsets[0]) && sunrises[1] && sunsets[1]) ? 1 : 0;
    const srPrefix = String(sunrises[dayIdx] || '').slice(0, 13);
    const ssPrefix = String(sunsets[dayIdx] || '').slice(0, 13);
    if (!srPrefix || !ssPrefix) return null;
    const srIdx = times.findIndex((t) => String(t || '').startsWith(srPrefix));
    const ssIdx = times.findIndex((t) => String(t || '').startsWith(ssPrefix));
    if (srIdx < 0 || ssIdx < srIdx || ssIdx >= temps.length) return null;
    const srT = temps[srIdx];
    if (typeof srT !== 'number') return null;
    let peakT = srT;
    for (let i = srIdx; i <= ssIdx; i++) {
      if (typeof temps[i] === 'number' && temps[i] > peakT) peakT = temps[i];
    }
    return [Math.round(srT), Math.round(peakT)];
  }

  /**
   * Group consecutive rainy hours into contiguous dial arcs.
   * @param {number[]} rainHours
   * @returns {Array<{ startHour: number, count: number, label: string }>}
   */
  function groupRainSpans(rainHours) {
    if (!Array.isArray(rainHours) || !rainHours.length) return [];
    /** @type {Array<{ startHour: number, count: number, label: string }>} */
    const spans = [];
    let start = rainHours[0];
    let prev = rainHours[0];
    let count = 1;
    const pushSpan = () => {
      const end = (start + count) % 24;
      const fmt = (/** @type {number} */ h) => `${String(h).padStart(2, '0')}:00`;
      spans.push({ startHour: start, count, label: `${fmt(start)}–${fmt(end)}` });
    };
    for (let i = 1; i < rainHours.length; i++) {
      const h = rainHours[i];
      if (h === (prev + 1) % 24 && count < 12) {
        prev = h;
        count++;
      } else {
        pushSpan();
        start = h;
        prev = h;
        count = 1;
      }
    }
    pushSpan();
    return spans;
  }

  /**
   * True when rain is active this hour or starting within the next 30 minutes.
   * @param {number[]} rainHours
   * @param {Date} [date]
   * @returns {boolean}
   */
  function isRainImminent(rainHours, date = new Date()) {
    if (!Array.isArray(rainHours) || !rainHours.length) return false;
    const curHour = date.getHours();
    if (rainHours.includes(curHour)) return true;
    const nextHour = (curHour + 1) % 24;
    return date.getMinutes() >= 30 && rainHours.includes(nextHour);
  }

  /**
   * True when rain is predicted for the next hour and not already active this hour.
   * @param {number[]} rainHours
   * @param {Date} [date]
   * @returns {boolean}
   */
  function isRainStartingIn30Min(rainHours, date = new Date()) {
    if (!Array.isArray(rainHours) || !rainHours.length) return false;
    const curHour = date.getHours();
    const nextHour = (curHour + 1) % 24;
    return rainHours.includes(nextHour) && !rainHours.includes(curHour);
  }

  /**
   * Extract hourly temperatures for the next 12 hours from Open-Meteo hourly arrays.
   * @param {string[]} times
   * @param {number[]} temps
   * @param {string} [nowIso]
   * @returns {Array<{ hour: number, temp: number }>}
   */
  function extractHourlyTemps(times, temps, nowIso = '') {
    if (!Array.isArray(times) || !Array.isArray(temps)) return [];
    let startIdx = 0;
    if (nowIso) {
      const hourPrefix = String(nowIso).slice(0, 13);
      const found = times.findIndex((t) => String(t || '').startsWith(hourPrefix));
      if (found >= 0) startIdx = found;
    }
    const endIdx = Math.min(startIdx + 12, times.length, temps.length);
    /** @type {Array<{ hour: number, temp: number }>} */
    const out = [];
    for (let i = startIdx; i < endIdx; i++) {
      const temp = temps[i];
      if (typeof temp !== 'number' || !Number.isFinite(temp)) continue;
      const m = String(times[i] || '').match(/T(\d{2})/);
      if (!m) continue;
      const hour = Number(m[1]);
      if (Number.isInteger(hour) && hour >= 0 && hour <= 23) out.push({ hour, temp });
    }
    return out;
  }

  /**
   * Return a subtle timezone delta label (e.g. "-7h TZ") when city UTC offset differs from device clock,
   * or empty string when they match.
   * @param {number | null | undefined} cityOffsetSec
   * @param {number} [deviceOffsetSec]
   * @returns {string}
   */
  function formatTzMismatch(cityOffsetSec, deviceOffsetSec = -new Date().getTimezoneOffset() * 60) {
    if (typeof cityOffsetSec !== 'number' || !Number.isFinite(cityOffsetSec)) return '';
    const diffMin = Math.round((cityOffsetSec - deviceOffsetSec) / 60);
    if (Math.abs(diffMin) < 15) return '';
    const sign = diffMin > 0 ? '+' : '-';
    const absH = Math.abs(diffMin) / 60;
    const hStr = Number.isInteger(absH) ? String(absH) : absH.toFixed(1).replace(/\.0$/, '');
    return `${sign}${hStr}h TZ`;
  }

  /**
   * Convert Celsius to rounded display integer in 'C' or 'F'.
   * @param {number} celsius
   * @param {'C' | 'F'} [unit]
   * @returns {number}
   */
  function toDisplayTemp(celsius, unit = 'C') {
    return unit === 'F' ? Math.round((celsius * 9) / 5 + 32) : Math.round(celsius);
  }

  /**
   * Format rounded temperatures compactly for toast summary with degree symbol.
   * Example: [30, 34] -> "30° · 34°", [-12, -7] -> "-12° · -7°".
   * @param {number[]} temps
   * @param {'C' | 'F'} [unit]
   * @returns {string}
   */
  function formatCompactTempTrio(temps, unit = 'C') {
    if (!Array.isArray(temps) || !temps.length) return '';
    return temps.map((n) => `${toDisplayTemp(n, unit)}°`).join(' · ');
  }

  /**
   * Build SVG markup for the 12-hour rain ring (r = 53.5):
   * displays only rain arcs (completely clean during dry weather).
   * When breakDeg is provided (weather ON), omits the dashed off-ring and opens a crisp gap at breakDeg.
   * When windDirDeg (meteorological 0..360 FROM) is provided, draws a tiny dot orbiting the 6-o'clock drop
   * at that compass bearing: hidden for < 3 m/s, hollow for 3..3.9 m/s, solid for >= 4 m/s.
   * @param {number[]} rainHours
   * @param {number | null} [breakDeg]
   * @param {number | null} [windDirDeg]
   * @param {number | null} [windSpeedMs]
   * @returns {string}
   */
  function renderRainRingMarkup(rainHours, breakDeg = null, windDirDeg = null, windSpeedMs = null) {
    const R = 53.5;
    const hasBreak = typeof breakDeg === 'number' && Number.isFinite(breakDeg);
    const bDeg = hasBreak ? ((breakDeg % 360) + 360) % 360 : 0;
    const gapHalf = 5;
    const winStart = bDeg + gapHalf;
    const winEnd = bDeg + 360 - gapHalf;
    const nowH12 = Math.floor(bDeg / 30) % 12;

    const pt = (/** @type {number} */ deg, r = R) => {
      const rad = ((deg - 90) * Math.PI) / 180;
      return [60 + r * Math.cos(rad), 60 + r * Math.sin(rad)];
    };
    const parts = [];
    const pushArc = (/** @type {string} */ cls, /** @type {number} */ r, /** @type {number} */ a1, /** @type {number} */ a2) => {
      if (a2 - a1 < 1) return;
      const [x1, y1] = pt(a1, r);
      const [x2, y2] = pt(a2, r);
      const largeArc = (a2 - a1) > 180 ? 1 : 0;
      parts.push(`<path class="${cls}" d="M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}"/>`);
    };

    const groupForRing = (/** @type {number[]} */ hours) => {
      if (!hasBreak) return groupRainSpans(hours);
      const present = new Set(hours.map((h) => ((h % 12) + 12) % 12));
      if (!present.size) return [];
      if (present.size >= 12) return [{ startHour: nowH12, count: 12 }];
      const out = [];
      let i = 0;
      while (i < 12) {
        const h12 = (nowH12 + i) % 12;
        if (!present.has(h12)) { i++; continue; }
        let count = 1;
        while (i + count < 12 && present.has((nowH12 + i + count) % 12)) count++;
        out.push({ startHour: h12, count });
        i += count;
      }
      return out;
    };

    const pushSpans = (/** @type {number[]} */ hours, /** @type {number} */ r, /** @type {string} */ cls) => {
      const spans = groupForRing(hours);
      for (const sp of spans) {
        if (sp.count >= 12) {
          if (hasBreak) pushArc(cls, r, winStart, winEnd);
          else parts.push(`<circle class="${cls}" cx="60" cy="60" r="${r}"/>`);
          continue;
        }
        const pad = 2;
        let a1 = (sp.startHour % 12) * 30 + pad;
        let a2 = a1 + sp.count * 30 - pad * 2;
        if (hasBreak) {
          if (a1 < bDeg && sp.startHour % 12 !== nowH12) {
            a1 += 360;
            a2 += 360;
          }
          a1 = Math.max(a1, winStart);
          a2 = Math.min(a2, winEnd);
        }
        pushArc(cls, r, a1, a2);
      }
      return spans.length > 0;
    };
    const hasRain = pushSpans(rainHours, R, 'clock-rain-seg');
    const dropCls = hasRain ? 'clock-rain-drop active' : 'clock-rain-drop';
    parts.push(`<path class="${dropCls}" d="M 60 116.7 C 60 116.7 62.8 120.2 62.8 122.3 A 2.8 2.8 0 1 1 57.2 122.3 C 57.2 120.2 60 116.7 60 116.7 Z"/>`);
    if (typeof windDirDeg === 'number' && Number.isFinite(windDirDeg)) {
      const hasSpd = typeof windSpeedMs === 'number' && Number.isFinite(windSpeedMs);
      if (!hasSpd || windSpeedMs >= 3) {
        const windRad = (((windDirDeg % 360) - 90) * Math.PI) / 180;
        const wx = 60 + 6.5 * Math.cos(windRad);
        const wy = 121.1 + 6.5 * Math.sin(windRad);
        const lightCls = hasSpd && windSpeedMs < 4 ? ' light' : '';
        parts.push(`<circle class="clock-rain-wind${lightCls}" cx="${wx.toFixed(2)}" cy="${wy.toFixed(2)}" r="1.05"/>`);
      }
    }
    parts.push(`<circle class="clock-rain-hit" cx="60" cy="60" r="${R}"/>`);
    parts.push(`<rect class="clock-rain-drop-hit" x="42" y="112" width="36" height="18" rx="6"/>`);
    return parts.join('');
  }

  /**
   * @param {string} query
   */
  function buildGeocodeUrl(query) {
    return `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(String(query || '').trim())}&count=1`;
  }

  /**
   * @param {number} lat
   * @param {number} lon
   */
  function buildForecastUrl(lat, lon) {
    return `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(String(lat))}&longitude=${encodeURIComponent(String(lon))}&current=apparent_temperature,wind_direction_10m,wind_speed_10m&hourly=weather_code,apparent_temperature,precipitation_probability,precipitation&daily=sunrise,sunset&wind_speed_unit=ms&forecast_days=2&timezone=auto`;
  }

  /**
   * @param {any} ctx
   */
  function createWeatherController(ctx) {
    const { el, KEYS, ui: { setTip, showToast } } = ctx;
    const { bindHoldAction } = ns.ui;
    const storageKey = KEYS.weather;
    const setSheets = (/** @type {boolean} */ plOpen, /** @type {boolean} */ abOpen) => ctx.setSheets(plOpen, abOpen);

    /** @type {{ name: string, lat: number, lon: number, enabled: boolean, utcOffsetSec?: number, hourly?: { time: string[], code: number[], temp: number[], prob?: number[], prec?: number[] }, daily?: { sunrise: string[], sunset: string[] }, rainHours?: number[], dayTemps?: number[] | null, temp?: number | null, windDir?: number | null, windSpeed?: number | null, updatedMs?: number } | null} */
    let weatherCfg = null;
    /** @type {Array<{ name: string, lat: number, lon: number }>} */
    let recentLocs = [];
    /** @type {'C' | 'F'} */
    let tempUnit = 'C';
    let fetching = false;
    /** @type {number | undefined} */
    let weatherReadoutTimer;
    const legacyRecentKey = `${storageKey}_recent`;

    /**
     * @param {{ name: string, lat: number, lon: number }} loc
     */
    function addRecentLoc(loc) {
      const name = String(loc.name || '').trim();
      if (!name || !Number.isFinite(loc.lat) || !Number.isFinite(loc.lon)) return;
      const key = name.toLowerCase();
      recentLocs = [
        { name, lat: loc.lat, lon: loc.lon },
        ...recentLocs.filter((r) => r.name.toLowerCase() !== key)
      ].slice(0, MAX_RECENT_LOCATIONS);
      saveWeatherCfg();
      renderRecentLocs();
    }

    /** @param {number} idx */
    function removeRecentLoc(idx) {
      if (!Number.isInteger(idx) || idx < 0 || idx >= recentLocs.length) return;
      recentLocs = recentLocs.filter((_, i) => i !== idx);
      saveWeatherCfg();
      renderRecentLocs();
    }

    function renderRecentLocs() {
      if (!el.weatherRecent) return;
      if (!recentLocs.length) {
        el.weatherRecent.innerHTML = '';
        return;
      }
      const curName = weatherCfg?.name?.toLowerCase() || '';
      el.weatherRecent.innerHTML = recentLocs.map((loc, i) => {
        const active = curName && loc.name.toLowerCase() === curName ? ' active' : '';
        return `<span class="weather-recent-chip${active}" data-idx="${i}">`
          + `<button type="button" class="weather-recent-pick" data-idx="${i}">${escapeHtml(loc.name)}</button>`
          + `<button type="button" class="weather-recent-del" data-idx="${i}" aria-label="Remove ${escapeHtml(loc.name)}">×</button>`
          + '</span>';
      }).join('');
    }

    function isEnabled() {
      return Boolean(weatherCfg && weatherCfg.enabled);
    }

    /** @param {string | number[]} content @param {number} [autoHideMs] */
    function showWeatherReadout(content, autoHideMs = 0) {
      if (!el.weatherReadout) return;
      clearTimeout(weatherReadoutTimer);
      weatherReadoutTimer = undefined;
      let hasContent = false;
      if (Array.isArray(content) && content.length) {
        hasContent = true;
        const nCount = content.length;
        const stepDeg = 15;
        const arcR = 86;
        const labels = nCount === 1
          ? ['Feels like']
          : ['Sunrise', 'Day peak'];
        el.weatherReadout.innerHTML = content.map((n, idx) => {
          const r = Math.round(n);
          const abs = String(Math.abs(r));
          const signed = r > 0 ? `+${r}°C` : `${r}°C`;
          const tip = `${labels[idx] || 'Feels like'} · ${signed}`;
          const negCls = r < 0 ? ' weather-temp-neg' : '';
          const deg = (idx - (nCount - 1) / 2) * stepDeg;
          const dy = (1 - Math.cos((deg * Math.PI) / 180)) * arcR;
          return `<span class="weather-temp-val${negCls}" data-tip="${tip}" style="--arc-y:${dy.toFixed(1)}px;--arc-rot:${deg.toFixed(1)}deg">${abs}</span>`;
        }).join('');
      } else if (typeof content === 'string' && content) {
        hasContent = true;
        el.weatherReadout.textContent = content;
      } else {
        el.weatherReadout.textContent = '';
      }
      el.weatherReadout.classList.toggle('show', hasContent);
      if (autoHideMs > 0 && hasContent) {
        weatherReadoutTimer = window.setTimeout(() => {
          weatherReadoutTimer = undefined;
          el.weatherReadout?.classList.remove('show');
        }, autoHideMs);
      }
    }

    /** @param {number} [ms] */
    function flashWeatherReadout(ms = 2500) {
      void ms;
      showWeatherReadout('');
    }

    /** @param {number} [nowMs] */
    function resolveLiveSlice(nowMs = Date.now()) {
      if (!weatherCfg) return { rainHours: [], dayTemps: null };
      if (weatherCfg.hourly && Array.isArray(weatherCfg.hourly.time) && weatherCfg.hourly.time.length) {
        const nowIso = getNowIsoAtOffset(nowMs, weatherCfg.utcOffsetSec || 0);
        const rainHours = extractRainHours(weatherCfg.hourly.time, weatherCfg.hourly.code, nowIso, weatherCfg.hourly.prob, weatherCfg.hourly.prec);
        const dayTemps = weatherCfg.daily
          ? extractDayTemps(nowIso, weatherCfg.hourly.time, weatherCfg.hourly.temp, weatherCfg.daily.sunrise, weatherCfg.daily.sunset)
          : (weatherCfg.dayTemps || null);
        return { rainHours, dayTemps };
      }
      return {
        rainHours: Array.isArray(weatherCfg.rainHours) ? weatherCfg.rainHours : [],
        dayTemps: Array.isArray(weatherCfg.dayTemps) ? weatherCfg.dayTemps : null
      };
    }

    function renderUnitBtn() {
      if (!el.weatherUnitBtn) return;
      const isF = tempUnit === 'F';
      el.weatherUnitBtn.classList.toggle('is-f', isF);
      el.weatherUnitBtn.setAttribute('aria-checked', isF ? 'true' : 'false');
    }

    function toggleTempUnit() {
      tempUnit = tempUnit === 'F' ? 'C' : 'F';
      renderUnitBtn();
      saveWeatherCfg();
      renderWeatherUI();
      if (isEnabled() && weatherCfg) showToast(formatSummary());
    }

    function formatTempLine() {
      if (!weatherCfg) return '';
      const { dayTemps } = resolveLiveSlice();
      if (Array.isArray(dayTemps) && dayTemps.length >= 2) {
        return formatCompactTempTrio(dayTemps, tempUnit);
      }
      if (typeof weatherCfg.temp === 'number' && Number.isFinite(weatherCfg.temp)) {
        return `${toDisplayTemp(weatherCfg.temp, tempUnit)}°`;
      }
      return '';
    }

    function formatSummary() {
      if (!weatherCfg) return '';
      const { dayTemps } = resolveLiveSlice();
      const tz = formatTzMismatch(weatherCfg.utcOffsetSec);
      const tzTail = tz ? ` · ${tz}` : '';
      if (Array.isArray(dayTemps) && dayTemps.length >= 2) {
        return `${toDisplayTemp(dayTemps[0], tempUnit)}° · ${weatherCfg.name} · ${toDisplayTemp(dayTemps[1], tempUnit)}°${tzTail}`;
      }
      const tempLine = formatTempLine();
      return (tempLine ? `${weatherCfg.name} · ${tempLine}` : weatherCfg.name) + tzTail;
    }

    /** @param {Date} [date] */
    function syncRainSoon(date = new Date()) {
      if (!el.clockRainArc) return;
      const soon = Boolean(isEnabled() && weatherCfg && isRainImminent(resolveLiveSlice(date.getTime()).rainHours, date));
      el.clockRainArc.classList.toggle('rain-soon', soon);
    }

    function renderWeatherUI() {
      if (!el.clockRainArc) return;
      const on = isEnabled();
      const slice = on ? resolveLiveSlice() : { rainHours: [], dayTemps: null };
      const now = new Date();
      const breakDeg = ((now.getHours() % 12) + now.getMinutes() / 60) * 30;
      const windDir = on && typeof weatherCfg?.windDir === 'number' && Number.isFinite(weatherCfg.windDir) ? weatherCfg.windDir : null;
      const windSpeed = on && typeof weatherCfg?.windSpeed === 'number' && Number.isFinite(weatherCfg.windSpeed) ? weatherCfg.windSpeed : null;
      el.clockRainArc.innerHTML = renderRainRingMarkup(slice.rainHours, on ? breakDeg : null, windDir, windSpeed);
      el.clockRainArc.classList.toggle('off', !on);
      el.clockRainArc.classList.toggle('rain-soon', Boolean(on && isRainImminent(slice.rainHours, now)));
      if (on && weatherCfg) {
        const tip = formatSummary();
        setTip(el.clockRainArc, tip);
        el.clockRainArc.setAttribute('aria-label', `Weather: ${tip}`);
      } else if (weatherCfg) {
        setTip(el.clockRainArc, `Rain: Off (${weatherCfg.name})`);
        el.clockRainArc.setAttribute('aria-label', `Rain forecast: Off (${weatherCfg.name})`);
      } else {
        setTip(el.clockRainArc, 'Rain forecast · Click: Set Location');
        el.clockRainArc.setAttribute('aria-label', 'Rain forecast: Set Location');
      }
    }

    function saveWeatherCfg() {
      if (weatherCfg || recentLocs.length || tempUnit === 'F') {
        storage.setJson(storageKey, {
          ...(weatherCfg || {}),
          ...(recentLocs.length ? { recent: recentLocs } : {}),
          ...(tempUnit === 'F' ? { unit: 'F' } : {})
        });
      } else {
        storage.del(storageKey);
      }
      storage.del(legacyRecentKey);
    }

    function disableWeather(announce = true) {
      if (weatherCfg) weatherCfg = { ...weatherCfg, enabled: false };
      saveWeatherCfg();
      renderWeatherUI();
      if (announce) showToast('Weather: Off');
    }

    function enableWeather(announce = true) {
      if (!weatherCfg) return;
      weatherCfg = { ...weatherCfg, enabled: true };
      saveWeatherCfg();
      renderWeatherUI();
      const age = Date.now() - (weatherCfg.updatedMs || 0);
      if (age < STALE_MS && weatherCfg.updatedMs) {
        if (announce) showToast(formatSummary());
      } else {
        fetchForecast(announce);
      }
    }

    /**
     * @param {boolean} [announce]
     */
    async function fetchForecast(announce = false) {
      if (!isEnabled() || !weatherCfg || fetching) return false;
      if (typeof fetch !== 'function') return false;
      const target = weatherCfg;
      fetching = true;
      try {
        const res = await fetch(buildForecastUrl(target.lat, target.lon));
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (!isEnabled() || !weatherCfg || weatherCfg.lat !== target.lat || weatherCfg.lon !== target.lon) return false;

        const utcOffsetSec = typeof data?.utc_offset_seconds === 'number' ? data.utc_offset_seconds : 0;
        const hourly = (Array.isArray(data?.hourly?.time) && Array.isArray(data?.hourly?.weather_code) && Array.isArray(data?.hourly?.apparent_temperature))
          ? {
              time: data.hourly.time,
              code: data.hourly.weather_code,
              temp: data.hourly.apparent_temperature,
              prob: Array.isArray(data?.hourly?.precipitation_probability) ? data.hourly.precipitation_probability : [],
              prec: Array.isArray(data?.hourly?.precipitation) ? data.hourly.precipitation : []
            }
          : undefined;
        const daily = (Array.isArray(data?.daily?.sunrise) && Array.isArray(data?.daily?.sunset))
          ? { sunrise: data.daily.sunrise, sunset: data.daily.sunset }
          : undefined;
        const temp = typeof data?.current?.apparent_temperature === 'number' ? data.current.apparent_temperature : null;
        const windDir = typeof data?.current?.wind_direction_10m === 'number' ? data.current.wind_direction_10m : null;
        const windSpeed = typeof data?.current?.wind_speed_10m === 'number' ? data.current.wind_speed_10m : null;

        weatherCfg = {
          name: weatherCfg.name,
          lat: weatherCfg.lat,
          lon: weatherCfg.lon,
          enabled: weatherCfg.enabled,
          utcOffsetSec,
          hourly,
          daily,
          temp,
          windDir,
          windSpeed,
          updatedMs: Date.now()
        };
        saveWeatherCfg();
        renderWeatherUI();
        if (announce) showToast(formatSummary());
        return true;
      } catch {
        if (announce) showToast(weatherCfg?.updatedMs ? `${formatSummary()} (offline)` : 'Weather: Offline');
        return false;
      } finally {
        fetching = false;
      }
    }

    function refreshIfStale() {
      if (!isEnabled() || !weatherCfg) return;
      renderWeatherUI();
      const age = Date.now() - (weatherCfg.updatedMs || 0);
      if (age >= STALE_MS || !weatherCfg.hourly || !Array.isArray(weatherCfg.hourly.prob) || !Array.isArray(weatherCfg.hourly.prec) || typeof weatherCfg.windDir !== 'number' || typeof weatherCfg.windSpeed !== 'number') fetchForecast(false);
    }

    function loadWeatherConfig() {
      const raw = storage.getJson(storageKey);
      if (isObj(raw) && typeof raw.name === 'string' && raw.name.trim()
        && typeof raw.lat === 'number' && Number.isFinite(raw.lat)
        && typeof raw.lon === 'number' && Number.isFinite(raw.lon)) {
        weatherCfg = {
          name: raw.name.trim(),
          lat: raw.lat,
          lon: raw.lon,
          enabled: raw.enabled !== false,
          utcOffsetSec: typeof raw.utcOffsetSec === 'number' && Number.isFinite(raw.utcOffsetSec) ? raw.utcOffsetSec : 0,
          hourly: isObj(raw.hourly) && Array.isArray(raw.hourly.time) && Array.isArray(raw.hourly.code) && Array.isArray(raw.hourly.temp)
            ? {
                time: raw.hourly.time,
                code: raw.hourly.code,
                temp: raw.hourly.temp,
                prob: Array.isArray(raw.hourly.prob) ? raw.hourly.prob : undefined,
                prec: Array.isArray(raw.hourly.prec) ? raw.hourly.prec : undefined
              }
            : undefined,
          daily: isObj(raw.daily) && Array.isArray(raw.daily.sunrise) && Array.isArray(raw.daily.sunset)
            ? { sunrise: raw.daily.sunrise, sunset: raw.daily.sunset }
            : undefined,
          rainHours: Array.isArray(raw.rainHours) ? raw.rainHours.filter((/** @type {any} */ h) => Number.isInteger(h) && h >= 0 && h <= 23) : [],
          dayTemps: Array.isArray(raw.dayTemps) && raw.dayTemps.length >= 2 && raw.dayTemps.every((/** @type {any} */ n) => typeof n === 'number' && Number.isFinite(n))
            ? raw.dayTemps.slice(0, 2)
            : undefined,
          temp: typeof raw.temp === 'number' && Number.isFinite(raw.temp) ? raw.temp : null,
          windDir: typeof raw.windDir === 'number' && Number.isFinite(raw.windDir) ? raw.windDir : null,
          windSpeed: typeof raw.windSpeed === 'number' && Number.isFinite(raw.windSpeed) ? raw.windSpeed : null,
          updatedMs: typeof raw.updatedMs === 'number' ? raw.updatedMs : 0
        };
      } else {
        weatherCfg = null;
      }
      const rawRecent = (isObj(raw) && Array.isArray(raw.recent)) ? raw.recent : storage.getJson(legacyRecentKey);
      const migratedLegacy = !(isObj(raw) && Array.isArray(raw.recent)) && Array.isArray(rawRecent);
      if (Array.isArray(rawRecent)) {
        recentLocs = rawRecent
          .filter((r) => isObj(r) && typeof r.name === 'string' && r.name.trim() && typeof r.lat === 'number' && Number.isFinite(r.lat) && typeof r.lon === 'number' && Number.isFinite(r.lon))
          .map((r) => ({ name: r.name.trim(), lat: r.lat, lon: r.lon }))
          .slice(0, MAX_RECENT_LOCATIONS);
      } else {
        recentLocs = [];
      }
      if (weatherCfg && !recentLocs.some((r) => r.name.toLowerCase() === weatherCfg.name.toLowerCase())) {
        recentLocs = [{ name: weatherCfg.name, lat: weatherCfg.lat, lon: weatherCfg.lon }, ...recentLocs].slice(0, MAX_RECENT_LOCATIONS);
      }
      if (migratedLegacy) saveWeatherCfg();
      tempUnit = (isObj(raw) && raw.unit === 'F') ? 'F' : 'C';
      renderUnitBtn();
      renderRecentLocs();
      renderWeatherUI();
    }

    function openWeatherModal() {
      if (!el.weatherPopup) return;
      setSheets(false, false);
      el.obsPopup?.classList.remove('open');
      if (el.weatherLocInput) el.weatherLocInput.value = weatherCfg?.name || '';
      renderRecentLocs();
      el.weatherPopup.classList.add('open');
      el.playerSheet?.classList.add('covered');
      window.setTimeout(() => el.weatherLocInput?.focus(), 0);
    }

    function closeWeatherModal() {
      el.weatherPopup?.classList.remove('open');
      if (!el.plSheet.classList.contains('open')
        && !el.aboutSheet.classList.contains('open')
        && !el.obsPopup?.classList.contains('open')) {
        el.playerSheet?.classList.remove('covered');
      }
    }

    /**
     * @param {{ name: string, lat: number, lon: number }} loc
     */
    async function selectResolvedLocation(loc) {
      weatherCfg = {
        name: loc.name,
        lat: loc.lat,
        lon: loc.lon,
        enabled: true,
        rainHours: [],
        updatedMs: 0
      };
      addRecentLoc(loc);
      saveWeatherCfg();
      renderWeatherUI();
      closeWeatherModal();
      await fetchForecast(true);
    }

    /**
     * @param {string} query
     */
    async function submitLocation(query) {
      const q = String(query || '').trim();
      if (!q) {
        weatherCfg = null;
        saveWeatherCfg();
        renderWeatherUI();
        showToast('Weather: Off');
        closeWeatherModal();
        return;
      }
      if (weatherCfg && weatherCfg.name.toLowerCase() === q.toLowerCase()) {
        addRecentLoc({ name: weatherCfg.name, lat: weatherCfg.lat, lon: weatherCfg.lon });
        closeWeatherModal();
        enableWeather(true);
        return;
      }
      const cachedRecent = recentLocs.find((r) => r.name.toLowerCase() === q.toLowerCase());
      if (cachedRecent) {
        await selectResolvedLocation(cachedRecent);
        return;
      }
      if (typeof fetch !== 'function') {
        showToast('Weather: Offline');
        return;
      }
      if (el.weatherSaveBtn) {
        el.weatherSaveBtn.disabled = true;
        el.weatherSaveBtn.textContent = '…';
      }
      try {
        const res = await fetch(buildGeocodeUrl(q));
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        const hit = Array.isArray(data?.results) ? data.results[0] : null;
        if (!hit || typeof hit.latitude !== 'number' || typeof hit.longitude !== 'number') {
          showToast('Location not found');
          return;
        }
        await selectResolvedLocation({
          name: String(hit.name || q).trim(),
          lat: hit.latitude,
          lon: hit.longitude
        });
      } catch {
        showToast('Weather: Offline');
      } finally {
        if (el.weatherSaveBtn) {
          el.weatherSaveBtn.disabled = false;
          el.weatherSaveBtn.textContent = 'Save';
        }
      }
    }

    function bindEvents() {
      el.weatherReadout?.addEventListener('pointerenter', () => {
        clearTimeout(weatherReadoutTimer);
        weatherReadoutTimer = undefined;
      });
      el.weatherReadout?.addEventListener('pointerleave', () => {
        if (!el.weatherReadout?.classList.contains('show')) return;
        clearTimeout(weatherReadoutTimer);
        weatherReadoutTimer = window.setTimeout(() => {
          weatherReadoutTimer = undefined;
          el.weatherReadout?.classList.remove('show');
        }, 1200);
      });
      el.clockRainArc?.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        ctx.clock?.showClockCrown(2500);
      });
      el.clockRainArc?.addEventListener('click', (e) => e.stopPropagation());
      bindHoldAction(el.clockRainArc, {
        delayMs: 400,
        holdClass: false,
        onClick: () => {
          ctx.clock?.showClockCrown(2500);
          if (!weatherCfg) {
            openWeatherModal();
            return;
          }
          if (weatherCfg.enabled) disableWeather(true);
          else enableWeather(true);
        },
        onHold: () => {
          ctx.clock?.showClockCrown(2500);
          openWeatherModal();
        }
      });
      el.weatherRecent?.addEventListener('click', (/** @type {MouseEvent} */ e) => {
        const del = closestEl(e.target, '.weather-recent-del');
        if (del) {
          e.stopPropagation();
          removeRecentLoc(Number(del.getAttribute('data-idx')));
          return;
        }
        const pick = closestEl(e.target, '.weather-recent-pick');
        if (pick) {
          const idx = Number(pick.getAttribute('data-idx'));
          if (Number.isInteger(idx) && recentLocs[idx]) {
            selectResolvedLocation(recentLocs[idx]);
          }
        }
      });
      el.weatherCloseBtn?.addEventListener('click', closeWeatherModal);
      el.weatherUnitBtn?.addEventListener('click', toggleTempUnit);
      el.weatherCancelBtn?.addEventListener('click', closeWeatherModal);
      el.weatherForm?.addEventListener('submit', (e) => {
        e.preventDefault();
        submitLocation(el.weatherLocInput?.value || '');
      });
    }

    return {
      loadWeatherConfig,
      openWeatherModal,
      closeWeatherModal,
      enableWeather,
      disableWeather,
      refreshIfStale,
      showWeatherReadout,
      flashWeatherReadout,
      syncRainSoon,
      shouldAnnounceRainSoon: (/** @type {Date} */ date = new Date()) =>
        Boolean(isEnabled() && weatherCfg && isRainStartingIn30Min(resolveLiveSlice(date.getTime()).rainHours, date)),
      bindEvents
    };
  }

  ns.weather = {
    getNowIsoAtOffset,
    isRainCode,
    toDisplayTemp,
    formatCompactTempTrio,
    formatTzMismatch,
    extractRainHours,
    extractHourlyTemps,
    extractDayTemps,
    groupRainSpans,
    isRainImminent,
    isRainStartingIn30Min,
    renderRainRingMarkup,
    buildGeocodeUrl,
    buildForecastUrl,
    createWeatherController
  };
})();
