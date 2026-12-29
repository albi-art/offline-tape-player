// @ts-check
(() => {
  'use strict';

  const ns = /** @type {any} */ (window).TapeBeta || (/** @type {any} */ (window).TapeBeta = {});
  const {
    isObj, clamp, round3, storage, stripUrlHash, clampPlaybackPos, stripExtension,
    hashTrackName, encodeBase64Url, collectDirFiles, readEntryFiles, bgImageStore
  } = ns.utils;
  const {
    parseBase36BigInt, serializeInitSnapshot, encodeInitSnapshotB64,
    parseRawStateBase64
  } = ns.session;

  /**
   * Create library & session-state controller:
   * folder loading / drag-drop, duration probing, _state.b64 read/write,
   * prefs/last-track persistence, clock offset sync, paste prompt, and session reset.
   * @param {any} ctx
   */
  function createLibraryController(ctx) {
    const { el, KEYS, ALLOWED_EXTS, MODES, state: s, ui: { setTip, showToast } } = ctx;
    const { MODE_NORMAL, MODE_RANDOM_PLUS, MODE_RADIO } = MODES;

    /** @type {HTMLAudioElement[]} */
    let probeAudios = [];
    let probeRunId = 0;
    /** @type {any} */
    let activeDirHandle = null;
    let readOnlyRetryUntil = 0;
    /** @type {number | undefined} */
    let readOnlyHintTimer;
    /** @type {any} */
    let pendingPasteSnap = null;
    let resetArmed = false;
    /** @type {number | undefined} */
    let resetArmTimer;
    let folderLoading = false;
    /** @type {string | null} */
    let customBgUrl = null;
    /** @type {string | null} */
    let folderBgUrl = null;
    const BG_NAMES = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'].map((ext) => `_bg.${ext}`));

    const BG_MAX_MB = 10;
    const BG_MAX_BYTES = BG_MAX_MB * 1024 * 1024;
    const BG_MAX_SIDE = 2560;            // larger static images are downscaled to this long side
    const BG_MAX_SRC_PIXELS = 40e6;      // sources above this are skipped (decoding alone would be too heavy)
    let customBgToken = 0;
    let folderBgToken = 0;

    /** @param {string} url @returns {Promise<HTMLImageElement>} */
    function loadImage(url) {
      return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('decode failed'));
        img.src = url;
      });
    }

    /**
     * Validate and, if needed, downscale the background image.
     * @param {File} file
     * @returns {Promise<{ url: string, blob: Blob } | { error: string }>}
     */
    async function prepareFolderBg(file) {
      if (file.size > BG_MAX_BYTES) return { error: `${file.name} is larger than ${BG_MAX_MB} MB — skipped` };
      const srcUrl = URL.createObjectURL(file);
      try {
        const img = await loadImage(srcUrl);
        const w = img.naturalWidth, h = img.naturalHeight;
        if (!(w > 0 && h > 0)) throw new Error('bad size');
        if (w * h > BG_MAX_SRC_PIXELS) { URL.revokeObjectURL(srcUrl); return { error: `${file.name} is too large (${w}×${h}) — skipped` }; }
        const longSide = Math.max(w, h);
        if (longSide <= BG_MAX_SIDE) return { url: srcUrl, blob: file };
        if (file.type === 'image/gif' || /\.gif$/i.test(file.name)) {
          URL.revokeObjectURL(srcUrl);
          return { error: `${file.name} is larger than ${BG_MAX_SIDE}px — skipped` };
        }
        const k = BG_MAX_SIDE / longSide;
        const tw = Math.round(w * k), th = Math.round(h * k);
        const canvas = document.createElement('canvas');
        canvas.width = tw; canvas.height = th;
        const g = canvas.getContext('2d');
        if (!g) throw new Error('no 2d context');
        g.imageSmoothingQuality = 'high';
        g.drawImage(img, 0, 0, tw, th);
        URL.revokeObjectURL(srcUrl);
        const blob = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', 0.9));
        canvas.width = canvas.height = 0;
        if (!blob) throw new Error('encode failed');
        const outBlob = /** @type {Blob} */ (blob);
        return { url: URL.createObjectURL(outBlob), blob: outBlob };
      } catch {
        URL.revokeObjectURL(srcUrl);
        return { error: `${file.name} could not be loaded` };
      }
    }

    async function loadCustomBackground() {
      const token = ++customBgToken;
      const blob = await bgImageStore.get();
      if (token !== customBgToken || !blob) return;
      if (customBgUrl) URL.revokeObjectURL(customBgUrl);
      customBgUrl = URL.createObjectURL(blob);
      s.bgCustomImageUrl = customBgUrl;
      ctx.ui?.syncBgImageUI?.();
      ctx.ui?.syncBgColor?.();
    }

    /** @param {File} file */
    async function applyCustomBackground(file) {
      const token = ++customBgToken;
      const res = await prepareFolderBg(file);
      if (token !== customBgToken) { if ('url' in res) URL.revokeObjectURL(res.url); return; }
      if ('error' in res) { showToast(res.error); return; }
      if (customBgUrl) URL.revokeObjectURL(customBgUrl);
      customBgUrl = res.url;
      s.bgCustomImageUrl = res.url;
      await bgImageStore.set(res.blob);
      ctx.ui?.syncBgImageUI?.();
      ctx.ui?.setBgMode?.('custom', true);
    }

    /**
     * @param {File} file
     * @returns {boolean} true if the paste was handled as a background
     */
    function setPastedBackground(file) {
      applyCustomBackground(file);
      return true;
    }

    /** @param {File | null} file */
    async function setFolderBackground(file) {
      const token = ++folderBgToken;
      if (folderBgUrl) { URL.revokeObjectURL(folderBgUrl); folderBgUrl = null; }
      s.bgFolderImageUrl = null;
      ctx.ui?.syncBgImageUI?.();
      ctx.ui?.syncBgColor?.();
      if (!file) return;

      const res = await prepareFolderBg(file);
      if (token !== folderBgToken) { if ('url' in res) URL.revokeObjectURL(res.url); return; }
      if ('error' in res) { showToast(res.error); return; }

      folderBgUrl = res.url;
      s.bgFolderImageUrl = res.url;
      ctx.ui?.syncBgImageUI?.();
      ctx.ui?.syncBgColor?.();
    }

    /** @param {boolean} on */
    function setFolderLoading(on) {
      folderLoading = Boolean(on);
      el.openBtn?.classList.toggle('loading', folderLoading);
      if (el.openBtn) el.openBtn.setAttribute('aria-busy', String(folderLoading));
    }

    // =========================================================================
    // Folder Loading & Duration Probing
    // =========================================================================

    function stopProbing() {
      probeRunId++;
      for (const p of probeAudios) { p.onloadedmetadata = p.onerror = null; p.src = ''; }
      probeAudios = [];
    }

    function probeDurations() {
      stopProbing();
      const runId = probeRunId;
      const queue = s.tracks.map((/** @type {any} */ _, /** @type {number} */ i) => i).filter((/** @type {number} */ i) => !(s.tracks[i].duration > 0));
      if (!queue.length) return;

      let cursor = 0;
      const concurrency = Math.min(3, queue.length);
      for (let w = 0; w < concurrency; w++) {
        const p = new Audio();
        p.preload = 'metadata';
        probeAudios.push(p);
        /** @type {string | null} */
        let tmpUrl = null;

        const step = () => {
          if (runId !== probeRunId || cursor >= queue.length) { p.onloadedmetadata = p.onerror = null; p.src = ''; return; }
          const idx = queue[cursor++];
          const tr = s.tracks[idx];
          tmpUrl = URL.createObjectURL(tr.file);

          const done = () => {
            p.onloadedmetadata = p.onerror = null;
            p.src = '';
            if (tmpUrl) { URL.revokeObjectURL(tmpUrl); tmpUrl = null; }
            step();
          };

          p.onloadedmetadata = () => {
            if (runId === probeRunId && Number.isFinite(p.duration) && p.duration > 0) {
              tr.duration = round3(p.duration);
              ctx.playlist.updatePlaylistItem(idx);
              ctx.playlist.renderTapeArc();
              if (idx === s.curIdx) { ctx.player.renderDuration(); ctx.player.renderCurTime(); }
            }
            done();
          };
          p.onerror = done;
          p.src = tmpUrl;
        };
        step();
      }
    }

    /** @param {string} [rawB64] */
    async function writeStateB64File(rawB64) {
      const payload = rawB64 || buildRawStateBase64(getSyncedNowMs());
      if (activeDirHandle?.getFileHandle) {
        try {
          let perm = typeof activeDirHandle.queryPermission === 'function'
            ? await activeDirHandle.queryPermission({ mode: 'readwrite' })
            : 'granted';
          if (perm !== 'granted' && typeof activeDirHandle.requestPermission === 'function') {
            perm = await activeDirHandle.requestPermission({ mode: 'readwrite' });
          }
          if (perm === 'granted') {
            const fh = await activeDirHandle.getFileHandle('_state.b64', { create: true });
            const w = await fh.createWritable();
            await w.write(payload);
            await w.close();
            return true;
          }
        } catch {}
      }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([payload], { type: 'text/plain;charset=utf-8' }));
      a.download = '_state.b64';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      return false;
    }

    /**
     * @param {Iterable<any>} files
     * @param {{ folderName?: string, dirHandle?: any }} [opts]
     */
    async function applyFiles(files, opts = {}) {
      /** @type {File[]} */
      const aud = [];
      /** @type {File | null} */
      let stateFile = null;
      /** @type {File | null} */
      let aboutFile = null;
      /** @type {File | null} */
      let bgFile = null;
      let folderName = opts.folderName || '';

      for (const item of files) {
        const f = 'file' in item ? item.file : item;
        const rel = (('relPath' in item ? item.relPath : '') || f?.webkitRelativePath || '').replace(/^\/+/, '');
        if (!folderName && rel.includes('/')) folderName = rel.slice(0, rel.indexOf('/'));
        const fn = (f?.name || '').toLowerCase();
        const dot = fn.lastIndexOf('.');
        const isRoot = !rel || !rel.includes('/') || (rel.indexOf('/') === rel.lastIndexOf('/') && rel.startsWith(folderName + '/'));

        if (fn === '_state.b64' && (!stateFile || isRoot)) stateFile = f;
        else if (fn === '_about.md' && (!aboutFile || isRoot)) aboutFile = f;
        else if (BG_NAMES.has(fn) && (!bgFile || isRoot)) bgFile = f;
        else if (dot > 0 && ALLOWED_EXTS.has(fn.slice(dot + 1))) aud.push(f);
      }

      if (!aud.length) {
        setFolderLoading(false);
        el.sub.textContent = '0';
        if (el.launcher.classList.contains('hidden')) showToast('No audio files found');
        return;
      }

      s.applyingFolder = true;
      setFolderLoading(true);
      try {
        activeDirHandle = opts.dirHandle || null;
        s.aboutMdText = aboutFile ? await aboutFile.text().catch(() => null) : null;
        setFolderBackground(bgFile || null);

        el.audio.pause();
        s.curIdx = -1;
        loadLastTrack();
        aud.sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
        const fileTrackIds = new Set(aud.map((f) => hashTrackName(f.name)));
        const folderHash = computeFolderHash(aud);
        const lastInFolder = Boolean(s.activeTrackId && fileTrackIds.has(s.activeTrackId));

        const urlResult = consumeUrlHashSession(fileTrackIds, folderHash);
        const urlSnap = urlResult.snap;
        let sessionSkipped = urlResult.skipped;
        const radioSelected = s.mode === MODE_RADIO;
        let foundHashOrState = Boolean(urlSnap);
        let generatedNewRadioState = false;
        let freshInit = false;

        if (!urlSnap && !sessionSkipped && stateFile) {
          const txt = (await stateFile.text().catch(() => '')).trim();
          const snap = parseRawStateBase64(txt);
          if (snap && sessionDoesNotMatch(snap, fileTrackIds, folderHash)) {
            sessionSkipped = true;
          } else if (snap) {
            foundHashOrState = true;
            setTapeInit(snap.b64, snap, { autoRadio: radioSelected });
            for (const [id, off] of Object.entries(snap.tracks)) {
              if (s.activeTrackId && id === s.activeTrackId && (!radioSelected || lastInFolder)) continue;
              s.progressCache[id] = { t: off, a: s.progressCache[id]?.a !== false };
            }
            for (const id of fileTrackIds) {
              if (s.activeTrackId && id === s.activeTrackId && (!radioSelected || lastInFolder)) continue;
              if (Object.hasOwn(snap.tracks, id)) continue;
              if (s.progressCache[id]) s.progressCache[id].t = 0;
            }
            if (snap.active_track && (!s.activeTrackId || (s.radioOn && !lastInFolder))) {
              saveLastTrack(snap.active_track, Number(snap.tracks[snap.active_track]) || 0);
            }
          }
        }

        const initMatchesFolder = Boolean(
          s.initSnapshot && (
            Object.keys(s.initSnapshot.tracks || {}).some((id) => fileTrackIds.has(id)) ||
            (s.initSnapshot.active_track && fileTrackIds.has(s.initSnapshot.active_track))
          )
        );
        if (!foundHashOrState && s.initSnapshot &&
          sessionDoesNotMatch(s.initSnapshot, fileTrackIds, folderHash)) {
          sessionSkipped = true;
          s.initSnapshot = null;
          storage.del(KEYS.init);
        }

        if (!foundHashOrState && s.initSnapshot && initMatchesFolder) {
          for (const [id, off] of Object.entries(s.initSnapshot.tracks || {})) {
            if (!s.progressCache[id]) s.progressCache[id] = { t: off, a: true };
          }
          if (s.initSnapshot.active_track && (!s.activeTrackId || (s.radioOn && !lastInFolder))) {
            saveLastTrack(s.initSnapshot.active_track, Number(s.initSnapshot.tracks?.[s.initSnapshot.active_track]) || 0);
          }
        }

        stopProbing();
        ctx.player.setAudioFile(null);

        el.folderLbl.textContent = folderName;
        el.pickBtn.classList.toggle('has-folder', Boolean(folderName));
        setTip(el.pickBtn, (folderName ? `Select Folder · ${folderName}` : 'Select Folder') + ' · Hold: Save _state.b64');

        s.trackIndexById = {};
        s.tracks = aud.map((f, idx) => {
          const id = hashTrackName(f.name);
          s.trackIndexById[id] = idx;
          return { id, name: f.name, file: f, duration: 0 };
        });
        if (sessionSkipped) applyInactiveMask('');
        if (!foundHashOrState && (!s.initSnapshot || (radioSelected && !initMatchesFolder))) {
          const freshSnap = parseRawStateBase64(buildRawStateBase64(getSyncedNowMs()));
          if (freshSnap) {
            for (const id of Object.keys(freshSnap.tracks)) {
              if (!fileTrackIds.has(id)) delete freshSnap.tracks[id];
            }
            if (!lastInFolder) freshSnap.active_track = null;
            setTapeInit(freshSnap.b64, freshSnap, { autoRadio: radioSelected });
            freshInit = true;
            if (radioSelected) generatedNewRadioState = true;
          }
        }
        // Mask is index-based: trust it only when the snapshot belongs to this folder (f hash).
        const maskSnap = (foundHashOrState || initMatchesFolder) ? s.initSnapshot : null;
        let maskStatus = '';
        if (!sessionSkipped && (foundHashOrState || maskSnap?.m || (maskSnap?.f && maskSnap.f !== folderHash))) {
          if (maskSnap?.m || (maskSnap?.f && maskSnap.f !== folderHash)) maskStatus = applySnapMask(maskSnap, { legacyTrust: !foundHashOrState });
          else applyInactiveMask('');
        }
        const snapBoundHere = initMatchesFolder || freshInit || (foundHashOrState && snapTouchesFolder(s.initSnapshot));
        if (!sessionSkipped && snapBoundHere && s.initSnapshot && maskStatus !== 'skipped' &&
          (s.initSnapshot.f !== computeFolderHash() || ((foundHashOrState || maskSnap?.m) && !s.initSnapshot.m))) {
          syncMaskToTapeInit();
        }
        const maskNote = sessionSkipped ? 'Session skipped: folder changed' : sessionMaskNote(maskStatus);

        el.launcher.classList.add('hidden');
        if (ctx.clock?.getState?.().breathOn) ctx.clock.setClockBreath(false, false);
        else ctx.clock?.syncAmbientClockShell?.();
        ctx.setSheets(false, false);
        ctx.playlist.renderPlaylist();
        probeDurations();
        ctx.player.syncLayout();
        if (s.bgNoiseOn) ctx.sound.setBgNoise(true, { persist: false, silent: true });
        for (const kind of ['purr', 'fire']) {
          if (s.ambient[kind].on) ctx.sound.setAmbient(kind, true, { persist: false, silent: true });
        }

        let idx = (s.activeTrackId && s.trackIndexById[s.activeTrackId] !== undefined) ? s.trackIndexById[s.activeTrackId] : -1;
        if (idx < 0 || !ctx.playlist.isTrackActive(s.tracks[idx])) {
          const snapIdx = (s.radioOn && s.initSnapshot?.active_track && s.trackIndexById[s.initSnapshot.active_track] !== undefined)
            ? s.trackIndexById[s.initSnapshot.active_track]
            : -1;
          idx = (snapIdx >= 0 && ctx.playlist.isTrackActive(s.tracks[snapIdx])) ? snapIdx : ctx.player.getNextTrackIndex(1);
        }

        const keepLastPos = !s.radioOn && Boolean(s.activeTrackId && s.initSnapshot?.active_track === s.activeTrackId && idx >= 0 && s.tracks[idx]?.id === s.activeTrackId);
        if (idx >= 0) ctx.player.selectTrack(idx, true, s.mode === MODE_RANDOM_PLUS && !keepLastPos);
        if (s.radioOn && idx >= 0 && s.initSnapshot?.active_track && s.tracks[idx]?.id !== s.initSnapshot.active_track) {
          ctx.playlist.flashTapeArcTrack?.(s.initSnapshot.active_track);
        }
        if (!s.initSnapshot && s.tracks.length > 0) {
          const freshB64 = buildRawStateBase64(getSyncedNowMs());
          const freshSnap = parseRawStateBase64(freshB64);
          if (freshSnap) setTapeInit(freshSnap.b64, freshSnap, { autoRadio: false });
        }

        if (!sessionSkipped && (urlSnap || generatedNewRadioState) && s.initSnapshot) {
          const savedDirectly = await writeStateB64File(encodeInitSnapshotB64(s.initSnapshot));
          showToast((savedDirectly ? '_state.b64 saved' : '_state.b64 downloaded') + (maskNote ? ` · ${maskNote}` : ''), maskNote ? 4000 : 1500);
        } else if (maskNote) {
          showToast(maskNote, 4000);
        }
      } finally {
        setFolderLoading(false);
        setTimeout(() => { s.applyingFolder = false; }, 0);
      }
    }

    /** @param {DataTransfer | null} dataTransfer */
    async function handleFileDrop(dataTransfer) {
      const items = Array.from(dataTransfer?.items || []);
      const entries = items.map((it) => it.webkitGetAsEntry?.()).filter(Boolean);
      const fallbackFiles = Array.from(dataTransfer?.files || []);
      const firstItem = /** @type {any} */ (items[0]);
      const handlePromise = (entries.length === 1 && entries[0]?.isDirectory && typeof firstItem?.getAsFileSystemHandle === 'function')
        ? firstItem.getAsFileSystemHandle().catch(() => null)
        : null;

      setFolderLoading(true);
      /** @type {any[]} */
      const collected = [];
      try {
        if (entries.length) {
          for (const entry of entries) await readEntryFiles(entry, '', collected);
        } else {
          collected.push(...fallbackFiles.map((file) => ({ file })));
        }
        if (!collected.length) { setFolderLoading(false); return; }

        const dirHandle = handlePromise ? await handlePromise : null;
        const folderName = (entries.length === 1 && entries[0]?.isDirectory) ? entries[0].name : '';
        await applyFiles(collected, {
          folderName,
          dirHandle: dirHandle?.kind === 'directory' ? dirHandle : null
        });
      } catch {
        setFolderLoading(false);
      }
    }

    function clearReadOnlyRetry() {
      readOnlyRetryUntil = 0;
      if (readOnlyHintTimer !== undefined) {
        clearTimeout(readOnlyHintTimer);
        readOnlyHintTimer = undefined;
      }
      if (el.sub && el.sub.textContent === 'Tap again for read-only') {
        el.sub.textContent = '';
      }
    }

    function armReadOnlyRetry() {
      clearReadOnlyRetry();
      readOnlyRetryUntil = Date.now() + 10000;
      if (el.launcher && !el.launcher.classList.contains('hidden') && el.sub) {
        el.sub.textContent = 'Tap again for read-only';
      } else {
        showToast('Tap again for read-only', 3200);
      }
      readOnlyHintTimer = window.setTimeout(clearReadOnlyRetry, 10000);
    }

    async function openFolder() {
      if (folderLoading) return;
      const picker = /** @type {any} */ (window).showDirectoryPicker;
      if (typeof picker === 'function') {
        const useReadOnly = Date.now() < readOnlyRetryUntil;
        clearReadOnlyRetry();
        s.pickingFolder = true;
        try {
          let handle;
          if (useReadOnly) {
            handle = await picker({ mode: 'read' });
          } else {
            try {
              handle = await picker({ mode: 'readwrite' });
            } catch (err) {
              if (/** @type {any} */ (err)?.name === 'AbortError') {
                armReadOnlyRetry();
                throw err;
              }
              try {
                handle = await picker({ mode: 'read' });
              } catch (readErr) {
                if (/** @type {any} */ (readErr)?.name !== 'AbortError') armReadOnlyRetry();
                throw readErr;
              }
            }
          }
          s.pickingFolder = false;
          setFolderLoading(true);
          /** @type {any[]} */
          const collected = [];
          await collectDirFiles(handle, '', collected);
          await applyFiles(collected, { folderName: handle.name, dirHandle: handle });
          return;
        } catch (err) {
          s.pickingFolder = false;
          setFolderLoading(false);
          if (/** @type {any} */ (err)?.name === 'AbortError' || readOnlyRetryUntil > Date.now()) return;
        }
      }
      s.pickingFolder = true;
      setFolderLoading(true);
      el.folderIn.value = '';
      el.folderIn.click();
    }

    // =========================================================================
    // Session, b64 State Persistence & Clock Sync
    // =========================================================================

    function closePastePrompt() {
      pendingPasteSnap = null;
      el.pastePrompt?.classList.remove('open');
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
        showToast('Session skipped: folder changed', 4000);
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
      showToast(maskNote || (enableRadio ? 'Session applied · Radio on' : 'Session applied'), maskNote ? 4000 : 1500);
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
     * @param {string | null} id
     * @param {number} offsetSec
     * @param {{ updateCache?: boolean }} [opts]
     */
    function saveLastTrack(id, offsetSec, { updateCache = true } = {}) {
      if (!id) {
        s.activeTrackId = null;
        s.activeTrackOffset = 0;
        storage.del(KEYS.last);
        return;
      }
      const off = round3(Math.max(0, Number(offsetSec) || 0));
      s.activeTrackId = id;
      s.activeTrackOffset = off;
      if (updateCache) {
        if (!s.progressCache[id]) s.progressCache[id] = { t: off, a: true };
        else s.progressCache[id].t = off;
      }
      storage.setJson(KEYS.last, [id, off]);
    }

    function loadLastTrack() {
      const raw = storage.getJson(KEYS.last);
      if (Array.isArray(raw) && typeof raw[0] === 'string') {
        s.activeTrackId = raw[0];
        s.activeTrackOffset = Math.max(0, Number(raw[1]) || 0);
        if (s.activeTrackId) {
          s.progressCache[s.activeTrackId] = { t: s.activeTrackOffset, a: true };
        }
      } else {
        s.activeTrackId = null;
        s.activeTrackOffset = 0;
      }
    }

    function savePrefs() {
      const cs = ctx.clock.getState();
      const previousPrefs = storage.getJson(KEYS.prefs);
      const stashedAmb = ctx.sound?.getStashedAmbientSet?.() || null;
      storage.setJson(KEYS.prefs, {
        vol: s.isMuted ? s.preMuteVol : s.curVolume,
        mode: s.mode,
        shuffle: !!s.shuffleOn,
        loop: !!s.loopOn,
        chime: !!s.chimeOn,
        noise: stashedAmb ? !!stashedAmb.noise : !!s.bgNoiseOn,
        noiseVol: s.bgNoiseVol,
        ...(isObj(s.ambient) ? {
          ambient: stashedAmb
            ? {
                purr: { ...s.ambient.purr, on: !!stashedAmb.purr },
                fire: { ...s.ambient.fire, on: !!stashedAmb.fire }
              }
            : s.ambient
        } : {}),
        spatial: s.spatialMode || 0,
        ...(s.audioBalance ? { balance: s.audioBalance } : {}),
        ...(s.eqX || s.eqY ? { eq: [s.eqX || 0, s.eqY || 0] } : {}),
        ...(typeof previousPrefs?.beta === 'boolean' ? { beta: previousPrefs.beta } : {}),
        minimal: !!s.minimalView,
        appClean: !!s.appClean,
        minimalPinned: !!s.minimalPinned,
        clock: !!cs.analogClockOn,
        cal: !!cs.calendarOn,
        ...(s.radioOffsetMs ? { radioOffset: s.radioOffsetMs } : {}),
        ...(typeof s.bgLastColorHue === 'number' && Number.isFinite(s.bgLastColorHue) ? { bgLastColor: s.bgLastColorHue } : {}),
        ...(s.bgMode === 'black' || s.bgMode === 'custom' || s.bgMode === 'folder' ? { bgMode: s.bgMode } : {})
      });
    }

    function loadPrefs() {
      const p = storage.getJson(KEYS.prefs);
      if (!isObj(p)) return;
      s.curVolume = Number.isFinite(Number(p.vol)) ? Number(p.vol) : 1;
      if ([MODE_NORMAL, MODE_RANDOM_PLUS, MODE_RADIO].includes(Number(p.mode))) {
        s.mode = Number(p.mode);
      }
      s.shuffleOn = Boolean(p.shuffle);
      s.loopOn = Boolean(p.loop);
      s.radioOn = s.mode === MODE_RADIO;
      s.chimeOn = Boolean(p.chime);
      s.bgNoiseOn = Boolean(p.noise);
      if (Number.isFinite(Number(p.noiseVol))) s.bgNoiseVol = clamp(Number(p.noiseVol), 0.05, 1);
      if (isObj(p.ambient) && isObj(s.ambient)) {
        for (const kind of ['purr', 'fire']) {
          const saved = p.ambient[kind];
          if (!isObj(saved) || !isObj(s.ambient[kind])) continue;
          s.ambient[kind].on = Boolean(saved.on);
          if (typeof saved.vol === 'number' && Number.isFinite(saved.vol)) {
            s.ambient[kind].vol = clamp(saved.vol, 0.05, 1);
          }
        }
      }
      s.spatialMode = [0, 1, 2, 3].includes(Number(p.spatial)) ? Number(p.spatial) : 0;
      s.audioBalance = Number.isFinite(Number(p.balance)) ? Math.round(clamp(Number(p.balance), -1, 1) * 100) / 100 : 0;
      if (Array.isArray(p.eq) && p.eq.length >= 2 && Number.isFinite(Number(p.eq[0])) && Number.isFinite(Number(p.eq[1]))) {
        s.eqX = Math.round(clamp(Number(p.eq[0]), -1, 1) * 100) / 100;
        s.eqY = Math.round(clamp(Number(p.eq[1]), -1, 1) * 100) / 100;
      } else {
        s.eqX = 0;
        s.eqY = 0;
      }
      s.minimalView = Boolean(p.minimal);
      s.appClean = Boolean(p.appClean);
      s.minimalPinned = Boolean(p.minimalPinned);
      s.initClockPref = Boolean(p.clock);
      s.initCalPref = Boolean(p.cal);
      if (Number.isFinite(Number(p.radioOffset))) {
        s.radioOffsetMs = clamp(Math.round(Number(p.radioOffset)), -RADIO_OFFSET_MAX_MS, RADIO_OFFSET_MAX_MS);
      }
      const rawBgLast = p.bgLastColor;
      if ((typeof rawBgLast === 'number' || (typeof rawBgLast === 'string' && rawBgLast.trim() !== '')) && Number.isFinite(Number(rawBgLast))) {
        s.bgLastColorHue = ((Math.round(Number(rawBgLast)) % 360) + 360) % 360;
      } else {
        s.bgLastColorHue = null;
      }
      s.bgMode = (p.bgMode === 'black' || p.bgMode === 'custom' || p.bgMode === 'folder')
        ? p.bgMode
        : (p.bgMode === 'image' ? 'folder' : (p.bgBlack ? 'black' : 'color'));
    }

    const CLOCK_OFFSET_DEADZONE_MS = 2000;
    const RADIO_OFFSET_MAX_MS = 2000;

    /** @param {number} val */
    function saveRadioOffset(val) {
      if (!Number.isFinite(val)) return;
      s.radioOffsetMs = clamp(Math.round(val), -RADIO_OFFSET_MAX_MS, RADIO_OFFSET_MAX_MS);
      savePrefs();
    }

    function loadServerClockOffset() {
      const raw = storage.get(KEYS.clockOffset);
      if (raw === null) return;
      const saved = Number(raw);
      if (Number.isFinite(saved)) {
        const offset = Math.abs(saved) >= CLOCK_OFFSET_DEADZONE_MS ? Math.round(saved) : 0;
        s.serverClockOffsetMs = offset;
        if (offset === 0 && saved !== 0) storage.del(KEYS.clockOffset);
      }
    }

    /** @param {number} val */
    function saveServerClockOffset(val) {
      if (!Number.isFinite(val)) return;
      // HTTP Date has 1-second resolution (±500..1000ms quantization noise).
      // Trust OS NTP clock when within ±2s; only apply coarse correction if device clock is genuinely skewed.
      const offset = Math.abs(val) >= CLOCK_OFFSET_DEADZONE_MS ? Math.round(val) : 0;
      s.serverClockOffsetMs = offset;
      if (offset === 0) storage.del(KEYS.clockOffset);
      else storage.set(KEYS.clockOffset, String(offset));
    }

    async function syncServerClockOffset() {
      if (navigator.onLine === false || !['http:', 'https:'].includes(location.protocol)) return;
      try {
        const baseUrl = location.href.split('#')[0];
        const t0 = performance.now();
        let res = await fetch(baseUrl, { method: 'HEAD', cache: 'no-store' });
        let t1 = performance.now();
        let hdr = res.headers.get('Date');
        let parsed = hdr ? Date.parse(hdr) : NaN;
        if (!Number.isFinite(parsed)) {
          res = await fetch(baseUrl, { method: 'GET', cache: 'no-store' });
          t1 = performance.now();
          hdr = res.headers.get('Date');
          parsed = hdr ? Date.parse(hdr) : NaN;
        }
        if (!Number.isFinite(parsed)) return;
        const estimatedServerNow = parsed + 500 + (t1 - t0) / 2;
        saveServerClockOffset(estimatedServerNow - Date.now());
      } catch {}
    }

    function getSyncedNowMs() {
      return Date.now() + s.serverClockOffsetMs;
    }

    function getRadioRefTs() {
      return s.initSnapshot && s.initSnapshot.ts > 0 ? s.initSnapshot.ts : null;
    }

    /** @param {any} track */
    function getInitTrackOffset(track) {
      if (!track) return 0;
      if (s.initSnapshot) {
        if (s.initSnapshot.tracks && Object.hasOwn(s.initSnapshot.tracks, track.id)) {
          return Math.max(0, Number(s.initSnapshot.tracks[track.id]) || 0);
        }
        return 0;
      }
      if (s.progressCache[track.id] && Number.isFinite(s.progressCache[track.id].t)) {
        return Math.max(0, s.progressCache[track.id].t);
      }
      return 0;
    }

    /**
     * @param {number} savedTime
     * @param {number} duration
     * @param {number | null} [refTs]
     * @param {{ useDeviceOffset?: boolean }} [opts]
     */
    function resolveEffectivePos(savedTime, duration, refTs, { useDeviceOffset = true } = {}) {
      const baseT = Math.max(0, Number(savedTime) || 0);
      const ts = refTs !== undefined ? refTs : getRadioRefTs();
      const isRadio = Boolean(s.radioOn && ts !== null && ts > 0);
      const elapsedSec = isRadio && ts !== null ? Math.max(0, (getSyncedNowMs() - ts) / 1000) : 0;
      const devOffsetSec = (isRadio && useDeviceOffset) ? ((Number(s.radioOffsetMs) || 0) / 1000) : 0;
      return clampPlaybackPos(baseT + elapsedSec + devOffsetSec, Number(duration), isRadio);
    }

    function disarmSessionReset() {
      resetArmed = false;
      clearTimeout(resetArmTimer);
      resetArmTimer = undefined;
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
      clearTimeout(resetArmTimer);
      resetArmTimer = window.setTimeout(disarmSessionReset, 2500);
    }

    function persistCurrentProgress() {
      if (s.curIdx < 0 || !s.tracks[s.curIdx]) return;
      if (s.radioOn) {
        const id = s.tracks[s.curIdx].id;
        saveLastTrack(id, s.progressCache[id]?.t ?? 0, { updateCache: false });
        return;
      }
      if (el.audio.src && Number.isFinite(el.audio.currentTime)) {
        saveLastTrack(s.tracks[s.curIdx].id, el.audio.currentTime);
      }
    }

    /** @param {boolean} [activeOnly] */
    function getShareableTracks(activeOnly = true) {
      return s.tracks.filter((/** @type {any} */ tr) => tr?.file && (!activeOnly || ctx.playlist.isTrackActive(tr)));
    }

    /** @param {boolean} [activeOnly] */
    function getShareableTotalBytes(activeOnly = true) {
      return getShareableTracks(activeOnly).reduce((/** @type {number} */ acc, /** @type {any} */ tr) => acc + (tr.file?.size || 0), 0);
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
      const payload = { t: positions, ts: Math.round(ts) };
      if (currentId && includedIds.has(currentId)) payload.a = currentId;
      const f = computeFolderHash(tracks);
      if (f) payload.f = f;
      return encodeBase64Url(JSON.stringify(payload));
    }

    /**
     * @param {{ onProgress?: (pct: number) => void, activeOnly?: boolean }} [opts]
     * @returns {Promise<{ blob: Blob, name: string, title: string } | null>}
     */
    async function prepareFolderZip({ onProgress, activeOnly = true } = {}) {
      const shareTracks = getShareableTracks(activeOnly);
      if (!shareTracks.length) { showToast('No active tracks'); return null; }
      persistCurrentProgress();
      const syncedNow = getSyncedNowMs();
      const freshB64 = activeOnly
        ? buildStateBase64ForTracks(shareTracks, syncedNow)
        : buildRawStateBase64(syncedNow);
      const rawName = (el.folderLbl?.textContent || '').trim() ||
        (shareTracks[0]?.file?.webkitRelativePath?.split('/')[0] || '').trim() ||
        'tape-folder';
      const safeFolder = rawName.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'tape-folder';

      const enc = new TextEncoder();
      /** @type {Array<{ name: string, blob?: Blob, data?: Uint8Array }>} */
      const entries = [];
      for (const tr of shareTracks) {
        entries.push({ name: `${safeFolder}/${tr.name}`, blob: tr.file });
      }
      if (freshB64) {
        entries.push({ name: `${safeFolder}/_state.b64`, data: enc.encode(freshB64 + '\n') });
      }
      if (s.aboutMdText) {
        entries.push({ name: `${safeFolder}/_about.md`, data: enc.encode(s.aboutMdText) });
      }

      const zipBlob = await ns.utils.buildStoreZipAsync(entries, onProgress);
      const zipName = `${safeFolder}.zip`;
      return { blob: zipBlob, name: zipName, title: safeFolder };
    }

    /** @param {{ blob: Blob, name: string }} prepared */
    function downloadPreparedZip(prepared) {
      const url = URL.createObjectURL(prepared.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = prepared.name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      showToast(`${prepared.name} saved`);
      return true;
    }

    return {
      setFolderLoading,
      writeStateB64File,
      applyFiles,
      handleFileDrop,
      openFolder,
      closePastePrompt,
      openPastePrompt,
      loadCustomBackground,
      setPastedBackground,
      applyPendingPastePrompt,
      syncMaskToTapeInit,
      buildRawStateBase64,
      setTapeInit,
      saveLastTrack,
      loadLastTrack,
      savePrefs,
      loadPrefs,
      loadServerClockOffset,
      saveRadioOffset,
      syncServerClockOffset,
      getSyncedNowMs,
      getRadioRefTs,
      getInitTrackOffset,
      resolveEffectivePos,
      triggerSessionReset,
      persistCurrentProgress,
      getShareableTracks,
      getShareableTotalBytes,
      prepareFolderZip,
      downloadPreparedZip
    };
  }

  ns.library = { createLibraryController };
})();
