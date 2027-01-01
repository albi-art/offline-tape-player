(() => {
  document.addEventListener('DOMContentLoaded', () => {
    const apps = [
      { buttons: ['calculatorOpenBtn', 'infoCalculatorBtn'], overlay: 'calculatorOverlay', frame: 'calculatorFrame', close: 'calculatorCloseBtn' },
      { buttons: ['etherOpenBtn', 'infoEtherBtn'], overlay: 'etherOverlay', frame: 'etherFrame', close: 'etherCloseBtn' }
    ];
    const overlays = [];
    apps.forEach((app) => {
      const openButtons = app.buttons.map(id => document.getElementById(id)).filter(Boolean);
      const overlay = document.getElementById(app.overlay);
      const frame = document.getElementById(app.frame);
      const closeButton = document.getElementById(app.close);
      if (!openButtons.length || !overlay || !frame || !closeButton) return;
      overlays.push(overlay);
      let opener = openButtons[0];
      let bridgeToken = '';
      let pendingSource = '';
      let sourceTimer;
      const openOverlay = button => {
        opener = button;
        if (!frame.hasAttribute('src')) {
          if (app.frame === 'etherFrame') {
            const random = new Uint8Array(16);
            window.crypto.getRandomValues(random);
            bridgeToken = Array.from(random, value => value.toString(16).padStart(2, '0')).join('');
          }
          frame.src = `${button.href}?embedded=1${bridgeToken ? `#bridge=${bridgeToken}` : ''}`;
        }
        if (!overlay.open) overlay.showModal();
      };
      openButtons.forEach((button) => {
        const open = (event) => {
          if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          openOverlay(button);
        };
        if (button.id === 'etherOpenBtn' && window.TapeBeta?.ui?.bindHoldAction) {
          window.TapeBeta.ui.bindHoldAction(button, { onClick: open, onHold: () => { void window.TapeBeta.openEtherLibrary(); } });
        } else button.addEventListener('click', open);
      });
      const closeApp = () => {
        overlay.close();
        opener.focus();
      };
      if (app.frame === 'etherFrame') {
        const audio = document.getElementById('audio');
        let previewLease = null;
        audio?.addEventListener('play', () => {
          if (!audio.paused && previewLease) {
            previewLease.resume = false;
            frame.contentWindow?.postMessage({ type: 'ether-preview-stop', token: bridgeToken }, window.location.protocol === 'file:' ? '*' : window.location.origin);
          }
        });
        const endPreview = async id => {
          if (!previewLease || previewLease.id !== id) return;
          const lease = previewLease;
          previewLease = null;
          if (lease.resume && audio.paused && audio.src === lease.src) await audio.play();
        };
        const wakeFrame = () => {
          frame.contentWindow?.postMessage({ type: 'ether-player-wake' }, window.location.protocol === 'file:' ? '*' : window.location.origin);
        };
        frame.addEventListener('load', () => {
          if (previewLease) void endPreview(previewLease.id).catch(error => console.error('Ether preview: unable to resume player:', error));
          if (pendingSource) wakeFrame();
        });
        window.TapeBeta.openEtherSource = (url, onError) => {
          pendingSource = url;
          openOverlay(openButtons[0]);
          clearTimeout(sourceTimer);
          sourceTimer = setTimeout(() => {
            pendingSource = '';
            if (overlay.open) closeApp();
            onError('Ether did not respond. Reopen it and paste the link.');
          }, 15000);
          wakeFrame();
          return true;
        };
        window.addEventListener('message', async event => {
          const message = event.data;
          const expectedOrigin = window.location.protocol === 'file:' ? 'null' : window.location.origin;
          if (!bridgeToken || event.source !== frame.contentWindow || event.origin !== expectedOrigin ||
              message?.token !== bridgeToken || event.ports.length !== 1) return;
          const port = event.ports[0];
          if (message.type === 'ether-player-ready') {
            if (pendingSource) {
              port.postMessage({ url: pendingSource });
              pendingSource = '';
              clearTimeout(sourceTimer);
            }
            port.close();
            return;
          }
          if (message.type !== 'ether-player-request') { port.close(); return; }
          try {
            let result;
            const fileNames = Array.isArray(message.files) ? new Set(message.files.map(file => file?.name)) : new Set();
            if (message.action === 'open' && Array.isArray(message.files) && message.files.length <= 65533 &&
                message.files.every(file => file instanceof File && file.name.toLowerCase().endsWith('.mp3')) &&
                Array.isArray(message.aliases) && message.aliases.length <= 131066 &&
                Array.isArray(message.selectedNames) && message.selectedNames.length > 0 &&
                message.selectedNames.length <= message.files.length &&
                new Set(message.selectedNames).size === message.selectedNames.length &&
                message.selectedNames.every(name => typeof name === 'string' && fileNames.has(name)) &&
                (message.about === undefined || (typeof message.about === 'string' && message.about.length <= 5000000)) &&
                message.aliases.every(pair => Array.isArray(pair) && pair.length === 2 &&
                  pair.every(name => typeof name === 'string' && name.length <= 1024))) {
              result = await window.TapeBeta.openEtherFiles(message.files, message.aliases, message.about, message.selectedNames);
              if (result) previewLease = null;
              if (result && overlay.open) closeApp();
            } else if (message.action === 'preview-start' && Number.isSafeInteger(message.id) && message.id > 0) {
              if (!audio) throw new Error('Player audio is unavailable.');
              const resume = Boolean((previewLease?.resume && previewLease.src === audio.src) || (audio.src && !audio.paused));
              previewLease = { id: message.id, resume, src: audio.src };
              if (!audio.paused) audio.pause();
              result = true;
            } else if (message.action === 'preview-end' && Number.isSafeInteger(message.id) && message.id > 0) {
              await endPreview(message.id);
              result = true;
            } else if (message.action === 'archive' && Array.isArray(message.names) &&
                       message.names.length <= 131066 && message.names.every(name => typeof name === 'string' && name.length <= 1024)) {
              result = {
                state: window.TapeBeta.buildEtherArchiveState(message.names),
                background: await window.TapeBeta.utils.bgImageStore.getStrict()
              };
            } else throw new Error('Invalid Ether player request.');
            port.postMessage({ result });
          } catch (error) {
            port.postMessage({ error: error instanceof Error ? error.message : String(error) });
          } finally { port.close(); }
        });
      }
      closeButton.addEventListener('click', closeApp);
      overlay.addEventListener('cancel', (event) => {
        event.preventDefault();
        closeApp();
      });
      overlay.addEventListener('close', () => { if (!overlay.open) opener.focus(); });
    });
    window.addEventListener('keydown', (event) => {
      if (overlays.some(overlay => overlay.open)) event.stopImmediatePropagation();
    }, true);
  });
})();
