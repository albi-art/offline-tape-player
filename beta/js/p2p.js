// @ts-check
(() => {
  'use strict';

  const ns = /** @type {any} */ (window).TapeBeta || (/** @type {any} */ (window).TapeBeta = {});

  const SIGNAL_BASE = 'https://ntfy.sh/';
  const TOPIC_PREFIX = 'otp-p2p-';
  const CHUNK_SIZE = 16384;
  const MAX_BUFFERED = 262144;
  const LOW_BUFFERED = 65536;
  const ICE_SERVERS = [
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }
  ];

  function generateRoomId() {
    const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
    const arr = new Uint8Array(8);
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(arr);
    else for (let i = 0; i < arr.length; i++) arr[i] = Math.floor(Math.random() * 256);
    let out = '';
    for (let i = 0; i < arr.length; i++) out += chars[arr[i] % chars.length];
    return out;
  }

  /** @param {string} raw */
  function extractP2pRoomFromText(raw) {
    const m = String(raw || '').match(/#p2p=([a-z0-9]{6,16})/i);
    return m ? m[1].toLowerCase() : null;
  }

  /**
   * @param {RTCPeerConnection} pc
   * @param {number} [timeoutMs]
   */
  function waitForIceComplete(pc, timeoutMs = 3500) {
    if (pc.iceGatheringState === 'complete') return Promise.resolve();
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        pc.removeEventListener('icegatheringstatechange', onState);
        resolve();
      };
      const onState = () => {
        if (pc.iceGatheringState === 'complete') done();
      };
      const timer = window.setTimeout(done, timeoutMs);
      pc.addEventListener('icegatheringstatechange', onState);
    });
  }

  /**
   * @param {string} topic
   * @param {any} payload
   */
  async function postSignal(topic, payload) {
    const res = await fetch(SIGNAL_BASE + encodeURIComponent(topic), {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    if (!res.ok) throw new Error(`Signal HTTP ${res.status}`);
  }

  /**
   * @param {string} topic
   * @param {(msg: any) => void} onMsg
   */
  function subscribeSignal(topic, onMsg) {
    const es = new EventSource(`${SIGNAL_BASE}${encodeURIComponent(topic)}/sse?since=all`);
    es.onmessage = (ev) => {
      try {
        const outer = JSON.parse(ev.data);
        if (!outer || outer.event !== 'message' || !outer.message) return;
        const inner = JSON.parse(outer.message);
        if (inner && typeof inner === 'object') onMsg(inner);
      } catch {}
    };
    return es;
  }

  /** @param {number} bytes */
  function formatMb(bytes) {
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
  }

  /**
   * Create WebRTC P2P folder transfer controller.
   * @param {any} ctx
   */
  function createP2pController(ctx) {
    const { el, state: s, ui: { showToast } } = ctx;

    /** @type {RTCPeerConnection | null} */
    let activePc = null;
    /** @type {EventSource | null} */
    let activeEs = null;
    let activeCancelled = false;

    function cancelActive() {
      activeCancelled = true;
      try { activeEs?.close(); } catch {}
      activeEs = null;
      try { activePc?.close(); } catch {}
      activePc = null;
    }

    /**
     * Collect current folder files + fresh _state.b64 + _about.md for sending.
     * @param {boolean} [activeOnly]
     * @returns {Promise<{ folder: string, totalBytes: number, items: Array<{ name: string, mime: string, size: number, blob: Blob }> }>}
     */
    async function collectSendItems(activeOnly = true) {
      ctx.library.persistCurrentProgress();
      const freshB64 = ctx.library.buildRawStateBase64(ctx.library.getSyncedNowMs());
      const shareTracks = ctx.library.getShareableTracks ? ctx.library.getShareableTracks(activeOnly) : s.tracks;
      const rawName = (el.folderLbl?.textContent || '').trim() ||
        (shareTracks[0]?.file?.webkitRelativePath?.split('/')[0] || '').trim() ||
        'tape-folder';
      const folder = rawName.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'tape-folder';

      /** @type {Array<{ name: string, mime: string, size: number, blob: Blob }>} */
      const items = [];
      for (const tr of shareTracks) {
        if (!tr?.file) continue;
        items.push({ name: tr.name, mime: tr.file.type || 'application/octet-stream', size: tr.file.size, blob: tr.file });
      }
      if (freshB64) {
        const b = new Blob([freshB64 + '\n'], { type: 'text/plain' });
        items.push({ name: '_state.b64', mime: 'text/plain', size: b.size, blob: b });
      }
      if (s.aboutMdText) {
        const b = new Blob([s.aboutMdText], { type: 'text/markdown' });
        items.push({ name: '_about.md', mime: 'text/markdown', size: b.size, blob: b });
      }
      const totalBytes = items.reduce((acc, it) => acc + it.size, 0);
      return { folder, totalBytes, items };
    }

    /**
     * Start sending current folder over WebRTC P2P.
     * @param {{ activeOnly?: boolean, onUrl?: (url: string, roomId: string) => void, onStatus?: (text: string) => void, onDone?: () => void, onError?: (msg: string) => void }} callbacks
     */
    async function startSend({ activeOnly = true, onUrl, onStatus, onDone, onError } = {}) {
      if (!s.tracks.length) { showToast('No folder loaded'); return; }
      if (typeof RTCPeerConnection !== 'function') { onError?.('WebRTC unsupported'); return; }

      cancelActive();
      activeCancelled = false;

      const roomId = generateRoomId();
      const topic = TOPIC_PREFIX + roomId;
      const shareUrl = `${location.href.split('#')[0]}#p2p=${roomId}`;
      onStatus?.('Preparing P2P...');

      try {
        const { folder, totalBytes, items } = await collectSendItems(activeOnly);
        if (activeCancelled) return;

        const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
        activePc = pc;
        const dc = pc.createDataChannel('tape', { ordered: true });
        dc.binaryType = 'arraybuffer';
        dc.bufferedAmountLowThreshold = LOW_BUFFERED;

        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        await waitForIceComplete(pc);
        if (activeCancelled) return;

        await postSignal(topic, { role: 'offer', sdp: pc.localDescription?.sdp || '' });
        if (activeCancelled) return;

        onUrl?.(shareUrl, roomId);
        onStatus?.(`Waiting for peer... (${formatMb(totalBytes)})`);

        let answerApplied = false;
        activeEs = subscribeSignal(topic, async (msg) => {
          if (activeCancelled || answerApplied || msg.role !== 'answer' || !msg.sdp) return;
          answerApplied = true;
          try { activeEs?.close(); } catch {}
          activeEs = null;
          onStatus?.('Connecting peer...');
          try {
            await pc.setRemoteDescription({ type: 'answer', sdp: msg.sdp });
          } catch {
            onError?.('P2P handshake failed');
            cancelActive();
          }
        });

        pc.onconnectionstatechange = () => {
          if (activeCancelled) return;
          if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
            onError?.('P2P connection lost');
            cancelActive();
          }
        };

        dc.onopen = async () => {
          if (activeCancelled) return;
          try {
            dc.send(JSON.stringify({
              type: 'manifest',
              folder,
              totalBytes,
              files: items.map(({ name, mime, size }) => ({ name, mime, size }))
            }));

            let sentBytes = 0;
            let lastPct = -1;
            const waitLow = () => new Promise((resolve) => {
              if (dc.bufferedAmount <= LOW_BUFFERED || activeCancelled) { resolve(); return; }
              const onLow = () => { dc.removeEventListener('bufferedamountlow', onLow); resolve(); };
              dc.addEventListener('bufferedamountlow', onLow);
            });

            const READ_WINDOW = 1024 * 1024;
            for (const it of items) {
              for (let winOff = 0; winOff < it.size; winOff += READ_WINDOW) {
                if (activeCancelled || dc.readyState !== 'open') return;
                const buf = await it.blob.slice(winOff, Math.min(winOff + READ_WINDOW, it.size)).arrayBuffer();
                for (let off = 0; off < buf.byteLength; off += CHUNK_SIZE) {
                  if (activeCancelled || dc.readyState !== 'open') return;
                  if (dc.bufferedAmount > MAX_BUFFERED) await waitLow();
                  if (activeCancelled || dc.readyState !== 'open') return;
                  const slice = buf.slice(off, Math.min(off + CHUNK_SIZE, buf.byteLength));
                  dc.send(slice);
                  sentBytes += slice.byteLength;
                  const pct = totalBytes > 0 ? Math.min(100, Math.round((sentBytes / totalBytes) * 100)) : 100;
                  if (pct !== lastPct) {
                    lastPct = pct;
                    onStatus?.(`Sending ${pct}% (${formatMb(sentBytes)} / ${formatMb(totalBytes)})`);
                  }
                }
              }
            }

            if (dc.bufferedAmount > 0) await waitLow();
            if (!activeCancelled && dc.readyState === 'open') {
              dc.send(JSON.stringify({ type: 'done' }));
              onStatus?.('Sent!');
              showToast('Folder sent via P2P');
              window.setTimeout(() => { cancelActive(); onDone?.(); }, 700);
            }
          } catch {
            onError?.('P2P send failed');
            cancelActive();
          }
        };
      } catch {
        onError?.('P2P signal failed');
        cancelActive();
      }
    }

    /**
     * Receive a folder from a P2P room ID and load it directly into the player.
     * @param {string} roomId
     * @param {{ onStatus?: (text: string) => void }} [callbacks]
     */
    async function startReceive(roomId, { onStatus } = {}) {
      if (!roomId || typeof RTCPeerConnection !== 'function') return;
      cancelActive();
      activeCancelled = false;

      const topic = TOPIC_PREFIX + roomId.toLowerCase();
      const setStatus = (/** @type {string} */ msg) => {
        onStatus?.(msg);
        if (!el.launcher.classList.contains('hidden')) el.sub.textContent = msg;
        showToast(msg, 2500);
      };

      setStatus('P2P: Connecting...');
      const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
      activePc = pc;

      pc.onconnectionstatechange = () => {
        if (activeCancelled) return;
        if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
          setStatus('P2P: Connection failed');
          cancelActive();
        }
      };

      pc.ondatachannel = (ev) => {
        const dc = ev.channel;
        dc.binaryType = 'arraybuffer';
        /** @type {{ folder: string, totalBytes: number, files: Array<{ name: string, mime: string, size: number }> } | null} */
        let manifest = null;
        let fileIdx = 0;
        let curFileBytes = 0;
        let totalReceived = 0;
        let lastPct = -1;
        /** @type {ArrayBuffer[]} */
        let curChunks = [];
        /** @type {File[]} */
        const receivedFiles = [];

        const finishFile = () => {
          if (!manifest || fileIdx >= manifest.files.length) return;
          const meta = manifest.files[fileIdx];
          const f = new File(curChunks, meta.name, { type: meta.mime || 'application/octet-stream' });
          try { Object.defineProperty(f, 'webkitRelativePath', { value: `${manifest.folder}/${meta.name}` }); } catch {}
          receivedFiles.push(f);
          curChunks = [];
          curFileBytes = 0;
          fileIdx++;
        };

        dc.onmessage = (msgEv) => {
          if (activeCancelled) return;
          if (typeof msgEv.data === 'string') {
            try {
              const ctrl = JSON.parse(msgEv.data);
              if (ctrl.type === 'manifest') {
                manifest = ctrl;
                fileIdx = 0;
                curFileBytes = 0;
                totalReceived = 0;
                curChunks = [];
                setStatus(`P2P: Receiving 0% (${formatMb(manifest.totalBytes)})`);
              } else if (ctrl.type === 'done' && manifest) {
                while (curChunks.length > 0 && fileIdx < manifest.files.length) finishFile();
                const count = receivedFiles.length;
                cancelActive();
                if (count > 0) {
                  ctx.library.applyFiles(receivedFiles, { dirHandle: null });
                  showToast(`P2P: Received ${manifest.folder}`, 2600);
                }
              }
            } catch {}
            return;
          }
          if (!manifest || fileIdx >= manifest.files.length) return;
          const chunk = /** @type {ArrayBuffer} */ (msgEv.data);
          curChunks.push(chunk);
          curFileBytes += chunk.byteLength;
          totalReceived += chunk.byteLength;
          while (manifest && fileIdx < manifest.files.length && curFileBytes >= manifest.files[fileIdx].size) {
            finishFile();
          }
          const pct = manifest.totalBytes > 0 ? Math.min(100, Math.round((totalReceived / manifest.totalBytes) * 100)) : 100;
          if (pct !== lastPct) {
            lastPct = pct;
            const msg = `P2P: Receiving ${pct}% (${formatMb(totalReceived)} / ${formatMb(manifest.totalBytes)})`;
            onStatus?.(msg);
            if (!el.launcher.classList.contains('hidden')) el.sub.textContent = msg;
            if (pct % 10 === 0 || pct === 100) showToast(msg, 1800);
          }
        };
      };

      let offerHandled = false;
      activeEs = subscribeSignal(topic, async (msg) => {
        if (activeCancelled || offerHandled || msg.role !== 'offer' || !msg.sdp) return;
        offerHandled = true;
        try { activeEs?.close(); } catch {}
        activeEs = null;
        try {
          await pc.setRemoteDescription({ type: 'offer', sdp: msg.sdp });
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          await waitForIceComplete(pc);
          if (activeCancelled) return;
          await postSignal(topic, { role: 'answer', sdp: pc.localDescription?.sdp || '' });
          setStatus('P2P: Handshake sent...');
        } catch {
          setStatus('P2P: Handshake failed');
          cancelActive();
        }
      });
    }

    return {
      startSend,
      startReceive,
      cancelActive,
      extractP2pRoomFromText
    };
  }

  ns.p2p = { createP2pController, extractP2pRoomFromText };
})();
