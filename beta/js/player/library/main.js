// @ts-check
(() => {
  'use strict';

  const ns = /** @type {any} */ (window).TapeBeta || (/** @type {any} */ (window).TapeBeta = {});
  const { round3, storage, hashTrackName, collectDirFiles, readEntryFiles, createTimerBag } = ns.utils;
  const { encodeInitSnapshotB64, parseRawStateBase64 } = ns.session;
  const { createLibraryStorage } = ns.libraryStorage;
  const { createLibrarySession } = ns.librarySession;

  /**
   * Create library & session-state controller:
   * folder loading / drag-drop, duration probing, _state.b64 read/write,
   * prefs/last-track persistence, clock offset sync, paste prompt, and session reset.
   * @param {any} ctx
   */
  function createLibraryController(ctx) {
    const { el, KEYS, ALLOWED_EXTS, MODES, state: s, ui: { setTip, showToast } } = ctx;
    const { MODE_RANDOM_PLUS, MODE_RADIO } = MODES;
    const storageApi = createLibraryStorage(ctx);
    const sessionApi = createLibrarySession(ctx, storageApi);
    const timers = createTimerBag();

    const {
      BG_NAMES, setFolderBackground, saveLastTrack, loadLastTrack, getSyncedNowMs, persistCurrentProgress
    } = storageApi;
    const {
      computeFolderHash, sessionDoesNotMatch, sessionMaskNote, snapTouchesFolder,
      applyInactiveMask, applySnapMask, syncMaskToTapeInit, buildRawStateBase64,
      buildStateBase64ForTracks, setTapeInit, consumeUrlHashSession
    } = sessionApi;

    /** @type {HTMLAudioElement[]} */
    let probeAudios = [];
    let probeRunId = 0;
    /** @type {any} */
    let activeDirHandle = null;
    let readOnlyRetryUntil = 0;
    let folderLoading = false;

    /** @param {boolean} on */
    function setFolderLoading(on) {
      folderLoading = Boolean(on);
      el.openBtn?.classList.toggle('loading', folderLoading);
      if (el.openBtn) el.openBtn.setAttribute('aria-busy', String(folderLoading));
    }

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
          showToast((savedDirectly ? '_state.b64 saved' : '_state.b64 downloaded') + (maskNote ? ` · ${maskNote}` : ''), maskNote ? 4000 : 1500, { recallable: Boolean(maskNote) });
        } else if (maskNote) {
          showToast(maskNote, 4000, { recallable: true });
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
      timers.clear('readOnlyHint');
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
      timers.set('readOnlyHint', clearReadOnlyRetry, 10000);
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

    /** @param {boolean} [activeOnly] */
    function getShareableTracks(activeOnly = true) {
      return s.tracks.filter((/** @type {any} */ tr) => tr?.file && (!activeOnly || ctx.playlist.isTrackActive(tr)));
    }

    /** @param {boolean} [activeOnly] */
    function getShareableTotalBytes(activeOnly = true) {
      return getShareableTracks(activeOnly).reduce((/** @type {number} */ acc, /** @type {any} */ tr) => acc + (tr.file?.size || 0), 0);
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
      closePastePrompt: sessionApi.closePastePrompt,
      openPastePrompt: sessionApi.openPastePrompt,
      loadCustomBackground: storageApi.loadCustomBackground,
      setPastedBackground: storageApi.setPastedBackground,
      applyPendingPastePrompt: sessionApi.applyPendingPastePrompt,
      syncMaskToTapeInit,
      buildRawStateBase64,
      setTapeInit,
      saveLastTrack,
      loadLastTrack,
      buildPrefsObject: storageApi.buildPrefsObject,
      buildPrefsBase64: storageApi.buildPrefsBase64,
      applyImportedPrefs: storageApi.applyImportedPrefs,
      takeUrlHashPrefs: storageApi.takeUrlHashPrefs,
      consumeUrlHashPrefs: storageApi.consumeUrlHashPrefs,
      savePrefs: storageApi.savePrefs,
      loadPrefs: storageApi.loadPrefs,
      loadServerClockOffset: storageApi.loadServerClockOffset,
      saveRadioOffset: storageApi.saveRadioOffset,
      syncServerClockOffset: storageApi.syncServerClockOffset,
      getSyncedNowMs,
      getRadioRefTs: storageApi.getRadioRefTs,
      getInitTrackOffset: storageApi.getInitTrackOffset,
      resolveEffectivePos: storageApi.resolveEffectivePos,
      triggerSessionReset: sessionApi.triggerSessionReset,
      persistCurrentProgress,
      getShareableTracks,
      getShareableTotalBytes,
      prepareFolderZip,
      downloadPreparedZip
    };
  }

  ns.library = { createLibraryController };
})();
