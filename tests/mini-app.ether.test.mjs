import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readRepoFile } from './harness.mjs';

const context = { URL, URLSearchParams, AbortController, setTimeout, clearTimeout, TypeError, TextDecoder, Uint8Array, console };
vm.runInNewContext(readRepoFile('mini-apps/ether.js'), context);
const { parsePlaylist, filterPlaylist, validUrl, MAX_LIMIT, createBatchAppender, sampleRecordingRate, estimateRecordingTime, formatRecordingEstimate, formatRecordingProgress, changeBatchLimit, mergeStationRecords, selectSourceRows, selectedRecordingTargets, prepareRecord, clearStorage, migrateSourceHistory, probeStation, checkStations, cleanLegacyPlaylists, buildStoredArchiveState, formatSize, updateRecent, saveRecent, removeRecent, playerFrame, createIcyParser, fetchRecordingStream, sourceKind } = context.EtherCore;
const utilsContext = { window: {} };
vm.runInNewContext(readRepoFile('beta/js/utils/common.js'), utilsContext);
const buildRecordingAbout = utilsContext.window.TapeBeta.utils.etherRecordingAbout;

test('source type is determined from response headers, with a bounded M3U filename fallback', () => {
  const response = (type, url = '') => ({ url, headers: { get: () => type } });
  assert.equal(sourceKind(response('audio/mpeg; charset=binary'), 'https://radio.example/list.m3u'), 'stream');
  assert.equal(sourceKind(response('audio/x-mpegurl'), 'https://radio.example/play'), 'playlist');
  assert.equal(sourceKind(response('application/octet-stream', 'https://radio.example/list.m3u8'), 'https://radio.example/redirect'), 'playlist');
  assert.throws(() => sourceKind(response('text/html'), 'https://radio.example/file.m3u'), /Unsupported source/);
  assert.throws(() => sourceKind(response('application/octet-stream'), 'https://radio.example/live'), /Unsupported source/);
});

test('history migration preserves existing values and never restores deleted entries', async () => {
  const legacy = new Map([['playlists', [{ id: 'old' }]], ['streams', [{ id: 'url' }]]]);
  const current = new Map([['playlists', [{ id: 'new' }]]]);
  let closed = 0;
  const makeDb = values => ({
    objectStoreNames: { contains: name => name === 'history' },
    close() { closed++; },
    transaction() {
      const tx = {
        objectStore() {
          return {
            get(key) {
              const req = {};
              queueMicrotask(() => { req.result = values.get(key); req.onsuccess(); });
              return req;
            },
            put(value, key) { values.set(key, value); }
          };
        }
      };
      setImmediate(() => tx.oncomplete?.());
      return tx;
    }
  });
  const idb = { open() { const req = {}; queueMicrotask(() => { req.result = makeDb(legacy); req.onsuccess(); }); return req; } };
  const db = makeDb(current);
  await migrateSourceHistory(db, idb);
  assert.equal(closed, 1);
  assert.equal(current.get('playlists')[0].id, 'new');
  assert.equal(current.get('streams')[0].id, 'url');
  current.set('streams', []);
  await migrateSourceHistory(db, idb);
  assert.equal(closed, 1);
  assert.deepEqual(current.get('streams'), []);
});

test('ICY metadata is removed from audio across arbitrary network chunk boundaries', () => {
  const encoder = new TextEncoder();
  const meta = encoder.encode("StreamTitle='Artist - Let's go';");
  const padded = new Uint8Array(Math.ceil(meta.length / 16) * 16);
  padded.set(meta);
  const bytes = Uint8Array.from([1, 2, 3, 4, padded.length / 16, ...padded, 5, 6, 7, 8, 0, 9]);
  for (let size = 1; size <= bytes.length; size++) {
    const parser = createIcyParser(4);
    const events = [];
    for (let i = 0; i < bytes.length; i += size) events.push(...parser.push(bytes.subarray(i, i + size)));
    assert.deepEqual(events.flatMap(event => event.audio ? [...event.audio] : []), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
    assert.deepEqual(events.filter(event => event.title).map(event => event.title), ["Artist - Let's go"]);
  }
});

test('metadata request falls back to plain audio if ICY headers are hidden or blocked', async () => {
  const calls = [];
  const makeResponse = value => ({ ok: true, headers: { get: key => key === 'content-type' ? 'audio/mpeg' : value }, body: {} });
  const fetcher = async (_url, options) => { calls.push(options); return makeResponse(calls.length === 1 ? null : null); };
  const result = await fetchRecordingStream('https://radio.example', new AbortController().signal, fetcher);
  assert.equal(result.interval, 0);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].headers['Icy-MetaData'], '1');
  assert.equal(calls[0].signal.aborted, true);
  result.cleanup();
  const supported = await fetchRecordingStream('https://radio.example', new AbortController().signal, async () => makeResponse('8192'));
  assert.equal(supported.interval, 8192);
  supported.cleanup();
  const aborted = new AbortController();
  aborted.abort();
  await assert.rejects(fetchRecordingStream('https://radio.example', aborted.signal, fetcher), /stopped/);
  assert.equal(calls.length, 2);
});

test('recorded track names produce per-file about sections with approximate timestamps', () => {
  const records = [{ id: 'a', name: 'Radio', bytes: 1000, trackCues: [
    { byteOffset: 0, title: 'First' }, { byteOffset: 500, title: 'Second' }, { byteOffset: 1000, title: 'Not yet recorded' }
  ] }, { id: 'b', name: 'Silent', bytes: 10 }];
  const names = new Map([['a', 'Radio (2).mp3'], ['b', 'Silent.mp3']]);
  assert.equal(buildRecordingAbout(records, names, new Map([['a', 240]])), '# Radio (2)\n0:00 First\n2:00 Second\n');
  assert.throws(() => buildRecordingAbout(records, names, new Map()), /Duration unavailable/);
});

test('only an explicitly embedded Ether frame accesses the parent player', () => {
  assert.equal(playerFrame('', true), false);
  assert.equal(playerFrame('?embedded=1', true), true);
  assert.equal(playerFrame('?embedded=1', false), false);
  assert.equal(playerFrame('?embedded=0', true), false);
});

test('recent source history deduplicates and retains the most recent entries', () => {
  let items = [];
  for (let i = 0; i < 12; i++) items = updateRecent(items, { id: String(i) }, 10);
  assert.deepEqual(Array.from(items, item => item.id), ['11', '10', '9', '8', '7', '6', '5', '4', '3', '2']);
  items = updateRecent(items, { id: '5', name: 'updated' }, 10);
  assert.equal(items.length, 10);
  assert.equal(items[0].name, 'updated');
  assert.equal(items.filter(item => item.id === '5').length, 1);
  assert.equal(updateRecent(items, { id: 'playlist' }, 3).length, 3);
});

test('recent source updates use read-write transactions and propagate failures', async () => {
  const data = new Map();
  let failure = false;
  const db = {
    transaction(name, mode) {
      assert.equal(name, 'history');
      assert.equal(mode, 'readwrite');
      const tx = {
        objectStore() {
          return {
            get(key) {
              const req = { result: data.get(key) };
              queueMicrotask(() => {
                if (failure) { tx.error = new Error('history write failed'); tx.onabort(); }
                else { req.onsuccess(); tx.oncomplete(); }
              });
              return req;
            },
            put(value, key) { data.set(key, value); }
          };
        }
      };
      return tx;
    }
  };
  for (let i = 0; i < 4; i++) await saveRecent(db, 'playlists', { id: String(i), text: `file ${i}` });
  assert.deepEqual(Array.from(data.get('playlists'), item => item.text), ['file 3', 'file 2', 'file 1']);
  await saveRecent(db, 'playlists', { id: '2', text: 'new content' });
  assert.deepEqual(Array.from(data.get('playlists'), item => item.text), ['new content', 'file 3', 'file 1']);
  await removeRecent(db, 'playlists', '3');
  assert.deepEqual(Array.from(data.get('playlists'), item => item.id), ['2', '1']);
  failure = true;
  await assert.rejects(saveRecent(db, 'streams', { id: 'x' }), /history write failed/);
});

test('recording has one shared 20 MB default limit', () => {
  const html = readRepoFile('mini-apps/ether.html');
  assert.match(html, /id="limit"[^>]*min="10"[^>]*max="2000"[^>]*value="20"[^>]*step="10"/);
  assert.doesNotMatch(html, /id="totalLimit"/);
});

test('recording preview uses hidden audio instead of native controls', () => {
  const html = readRepoFile('mini-apps/ether.html');
  assert.match(html, /<audio id="preview" hidden><\/audio>/);
  assert.doesNotMatch(html, /<audio id="preview"[^>]*\bcontrols\b/);
});

test('recording sizes round to whole decimal megabytes', () => {
  assert.equal(formatSize(1499999), '1 MB');
  assert.equal(formatSize(1500000), '2 MB');
  assert.equal(formatSize(0), '0 MB');
});

test('station rows match the latest recording by URL, not name', () => {
  const stations = [{ name: 'Alpha', url: 'https://a.example' }, { name: 'Beta', url: 'https://b.example' }];
  const records = [
    { id: 'old', name: 'Alpha', url: 'https://a.example', updated: 1 },
    { id: 'new', name: 'Renamed', url: 'https://a.example', updated: 2 },
    { id: 'other', name: 'Beta', url: 'https://other.example', updated: 3 }
  ];
  const rows = mergeStationRecords(stations, records);
  assert.equal(rows.length, 4);
  assert.equal(rows[0].station, stations[0]);
  assert.equal(rows[0].record.id, 'new');
  assert.equal(rows[1].station, stations[1]);
  assert.equal(rows[1].record, null);
  assert.deepEqual(Array.from(rows.slice(2), row => row.record.id), ['other', 'old']);
  const sameName = [{ name: 'Same', url: 'https://a.example' }, { name: 'Same', url: 'https://b.example' }];
  const separate = mergeStationRecords(sameName, [
    { id: 'a', name: 'Same', url: sameName[0].url },
    { id: 'b', name: 'Same', url: sameName[1].url }
  ]);
  assert.deepEqual(Array.from(separate, row => row.record.id), ['a', 'b']);
});

test('legacy matching requires one station and one recording with that name', () => {
  const a = { name: 'Alpha', url: 'https://a.example/' };
  const legacy = { id: 'legacy', name: 'Alpha' };
  assert.equal(mergeStationRecords([a], [legacy])[0].record.id, 'legacy');
  assert.equal(mergeStationRecords([a, { ...a, url: 'https://b.example/' }], [legacy])[0].record, null);
  assert.equal(mergeStationRecords([a], [legacy, { id: 'other', name: 'Alpha' }])[0].record, null);
  assert.equal(mergeStationRecords([a], [legacy, { id: 'other', name: 'Alpha', url: 'https://b.example/' }])[0].record, null);
  const renamed = { name: 'Different', url: a.url };
  assert.equal(mergeStationRecords([a, renamed], [{ ...legacy, url: a.url }])[0].record.id, 'legacy');
});

test('loading a source selects only its stations and their matched recordings', () => {
  const records = [
    { id: 'a', name: 'Old name', url: 'https://a.example/', updated: 3 },
    { id: 'a-old', name: 'Old name', url: 'https://a.example/', updated: 1 },
    { id: 'b', name: 'Beta', url: 'https://b.example/', updated: 2 },
    { id: 'legacy', name: 'Legacy' }
  ];
  const stations = [
    { name: 'Renamed', url: 'https://a.example/', selected: false },
    { name: 'Legacy', url: 'https://legacy.example/' },
    { name: 'New', url: 'https://new.example/' }
  ];
  const deselected = new Set(['a', 'legacy']);
  selectSourceRows(mergeStationRecords(stations, records), deselected);
  assert.deepEqual(stations.map(station => station.selected), [true, true, true]);
  assert.deepEqual([...deselected].sort(), ['a-old', 'b']);

  const next = [{ name: 'Beta', url: 'https://b.example/' }];
  selectSourceRows(mergeStationRecords(next, records), deselected);
  assert.equal(next[0].selected, true);
  assert.deepEqual([...deselected].sort(), ['a', 'a-old', 'legacy']);

  selectSourceRows(mergeStationRecords([], records), deselected);
  assert.deepEqual([...deselected].sort(), ['a', 'a-old', 'b', 'legacy']);
});

test('recording targets include selected saved recordings and new stations without redirecting duplicates', () => {
  const stations = [
    { name: 'Renamed', url: 'https://a.example/', selected: true },
    { name: 'Fresh', url: 'https://new.example/', selected: true },
    { name: 'Skipped', url: 'https://skip.example/', selected: false }
  ];
  const records = [
    { id: 'a', name: 'A', url: 'https://a.example/', updated: 3, bytes: 42 },
    { id: 'old', name: 'Old A', url: 'https://a.example/', updated: 1, bytes: 20 },
    { id: 'b', name: 'B', url: 'https://b.example/', bytes: 10 },
    { id: 'legacy', name: 'Legacy', bytes: 1 }
  ];
  const excluded = new Set(['b', 'legacy']);
  const targets = selectedRecordingTargets(stations, records, excluded);
  assert.deepEqual(Array.from(targets, item => [item.recordId, item.url]), [
    ['a', 'https://a.example/'], [null, 'https://new.example/'], ['old', 'https://a.example/']
  ]);
  excluded.delete('legacy');
  assert.throws(() => selectedRecordingTargets(stations, records, excluded), /No stream URL for "Legacy"/);
  const legacyStation = { name: 'Legacy', url: 'https://legacy.example/', selected: true };
  excluded.add('legacy');
  assert.equal(selectedRecordingTargets([legacyStation], [records[3]], excluded)[0].recordId, 'legacy');
});

test('preparing recordings persists URL and prevents appending to an active matching stream', async () => {
  let records = [{ id: 'old', name: 'Alpha', state: 'stopped', bytes: 42, chunks: 1 }];
  const db = {
    transaction() {
      const tx = {
        objectStore() {
          return {
            getAll() {
              const req = {};
              queueMicrotask(() => { req.result = structuredClone(records); req.onsuccess(); if (!tx.aborted) queueMicrotask(() => tx.oncomplete()); });
              return req;
            },
            put(record) { records = [...records.filter(item => item.id !== record.id), structuredClone(record)]; }
          };
        },
        abort() { this.aborted = true; queueMicrotask(() => this.onabort()); }
      };
      return tx;
    }
  };
  const station = { name: 'Alpha', url: 'https://a.example/' };
  const first = await prepareRecord(db, station, [station], () => 'new');
  assert.equal(first.id, 'old');
  assert.equal(records[0].url, station.url);
  await assert.rejects(prepareRecord(db, { name: 'Renamed', url: station.url }, [{ name: 'Renamed', url: station.url }], () => 'new'), /active or needs attention/);
  records[0].state = 'stopped';
  const renamed = { name: 'Renamed', url: station.url };
  const resumed = await prepareRecord(db, renamed, [renamed], () => 'new');
  assert.equal(resumed.id, 'old');
  assert.equal(resumed.name, 'Alpha');
  const different = { name: 'Alpha', url: 'https://b.example/' };
  const fresh = await prepareRecord(db, different, [different], () => 'new');
  assert.equal(fresh.id, 'new');
  assert.equal(fresh.url, different.url);
  assert.equal(records.find(record => record.id === 'old').state, 'recording');
  assert.equal(records.find(record => record.id === 'new').state, 'recording');
});

test('explicit recording targets append to the exact ID even when URLs repeat', async () => {
  let records = [
    { id: 'old', name: 'Old', url: 'https://a.example/', state: 'stopped', updated: 1 },
    { id: 'new', name: 'New', url: 'https://a.example/', state: 'stopped', updated: 2 }
  ];
  const db = {
    transaction() {
      const tx = {
        objectStore() { return {
          getAll() {
            const req = {};
            queueMicrotask(() => { req.result = structuredClone(records); req.onsuccess(); if (!tx.aborted) queueMicrotask(() => tx.oncomplete()); });
            return req;
          },
          put(record) { records = records.map(item => item.id === record.id ? structuredClone(record) : item); }
        }; },
        abort() { this.aborted = true; queueMicrotask(() => this.onabort()); }
      };
      return tx;
    }
  };
  const station = { name: 'A', url: 'https://a.example/' };
  assert.equal((await prepareRecord(db, station, [station], undefined, 'old')).id, 'old');
  assert.equal((await prepareRecord(db, station, [station], undefined, 'new')).id, 'new');
  await assert.rejects(prepareRecord(db, station, [station], undefined, 'old'), /active or needs attention/);
  await assert.rejects(prepareRecord(db, station, [station], undefined, 'missing'), /changed/);
  await assert.rejects(prepareRecord(db, { ...station, url: 'https://changed.example/' }, [], undefined, 'new'), /changed/);
  await assert.rejects(prepareRecord(db, station, [station], undefined, null), /changed/);
  records.push({ id: 'legacy', name: 'Legacy', state: 'stopped' });
  const legacyStation = { name: 'Legacy', url: 'https://legacy.example/' };
  const resumed = await prepareRecord(db, legacyStation, [legacyStation], undefined, 'legacy');
  assert.equal(resumed.id, 'legacy');
  assert.equal(resumed.url, legacyStation.url);
  records.push({ id: 'legacy-other', name: 'Ambiguous', state: 'stopped' });
  records.push({ id: 'legacy-duplicate', name: 'Ambiguous', state: 'stopped' });
  const ambiguous = { name: 'Ambiguous', url: 'https://ambiguous.example/' };
  await assert.rejects(prepareRecord(db, ambiguous, [ambiguous], undefined, 'legacy-other'), /changed/);
});

test('recording estimates use recent batch bytes after a 20 second sample', () => {
  const first = { batchBytes: 100000, rateSamples: [] };
  assert.equal(sampleRecordingRate(first, 1000), null);
  first.batchBytes = 290000;
  assert.equal(sampleRecordingRate(first, 20000), null);
  first.batchBytes = 300000;
  assert.equal(sampleRecordingRate(first, 21000), 10000);
  const second = { batchBytes: 400000, rateSamples: [] };
  assert.equal(sampleRecordingRate(second, 1000), null);
  second.batchBytes = 800000;
  assert.equal(sampleRecordingRate(second, 21000), 20000);
  const rates = [10000, 20000];
  const group = { limit: 4100000, bytes: 1100000, pending: 0 };
  assert.equal(estimateRecordingTime(group, rates), 100);
  group.limit = 1700000;
  assert.equal(estimateRecordingTime(group, rates), 20);
  group.pending = 1;
  assert.equal(estimateRecordingTime(group, rates), null);
  group.pending = 0;
  rates[1] = null;
  assert.equal(estimateRecordingTime(group, rates), null);
  assert.equal(estimateRecordingTime(group, []), null);
  assert.equal(sampleRecordingRate(first, 42000), null);
  first.batchBytes = 400000;
  assert.equal(sampleRecordingRate(first, 43000), 100000 / 22);
});

test('recording estimates show hours and exact rounded-up minutes', () => {
  assert.equal(formatRecordingEstimate(0), '1 min');
  assert.equal(formatRecordingEstimate(59 * 60), '59 min');
  assert.equal(formatRecordingEstimate(59 * 60 + 1), '1h');
  assert.equal(formatRecordingEstimate(60 * 60), '1h');
  assert.equal(formatRecordingEstimate(116 * 60), '1h56m');
  assert.equal(formatRecordingEstimate(120 * 60), '2h');
  assert.equal(formatRecordingEstimate(121 * 60), '2h1m');
});

test('recording status combines compact size and station count', () => {
  assert.equal(formatRecordingProgress(3, 12500000, 20000000), '3 rec · 13/20 MB');
  const html = readRepoFile('mini-apps/ether.html');
  assert.match(html, /class="note source-status"><span id="estimate"><\/span><span id="recordingEstimate" hidden><\/span><span id="status" role="status" aria-live="polite"><\/span><\/div>/);
});

test('ether parses named stations and resolves relative URLs', () => {
  const stations = parsePlaylist('\uFEFF#EXTM3U\n#EXTINF:-1,Station one\nhttps://one.example/live\n#EXTINF:-1,Station two\n/stream\n', 'https://two.example/list.m3u');
  assert.equal(stations.length, 2);
  assert.equal(stations[0].name, 'Station one');
  assert.equal(stations[0].url, 'https://one.example/live');
  assert.equal(stations[1].url, 'https://two.example/stream');
});

test('ether rejects HLS, insecure URLs, credentials and oversized playlists', () => {
  assert.throws(() => parsePlaylist('#EXTM3U\n#EXT-X-TARGETDURATION:5\nhttps://example.com/1.mp3'), /HLS/);
  assert.throws(() => parsePlaylist('http://example.com/stream'), /HTTPS/);
  assert.throws(() => validUrl('https://user:pass@example.com/'), /credentials/);
  assert.throws(() => parsePlaylist('x'.repeat(1024 * 1024 + 1)), /too large/);
  assert.throws(() => parsePlaylist('#EXTM3U'), /No stations/);
  assert.equal(MAX_LIMIT, 2000000000);
});

test('playlist import isolates invalid station URLs without discarding valid stations', () => {
  const invalid = [];
  const stations = parsePlaylist('#EXTM3U\n#EXTINF:-1,Unsafe\nhttp://example.com/live\n#EXTINF:-1,Valid\nhttps://example.com/live', undefined, item => invalid.push(item));
  assert.equal(stations.length, 1);
  assert.equal(stations[0].name, 'Valid');
  assert.equal(invalid.length, 1);
  assert.equal(invalid[0].station.name, 'Unsafe');
  assert.match(invalid[0].error.message, /HTTPS/);
});

test('filtered playlist keeps only checked entries, retaining their metadata and relative URLs', () => {
  const text = '#EXTM3U\n#EXTINF:-1 tvg-id="one",Good\n/live\n#EXTINF:-1,404\nhttps://example.com/404\n#EXTINF:-1,CORS\nhttps://example.com/cors\n#EXTINF:-1,Unsafe\nhttp://example.com/live\n#EXTINF:-1,Duplicate\n/live\n';
  const lines = new Map();
  const stations = parsePlaylist(text, 'https://example.com/list.m3u', () => {}, (station, index) => lines.set(station, index));
  const filtered = filterPlaylist(text, [stations[0], stations[3]], lines);
  assert.equal(filtered, '#EXTM3U\n#EXTINF:-1 tvg-id="one",Good\n/live\n#EXTINF:-1,Duplicate\n/live\n');
  assert.deepEqual(Array.from(parsePlaylist(filtered, 'https://example.com/list.m3u'), item => item.name), ['Good', 'Duplicate']);
  assert.equal(filterPlaylist(text, [], lines), '#EXTM3U\n');
});

function historyFixture(initial) {
  let entries = structuredClone(initial);
  const db = {
    transaction() {
      const tx = {
        objectStore() {
          return {
            get() {
              const req = {};
              queueMicrotask(() => {
                req.result = structuredClone(entries);
                req.onsuccess();
                if (tx.oncomplete) tx.oncomplete();
              });
              return req;
            },
            put(value) { entries = structuredClone(value); }
          };
        }
      };
      return tx;
    }
  };
  return { db, get entries() { return entries; }, set entries(value) { entries = value; } };
}

test('legacy saved playlists are cleaned without overwriting newer edits', async () => {
  const text = '#EXTM3U\n#EXTINF:-1,Good\nhttps://example.com/good\n#EXTINF:-1,Bad\nhttps://example.com/bad\n';
  const fixture = historyFixture([{ id: 'one', name: 'one', text }, { id: 'two', name: 'two', text }]);
  let calls = 0;
  await cleanLegacyPlaylists(fixture.db, new AbortController().signal, async stations => {
    calls++;
    if (calls === 2) fixture.entries[1].text = '#EXTM3U\n#EXTINF:-1,Updated\nhttps://example.com/updated\n';
    return stations.map(station => station.url.endsWith('/bad') ? { station, error: new Error('CORS') } : { station });
  });
  assert.equal(fixture.entries[0].filtered, true);
  assert.equal(fixture.entries[0].text, '#EXTM3U\n#EXTINF:-1,Good\nhttps://example.com/good\n');
  assert.match(fixture.entries[1].text, /Updated/);
  assert.equal(fixture.entries[1].filtered, undefined);
  await assert.rejects(cleanLegacyPlaylists(fixture.db, new AbortController().signal, undefined, () => false), /online check/);
});

test('legacy cleanup respects deletion, cancellation and loss of connectivity', async () => {
  const original = { id: 'one', text: '#EXTM3U\nhttps://example.com/bad\n' };
  const fixture = historyFixture([original]);
  const cancelled = new AbortController();
  await assert.rejects(cleanLegacyPlaylists(fixture.db, cancelled.signal, async stations => {
    cancelled.abort();
    return stations.map(station => ({ station, error: new Error('cancelled') }));
  }), /cancelled/);
  assert.equal(fixture.entries[0].text, original.text);
  let online = true;
  await assert.rejects(cleanLegacyPlaylists(fixture.db, new AbortController().signal, async stations => {
    online = false;
    return stations.map(station => ({ station, error: new Error('offline') }));
  }, () => online), /online check/);
  assert.equal(fixture.entries[0].text, original.text);
  await cleanLegacyPlaylists(fixture.db, new AbortController().signal, async stations => {
    fixture.entries = [];
    return stations.map(station => ({ station, error: new Error('404') }));
  });
  assert.equal(fixture.entries.length, 0);
  fixture.entries = [original];
  await cleanLegacyPlaylists(fixture.db, new AbortController().signal, async stations =>
    stations.map(station => ({ station, error: new Error('404') })));
  assert.equal(fixture.entries[0].text, '#EXTM3U\n');
  assert.equal(fixture.entries[0].filtered, true);
});

test('ether produces safe unique filenames without UUIDs', () => {
  const shared = { window: {} };
  vm.runInNewContext(readRepoFile('beta/js/utils/common.js'), shared);
  const records = [
    { name: '../station:name', started: 0, id: 'test-id', bitrate: 128 },
    { name: '../station:name', started: 1, id: 'another-id', bitrate: 128 },
    { name: '../station:name', started: 2, id: 'old-id' }
  ];
  const names = shared.window.TapeBeta.utils.etherFileNames(records);
  const aliases = shared.window.TapeBeta.utils.etherLegacyNames(records);
  assert.equal(names.get('test-id'), '.._station_name.mp3');
  assert.equal(names.get('another-id'), '.._station_name (2).mp3');
  assert.equal(names.get('old-id'), '.._station_name (3).mp3');
  assert.equal(aliases.get('.._station_name - h.mp3'), names.get('test-id'));
  assert.equal(aliases.get('.._station_name - h (2).mp3'), names.get('another-id'));
  assert.ok(![...names.values()].some(name => name.includes('-id')));
});

test('archive state includes only selected tracks and uses the latest saved offset', () => {
  const shared = { window: {}, TextEncoder, TextDecoder, btoa, atob };
  vm.runInNewContext(readRepoFile('beta/js/utils/common.js'), shared);
  const utils = shared.window.TapeBeta.utils;
  const names = ['Alpha - h.mp3'];
  const alpha = utils.hashTrackName(names[0]);
  const beta = utils.hashTrackName('Beta - h.mp3');
  const encoded = buildStoredArchiveState(names, { t: { [alpha]: 12, [beta]: 23 }, a: beta, m: '1' }, [alpha, 34], utils, 100);
  const state = JSON.parse(utils.decodeBase64Url(encoded));
  assert.deepEqual(state, { t: { [alpha]: 34 }, ts: 100, f: utils.hashTrackName(names[0]), a: alpha });
  const empty = JSON.parse(utils.decodeBase64Url(buildStoredArchiveState(names, { t: { [beta]: 5 }, a: beta }, [beta, 9], utils, 100)));
  assert.deepEqual(empty, { t: {}, ts: 100, f: utils.hashTrackName(names[0]) });
  const zero = JSON.parse(utils.decodeBase64Url(buildStoredArchiveState(names, { tracks: { [alpha]: { t: 12 } } }, [alpha, 0], utils, 100)));
  assert.deepEqual(zero, { t: {}, ts: 100, f: utils.hashTrackName(names[0]), a: alpha });
  const newName = 'Alpha.mp3', newId = utils.hashTrackName(newName);
  const migrated = JSON.parse(utils.decodeBase64Url(buildStoredArchiveState([newName], { t: { [alpha]: 12 }, a: alpha }, [alpha, 34], utils, 100, new Map([[names[0], newName]]))));
  assert.deepEqual(migrated, { t: { [newId]: 34 }, ts: 100, f: newId, a: newId });
});

test('strict background reads distinguish missing data, invalid data and storage errors', async () => {
  let value = null;
  let fail = false;
  let closed = 0;
  const db = {
    transaction() {
      const tx = {
        objectStore() {
          return {
            get() {
              const req = { result: value };
              queueMicrotask(() => {
                if (fail) { tx.error = new Error('read failed'); tx.onabort(); }
                else tx.oncomplete();
              });
              return req;
            }
          };
        }
      };
      return tx;
    },
    close() { closed++; }
  };
  const indexedDB = { open() { const req = { result: db }; queueMicrotask(() => req.onsuccess()); return req; } };
  const shared = { window: {}, indexedDB, Blob };
  vm.runInNewContext(readRepoFile('beta/js/utils/common.js'), shared);
  const store = shared.window.TapeBeta.utils.bgImageStore;
  assert.equal(await store.getStrict(), null);
  value = new Blob(['image'], { type: 'image/png' });
  assert.equal(await store.getStrict(), value);
  value = 'not a blob';
  await assert.rejects(store.getStrict(), /not an image/);
  fail = true;
  await assert.rejects(store.getStrict(), /read failed/);
  assert.equal(closed, 4);
});

test('ether assets and ZIP helper are available offline', () => {
  const sw = readRepoFile('sw.js');
  const html = readRepoFile('mini-apps/ether.html');
  for (const path of ['./mini-apps/ether.html', './mini-apps/ether.js', './beta/js/utils/common.js']) {
    assert.ok(sw.includes(`'${path}'`));
  }
  assert.ok(html.includes('../beta/js/utils/common.js'));
});

test('parallel chunks respect the exact shared limit and stop all recordings', async () => {
  const group = { bytes: 0, limit: 10, queue: Promise.resolve() };
  const one = { record: { bytes: 0 }, reason: null };
  const two = { record: { bytes: 0 }, reason: null };
  let stops = 0;
  const append = createBatchAppender(async (record, data) => {
    await new Promise(resolve => setTimeout(resolve, 1));
    record.bytes += data.byteLength;
  }, () => { stops++; one.reason = two.reason = 'total limit reached'; });
  const lengths = await Promise.all([
    append(one, new Uint8Array(9), group),
    append(two, new Uint8Array(9), group)
  ]);
  assert.deepEqual(lengths, [9, 1]);
  assert.equal(group.bytes, 10);
  assert.equal(one.record.bytes, 9);
  assert.equal(two.record.bytes, 1);
  assert.equal(one.reason, 'total limit reached');
  assert.equal(two.reason, 'total limit reached');
  assert.equal(await append(one, new Uint8Array(1), group), 0);
  assert.equal(stops, 1);
});

test('changing the shared limit updates estimates and stops at committed or in-flight bytes', () => {
  const group = { bytes: 12000000, limit: 20000000, inFlightBytes: 0 };
  let stops = 0;
  const stop = () => { stops++; };
  assert.equal(estimateRecordingTime(group, [1000000]), 8);
  changeBatchLimit(group, 30000000, stop);
  assert.equal(estimateRecordingTime(group, [1000000]), 18);
  assert.equal(stops, 0);
  group.inFlightBytes = 8000000;
  changeBatchLimit(group, 20000000, stop);
  assert.equal(stops, 1);
  group.inFlightBytes = 0;
  changeBatchLimit(group, 10000000, stop);
  assert.equal(stops, 2);
  assert.throws(() => changeBatchLimit(group, 5000000, stop), /Invalid recording limit/);
});

test('lowering the limit during a chunk write prevents queued writes', async () => {
  let release;
  const group = { bytes: 19000000, limit: 30000000, queue: Promise.resolve() };
  const one = { record: {}, reason: null };
  const two = { record: {}, reason: null };
  const stop = () => { one.reason = two.reason = 'total limit reached'; };
  const append = createBatchAppender(async () => { await new Promise(resolve => { release = resolve; }); }, stop);
  const first = append(one, new Uint8Array(1000000), group);
  const second = append(two, new Uint8Array(1000000), group);
  await Promise.resolve();
  changeBatchLimit(group, 20000000, stop);
  release();
  assert.equal(await first, 1000000);
  assert.equal(await second, 0);
  assert.equal(group.bytes, 20000000);
});

test('raising the limit during a capped write leaves the remainder available to append', async () => {
  let release;
  const group = { bytes: 19000000, limit: 20000000, queue: Promise.resolve() };
  const current = { record: {}, reason: null };
  const written = [];
  const append = createBatchAppender(async (_record, bytes) => {
    written.push(bytes.length);
    if (written.length === 1) await new Promise(resolve => { release = resolve; });
  }, () => { current.reason = 'total limit reached'; });
  const first = append(current, new Uint8Array(2000000), group);
  await Promise.resolve();
  changeBatchLimit(group, 30000000, () => { current.reason = 'total limit reached'; });
  release();
  const firstLength = await first;
  assert.equal(firstLength, 1000000);
  assert.equal(current.reason, null);
  assert.equal(await append(current, new Uint8Array(2000000 - firstLength), group), 1000000);
  assert.deepEqual(written, [1000000, 1000000]);
  assert.equal(group.bytes, 21000000);
});

test('failed writes do not consume the shared budget or block other stations', async () => {
  const group = { bytes: 0, limit: 10, queue: Promise.resolve() };
  const bad = { record: { bytes: 0, fail: true }, reason: null };
  const good = { record: { bytes: 0 }, reason: null };
  const append = createBatchAppender(async (record, data) => {
    if (record.fail) throw new Error('quota');
    record.bytes += data.byteLength;
  }, () => {});
  const results = await Promise.allSettled([append(bad, new Uint8Array(7), group), append(good, new Uint8Array(7), group)]);
  assert.equal(results[0].status, 'rejected');
  assert.equal(results[1].value, 7);
  assert.equal(group.bytes, 7);
  good.reason = 'stopped';
  assert.equal(await append(good, new Uint8Array(3), group), 0);
});

test('a new batch counts only newly appended bytes against its shared limit', async () => {
  const group = { bytes: 0, limit: 20, queue: Promise.resolve() };
  const current = { record: { bytes: 100 }, batchBytes: 0, reason: null };
  const append = createBatchAppender(async (record, data) => { record.bytes += data.byteLength; }, () => {});
  assert.equal(await append(current, new Uint8Array(8), group), 8);
  assert.equal(current.record.bytes, 108);
  assert.equal(current.batchBytes, 8);
  assert.equal(group.bytes, 8);
});

test('clearing Ether storage uses one transaction for recordings and audio chunks', async () => {
  const cleared = [];
  let tx;
  const db = {
    transaction(names, mode) {
      assert.deepEqual(Array.from(names), ['recordings', 'chunks']);
      assert.equal(mode, 'readwrite');
      tx = { objectStore(name) { return { clear() { cleared.push(name); } }; } };
      return tx;
    }
  };
  const result = clearStorage(db);
  assert.deepEqual(cleared, ['recordings', 'chunks']);
  tx.oncomplete();
  await result;
  const failed = clearStorage(db);
  tx.error = new Error('storage error');
  tx.onabort();
  await assert.rejects(failed, /storage error/);
});

test('stream checks reject inaccessible, wrong type and failed responses and abort successful streams', async () => {
  const station = { url: 'https://example.com/live' };
  const signal = new AbortController().signal;
  let requestSignal;
  await probeStation(station, signal, async (url, options) => {
    assert.equal(url, station.url);
    requestSignal = options.signal;
    return { ok: true, headers: new Headers({ 'content-type': 'audio/mpeg; charset=binary' }), body: {} };
  });
  assert.equal(requestSignal.aborted, true);
  await assert.rejects(probeStation(station, signal, async () => { throw new TypeError('Failed to fetch'); }), /CORS/);
  await assert.rejects(probeStation(station, signal, async () => ({ ok: false, status: 404 })), /404/);
  await assert.rejects(probeStation(station, signal, async () => ({ ok: false, status: 403 })), /403/);
  await assert.rejects(probeStation(station, signal, async () => ({ ok: true, headers: new Headers({ 'content-type': 'application/vnd.apple.mpegurl' }), body: {} })), /Expected MP3/);
  await assert.rejects(probeStation(station, signal, (_, options) => new Promise((resolve, reject) => {
    options.signal.addEventListener('abort', () => reject(new Error('aborted')));
  }), 5), /timed out/);
});

test('station checks limit concurrency, retain order, and report individual failures', async () => {
  const stations = Array.from({ length: 9 }, (_, i) => ({ name: String(i) }));
  let active = 0, peak = 0;
  const progress = [];
  const results = await checkStations(stations, new AbortController().signal, (done, total) => progress.push([done, total]), async station => {
    peak = Math.max(peak, ++active);
    await new Promise(resolve => setTimeout(resolve, 2));
    active--;
    if (station.name === '2') throw new Error('inaccessible');
  });
  assert.equal(peak, 4);
  assert.deepEqual(Array.from(results, result => result.station.name), stations.map(station => station.name));
  assert.match(results[2].error.message, /inaccessible/);
  assert.deepEqual(progress.at(-1), [9, 9]);
});

test('superseded station checks stop without reporting stale progress', async () => {
  const controller = new AbortController();
  let release, updates = 0;
  const pending = checkStations([{ name: 'one' }], controller.signal, () => updates++, () => new Promise(resolve => { release = resolve; }));
  controller.abort();
  release();
  await assert.rejects(pending, /cancelled/);
  assert.equal(updates, 0);
});
