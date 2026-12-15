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

  async function checkSignalServer() {
    /** @type {number | undefined} */
    let timeoutId;
    try {
      const controller = new AbortController();
      timeoutId = window.setTimeout(() => controller.abort(), 5000);
      const res = await fetch(`${SIGNAL_BASE}v1/health`, {
        cache: 'no-store',
        signal: controller.signal
      });
      if (!res.ok) return false;
      const health = await res.json();
      return health?.healthy === true;
    } catch {
      return false;
    } finally {
      if (timeoutId !== undefined) window.clearTimeout(timeoutId);
    }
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
   * Create WebRTC P2P ZIP transfer controller.
   * @param {any} ctx
   */
  function createP2pController(ctx) {
    const { el, ui: { showToast } } = ctx;

    /** @type {RTCPeerConnection | null} */
    let activePc = null;
    /** @type {EventSource | null} */
    let activeEs = null;
    let activeCancelled = false;
    /** @type {any} */
    let receiveWriter = null;
    /** @type {any} */
    let receiveFileHandle = null;
    /** @type {any} */
    let receiveOpfsRoot = null;
    /** @type {any} */
    let receiveChannel = null;
    /** @type {{ name: string, size: number } | null} */
    let receiveManifest = null;
    let receiveWriteChain = Promise.resolve();
    let receiveUsingOpfs = false;

    function cancelActive() {
      activeCancelled = true;
      try { activeEs?.close(); } catch {}
      activeEs = null;
      try { activePc?.close(); } catch {}
      activePc = null;
      if (receiveWriter) {
        try { receiveWriter.abort()?.catch(() => {}); } catch {}
        receiveWriter = null;
      }
      receiveChannel = null;
    }

    /**
     * Send a prepared ZIP over WebRTC P2P.
     * @param {{ zip: Blob, zipName: string, onUrl?: (url: string, roomId: string) => void, onStatus?: (text: string) => void, onDone?: () => void, onError?: (msg: string) => void }} callbacks
     */
    async function startSend({ zip, zipName, onUrl, onStatus, onDone, onError } = {}) {
      if (!(zip instanceof Blob) || !zipName) { onError?.('Prepare the .zip first'); return; }
      if (typeof RTCPeerConnection !== 'function') { onError?.('WebRTC unsupported'); return; }

      cancelActive();
      activeCancelled = false;

      const roomId = generateRoomId();
      const topic = TOPIC_PREFIX + roomId;
      const shareUrl = `${location.href.split('#')[0]}#p2p=${roomId}`;
      onStatus?.('Preparing P2P...');

      try {
        const totalBytes = zip.size;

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
              name: zipName,
              totalBytes,
              size: totalBytes
            }));

            await new Promise((resolve, reject) => {
              const timeout = window.setTimeout(() => {
                dc.removeEventListener('message', onMessage);
                dc.removeEventListener('close', onClose);
                reject(new Error('Receiver did not choose a save location'));
              }, 120000);
              const onMessage = (ev) => {
                if (typeof ev.data !== 'string') return;
                let ctrl;
                try { ctrl = JSON.parse(ev.data); } catch { return; }
                if (ctrl.type !== 'ready') return;
                clearTimeout(timeout);
                dc.removeEventListener('message', onMessage);
                dc.removeEventListener('close', onClose);
                resolve(undefined);
              };
              const onClose = () => {
                clearTimeout(timeout);
                dc.removeEventListener('message', onMessage);
                reject(new Error('P2P connection closed'));
              };
              dc.addEventListener('message', onMessage);
              dc.addEventListener('close', onClose, { once: true });
            });
            if (activeCancelled) return;

            let sentBytes = 0;
            let lastPct = -1;
            const waitLow = () => new Promise((resolve) => {
              if (dc.bufferedAmount <= LOW_BUFFERED || activeCancelled) { resolve(); return; }
              const onLow = () => { dc.removeEventListener('bufferedamountlow', onLow); resolve(); };
              dc.addEventListener('bufferedamountlow', onLow);
            });

            const READ_WINDOW = 1024 * 1024;
            const waitForAck = (expectedBytes) => new Promise((resolve, reject) => {
              const timeout = window.setTimeout(() => {
                dc.removeEventListener('message', onMessage);
                dc.removeEventListener('close', onClose);
                reject(new Error('Receiver stopped writing the ZIP'));
              }, 120000);
              const onMessage = (ev) => {
                if (typeof ev.data !== 'string') return;
                let ctrl;
                try { ctrl = JSON.parse(ev.data); } catch { return; }
                if (ctrl.type !== 'ack' || ctrl.bytes < expectedBytes) return;
                clearTimeout(timeout);
                dc.removeEventListener('message', onMessage);
                dc.removeEventListener('close', onClose);
                resolve(undefined);
              };
              const onClose = () => {
                clearTimeout(timeout);
                dc.removeEventListener('message', onMessage);
                reject(new Error('P2P connection closed'));
              };
              dc.addEventListener('message', onMessage);
              dc.addEventListener('close', onClose, { once: true });
            });
            for (let winOff = 0; winOff < zip.size; winOff += READ_WINDOW) {
              if (activeCancelled || dc.readyState !== 'open') return;
              const buf = await zip.slice(winOff, Math.min(winOff + READ_WINDOW, zip.size)).arrayBuffer();
              const ack = waitForAck(sentBytes + buf.byteLength);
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
              await ack;
            }

            if (dc.bufferedAmount > 0) await waitLow();
            if (!activeCancelled && dc.readyState === 'open') {
              dc.send(JSON.stringify({ type: 'done' }));
              onStatus?.('Sent!');
              showToast('ZIP sent via P2P');
              window.setTimeout(() => { cancelActive(); onDone?.(); }, 700);
            }
          } catch {
            if (!activeCancelled) onError?.('P2P send failed');
            cancelActive();
          }
        };
      } catch {
        if (!activeCancelled) onError?.('P2P signal failed');
        cancelActive();
      }
    }

    function setReceiveStatus(text) {
      if (el.p2pReceiveStatus) el.p2pReceiveStatus.textContent = text;
      if (!el.launcher.classList.contains('hidden')) el.sub.textContent = text;
    }

    async function chooseReceiveTarget() {
      if (!receiveManifest || !receiveChannel || receiveWriter || activeCancelled) return;
      const saveBtn = el.p2pSaveBtn;
      if (saveBtn) saveBtn.disabled = true;
      try {
        if (typeof /** @type {any} */ (window).showSaveFilePicker === 'function') {
          receiveFileHandle = await /** @type {any} */ (window).showSaveFilePicker({
            suggestedName: receiveManifest.name,
            types: [{ description: 'ZIP archive', accept: { 'application/zip': ['.zip'] } }]
          });
          receiveWriter = await receiveFileHandle.createWritable();
        } else {
          receiveOpfsRoot = await /** @type {any} */ (navigator.storage).getDirectory();
          const safeName = `p2p-${Date.now()}-${receiveManifest.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
          receiveFileHandle = await receiveOpfsRoot.getFileHandle(safeName, { create: true });
          receiveWriter = await receiveFileHandle.createWritable();
          receiveUsingOpfs = true;
        }
        if (activeCancelled) {
          await receiveWriter.abort();
          receiveWriter = null;
          return;
        }
        receiveChannel.send(JSON.stringify({ type: 'ready' }));
        setReceiveStatus(`P2P: Receiving 0% (${formatMb(receiveManifest.size)})`);
      } catch (err) {
        if (err && /** @type {any} */ (err).name === 'AbortError') {
          setReceiveStatus('Save canceled. Choose a location to start the transfer.');
        } else {
          setReceiveStatus('Could not open a file for the ZIP. Check available storage and try again.');
        }
        if (saveBtn) saveBtn.disabled = false;
      }
    }

    async function finishReceive() {
      if (!receiveManifest || !receiveWriter) return;
      await receiveWriter.close();
      receiveWriter = null;
      if (receiveUsingOpfs && receiveFileHandle) {
        const file = await receiveFileHandle.getFile();
        const url = URL.createObjectURL(file);
        const a = document.createElement('a');
        a.href = url;
        a.download = receiveManifest.name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        const tempName = receiveFileHandle.name;
        const tempRoot = receiveOpfsRoot;
        window.setTimeout(() => {
          URL.revokeObjectURL(url);
          tempRoot?.removeEntry(tempName)
            .catch(() => showToast('Could not clear temporary ZIP storage'));
        }, 60000);
        setReceiveStatus(`P2P: ${receiveManifest.name} downloaded`);
      } else {
        setReceiveStatus(`P2P: ${receiveManifest.name} saved`);
      }
      if (el.p2pSaveBtn) el.p2pSaveBtn.hidden = true;
      if (el.p2pPickFolderBtn) el.p2pPickFolderBtn.hidden = false;
      cancelActive();
    }

    /**
     * Receive a ZIP from a P2P room ID and stream it to a file selected by the user.
     * @param {string} roomId
     * @param {{ onStatus?: (text: string) => void }} [callbacks]
     */
    async function startReceive(roomId, { onStatus } = {}) {
      if (!roomId || typeof RTCPeerConnection !== 'function') return;
      cancelActive();
      activeCancelled = false;
      receiveManifest = null;
      receiveWriter = null;
      receiveFileHandle = null;
      receiveOpfsRoot = null;
      receiveChannel = null;
      receiveUsingOpfs = false;
      receiveWriteChain = Promise.resolve();
      el.qrPopup?.classList.add('receiving', 'open');
      if (el.p2pReceivePanel) el.p2pReceivePanel.hidden = false;
      if (el.p2pSaveBtn) {
        el.p2pSaveBtn.hidden = true;
        el.p2pSaveBtn.disabled = false;
      }
      if (el.p2pPickFolderBtn) el.p2pPickFolderBtn.hidden = true;

      const topic = TOPIC_PREFIX + roomId.toLowerCase();
      const setStatus = (/** @type {string} */ msg) => { onStatus?.(msg); setReceiveStatus(msg); };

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
        receiveChannel = dc;
        dc.binaryType = 'arraybuffer';
        /** @type {{ name: string, totalBytes: number, size: number } | null} */
        let manifest = null;
        let totalReceived = 0;
        let lastPct = -1;
        dc.onmessage = (msgEv) => {
          receiveWriteChain = receiveWriteChain.then(async () => {
            if (activeCancelled) return;
            if (typeof msgEv.data === 'string') {
              const ctrl = JSON.parse(msgEv.data);
              if (ctrl.type === 'manifest') {
                if (typeof ctrl.name !== 'string' || !Number.isSafeInteger(ctrl.size) || ctrl.size < 0 ||
                  ctrl.totalBytes !== ctrl.size || !ctrl.name.toLowerCase().endsWith('.zip')) {
                  throw new Error('Invalid P2P ZIP manifest');
                }
                manifest = { name: ctrl.name, totalBytes: ctrl.totalBytes, size: ctrl.size };
                receiveManifest = { name: ctrl.name, size: ctrl.size };
                totalReceived = 0;
                lastPct = -1;
                if (el.p2pSaveBtn) {
                  el.p2pSaveBtn.hidden = false;
                  el.p2pSaveBtn.textContent = `Choose save location · ${formatMb(manifest.size)}`;
                }
                setStatus('P2P: Choose where to save the ZIP.');
              } else if (ctrl.type === 'done' && manifest) {
                if (totalReceived !== manifest.size) throw new Error('Received ZIP size does not match manifest');
                await finishReceive();
              }
              return;
            }
            if (!manifest || !receiveWriter) throw new Error('P2P data arrived before a save file was opened');
            const chunk = /** @type {ArrayBuffer} */ (msgEv.data);
            if (!(chunk instanceof ArrayBuffer) || totalReceived + chunk.byteLength > manifest.size) {
              throw new Error('Invalid P2P ZIP data');
            }
            await receiveWriter.write(chunk);
            totalReceived += chunk.byteLength;
            const pct = manifest.totalBytes > 0 ? Math.min(100, Math.round((totalReceived / manifest.totalBytes) * 100)) : 100;
            if (pct !== lastPct) {
              lastPct = pct;
              setStatus(`P2P: Downloading ${pct}% (${formatMb(totalReceived)} / ${formatMb(manifest.totalBytes)})`);
            }
            if (totalReceived % (1024 * 1024) === 0 || totalReceived === manifest.size) {
              dc.send(JSON.stringify({ type: 'ack', bytes: totalReceived }));
            }
          }).catch((err) => {
            setStatus(err instanceof Error ? `P2P: ${err.message}` : 'P2P: ZIP download failed');
            cancelActive();
          });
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
      chooseReceiveTarget,
      checkSignalServer,
      cancelActive,
      extractP2pRoomFromText
    };
  }

  ns.p2p = { createP2pController, extractP2pRoomFromText };
})();
