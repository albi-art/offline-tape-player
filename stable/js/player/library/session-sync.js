// @ts-check
(() => {
  'use strict';

  const ns = /** @type {any} */ (window).TapeBeta || (/** @type {any} */ (window).TapeBeta = {});
  const {
    round3, storage, stripUrlHash, stripExtension, hashTrackName, encodeBase64Url, createTimerBag
  } = ns.utils;
  const {
    parseBase36BigInt, serializeInitSnapshot, parseRawStateBase64
  } = ns.session;

  /**
   * Create library session snapshot, folder hash/mask sync, paste prompt, and reset controller.
   * @param {any} ctx
   * @param {{ saveLastTrack: any, saveRadioOffset: any, getSyncedNowMs: any }} storageApi
   */
  function createLibrarySession(ctx, storageApi) {
    const { el, KEYS, MODES, state: s, ui: { setTip, showToast } } = ctx;
    const { MODE_NORMAL, MODE_RADIO } = MODES;
    const { saveLastTrack, saveRadioOffset, getSyncedNowMs } = storageApi;
    const timers = createTimerBag();

    /** @type {any} */
    let pendingPasteSnap = null;
    let resetArmed = false;

    function closePastePrompt() {
      pendingPasteSnap = null;
      el.pastePrompt?.classList.remove('open');
    }

    /** @param {any[]} [tracks] */
    function computeFolderHash(tracks = s.tracks) {
      return tracks.length ? hashTrackName(tracks.map((/** @type {any} */ tr) => tr.name).join('\n')) : '';
    }

    /** @param {any} snap @param {Set<string>} ids @param {string} folderHash */
    function sessionDoesNotMatch(snap, ids, folderHash) {
      if (!snap || (snap.f && snap.f === folderHash)) return false;
      return !((snap.active_track && ids.has(snap.active_track)) ||
        Object.keys(snap.tracks || {}).some((id) => ids.has(id)));
    }

    /** @param {string} status */
    function sessionMaskNote(status) {
      if (status === 'rebuilt') return 'Activity rebuilt: folder changed';
      if (status === 'stale') return 'Activity skipped: legacy session';
      return '';
    }

    /** @param {any} snap */
    function snapTouchesFolder(snap) {
      if (!snap || !s.trackIndexById) return false;
      if (snap.active_track && s.trackIndexById[snap.active_track] !== undefined) return true;
      return Object.keys(snap.tracks || {}).some((id) => s.trackIndexById[id] !== undefined);
    }

    function buildInactiveMask() {
      let mask = 0n;
      for (let i = 0; i < s.tracks.length; i++) {
        if (!ctx.playlist.isTrackActive(s.tracks[i])) mask |= 1n << BigInt(i);
      }
      return mask > 0n ? mask.toString(36) : '';
    }

    /** @param {string} maskStr */
    function applyInactiveMask(maskStr) {
      const mask = parseBase36BigInt(maskStr);
      for (let i = 0; i < s.tracks.length; i++) {
        const id = s.tracks[i].id;
        const isInactive = ((mask >> BigInt(i)) & 1n) === 1n;
        if (isInactive && i !== s.curIdx) {
          s.progressCache[id] = { t: s.progressCache[id]?.t || 0, a: false };
        } else if (s.progressCache[id]) {
          s.progressCache[id].a = true;
        }
      }
    }

    /**
     * Apply the index-based mask only when the snapshot folder hash (f) matches.
     * Otherwise keep active only tracks referenced by the snapshot (t keys + a).
     * @param {any} snap
     * @param {{ legacyTrust?: boolean }} [opts] trust a mask without f (own localStorage)
     * @returns {'applied' | 'rebuilt' | 'skipped' | 'stale'}
     */
    function applySnapMask(snap, { legacyTrust = false } = {}) {
      if (!snap.f && legacyTrust && Object.keys(snap.tracks || {}).some((id) => s.trackIndexById?.[id] === undefined)) {
        // Legacy local session references files missing from this folder: indexes are unreliable.
        return 'stale';
      }
      if (snap.f ? snap.f === computeFolderHash() : legacyTrust) {
        applyInactiveMask(snap.m || '');
        return 'applied';
      }
      const keep = new Set(Object.keys(snap.tracks || {}));
      if (snap.active_track) keep.add(snap.active_track);
      if (!s.tracks.some((/** @type {any} */ tr) => keep.has(tr.id))) {
        for (const tr of s.tracks) {
          if (s.progressCache[tr.id]) s.progressCache[tr.id].a = true;
        }
        return 'rebuilt';
      }
      for (let i = 0; i < s.tracks.length; i++) {
        const id = s.tracks[i].id;
        if (keep.has(id)) {
          if (s.progressCache[id]) s.progressCache[id].a = true;
        } else {
          s.progressCache[id] = { t: s.progressCache[id]?.t || 0, a: false };
        }
      }
      return 'rebuilt';
    }

    function syncMaskToTapeInit() {
      if (!s.initSnapshot) return;
      s.initSnapshot.m = buildInactiveMask() || undefined;
      s.initSnapshot.f = computeFolderHash() || undefined;
      storage.setJson(KEYS.init, serializeInitSnapshot(s.initSnapshot));
    }

    function buildRawStateBase64(ts = getSyncedNowMs()) {
      /** @type {Record<string, number>} */
      const map = {};
      for (const [id, v] of Object.entries(s.progressCache)) {
        if (!v || !Number.isFinite(v.t)) continue;
        const off = round3(Math.max(0, v.t));
        if (off > 0) map[id] = off;
      }
      let curTrackId = s.activeTrackId || null;
      if (s.curIdx >= 0 && s.tracks[s.curIdx]) {
        curTrackId = s.tracks[s.curIdx].id;
        if (el.audio.src && Number.isFinite(el.audio.currentTime)) {
          const curOff = round3(Math.max(0, el.audio.currentTime));
          if (curOff > 0) map[curTrackId] = curOff;
          else delete map[curTrackId];
        }
      }
      const m = buildInactiveMask();
      /** @type {Record<string, any>} */
      const payload = { t: map, ts: Math.round(ts) };
      if (curTrackId) payload.a = curTrackId;
      if (m) payload.m = m;
      const f = computeFolderHash();
      if (f) payload.f = f;
      return encodeBase64Url(JSON.stringify(payload));
    }

    /**
     * Build state for only the tracks included in an active-only archive.
     * @param {any[]} tracks
     * @param {number} ts
     */
    function buildStateBase64ForTracks(tracks, ts) {
      /** @type {Record<string, number>} */
      const positions = {};
      const includedIds = new Set();
      for (const tr of tracks) {
        includedIds.add(tr.id);
        const cached = s.progressCache[tr.id]?.t;
        const snapshot = s.initSnapshot?.tracks?.[tr.id];
        let pos = Number.isFinite(cached) ? cached : (Number.isFinite(snapshot) ? snapshot : 0);
        if (s.curIdx >= 0 && s.tracks[s.curIdx]?.id === tr.id &&
          el.audio.src && Number.isFinite(el.audio.currentTime)) {
          pos = el.audio.currentTime;
        }
        const rounded = round3(Math.max(0, pos));
        if (rounded > 0) positions[tr.id] = rounded;
      }

      const currentId = (s.curIdx >= 0 && s.tracks[s.curIdx]?.id) || s.activeTrackId;
      /** @type {Record<string, any>} */
      const payload = { t: positions, ts: Math.round(ts) };
      if (currentId && includedIds.has(currentId)) payload.a = currentId;
      const f = computeFolderHash(tracks);
      if (f) payload.f = f;
      return encodeBase64Url(JSON.stringify(payload));
    }

    /**
     * @param {string} rawOrB64
     * @param {any} [parsedSnapshot]
     * @param {{ autoRadio?: boolean }} [opts]
     */
    function setTapeInit(rawOrB64, parsedSnapshot, { autoRadio = false } = {}) {
      const snap = parsedSnapshot || parseRawStateBase64(rawOrB64);
      if (!snap) {
        s.initSnapshot = null;
        storage.del(KEYS.init);
        return;
      }
      s.initSnapshot = { ts: snap.ts, active_track: snap.active_track || null, tracks: snap.tracks, m: snap.m, f: snap.f };
      storage.setJson(KEYS.init, serializeInitSnapshot(s.initSnapshot));
      if (autoRadio && s.mode !== MODE_RADIO) {
        ctx.modes.setMode(MODE_RADIO);
      }
    }

    /** @param {Set<string>} fileTrackIds @param {string} folderHash */
    function consumeUrlHashSession(fileTrackIds, folderHash) {
      if (!location.hash.startsWith('#s=')) return { snap: null, skipped: false };
      const snap = parseRawStateBase64(location.hash);
      stripUrlHash();
      if (!snap) return { snap: null, skipped: false };
      if (sessionDoesNotMatch(snap, fileTrackIds, folderHash)) return { snap: null, skipped: true };
      setTapeInit(snap.b64, snap, { autoRadio: true });
      const lastInFolder = Boolean(s.activeTrackId && fileTrackIds?.has(s.activeTrackId));
      for (const [id, off] of Object.entries(snap.tracks)) {
        if (lastInFolder && id === s.activeTrackId) continue;
        s.progressCache[id] = { t: off, a: s.progressCache[id]?.a !== false };
      }
      if (fileTrackIds) {
        for (const id of fileTrackIds) {
          if (lastInFolder && id === s.activeTrackId) continue;
          if (Object.hasOwn(snap.tracks, id)) continue;
          if (s.progressCache[id]) s.progressCache[id].t = 0;
        }
      }
      if (snap.active_track && !lastInFolder) {
        const off = Number(snap.tracks[snap.active_track]) || 0;
        saveLastTrack(snap.active_track, off);
      }
      return { snap, skipped: false };
    }

    /**
     * @param {any} snap
     * @param {{ enableRadio?: boolean, syncTrack?: boolean }} [opts]
     */
    function applySessionSnapshot(snap, { enableRadio = false, syncTrack = true } = {}) {
      if (!snap) return;
      const fileTrackIds = new Set(s.tracks.map((/** @type {any} */ tr) => tr.id));
      if (s.tracks.length && sessionDoesNotMatch(snap, fileTrackIds, computeFolderHash())) {
        applyInactiveMask('');
        s.tracks.forEach((/** @type {any} */ _, /** @type {number} */ i) => ctx.playlist.updatePlaylistItem(i));
        ctx.playlist.updateCountUI();
        showToast('Session skipped: folder changed', 4000, { recallable: true });
        return;
      }
      let maskStatus = '';
      const currentId = (s.curIdx >= 0 && s.tracks[s.curIdx]?.id) || s.activeTrackId || null;
      const keepCurrent = Boolean(!syncTrack && currentId && s.trackIndexById && s.trackIndexById[currentId] !== undefined);
      for (const [id, off] of Object.entries(snap.tracks || {})) {
        if (keepCurrent && enableRadio && id === currentId) continue;
        s.progressCache[id] = { t: off, a: s.progressCache[id]?.a !== false };
      }
      for (const tr of s.tracks) {
        if (keepCurrent && enableRadio && tr.id === currentId) continue;
        if (snap.tracks && Object.hasOwn(snap.tracks, tr.id)) continue;
        if (s.progressCache[tr.id]) s.progressCache[tr.id].t = 0;
      }
      setTapeInit(snap.b64, snap, { autoRadio: Boolean(enableRadio) });
      if (!enableRadio && s.mode === MODE_RADIO) {
        ctx.modes.setMode(MODE_NORMAL);
      }
      const preferredId = keepCurrent ? currentId : (snap.active_track || (enableRadio ? currentId : null));
      if (preferredId) {
        if (keepCurrent && enableRadio) {
          saveLastTrack(preferredId, s.progressCache[preferredId]?.t ?? s.activeTrackOffset ?? 0, { updateCache: false });
        } else {
          const off = Number(snap.tracks?.[preferredId] ?? s.progressCache[preferredId]?.t ?? 0) || 0;
          saveLastTrack(preferredId, off);
        }
      }
      if (s.tracks.length > 0) {
        if (snap.m || (snap.f && snap.f !== computeFolderHash())) maskStatus = applySnapMask(snap);
        else applyInactiveMask('');
        if (maskStatus !== 'skipped' && snapTouchesFolder(snap) && s.initSnapshot?.f !== computeFolderHash()) {
          syncMaskToTapeInit();
        }
        const targetId = [preferredId, snap.active_track, currentId, ...Object.keys(snap.tracks || {})]
          .find((id) => id && s.trackIndexById[id] !== undefined &&
            (maskStatus !== 'rebuilt' || ctx.playlist.isTrackActive(s.tracks[s.trackIndexById[id]])));
        const nextIdx = targetId !== undefined ? s.trackIndexById[targetId] : (s.curIdx >= 0 ? s.curIdx : 0);
        if (nextIdx >= 0) {
          ctx.player.selectTrack(nextIdx, !el.audio.paused || !el.audio.src, false);
        }
        s.tracks.forEach((/** @type {any} */ _, /** @type {number} */ i) => ctx.playlist.updatePlaylistItem(i));
        ctx.playlist.updateCountUI();
        if (nextIdx >= 0 && snap.active_track && s.tracks[nextIdx]?.id !== snap.active_track) {
          ctx.playlist.flashTapeArcTrack?.(snap.active_track);
        }
      }
      const maskNote = sessionMaskNote(maskStatus);
      showToast(maskNote || (enableRadio ? 'Session applied · Radio on' : 'Session applied'), maskNote ? 4000 : 1500, { recallable: Boolean(maskNote) });
    }

    /** @param {string} rawText */
    function openPastePrompt(rawText) {
      const snap = parseRawStateBase64(rawText);
      if (!snap) {
        showToast('Invalid session hash');
        return false;
      }
      pendingPasteSnap = snap;
      const trackCount = Object.keys(snap.tracks || {}).length;
      const tsLabel = snap.ts > 0 ? new Date(snap.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '--:--';
      if (el.pastePromptMeta) el.pastePromptMeta.textContent = trackCount > 0 ? `${trackCount} tr · ${tsLabel}` : tsLabel;
      if (el.pasteRadioChk) el.pasteRadioChk.checked = true;
      if (el.pasteTrackChk) el.pasteTrackChk.checked = true;
      if (el.pasteTrackWrap) {
        const hasTarget = s.tracks.length > 0 && Boolean(snap.active_track);
        el.pasteTrackWrap.style.display = hasTarget ? '' : 'none';
        if (hasTarget) {
          const snapIdx = s.trackIndexById?.[snap.active_track];
          const snapTr = snapIdx !== undefined ? s.tracks[snapIdx] : null;
          setTip(el.pasteTrackWrap, snapTr ? `Switch to ${stripExtension(snapTr.name)}` : 'Switch to session active track');
        }
      }
      el.pastePrompt?.classList.add('open');
      return true;
    }

    function applyPendingPastePrompt() {
      const snap = pendingPasteSnap;
      const enableRadio = Boolean(el.pasteRadioChk?.checked);
      const syncTrack = el.pasteTrackChk ? Boolean(el.pasteTrackChk.checked) : true;
      closePastePrompt();
      applySessionSnapshot(snap, { enableRadio, syncTrack });
    }

    function disarmSessionReset() {
      resetArmed = false;
      timers.clear('resetArm');
      if (el.resetSessionBtn) {
        el.resetSessionBtn.classList.remove('armed');
        setTip(el.resetSessionBtn, 'Reset Session (Cmd/Ctrl+X) · Hold: Hard Reset');
      }
    }

    function resetSession() {
      disarmSessionReset();
      s.progressCache = {};
      saveLastTrack(null, 0);
      saveRadioOffset(0);
      setTapeInit('', null);
      stripUrlHash();
      if (s.mode === MODE_RADIO) ctx.modes.setMode(MODE_NORMAL);
      if (s.curIdx >= 0 && s.tracks[s.curIdx] && el.audio.src) {
        ctx.player.applySeekSec(0, false);
      }
      s.tracks.forEach((/** @type {any} */ _, /** @type {number} */ i) => ctx.playlist.updatePlaylistItem(i));
      ctx.playlist.updateCountUI();
      showToast('Session cleared');
    }

    function triggerSessionReset(viaKey = false) {
      if (resetArmed) {
        resetSession();
        return;
      }
      resetArmed = true;
      if (el.resetSessionBtn) {
        el.resetSessionBtn.classList.add('armed');
        setTip(el.resetSessionBtn, 'Click again to clear session');
      }
      showToast(viaKey ? 'Press Cmd/Ctrl+X again to clear' : 'Click again to clear session');
      timers.set('resetArm', disarmSessionReset, 2500);
    }

    return {
      computeFolderHash,
      sessionDoesNotMatch,
      sessionMaskNote,
      snapTouchesFolder,
      applyInactiveMask,
      applySnapMask,
      syncMaskToTapeInit,
      buildRawStateBase64,
      buildStateBase64ForTracks,
      setTapeInit,
      consumeUrlHashSession,
      closePastePrompt,
      openPastePrompt,
      applyPendingPastePrompt,
      triggerSessionReset
    };
  }

  ns.librarySession = { createLibrarySession };
})();
