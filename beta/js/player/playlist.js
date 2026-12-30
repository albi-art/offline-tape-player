// @ts-check
(() => {
  'use strict';

  const ns = /** @type {any} */ (window).TapeBeta || (/** @type {any} */ (window).TapeBeta = {});
  const { round3, escapeHtml, formatTime, formatCompactDuration, stripExtension } = ns.utils;

  /**
   * Create playlist & tape-arc controller: active track rotation, playlist rows,
   * expand/collapse header, and proportional SVG tape arc around player card.
   * @param {any} ctx
   */
  function createPlaylistController(ctx) {
    const { el, ICONS, state: s, ui: { setTip } } = ctx;

    let highlightedArcIdx = -1;
    let renderedArcKey = '';
    /** @type {number | undefined} */
    let arcHighlightTimer;

    function clearArcHighlight() {
      clearTimeout(arcHighlightTimer);
      arcHighlightTimer = undefined;
      highlightedArcIdx = -1;
      el.tapeArcSvg?.classList.remove('session-hint');
    }

    /**
     * Briefly highlight a track segment on the tape arc.
     * @param {string | number | null | undefined} trackIdOrIdx
     * @param {number} [durationMs]
     */
    function flashTapeArcTrack(trackIdOrIdx, durationMs = 4500) {
      clearArcHighlight();
      const idx = typeof trackIdOrIdx === 'number'
        ? trackIdOrIdx
        : (trackIdOrIdx && s.trackIndexById ? s.trackIndexById[trackIdOrIdx] : -1);
      if (idx === undefined || idx < 0 || idx >= s.tracks.length || idx === s.curIdx || !isTrackActive(s.tracks[idx])) {
        renderTapeArc();
        return;
      }
      highlightedArcIdx = idx;
      el.tapeArcSvg?.classList.add('session-hint');
      renderTapeArc();
      arcHighlightTimer = window.setTimeout(() => {
        clearArcHighlight();
        renderTapeArc();
      }, durationMs);
    }

    /** @param {any} tr */
    const isTrackActive = (tr) => !tr || s.progressCache[tr.id]?.a !== false;
    const areAllActive = () => s.tracks.length > 0 && s.tracks.every(isTrackActive);

    /**
     * @param {number} idx
     * @param {number} total
     */
    const padTrackNumber = (idx, total) => String(idx + 1).padStart(String(Math.max(1, total)).length, '0');

    function updatePlaylistExpandUI() {
      el.plSheet.classList.toggle('expanded', s.plExpanded);
      if (s.plExpanded) {
        let totalActiveSec = 0;
        for (let i = 0; i < s.tracks.length; i++) {
          if (isTrackActive(s.tracks[i])) totalActiveSec += ctx.player.getTrackDuration(i);
        }
        el.plExpandBtn.textContent = totalActiveSec > 0 ? formatCompactDuration(totalActiveSec) : '';
        setTip(el.plExpandBtn, totalActiveSec > 0 ? formatTime(totalActiveSec) : '');
      } else {
        el.plExpandBtn.innerHTML = ICONS.upDown;
        setTip(el.plExpandBtn, 'Click: Expand · Hold: Hide');
      }
    }

    function renderTapeArc() {
      const svg = el.tapeArcSvg;
      if (!svg || !el.playerCard) return;
      if (highlightedArcIdx >= 0 && (highlightedArcIdx === s.curIdx || !s.tracks[highlightedArcIdx] || !isTrackActive(s.tracks[highlightedArcIdx]))) {
        clearArcHighlight();
      }
      const rect = el.playerCard.getBoundingClientRect();
      const w = Math.round(rect.width) + 8;
      const h = Math.round(rect.height) + 4;
      if (w <= 20 || h <= 20) return;

      const activeItems = s.tracks
        .map((/** @type {any} */ tr, /** @type {number} */ idx) => ({ tr, idx }))
        .filter((/** @type {any} */ { tr }) => isTrackActive(tr));

      svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
      if (!activeItems.length) {
        renderedArcKey = '';
        svg.innerHTML = '';
        return;
      }

      const r = 17;
      const x0 = 1.5, x1 = w - 1.5, y0 = 1.5, y1 = h - 1;
      const d = `M ${x0} ${y1} L ${x0} ${y0 + r} A ${r} ${r} 0 0 1 ${x0 + r} ${y0} L ${x1 - r} ${y0} A ${r} ${r} 0 0 1 ${x1} ${y0 + r} L ${x1} ${y1}`;

      const totalLen = (y1 - (y0 + r)) * 2 + (x1 - r - (x0 + r)) + Math.PI * r;
      const count = activeItems.length;
      const gap = count > 1 ? Math.min(8, Math.max(3, totalLen / (count * 6))) : 0;
      const usable = Math.max(1, totalLen - gap * (count - 1));

      const knownDurs = activeItems.map((/** @type {any} */ { idx }) => ctx.player.getTrackDuration(idx));
      const totalDur = knownDurs.reduce((/** @type {number} */ acc, /** @type {number} */ v) => acc + v, 0);
      const knownCount = knownDurs.filter((/** @type {number} */ v) => v > 0).length;
      const avgDur = knownCount > 0 ? totalDur / knownCount : 1;
      const weights = knownDurs.map((/** @type {number} */ v) => (v > 0 ? v : avgDur));
      const totalW = weights.reduce((/** @type {number} */ acc, /** @type {number} */ v) => acc + v, 0) || 1;

      const durLabel = totalDur > 0
        ? (knownCount < count ? `~${formatTime(totalDur)}` : formatTime(totalDur))
        : '--:--';
      const totalTip = `${count} tr · ${durLabel}`;
      const arcKey = `${w}x${h}|${activeItems.map((/** @type {any} */ { idx }, /** @type {number} */ i) => `${idx}:${weights[i].toFixed(2)}`).join(',')}|${totalTip}`;

      if (arcKey === renderedArcKey && typeof svg.querySelectorAll === 'function') {
        const segNodes = svg.querySelectorAll('.tape-arc-seg');
        if (segNodes.length === count) {
          for (let i = 0; i < count; i++) {
            const { idx } = activeItems[i];
            const isHighlighted = idx === highlightedArcIdx && idx !== s.curIdx;
            segNodes[i].classList?.toggle('current', idx === s.curIdx);
            segNodes[i].classList?.toggle('session-active', isHighlighted);
          }
          if (s.plExpanded) updatePlaylistExpandUI();
          return;
        }
      }

      let offset = 0;
      const visParts = [];
      const hitParts = [];
      for (let i = 0; i < count; i++) {
        const { tr, idx } = activeItems[i];
        const segLen = Math.max(2, (weights[i] / totalW) * usable);
        const isHighlighted = idx === highlightedArcIdx && idx !== s.curIdx;
        const cls = 'tape-arc-seg' + (idx === s.curIdx ? ' current' : '') + (isHighlighted ? ' session-active' : '');
        const dash = `${segLen.toFixed(2)} ${(totalLen + 10).toFixed(2)}`;
        const dashOff = (-offset).toFixed(2);
        visParts.push(
          `<path class="${cls}" data-seg-idx="${idx}" d="${d}" stroke-dasharray="${dash}" stroke-dashoffset="${dashOff}"/>`
        );
        const trDur = knownDurs[i] > 0 ? ` (${formatCompactDuration(knownDurs[i])})` : '';
        const cleanTip = stripExtension(tr.name);
        const segTip = `${cleanTip}${trDur} · ${totalTip} · Hold: Compact Playlist`;
        hitParts.push(
          `<path class="tape-arc-hit" data-idx="${idx}" data-tip="${escapeHtml(segTip)}" data-clean-tip="${escapeHtml(cleanTip)}" d="${d}" stroke-dasharray="${dash}" stroke-dashoffset="${dashOff}"/>`
        );
        offset += segLen + gap;
      }

      renderedArcKey = arcKey;
      svg.innerHTML = visParts.join('') + hitParts.join('');
      if (s.plExpanded) updatePlaylistExpandUI();
    }

    function updateHideInactiveUI() {
      const hasInactive = s.tracks.some((/** @type {any} */ tr) => !isTrackActive(tr));
      if (!hasInactive && s.hideInactive) s.hideInactive = false;
      el.hideInactiveBtn.style.display = hasInactive ? '' : 'none';
      el.hideInactiveBtn.classList.toggle('active-toggle', s.hideInactive);
      el.hideInactiveBtn.setAttribute('aria-pressed', String(s.hideInactive));
      setTip(el.hideInactiveBtn, s.hideInactive ? 'Show Inactive Tracks' : 'Hide Inactive Tracks');
      el.hideInactiveBtn.innerHTML = s.hideInactive ? ICONS.eyeOff : ICONS.eye;
    }

    function updateCountUI() {
      el.countBtn.textContent = String(s.tracks.filter(isTrackActive).length);
      el.countBtn.classList.toggle('active-toggle', areAllActive());
      updateHideInactiveUI();
      renderTapeArc();
    }

    /**
     * @param {number[]} indices
     * @param {boolean} activeVal
     */
    function setTrackActiveState(indices, activeVal) {
      for (const idx of indices) {
        if (!activeVal && idx === s.curIdx) continue;
        const tr = s.tracks[idx];
        const sv = s.progressCache[tr.id] || { t: 0, a: true };
        const t = (!s.radioOn && idx === s.curIdx && el.audio.currentTime > 0) ? round3(el.audio.currentTime) : sv.t;
        s.progressCache[tr.id] = { t, a: activeVal };
        updatePlaylistItem(idx);
      }
      updateCountUI();
      ctx.library.syncMaskToTapeInit();
    }

    /** @param {number} idx */
    function updatePlaylistItem(idx) {
      const row = el.plEl.children[idx];
      const tr = s.tracks[idx];
      if (!row || !tr) return;
      const sv = s.progressCache[tr.id];
      const active = !sv || sv.a !== false;
      const curT = (idx === s.curIdx && el.audio.currentTime > 0) ? el.audio.currentTime : (sv ? sv.t : 0);
      const durT = ctx.player.getTrackDuration(idx);
      const hideRow = s.hideInactive && !active && idx !== s.curIdx;

      row.className = 'track-item' + (idx === s.curIdx ? ' active' : '') + (!active ? ' inactive' : '') + (hideRow ? ' hidden-inactive' : '');
      const dot = /** @type {HTMLElement} */ (row.children[0]);
      dot.textContent = padTrackNumber(idx, s.tracks.length);
      dot.classList.toggle('active', active);
      dot.setAttribute('aria-pressed', String(active));
      setTip(dot, idx === s.curIdx ? 'Current Track (always active)' : 'Toggle Track in Rotation');
      row.children[2].children[0].textContent = (idx === s.curIdx || curT < 1) ? '' : ('@' + formatTime(curT));
      row.children[2].children[1].textContent = durT > 0 ? formatCompactDuration(durT) : '--';
      /** @type {HTMLElement} */ (row.children[3]).style.width = (durT > 0 ? Math.min(100, (curT / durT) * 100) : 0) + '%';
    }

    function renderPlaylist() {
      updateCountUI();
      updateHideInactiveUI();
      const frag = document.createDocumentFragment();
      s.tracks.forEach((/** @type {any} */ tr, /** @type {number} */ i) => {
        const row = document.createElement('div');
        row.setAttribute('data-idx', String(i));
        row.setAttribute('data-tip', tr.name);
        row.innerHTML =
          '<button type="button" class="active-dot-btn" data-tip="Toggle Track in Rotation" aria-label="Active Track"></button>' +
          '<div class="track-item-name"></div>' +
          '<div class="track-item-meta"><span class="track-listened-label"></span><span class="track-time-label"></span></div>' +
          '<div class="track-progress-bg"></div>';
        row.children[1].textContent = stripExtension(tr.name);
        frag.appendChild(row);
      });
      el.plEl.innerHTML = '';
      el.plEl.appendChild(frag);
      s.tracks.forEach((/** @type {any} */ _, /** @type {number} */ i) => updatePlaylistItem(i));
    }

    return {
      isTrackActive,
      areAllActive,
      updatePlaylistExpandUI,
      renderTapeArc,
      flashTapeArcTrack,
      updateHideInactiveUI,
      updateCountUI,
      setTrackActiveState,
      updatePlaylistItem,
      renderPlaylist
    };
  }

  ns.playlist = { createPlaylistController };
})();
