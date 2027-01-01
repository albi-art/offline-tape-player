(() => {
  'use strict';

  const MAX_PLAYLIST = 1024 * 1024;
  const CHUNK_SIZE = 1024 * 1024;
  const MAX_LIMIT = 2000 * 1000 * 1000;
  const HISTORY_LIMITS = { playlists: 3, streams: 10 };
  const validUrl = (value, base) => {
    const url = new URL(value, base);
    if (url.protocol !== 'https:') throw new Error('Only HTTPS URLs are supported.');
    if (url.username || url.password) throw new Error('URLs with embedded credentials are not supported.');
    return url.href;
  };
  function parsePlaylist(text, base, onInvalid, onStation) {
    if (text.length > MAX_PLAYLIST) throw new Error('Playlist is too large (maximum 1 MB).');
    const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
    if (lines.some(line => /^#EXT-X-/i.test(line.trim()))) throw new Error('HLS playlists are not supported; use a direct MP3 stream.');
    const stations = [];
    let title = '';
    for (const [index, raw] of lines.entries()) {
      const line = raw.trim();
      if (!line) continue;
      if (/^#EXTINF:/i.test(line)) { title = line.includes(',') ? line.slice(line.indexOf(',') + 1).trim() : ''; continue; }
      if (line.startsWith('#')) continue;
      try {
        const url = validUrl(line, base);
        const station = { name: title || new URL(url).hostname, url };
        stations.push(station);
        onStation?.(station, index);
      } catch (error) {
        if (!onInvalid) throw error;
        onInvalid({ station: { name: title || 'Invalid station URL' }, error });
      }
      title = '';
    }
    if (!stations.length && !onInvalid) throw new Error('No stations found in the playlist.');
    return stations;
  }
  function filterPlaylist(text, accepted, stationLines) {
    const included = new Set(accepted.map(station => stationLines.get(station)));
    const output = ['#EXTM3U'];
    let pending = [];
    for (const [index, raw] of text.replace(/^\uFEFF/, '').split(/\r?\n/).entries()) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) {
        if (line && !/^#EXTM3U(?:\s|$)/i.test(line)) pending.push(raw);
        continue;
      }
      if (included.has(index)) output.push(...pending, raw);
      pending = [];
    }
    return output.join('\n') + '\n';
  }
  function createBatchAppender(append, onLimit) {
    return (current, bytes, group) => {
      const operation = group.queue.then(async () => {
        if (current.reason) return 0;
        const length = Math.min(bytes.byteLength, group.limit - group.bytes);
        if (length <= 0) return 0;
        group.inFlightBytes = length;
        try { await append(current.record, bytes.subarray(0, length)); }
        finally { group.inFlightBytes = 0; }
        current.batchBytes = (current.batchBytes || 0) + length;
        group.bytes += length;
        if (group.bytes >= group.limit) onLimit();
        return length;
      });
      group.queue = operation.catch(() => {});
      return operation;
    };
  }
  function sampleRecordingRate(current, now) {
    if (current.batchBytes > 0) {
      current.rateSamples.push({ time: now, bytes: current.batchBytes });
      while (current.rateSamples.length > 2 && current.rateSamples[1].time <= now - 20000) current.rateSamples.shift();
    }
    const first = current.rateSamples[0];
    if (!first || now - first.time < 20000) return null;
    const rate = (current.batchBytes - first.bytes) / ((now - first.time) / 1000);
    return rate > 0 && Number.isFinite(rate) ? rate : null;
  }
  function estimateRecordingTime(group, rates) {
    if (group.pending || !rates.length || rates.some(value => !value)) return null;
    const totalRate = rates.reduce((sum, value) => sum + value, 0);
    return Math.max(0, (group.limit - group.bytes) / totalRate);
  }
  function formatRecordingEstimate(seconds) {
    const minutes = Math.max(1, Math.ceil(seconds / 60));
    const hours = Math.floor(minutes / 60);
    const remainder = minutes % 60;
    return hours ? `${hours}h${remainder ? `${remainder}m` : ''}` : `${minutes} min`;
  }
  function formatRecordingProgress(count, bytes, limit) {
    return `${count} rec · ${Math.round(bytes / 1000000)}/${formatSize(limit)}`;
  }
  function changeBatchLimit(group, limit, onLimit) {
    if (!Number.isSafeInteger(limit) || limit < 10000000 || limit > MAX_LIMIT || limit % 10000000 !== 0) throw new Error('Invalid recording limit.');
    group.limit = limit;
    if (group.bytes + (group.inFlightBytes || 0) >= limit) onLimit();
  }
  function recordingOrder(a, b) {
    return (b.updated || b.started || 0) - (a.updated || a.started || 0) || String(a.id).localeCompare(String(b.id));
  }
  function mergeStationRecords(stations, records) {
    const remaining = [...records].sort(recordingOrder);
    const seenUrls = new Set();
    const rows = stations.map(station => {
      const index = seenUrls.has(station.url) ? -1 : remaining.findIndex(record => record.url && record.url === station.url);
      seenUrls.add(station.url);
      return { station, record: index < 0 ? null : remaining.splice(index, 1)[0] };
    });
    for (const row of rows) {
      if (row.record || stations.filter(station => station.url === row.station.url).length !== 1 ||
          stations.filter(station => station.name === row.station.name).length !== 1) continue;
      const matching = records.filter(record => record.name === row.station.name);
      if (matching.length !== 1 || matching[0].url) continue;
      const index = remaining.findIndex(record => record.id === matching[0].id);
      if (index >= 0) row.record = remaining.splice(index, 1)[0];
    }
    return rows.concat(remaining.map(record => ({ station: null, record })));
  }
  function selectSourceRows(rows, deselected) {
    deselected.clear();
    for (const { station, record } of rows) {
      if (station) station.selected = true;
      if (record && !station) deselected.add(record.id);
    }
  }
  function selectedRecordingTargets(stations, records, deselected) {
    const targets = [];
    for (const { station, record } of mergeStationRecords(stations, records)) {
      if (station ? !station.selected : deselected.has(record.id) || !record.bytes) continue;
      const url = station?.url || record?.url;
      if (!url) throw new Error(`No stream URL for "${record.name}". Load its source first.`);
      validUrl(url);
      targets.push({ name: station?.name || record.name, url, recordId: record ? record.id : null });
    }
    return targets;
  }
  const txDone = tx => new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = tx.onerror = () => reject(tx.error || new Error('Storage transaction failed.'));
  });
  const request = req => new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Storage request failed.'));
  });
  async function prepareRecord(db, station, stations, makeId = () => crypto.randomUUID(), targetId = undefined) {
    const tx = db.transaction('recordings', 'readwrite');
    const store = tx.objectStore('recordings');
    let record, failure;
    const existing = store.getAll();
    existing.onsuccess = () => {
      const records = existing.result;
      const matched = mergeStationRecords(stations, records).find(row => row.station === station)?.record;
      const match = targetId === undefined ? matched : targetId === null ? null : records.find(item => item.id === targetId);
      if (targetId !== undefined && ((targetId === null && matched) || (targetId !== null &&
          (!match || (match.url ? match.url !== station.url : matched?.id !== targetId))))) {
        failure = `Cannot append to "${station.name}": recording or source changed. Refresh and try again.`;
        tx.abort();
        return;
      }
      if (match?.state === 'recording' || (targetId == null && records.some(item => item.url === station.url && item.state === 'recording'))) {
        failure = `Cannot append to "${station.name}": recording is active or needs attention in another tab.`;
        tx.abort();
        return;
      }
      const now = Date.now();
      record = match || { id: makeId(), name: station.name, started: now, bytes: 0, chunks: 0 };
      record.url = station.url;
      record.state = 'recording';
      record.updated = now;
      delete record.error;
      store.put(record);
    };
    try { await txDone(tx); } catch (error) { if (failure) throw new Error(failure); throw error; }
    return record;
  }
  async function clearStorage(db) {
    const tx = db.transaction(['recordings', 'chunks'], 'readwrite');
    tx.objectStore('recordings').clear();
    tx.objectStore('chunks').clear();
    await txDone(tx);
  }
  async function migrateSourceHistory(database, idb = indexedDB) {
    const marker = 'legacySourcesMigrated';
    const already = await request(database.transaction('history', 'readonly').objectStore('history').get(marker));
    if (already) return;
    const legacy = await new Promise((resolve, reject) => {
      const req = idb.open('offline-tape-ether-sources');
      let absent = false, blocked = false;
      req.onupgradeneeded = event => {
        if (event.oldVersion === 0) { absent = true; req.transaction.abort(); }
      };
      req.onsuccess = () => { if (blocked) req.result.close(); else resolve(req.result); };
      req.onerror = () => absent ? resolve(null) : reject(req.error || new Error('Unable to open old source history.'));
      req.onblocked = () => { blocked = true; reject(new Error('Old source history is blocked by another tab.')); };
    });
    let playlists, streams;
    if (legacy) {
      try {
        if (!legacy.objectStoreNames.contains('history')) throw new Error('Old source history is missing its history store.');
        const tx = legacy.transaction('history', 'readonly');
        const store = tx.objectStore('history');
        [playlists, streams] = await Promise.all([request(store.get('playlists')), request(store.get('streams'))]);
      } finally { legacy.close(); }
    }
    const tx = database.transaction('history', 'readwrite');
    const store = tx.objectStore('history');
    const migrated = store.get(marker);
    migrated.onsuccess = () => {
      if (migrated.result) return;
      for (const [key, value] of [['playlists', playlists], ['streams', streams]]) {
        if (value === undefined) continue;
        const existing = store.get(key);
        existing.onsuccess = () => { if (existing.result === undefined) store.put(value, key); };
      }
      store.put(true, marker);
    };
    await txDone(tx);
  }
  function updateRecent(items, entry, limit) {
    return [entry, ...items.filter(item => item.id !== entry.id)].slice(0, limit);
  }
  async function saveRecent(db, kind, entry) {
    const tx = db.transaction('history', 'readwrite');
    const store = tx.objectStore('history');
    const req = store.get(kind);
    req.onsuccess = () => store.put(updateRecent(req.result || [], entry, HISTORY_LIMITS[kind]), kind);
    await txDone(tx);
  }
  async function removeRecent(db, kind, id) {
    const tx = db.transaction('history', 'readwrite');
    const store = tx.objectStore('history');
    const req = store.get(kind);
    req.onsuccess = () => store.put((req.result || []).filter(item => item.id !== id), kind);
    await txDone(tx);
  }
  async function replaceLegacyPlaylist(db, original, text) {
    const tx = db.transaction('history', 'readwrite');
    const store = tx.objectStore('history');
    const req = store.get('playlists');
    req.onsuccess = () => {
      const entries = req.result || [];
      const index = entries.findIndex(item => item.id === original.id && !item.filtered &&
        item.text === original.text && item.base === original.base);
      if (index >= 0) {
        entries[index] = { ...entries[index], text, filtered: true };
        store.put(entries, 'playlists');
      }
    };
    await txDone(tx);
  }
  function validateStreamResponse(response) {
    if (!response.ok) throw new Error(`Stream request failed (HTTP ${response.status}).`);
    const type = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!['audio/mpeg', 'audio/mp3', 'audio/x-mpeg', 'audio/x-mp3'].includes(type)) throw new Error(`Expected MP3; server reported ${type || 'no content type'}.`);
    if (!response.body) throw new Error('Streaming response is not available in this browser.');
  }
  function sourceKind(response, url) {
    const type = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (['audio/mpeg', 'audio/mp3', 'audio/x-mpeg', 'audio/x-mp3'].includes(type)) return 'stream';
    if (['audio/x-mpegurl', 'audio/mpegurl', 'application/x-mpegurl', 'application/vnd.apple.mpegurl', 'application/mpegurl', 'text/plain'].includes(type)) return 'playlist';
    if ((!type || type === 'application/octet-stream') && /\.m3u8?$/i.test(new URL(response.url || url).pathname)) return 'playlist';
    throw new Error(`Unsupported source type: ${type || 'unknown'}. Expected M3U or MP3.`);
  }
  function createIcyParser(interval) {
    let remaining = interval, metadataRemaining = -1, parts = [];
    return {
      push(bytes) {
        const events = [];
        for (let offset = 0; offset < bytes.length;) {
          if (remaining > 0) {
            const length = Math.min(remaining, bytes.length - offset);
            events.push({ audio: bytes.subarray(offset, offset + length) });
            offset += length; remaining -= length;
          } else if (metadataRemaining < 0) {
            metadataRemaining = bytes[offset++] * 16;
            parts = [];
            if (!metadataRemaining) { remaining = interval; metadataRemaining = -1; }
          } else {
            const length = Math.min(metadataRemaining, bytes.length - offset);
            parts.push(bytes.subarray(offset, offset + length));
            offset += length; metadataRemaining -= length;
            if (!metadataRemaining) {
              const size = parts.reduce((sum, part) => sum + part.length, 0);
              const data = new Uint8Array(size);
              let position = 0;
              for (const part of parts) { data.set(part, position); position += part.length; }
              const text = new TextDecoder().decode(data);
              const title = text.match(/(?:^|;)\s*StreamTitle='(.*?)';/i)?.[1]?.replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, 300);
              if (title) events.push({ title });
              remaining = interval; metadataRemaining = -1; parts = [];
            }
          }
        }
        return events;
      }
    };
  }
  async function fetchRecordingStream(url, signal, fetchStream = fetch) {
    if (signal.aborted) throw new Error('Recording stopped.');
    const metadataController = new AbortController();
    const abort = () => metadataController.abort();
    signal.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(abort, 5000);
    try {
      const response = await fetchStream(url, { signal: metadataController.signal, cache: 'no-store', headers: { 'Icy-MetaData': '1' } });
      validateStreamResponse(response);
      const header = response.headers.get('icy-metaint');
      const interval = header && /^\d+$/.test(header) ? Number(header) : 0;
      if (Number.isSafeInteger(interval) && interval > 0 && interval <= 16777216) {
        clearTimeout(timer);
        return { response, interval, cleanup: () => signal.removeEventListener('abort', abort) };
      }
      metadataController.abort();
    } catch (error) {
      metadataController.abort();
      if (signal.aborted) {
        clearTimeout(timer);
        signal.removeEventListener('abort', abort);
        throw error;
      }
      console.warn('Ether: stream metadata unavailable; recording without track titles.', error);
    }
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
    if (signal.aborted) throw new Error('Recording stopped.');
    const response = await fetchStream(url, { signal, cache: 'no-store' });
    validateStreamResponse(response);
    return { response, interval: 0, cleanup() {} };
  }
  async function probeStation(station, signal, fetchStream = fetch, timeout = 10000) {
    const controller = new AbortController();
    const abort = () => controller.abort();
    if (signal.aborted) throw new Error('Station check cancelled.');
    signal.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(abort, timeout);
    try {
      const response = await fetchStream(station.url, { signal: controller.signal, cache: 'no-store' });
      validateStreamResponse(response);
    } catch (error) {
      if (signal.aborted) throw new Error('Station check cancelled.');
      if (controller.signal.aborted) throw new Error('Station check timed out.');
      if (error instanceof TypeError) throw new Error('Cannot access stream: check CORS, HTTPS and availability.');
      throw error;
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      controller.abort();
    }
  }
  async function checkStations(items, signal, progress = () => {}, probe = probeStation) {
    const results = new Array(items.length);
    let next = 0, finished = 0;
    async function worker() {
      while (next < items.length && !signal.aborted) {
        const index = next++;
        try { await probe(items[index], signal); results[index] = { station: items[index] }; }
        catch (error) {
          if (signal.aborted) return;
          results[index] = { station: items[index], error };
        }
        if (signal.aborted) return;
        progress(++finished, items.length);
      }
    }
    await Promise.all(Array.from({ length: Math.min(4, items.length) }, () => worker()));
    if (signal.aborted) throw new Error('Station check cancelled.');
    return results;
  }
  async function cleanLegacyPlaylists(db, signal, check = checkStations, online = () => true) {
    const tx = db.transaction('history', 'readonly');
    const entries = await request(tx.objectStore('history').get('playlists')) || [];
    for (const entry of entries) {
      if (signal.aborted) throw new Error('Playlist history check cancelled.');
      if (entry.filtered) continue;
      if (!online()) throw new Error('Saved M3U history needs an online check.');
      const lines = new Map();
      const stations = parsePlaylist(entry.text, entry.base || undefined, () => {}, (station, index) => lines.set(station, index));
      const results = await check(stations, signal);
      if (signal.aborted) throw new Error('Playlist history check cancelled.');
      if (!online()) throw new Error('Saved M3U history needs an online check.');
      const accepted = results.filter(result => !result.error).map(result => result.station);
      await replaceLegacyPlaylist(db, entry, filterPlaylist(entry.text, accepted, lines));
    }
  }
  function buildStoredArchiveState(names, snapshot, last, utils, now = Date.now(), aliases = new Map()) {
    const ids = new Set(names.map(utils.hashTrackName));
    const oldIds = new Map([...aliases].map(([oldName, newName]) => [utils.hashTrackName(oldName), utils.hashTrackName(newName)]));
    const resolveId = id => ids.has(id) ? id : oldIds.get(id);
    const positions = {};
    for (const [id, value] of Object.entries(snapshot?.t || snapshot?.tracks || {})) {
      const offset = Number(Array.isArray(value) ? value[0] : value && typeof value === 'object' ? value.t : value);
      const target = resolveId(id);
      if (ids.has(target) && Number.isFinite(offset) && offset > 0 && (!(target in positions) || target === id)) positions[target] = offset;
    }
    const lastId = Array.isArray(last) ? resolveId(last[0]) : null;
    if (ids.has(lastId) && Number.isFinite(Number(last[1]))) {
      if (Number(last[1]) > 0) positions[lastId] = Number(last[1]); else delete positions[lastId];
    }
    const payload = { t: positions, ts: now, f: utils.hashTrackName(names.join('\n')) };
    const activeId = ids.has(lastId) ? lastId : resolveId(snapshot?.a || snapshot?.active_track);
    if (ids.has(activeId)) payload.a = activeId;
    return utils.encodeBase64Url(JSON.stringify(payload));
  }
  const formatSize = bytes => `${Math.round(bytes / 1000000)} MB`;
  function playerFrame(search, hasParent) {
    return hasParent && new URLSearchParams(search).get('embedded') === '1';
  }
  globalThis.EtherCore = { validUrl, parsePlaylist, filterPlaylist, MAX_LIMIT, createBatchAppender, sampleRecordingRate, estimateRecordingTime, formatRecordingEstimate, formatRecordingProgress, changeBatchLimit, mergeStationRecords, selectSourceRows, selectedRecordingTargets, prepareRecord, clearStorage, migrateSourceHistory, probeStation, checkStations, cleanLegacyPlaylists, buildStoredArchiveState, formatSize, updateRecent, saveRecent, removeRecent, playerFrame, createIcyParser, fetchRecordingStream, sourceKind };
  if (typeof document === 'undefined') return;

  const $ = id => document.getElementById(id);
  const els = Object.fromEntries(['exit','sourceUrl','loadUrl','playlistFile','playlistHistory','playlistHistoryList','streamHistory','streamHistoryList','selectAll','selectAllRow','probeErrors','probeSummary','probeErrorList','limit','limitValue','estimate','recordingEstimate','record','stop','status','recordings','openPlayer','downloadAll','clearAll','preview'].map(id => [id, $(id)]));
  const embeddedInPlayer = playerFrame(location.search, window.parent !== window);
  const bridgeToken = new URLSearchParams(location.hash.slice(1)).get('bridge');
  function requestPlayer(action, payload) {
    if (!bridgeToken) return Promise.reject(new Error('Player connection is unavailable. Reopen Ether from the player.'));
    return new Promise((resolve, reject) => {
      const channel = new MessageChannel();
      const timer = setTimeout(() => { channel.port1.close(); reject(new Error('Player did not respond. Reopen Ether from the player.')); }, 60000);
      channel.port1.onmessage = event => {
        clearTimeout(timer);
        channel.port1.close();
        if (event.data?.error) reject(new Error(event.data.error));
        else resolve(event.data?.result);
      };
      channel.port1.onmessageerror = () => {
        clearTimeout(timer); channel.port1.close(); reject(new Error('Invalid response from player.'));
      };
      try {
        window.parent.postMessage({ type: 'ether-player-request', token: bridgeToken, action, ...payload },
          location.protocol === 'file:' ? '*' : location.origin, [channel.port2]);
      } catch (error) {
        clearTimeout(timer);
        channel.port1.close();
        channel.port2.close();
        reject(error);
      }
    });
  }
  function announceSourceReady() {
    if (!embeddedInPlayer || !bridgeToken) return;
    const channel = new MessageChannel();
    const timer = setTimeout(() => channel.port1.close(), 15000);
    channel.port1.onmessage = event => {
      clearTimeout(timer);
      channel.port1.close();
      if (typeof event.data?.url !== 'string') return;
      try {
        els.sourceUrl.value = validUrl(event.data.url);
        runSource(loadUrl);
      } catch (error) { report(error); }
    };
    window.parent.postMessage({ type: 'ether-player-ready', token: bridgeToken },
      location.protocol === 'file:' ? '*' : location.origin, [channel.port2]);
  }
  window.addEventListener('message', event => {
    const expectedOrigin = location.protocol === 'file:' ? 'null' : location.origin;
    if (!embeddedInPlayer || event.source !== window.parent || event.origin !== expectedOrigin) return;
    if (event.data?.type === 'ether-player-wake') announceSourceReady();
    else if (event.data?.type === 'ether-preview-stop' && bridgeToken && event.data.token === bridgeToken) els.preview.pause();
  });
  if (embeddedInPlayer) els.exit.hidden = true;
  els.exit.addEventListener('click', event => {
    if (document.referrer && history.length > 1) { event.preventDefault(); history.back(); }
  });
  let db, stations = [], batch = null, busy = false, sourceController = null, previewUrl = null, previewId = null, previewGeneration = 0, renderGeneration = 0, estimateGeneration = 0;
  let sourceSelectionPending = false, sourceSelectionApplied = false;
  let knownRecordIds = new Set();
  let previewSession = 0, activePreviewSession = 0;
  const active = new Map();
  const deselected = new Set();
  const previewButtons = new Map();
  const durationCache = new Map();
  const durationJobs = new Map();
  const durationWanted = new Map();
  const durationQueue = [];
  let durationWorkers = 0;
  const show = (message, error = false) => { els.status.textContent = message; els.status.classList.toggle('error', error); };
  const errorMessage = error => error instanceof Error ? error.message : String(error);
  const report = error => { console.error('Ether:', error); show(errorMessage(error), true); };
  function openDb() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open('offline-tape-ether', 2);
      let blocked = false;
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains('recordings')) req.result.createObjectStore('recordings', { keyPath: 'id' });
        if (!req.result.objectStoreNames.contains('chunks')) req.result.createObjectStore('chunks', { keyPath: ['id', 'index'] });
        if (!req.result.objectStoreNames.contains('history')) req.result.createObjectStore('history');
      };
      req.onsuccess = () => {
        if (blocked) { req.result.close(); return; }
        req.result.onversionchange = () => {
          stopBatch('storage upgrade');
          req.result.close();
          db = null;
          show('Ether storage changed in another tab. Reload Ether to continue.', true);
        };
        resolve(req.result);
      };
      req.onerror = () => reject(req.error || new Error('Unable to open storage.'));
      req.onblocked = () => { blocked = true; reject(new Error('Storage upgrade blocked by another tab. Close older Ether tabs and reload.')); };
    });
  }
  const databaseReady = openDb();
  const historyDb = databaseReady.then(async database => { await migrateSourceHistory(database); return database; });
  let historyGeneration = 0;
  const recentStreamAvailability = new Map();
  async function checkRecentStreams(entries) {
    const pending = entries.filter(entry => !recentStreamAvailability.has(entry.id));
    if (!pending.length) return;
    for (const entry of pending) recentStreamAvailability.set(entry.id, 'checking');
    const results = await checkStations(pending.map(entry => ({ name: entry.id, url: entry.url })), new AbortController().signal);
    for (const result of results) {
      if (recentStreamAvailability.get(result.station.name) === 'checking') {
        recentStreamAvailability.set(result.station.name, result.error ? 'unavailable' : 'available');
      }
    }
    await renderHistory();
  }
  async function renderHistory() {
    const generation = ++historyGeneration;
    const database = await historyDb;
    const tx = database.transaction('history', 'readonly');
    const store = tx.objectStore('history');
    const [playlists, streams] = await Promise.all([request(store.get('playlists')), request(store.get('streams'))]);
    if (generation !== historyGeneration) return;
    const recentStreams = streams || [];
    checkRecentStreams(recentStreams).catch(report);
    for (const [kind, entries, container, list] of [
      ['playlists', playlists || [], els.playlistHistory, els.playlistHistoryList],
      ['streams', recentStreams.filter(entry => recentStreamAvailability.get(entry.id) === 'available'), els.streamHistory, els.streamHistoryList]
    ]) {
      list.replaceChildren();
      container.hidden = kind === 'streams' ? !recentStreams.length : !entries.length;
      if (kind === 'streams') {
        const checking = recentStreams.some(entry => recentStreamAvailability.get(entry.id) === 'checking');
        const unavailable = recentStreams.length - entries.length;
        container.querySelector('summary').textContent = checking ? 'Recent streams · checking…' :
          unavailable ? `Recent streams · ${unavailable} unavailable` : 'Recent streams';
      }
      for (const entry of entries) {
        const row = document.createElement('div'); row.className = 'history-item';
        const open = document.createElement('button'); open.type = 'button'; open.className = 'history-open';
        open.textContent = entry.name; open.title = entry.name;
        open.setAttribute('aria-label', `Open ${entry.name}`);
        open.addEventListener('click', () => {
          if (kind === 'streams') els.sourceUrl.value = entry.url;
          runSource(controller => kind === 'playlists' ? loadPlaylist(entry, controller, true) : loadStream(entry.url, controller));
        });
        const remove = button(`Remove ${entry.name} from history`, '×', async () => {
          await removeRecent(await historyDb, kind, entry.id);
          await renderHistory();
        });
        row.append(open, remove); list.append(row);
      }
    }
  }
  async function appendChunk(record, bytes) {
    const next = { ...record, bytes: record.bytes + bytes.byteLength, chunks: record.chunks + 1, updated: Date.now() };
    const tx = db.transaction(['recordings', 'chunks'], 'readwrite');
    const records = tx.objectStore('recordings');
    let removed = false;
    const existing = records.get(record.id);
    existing.onsuccess = () => {
      if (!existing.result) { removed = true; tx.abort(); return; }
      tx.objectStore('chunks').put({ id: record.id, index: record.chunks, data: new Blob([bytes], { type: 'audio/mpeg' }) });
      records.put(next);
    };
    try { await txDone(tx); } catch (error) {
      if (removed) throw new Error('Recording was deleted in another tab.');
      throw error;
    }
    Object.assign(record, next);
  }
  async function finishRecord(record) {
    const tx = db.transaction('recordings', 'readwrite');
    const store = tx.objectStore('recordings');
    const existing = store.get(record.id);
    existing.onsuccess = () => { if (existing.result) store.put(record); };
    await txDone(tx);
  }
  async function listRecords() {
    const tx = db.transaction('recordings', 'readonly');
    return request(tx.objectStore('recordings').getAll());
  }
  async function recordingBlob(record) {
    const tx = db.transaction('chunks', 'readonly');
    if (!record.chunks) throw new Error('Recording has no audio data.');
    const range = IDBKeyRange.bound([record.id, 0], [record.id, record.chunks - 1]);
    const chunks = await request(tx.objectStore('chunks').getAll(range));
    if (chunks.length !== record.chunks) throw new Error('Recording is incomplete: some chunks are missing.');
    return new Blob(chunks.map(chunk => chunk.data), { type: 'audio/mpeg' });
  }
  function durationKey(record) {
    return JSON.stringify([record.id, record.bytes, record.chunks, record.updated]);
  }
  async function probeRecordingDuration(record) {
    const blob = await recordingBlob(record);
    return window.TapeBeta.utils.audioBlobDuration(blob);
  }
  async function recordingAbout(records, names) {
    const durations = new Map();
    for (const record of records) {
      if (record.trackCues?.some(cue => cue.byteOffset < record.bytes)) {
        durations.set(record.id, (await scheduleDuration(record)).value);
      }
    }
    return window.TapeBeta.utils.etherRecordingAbout(records, names, durations);
  }
  function scheduleDuration(record) {
    const key = durationKey(record);
    if (durationCache.has(key)) return Promise.resolve(durationCache.get(key));
    if (durationJobs.has(key)) return durationJobs.get(key);
    const job = new Promise((resolve, reject) => {
      durationQueue.push({ record, key, resolve, reject });
    });
    durationJobs.set(key, job);
    runDurationQueue();
    return job;
  }
  function runDurationQueue() {
    while (durationWorkers < 3 && durationQueue.length) {
      const { record, key, resolve, reject } = durationQueue.shift();
      durationWorkers++;
      probeRecordingDuration(record).then(value => {
        const result = { id: record.id, value };
        if (durationWanted.get(record.id) === key) durationCache.set(key, result);
        resolve(result);
      }, reject).finally(() => {
        durationJobs.delete(key);
        durationWorkers--;
        runDurationQueue();
      });
    }
  }
  async function deleteRecord(id) {
    const tx = db.transaction(['recordings', 'chunks'], 'readwrite');
    tx.objectStore('recordings').delete(id);
    tx.objectStore('chunks').delete(IDBKeyRange.bound([id, 0], [id, Number.MAX_SAFE_INTEGER]));
    await txDone(tx);
  }
  function download(blob, name) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url; link.download = name; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  function updatePreviewButtons() {
    for (const [id, control] of previewButtons) {
      const playing = id === previewId && !els.preview.paused && !els.preview.ended;
      control.textContent = playing ? '❚❚' : '▶';
      control.setAttribute('aria-label', playing ? 'Pause' : 'Play');
      control.setAttribute('aria-pressed', String(playing));
      control.title = playing ? 'Pause' : 'Play';
    }
  }
  function clearPreview() {
    previewGeneration++;
    els.preview.pause();
    endPreview();
    els.preview.removeAttribute('src');
    els.preview.load();
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = null;
    previewId = null;
    updatePreviewButtons();
  }
  async function playRecording(record) {
    const current = active.get(record.id);
    if (previewId === record.id) {
      if (!els.preview.paused) {
        if (previewUrl) els.preview.pause(); else clearPreview();
        return;
      }
      if (previewUrl && !current) { await els.preview.play(); return; }
      if (!previewUrl && !current) { clearPreview(); }
    }
    clearPreview();
    const generation = previewGeneration;
    previewId = record.id;
    if (current) {
      try { els.preview.src = validUrl(current.record.url); }
      catch (error) { clearPreview(); throw error; }
    } else {
      let blob;
      try { blob = await recordingBlob(record); }
      catch (error) {
        if (generation === previewGeneration) clearPreview();
        throw error;
      }
      if (generation !== previewGeneration) return;
      previewUrl = URL.createObjectURL(blob);
      els.preview.src = previewUrl;
    }
    await els.preview.play();
  }
  function button(label, icon, fn) {
    const el = document.createElement('button');
    el.type = 'button'; el.className = 'icon'; el.textContent = icon;
    el.setAttribute('aria-label', label); el.title = label;
    el.addEventListener('click', () => { fn().catch(report); });
    return el;
  }
  async function renderRecords() {
    const generation = ++renderGeneration;
    const records = (await listRecords()).sort((a, b) => b.started - a.started);
    if (generation !== renderGeneration) return;
    const recordIds = new Set(records.map(record => record.id));
    for (const id of deselected) if (!recordIds.has(id)) deselected.delete(id);
    const rows = mergeStationRecords(stations, records);
    if (sourceSelectionPending) {
      selectSourceRows(rows, deselected);
      sourceSelectionPending = false;
      sourceSelectionApplied = true;
    } else if (sourceSelectionApplied) {
      for (const { station, record } of rows) {
        if (!station && record && !knownRecordIds.has(record.id)) deselected.add(record.id);
      }
    }
    knownRecordIds = recordIds;
    durationWanted.clear();
    for (const record of records) if (!active.has(record.id)) durationWanted.set(record.id, durationKey(record));
    for (const [key, cached] of durationCache) if (durationWanted.get(cached.id) !== key) durationCache.delete(key);
    previewButtons.clear();
    els.recordings.replaceChildren();
    const names = window.TapeBeta.utils.etherFileNames(records);
    els.openPlayer.disabled = !records.some(record => record.bytes > 0 && record.chunks > 0);
    els.downloadAll.disabled = !records.some(record => record.bytes > 0 && !active.has(record.id) && !deselected.has(record.id)) || busy;
    els.clearAll.disabled = !db || busy || !!batch;
    for (const { station, record } of rows) {
      const li = document.createElement('li');
      const name = document.createElement('strong'); name.textContent = record ? names.get(record.id).replace(/\.mp3$/i, '') : station.name;
      const label = document.createElement('label'); label.className = 'station';
      const current = record && active.get(record.id);
      if (station && station.selected === undefined) station.selected = !record || !deselected.has(record.id);
      if (station && record) {
        if (station.selected) deselected.delete(record.id); else deselected.add(record.id);
      }
      const selected = document.createElement('input'); selected.type = 'checkbox';
      selected.checked = station ? station.selected : !deselected.has(record.id);
      selected.setAttribute('aria-label', `Select ${name.textContent}`);
      selected.disabled = !!current || busy || (!station && !record.bytes);
      selected.addEventListener('change', () => {
        if (station) station.selected = selected.checked;
        if (record) {
          if (selected.checked) deselected.delete(record.id); else deselected.add(record.id);
        }
        els.downloadAll.disabled = busy || !records.some(item => item.bytes > 0 && !active.has(item.id) && !deselected.has(item.id));
        syncSelection();
        void updateEstimate();
      });
      label.append(selected);
      if (!record) {
        const play = button('Play', '▶', async () => {});
        play.disabled = true;
        name.title = station.url;
        li.append(label, play, name);
        els.recordings.append(li);
        continue;
      }
      const duration = document.createElement('span'); duration.className = 'recording-meta';
      const size = document.createElement('span'); size.className = 'recording-meta';
      const updateDetails = () => {
        const state = current ? (current.reason ? 'stopping' : 'recording') : record.state === 'recording' ? 'interrupted or active in another tab' : record.state;
        const metadata = record.metadata === 'unavailable' ? ' · track titles unavailable' : record.metadata === 'available' ? ' · track titles enabled' : '';
        const details = `${names.get(record.id)} · ${new Date(record.started).toLocaleString()} · ${state}${metadata}${record.error ? ` · ${record.error}` : ''}`;
        li.title = details;
        name.title = details;
        if (current) {
          duration.textContent = '–';
          duration.title = 'Duration available after recording';
          duration.setAttribute('aria-label', duration.title);
        }
        size.textContent = formatSize(record.bytes);
      };
      updateDetails();
      if (!current) {
        duration.textContent = '–';
        duration.title = 'Reading audio duration';
        duration.setAttribute('aria-label', 'Reading audio duration');
        if (record.bytes > 0 && record.chunks > 0) {
          scheduleDuration(record).then(result => {
            if (generation !== renderGeneration) return;
            duration.textContent = window.TapeBeta.utils.formatTime(result.value);
            duration.title = 'Audio duration';
            duration.setAttribute('aria-label', `Audio duration ${duration.textContent}`);
          }).catch(error => {
            if (generation !== renderGeneration) return;
            duration.textContent = '–';
            duration.title = `Duration unavailable: ${errorMessage(error)}`;
            duration.setAttribute('aria-label', duration.title);
            console.warn(`Ether: ${names.get(record.id)}:`, error);
          });
        } else {
          duration.title = 'Duration unavailable: recording has no audio data.';
          duration.setAttribute('aria-label', duration.title);
        }
      }
      const play = button('Play', '▶', async () => playRecording(record));
      previewButtons.set(record.id, play);
      play.disabled = busy || (!current && !record.bytes);
      const remove = button('Delete', '', async () => {
        const warning = record.state === 'recording' ? ' It may still be recording in another tab; stop it there first.' : '';
        if (!confirm(`Delete "${record.name}"?${warning}`)) return;
        if (previewId === record.id) clearPreview();
        await deleteRecord(record.id); deselected.delete(record.id); await renderRecords(); await updateEstimate();
      });
      remove.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5"/></svg>';
      remove.disabled = !!current || busy;
      li.append(label, play, name);
      if (record.error) {
        const error = document.createElement('span'); error.className = 'recording-error';
        error.textContent = '!'; error.title = record.error; error.setAttribute('aria-label', `Recording error: ${record.error}`);
        li.append(error);
      }
      li.append(duration, size);
      if (current) {
        const stop = button('Stop', '■', async () => {
          current.reason = 'stopped';
          current.controller.abort();
          stop.disabled = true;
          updateDetails();
        });
        stop.disabled = !!current.reason;
        li.append(stop);
        current.updateDetails = updateDetails;
      } else li.append(remove);
      els.recordings.append(li);
    }
    els.downloadAll.disabled = !records.some(record => record.bytes > 0 && !active.has(record.id) && !deselected.has(record.id)) || busy;
    updatePreviewButtons();
    syncSelection();
    void updateEstimate();
  }
  async function updateEstimate() {
    const generation = ++estimateGeneration;
    const limit = Number(els.limit.value);
    els.limitValue.textContent = `${limit} MB`;
    const count = els.recordings.querySelectorAll('input[type="checkbox"]:checked:not(:disabled)').length;
    const valid = Number.isInteger(limit) && limit >= 10 && limit <= 2000 && limit % 10 === 0;
    let text = valid ? '' : 'Invalid recording limit.';
    if (navigator.storage?.estimate) {
      try {
        const { usage, quota } = await navigator.storage.estimate();
        if (Number.isFinite(usage) && Number.isFinite(quota)) text += `${text ? ' · ' : ''}${formatSize(Math.max(0, quota - usage))} free`;
        else text += `${text ? ' · ' : ''}Storage estimate unavailable`;
      } catch (error) { console.warn('Ether: storage estimate unavailable', error); text += `${text ? ' · ' : ''}Storage estimate unavailable`; }
    } else text += `${text ? ' · ' : ''}Storage estimate unavailable`;
    if (generation !== estimateGeneration) return;
    els.estimate.textContent = text;
    els.record.disabled = !valid || !count || !!batch || busy || !db;
  }
  function syncSelection() {
    const inputs = els.recordings.querySelectorAll('input[type="checkbox"]:not(:disabled)');
    const selected = Array.from(inputs).filter(input => input.checked).length;
    els.selectAllRow.hidden = !els.recordings.children.length;
    els.selectAll.disabled = !inputs.length;
    els.selectAll.checked = inputs.length > 0 && selected === inputs.length;
    els.selectAll.indeterminate = selected > 0 && selected < inputs.length;
  }
  els.selectAll.addEventListener('change', () => {
    const checked = els.selectAll.checked;
    for (const input of els.recordings.querySelectorAll('input[type="checkbox"]:not(:disabled)')) {
      input.checked = checked;
      input.dispatchEvent(new Event('change'));
    }
    syncSelection();
    void updateEstimate();
  });
  function setStations(items) {
    const seen = new Set();
    stations = items.filter(item => {
      if (seen.has(item.url)) return false;
      seen.add(item.url);
      return true;
    }).map(item => ({ ...item }));
    sourceSelectionPending = true;
    if (db) void renderRecords().catch(report);
  }
  function clearStations() {
    estimateGeneration++;
    stations = [];
    if (db) void renderRecords().catch(report);
    els.probeErrors.hidden = true;
    els.probeErrorList.replaceChildren();
    els.record.disabled = true;
  }
  function beginSource() {
    if (sourceController) sourceController.abort();
    sourceController = new AbortController();
    clearStations();
    return sourceController;
  }
  async function acceptStations(items, controller, invalid = []) {
    show(`Checking stations · 0 / ${items.length}`);
    const results = await checkStations(items, controller.signal, (done, total) => show(`Checking stations · ${done} / ${total}`));
    if (controller.signal.aborted) return;
    const accepted = results.filter(result => !result.error).map(result => result.station);
    const rejected = invalid.concat(results.filter(result => result.error));
    setStations(accepted);
    for (const result of rejected) {
      const li = document.createElement('li');
      li.textContent = `${result.station.name}: ${errorMessage(result.error)}`;
      els.probeErrorList.append(li);
    }
    els.probeErrors.hidden = !rejected.length;
    els.probeSummary.textContent = `${rejected.length} unavailable`;
    const duplicates = accepted.length - stations.length;
    show(stations.length ? `${stations.length} available${duplicates ? ` · ${duplicates} duplicate URL(s)` : ''}${rejected.length ? ` · ${rejected.length} unavailable` : ''}` : 'No accessible MP3 streams.', !stations.length);
    return accepted;
  }
  async function loadPlaylist(entry, controller, fromHistory = false) {
    const invalid = [];
    const stationLines = new Map();
    const items = parsePlaylist(entry.text, entry.base || undefined, result => invalid.push(result), (station, index) => stationLines.set(station, index));
    if (controller.signal.aborted) return;
    const accepted = await acceptStations(items, controller, invalid);
    if (controller.signal.aborted) return;
    if (accepted && (accepted.length || fromHistory)) {
      const filtered = { ...entry, text: filterPlaylist(entry.text, accepted, stationLines), filtered: true };
      await saveRecent(await historyDb, 'playlists', filtered);
      await renderHistory();
    }
  }
  async function loadFile(file, controller) {
    if (file.size > MAX_PLAYLIST) throw new Error('Playlist is too large (maximum 1 MB).');
    const text = await file.text();
    if (!controller.signal.aborted) await loadPlaylist({ id: `file:${file.name}`, name: file.name, text }, controller);
  }
  async function loadStream(value, controller) {
    const url = validUrl(value);
    const accepted = await acceptStations([{ name: new URL(url).hostname, url }], controller);
    if (controller.signal.aborted) return;
    recentStreamAvailability.set(url, accepted?.length ? 'available' : 'unavailable');
    if (accepted?.length) await saveRecent(await historyDb, 'streams', { id: url, name: url, url });
    await renderHistory();
  }
  async function loadUrl(controller) {
    const url = validUrl(els.sourceUrl.value.trim());
    const response = await fetch(url, { signal: controller.signal, cache: 'no-store' });
    if (!response.ok) throw new Error(`Source request failed (HTTP ${response.status}).`);
    if (!response.body) throw new Error('Source response cannot be read.');
    let kind;
    try { kind = sourceKind(response, url); }
    catch (error) { await response.body.cancel(); throw error; }
    if (kind === 'stream') {
      await response.body.cancel();
      if (!controller.signal.aborted) await loadStream(url, controller);
      return;
    }
    const reader = response.body.getReader();
    const parts = []; let size = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > MAX_PLAYLIST) throw new Error('Playlist is too large (maximum 1 MB).');
        parts.push(value);
      }
    } finally { await reader.cancel(); }
    const text = await new Blob(parts).text();
    if (!controller.signal.aborted) {
      await loadPlaylist({ id: `url:${url}`, name: url, text, base: response.url || url }, controller);
    }
  }
  function stopBatch(reason) {
    if (batch && !batch.stopReason) batch.stopReason = reason;
    if (batch) els.limit.disabled = true;
    for (const current of active.values()) {
      if (!current.reason) { current.reason = reason; current.controller.abort(); }
    }
  }
  function updateRecordingEstimate(group, sample = true) {
    if (sample) {
      const now = performance.now();
      const currents = [...active.values()].filter(current => !current.reason);
      group.rates = currents.map(current => sampleRecordingRate(current, now));
    }
    const seconds = estimateRecordingTime(group, group.rates || []);
    if (seconds != null && !group.stopReason) {
      group.rateReady = true;
      els.limit.disabled = false;
    }
    els.recordingEstimate.textContent = seconds == null ? 'Estimating…' : `≈${formatRecordingEstimate(seconds)} left`;
  }
  const appendWithinBatch = createBatchAppender(appendChunk, () => stopBatch('total limit reached'));
  async function recordStream(station, current, group) {
    const { record, controller } = current;
    let finalState = 'stopped';
    try {
      await renderRecords();
      if (current.reason) return;
      const { response, interval, cleanup } = await fetchRecordingStream(station.url, controller.signal);
      record.metadata = interval ? 'available' : 'unavailable';
      const parser = interval ? createIcyParser(interval) : null;
      const reader = response.body.getReader();
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) { finalState = 'stream ended'; break; }
          const events = parser ? parser.push(value) : [{ audio: value }];
          for (const event of events) {
            if (current.reason) break;
            if (event.title) {
              const cues = record.trackCues || (record.trackCues = []);
              if (!cues.length || cues[cues.length - 1].title !== event.title) {
                if (cues.length >= 10000) throw new Error('Too many track titles in this recording.');
                cues.push({ byteOffset: record.bytes, title: event.title });
                await finishRecord(record);
              }
            } else if (event.audio) {
              for (let offset = 0; offset < event.audio.byteLength && !current.reason;) {
                const written = await appendWithinBatch(current, event.audio.subarray(offset, offset + CHUNK_SIZE), group);
                if (!written) break;
                offset += written;
                if (written && !current.rateSamples.length) sampleRecordingRate(current, performance.now());
                if (record.bytes > 0) els.openPlayer.disabled = false;
                current.updateDetails?.();
                show(formatRecordingProgress(active.size, group.bytes, group.limit));
              }
            }
          }
          if (current.reason) break;
        }
      } finally { cleanup(); await reader.cancel(); }
    } catch (error) {
      if (controller.signal.aborted) finalState = current.reason || 'stopped';
      else {
        finalState = 'interrupted';
        const detail = error instanceof TypeError ? `Stream could not be read; check URL, HTTPS and CORS. ${error.message}` : errorMessage(error);
        record.error = detail;
        group.errors.push(`${station.name}: ${detail}`);
        console.error(`Ether: ${station.name}:`, error);
      }
    } finally {
      record.state = current.reason || finalState; record.updated = Date.now();
      try { await finishRecord(record); } catch (error) {
        group.errors.push(`${station.name}: could not finalize recording: ${errorMessage(error)}`);
        console.error(`Ether: ${station.name}:`, error);
      }
      active.delete(record.id);
      if (previewId === record.id && !record.bytes) clearPreview();
      await renderRecords();
    }
  }
  async function startBatch() {
    if (batch || busy || !db) return;
    const limit = Math.floor(Number(els.limit.value) * 1000000);
    if (!Number.isSafeInteger(limit) || limit < 10000000 || limit > MAX_LIMIT || limit % 10000000 !== 0) throw new Error('Invalid recording limit.');
    const records = await listRecords();
    if (batch || busy || !db) return;
    const selected = selectedRecordingTargets(stations, records, deselected);
    if (!selected.length) throw new Error('Choose at least one station or recording.');
    const sourceStations = stations;
    const group = { limit, bytes: 0, queue: Promise.resolve(), errors: [], pending: selected.length };
    batch = group;
    els.clearAll.disabled = true;
    els.stop.disabled = false;
    els.record.disabled = true;
    els.limit.disabled = true;
    els.recordingEstimate.hidden = false;
    els.recordingEstimate.textContent = 'Estimating…';
    show(`Connecting to ${selected.length} station(s)…`);
    const estimateTimer = setInterval(() => updateRecordingEstimate(group), 1000);
    try {
      const results = await Promise.allSettled(selected.map(async station => {
        let record;
        try {
          const sourceStation = sourceStations.find(item => item.url === station.url);
          record = await prepareRecord(db, sourceStation || station, sourceStations, undefined, station.recordId);
        }
        finally { group.pending--; }
        const current = { record, controller: new AbortController(), reason: group.stopReason || null, meta: null, batchBytes: 0, rateSamples: [] };
        active.set(record.id, current);
        await recordStream(station, current, group);
      }));
      for (const [index, result] of results.entries()) if (result.status === 'rejected') group.errors.push(`${selected[index].name}: ${errorMessage(result.reason)}`);
      const summary = `Batch finished${group.stopReason === 'total limit reached' ? ' · limit reached' : ''} · ${formatSize(group.bytes)} saved.`;
      if (group.errors.length) show(`${summary} ${group.errors.join(' · ')}`, true);
      else show(`${summary} Check each recording for its status.`);
    } finally {
      clearInterval(estimateTimer);
      els.recordingEstimate.hidden = true;
      batch = null; els.stop.disabled = true;
      els.limit.disabled = false;
      await renderRecords(); await updateEstimate();
    }
  }
  function runSource(load) {
    const controller = beginSource();
    show('Loading source…');
    load(controller).catch(error => { if (!controller.signal.aborted) report(error); });
  }
  els.loadUrl.addEventListener('click', () => { runSource(loadUrl); });
  els.sourceUrl.addEventListener('keydown', event => {
    if (event.key === 'Enter') { event.preventDefault(); runSource(loadUrl); }
  });
  els.playlistFile.addEventListener('change', () => {
    const file = els.playlistFile.files[0];
    if (file) runSource(controller => loadFile(file, controller));
    els.playlistFile.value = '';
  });
  window.addEventListener('dragover', event => { event.preventDefault(); document.body.classList.add('drag-over'); });
  window.addEventListener('dragleave', event => { if (!event.relatedTarget) document.body.classList.remove('drag-over'); });
  window.addEventListener('drop', event => {
    event.preventDefault(); document.body.classList.remove('drag-over');
    const file = event.dataTransfer.files[0];
    if (file) runSource(controller => loadFile(file, controller));
    else {
      const text = event.dataTransfer.getData('text/uri-list').split(/\r?\n/).find(line => line && !line.startsWith('#')) || event.dataTransfer.getData('text/plain').trim();
      if (text) { els.sourceUrl.value = text; runSource(loadUrl); }
    }
  });
  window.addEventListener('paste', event => {
    const text = event.clipboardData?.getData('text/plain')?.trim();
    if (!text || /\s/.test(text)) return;
    try { validUrl(text); } catch { return; }
    const target = event.target;
    if (target !== els.sourceUrl && (target?.isContentEditable || /^(INPUT|TEXTAREA)$/.test(target?.tagName || ''))) return;
    event.preventDefault();
    els.sourceUrl.value = text;
    runSource(loadUrl);
  });
  announceSourceReady();
  els.limit.addEventListener('input', () => {
    const group = batch;
    if (group && group.rateReady && !group.stopReason) {
      changeBatchLimit(group, Number(els.limit.value) * 1000000, () => stopBatch('total limit reached'));
      updateRecordingEstimate(group, false);
      show(formatRecordingProgress(active.size, group.bytes, group.limit));
    }
    void updateEstimate();
    const tx = db.transaction('history', 'readwrite');
    tx.objectStore('history').put(Number(els.limit.value), 'recordingLimit');
    txDone(tx).catch(report);
  });
  els.record.addEventListener('click', () => { startBatch().catch(report); });
  els.stop.addEventListener('click', () => { els.stop.disabled = true; stopBatch('stopped'); });
  els.preview.addEventListener('play', () => {
    updatePreviewButtons();
    if (!embeddedInPlayer || els.preview.paused) return;
    const id = ++previewSession;
    activePreviewSession = id;
    requestPlayer('preview-start', { id }).catch(error => {
      if (activePreviewSession === id) els.preview.pause();
      report(error);
    });
  });
  const endPreview = () => {
    updatePreviewButtons();
    if (!embeddedInPlayer || !activePreviewSession || !els.preview.paused) return;
    const id = activePreviewSession;
    activePreviewSession = 0;
    requestPlayer('preview-end', { id }).catch(report);
  };
  els.preview.addEventListener('pause', endPreview);
  els.preview.addEventListener('ended', endPreview);
  els.preview.addEventListener('error', () => {
    els.preview.pause();
    endPreview();
    updatePreviewButtons();
    if (els.preview.error) show('Unable to play this recording in the browser.', true);
  });
  els.openPlayer.addEventListener('click', async () => {
    const excluded = new Set(deselected);
    const records = await listRecords().catch(error => { report(error); return null; });
    if (!records) return;
    const playable = records.filter(record => record.bytes > 0 && record.chunks > 0);
    const selectedIds = playable.filter(record => !excluded.has(record.id)).map(record => record.id);
    if (!selectedIds.length) { show('Select at least one recording to open in the player.', true); return; }
    if (embeddedInPlayer) {
      try {
        const utils = window.TapeBeta.utils;
        const names = utils.etherFileNames(records);
        const aliases = utils.etherLegacyNames(records);
        const files = [];
        for (const record of records) {
          if (!(record.bytes > 0) || !(record.chunks > 0)) continue;
          const blob = await recordingBlob(record);
          const name = names.get(record.id);
          files.push(new File([blob], name, { type: 'audio/mpeg', lastModified: record.started }));
          const safeName = String(record.name || 'ether').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').trim().slice(0, 80) || 'ether';
          aliases.set(`${safeName}-${record.id}.mp3`, name);
        }
        const about = await recordingAbout(records.filter(record => record.bytes > 0 && record.chunks > 0), names);
        const selectedNames = selectedIds.map(id => names.get(id));
        if (!(await requestPlayer('open', { files, aliases: [...aliases], about, selectedNames }))) throw new Error('Unable to open recordings in the player.');
        clearPreview();
      } catch (error) { report(error); }
    } else {
      if (batch && !confirm('Opening the player here will stop active recordings. Continue?')) return;
      try {
        const token = crypto.randomUUID();
        const tx = db.transaction('history', 'readwrite');
        tx.objectStore('history').put(selectedIds, `playerSelection:${token}`);
        await txDone(tx);
        location.href = `../beta/index.html?ether=${encodeURIComponent(token)}`;
      } catch (error) { report(error); }
    }
  });
  async function clearAll() {
    if (busy || batch || !db) return;
    if (!confirm('Delete all Ether recordings permanently? This also deletes interrupted recordings and may stop recordings in other tabs. Download anything you want to keep first. Other player data will not be deleted.')) return;
    busy = true;
    els.clearAll.disabled = true;
    els.downloadAll.disabled = true;
    els.record.disabled = true;
    try {
      await clearStorage(db);
      deselected.clear();
      clearPreview();
      show('Ether storage cleared.');
    } catch (error) { report(error); }
    finally { busy = false; await renderRecords(); await updateEstimate(); }
  }
  els.clearAll.addEventListener('click', () => { clearAll().catch(report); });
  els.downloadAll.addEventListener('click', async () => {
    if (busy) return;
    const excluded = new Set(deselected);
    busy = true; els.downloadAll.disabled = true; els.clearAll.disabled = true;
    try {
      await renderRecords();
      await updateEstimate();
      const allRecords = await listRecords();
      const names = window.TapeBeta.utils.etherFileNames(allRecords);
      const aliases = window.TapeBeta.utils.etherLegacyNames(allRecords);
      const records = allRecords.filter(record => record.bytes && !active.has(record.id) && !excluded.has(record.id));
      if (!records.length) throw new Error('No selected finished recordings to export.');
      if (records.length > 65532 || records.reduce((sum, record) => sum + record.bytes, 0) > 4000000000) throw new Error('Archive is too large for ZIP; select fewer recordings.');
      const entries = [];
      for (const record of records) entries.push({ name: names.get(record.id), blob: await recordingBlob(record) });
      const about = await recordingAbout(records, names);
      if (about) entries.push({ name: '_about.md', data: new TextEncoder().encode(about) });
      const sortedNames = records.map(record => names.get(record.id)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
      const utils = window.TapeBeta.utils;
      let state;
      let background;
      if (embeddedInPlayer) {
        const oldAndNewNames = [...new Set([...sortedNames, ...aliases.keys()])];
        const archiveData = await requestPlayer('archive', { names: oldAndNewNames });
        const snapshot = JSON.parse(utils.decodeBase64Url(archiveData.state));
        state = buildStoredArchiveState(sortedNames, snapshot, null, utils, Date.now(), aliases);
        background = archiveData.background;
      } else {
        const rawSnapshot = localStorage.getItem('tape_init');
        let snapshot = null;
        if (rawSnapshot) {
          try { snapshot = JSON.parse(rawSnapshot); }
          catch { snapshot = JSON.parse(utils.decodeBase64Url(rawSnapshot)); }
        }
        const last = JSON.parse(localStorage.getItem('tape_last') || 'null');
        state = buildStoredArchiveState(sortedNames, snapshot, last, utils, Date.now(), aliases);
        background = await utils.bgImageStore.getStrict();
      }
      entries.push({ name: '_state.b64', data: new TextEncoder().encode(state + '\n') });
      if (background) {
        const extensions = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/bmp': 'bmp' };
        const extension = extensions[background.type.toLowerCase()];
        if (!extension) throw new Error(`Unsupported background format: ${background.type || 'unknown'}.`);
        entries.push({ name: `_bg.${extension}`, blob: background });
      }
      if (!window.TapeBeta?.utils?.buildStoreZipAsync) throw new Error('ZIP helper is unavailable.');
      const archive = await window.TapeBeta.utils.buildStoreZipAsync(entries, pct => show(`Preparing ZIP · ${pct}%`));
      download(archive, 'ether-recordings.zip'); show('ZIP prepared.');
    } catch (error) { report(error); }
    finally { busy = false; await renderRecords(); await updateEstimate(); }
  });
  databaseReady.then(async database => {
    const savedLimit = await request(database.transaction('history', 'readonly').objectStore('history').get('recordingLimit'));
    if (savedLimit !== undefined) {
      if (!Number.isInteger(savedLimit) || savedLimit < 10 || savedLimit > 2000 || savedLimit % 10 !== 0) throw new Error('Saved recording limit is invalid.');
      els.limit.value = String(savedLimit);
    }
    db = database;
    els.limit.disabled = false;
    await renderRecords(); await updateEstimate();
  }).catch(report);
  renderHistory().catch(report);
  const historyCleanup = new AbortController();
  window.addEventListener('pagehide', () => historyCleanup.abort(), { once: true });
  async function cleanSavedPlaylists() {
    await cleanLegacyPlaylists(await historyDb, historyCleanup.signal, checkStations, () => navigator.onLine !== false);
    await renderHistory();
  }
  cleanSavedPlaylists().catch(error => { if (!historyCleanup.signal.aborted) report(error); });
})();
