import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readRepoFile } from './harness.mjs';

test('plusminus overlay opens lazily, retains its frame, and restores focus', () => {
  const listeners = new Map();
  const node = (id) => ({
    addEventListener(type, handler) { listeners.set(`${id}:${type}`, handler); }
  });
  const openButton = { ...node('open'), href: 'https://example.test/mini-apps/plusminus.html', focus() { this.focused = true; } };
  const infoButton = { ...node('info'), href: openButton.href, focus() { this.focused = true; } };
  const overlay = {
    ...node('overlay'), open: false,
    showModal() { this.open = true; },
    close() { this.open = false; listeners.get('overlay:close')(); }
  };
  const frame = {
    src: '',
    hasAttribute(name) { return name === 'src' && this.src !== ''; }
  };
  const closeButton = node('close');
  const elements = { calculatorOpenBtn: openButton, infoCalculatorBtn: infoButton, calculatorOverlay: overlay, calculatorFrame: frame, calculatorCloseBtn: closeButton };
  const document = { getElementById: (id) => elements[id], addEventListener(type, handler) { listeners.set(`document:${type}`, handler); } };
  const window = node('window');
  vm.runInNewContext(readRepoFile('beta/js/core/mini-app.js'), { document, window });
  listeners.get('document:DOMContentLoaded')();

  const open = listeners.get('open:click');
  const modified = { button: 0, ctrlKey: true, preventDefault() { this.prevented = true; } };
  open(modified);
  assert.equal(modified.prevented, undefined);
  assert.equal(frame.src, '');

  const click = { button: 0, preventDefault() { this.prevented = true; } };
  open(click);
  assert.equal(click.prevented, true);
  assert.equal(overlay.open, true);
  assert.equal(frame.src, 'https://example.test/mini-apps/plusminus.html?embedded=1');

  const key = { stopImmediatePropagation() { this.stopped = true; } };
  listeners.get('window:keydown')(key);
  assert.equal(key.stopped, true);
  listeners.get('close:click')();
  assert.equal(overlay.open, false);
  assert.equal(openButton.focused, true);

  frame.src = 'retained frame state';
  listeners.get('info:click')({ button: 0, preventDefault() {} });
  assert.equal(frame.src, 'retained frame state');
  listeners.get('close:click')();
  assert.equal(infoButton.focused, true);

  infoButton.focused = false;
  listeners.get('info:click')({ button: 0, preventDefault() {} });
  const cancel = { preventDefault() { this.prevented = true; } };
  listeners.get('overlay:cancel')(cancel);
  assert.equal(cancel.prevented, true);
  assert.equal(overlay.open, false);
  assert.equal(infoButton.focused, true);
});

test('calculator and overlay controller are precached for offline use', () => {
  const sw = readRepoFile('sw.js');
  assert.match(sw, /'\.\/mini-apps\/plusminus\.html'/);
  assert.match(sw, /'\.\/beta\/js\/core\/mini-app\.js'/);
});

test('plusminus name is consistent across the launcher, overlay and standalone app', () => {
  const player = readRepoFile('beta/index.html');
  const app = readRepoFile('mini-apps/plusminus.html');
  assert.match(player, /id="calculatorOpenBtn"[^>]*aria-label="plusminus"[^>]*data-tip="plusminus"/);
  assert.match(player, /id="infoCalculatorBtn"[^>]*aria-label="plusminus"[^>]*data-tip="plusminus"/);
  assert.match(player, /id="calculatorOverlay" aria-label="plusminus"/);
  assert.match(player, /id="calculatorFrame" title="plusminus"/);
  assert.match(player, /id="calculatorCloseBtn" aria-label="Exit plusminus" title="Exit plusminus"/);
  assert.match(app, /<title>plusminus<\/title>/);
  assert.match(app, /<main class="calculator" aria-label="plusminus">/);
});

test('ether frame remains loaded while its overlay is closed', () => {
  const listeners = new Map();
  const node = id => ({ addEventListener(type, handler) { listeners.set(`${id}:${type}`, handler); } });
  const opener = { ...node('open'), href: 'https://example.test/mini-apps/ether.html', focus() {} };
  const overlay = { ...node('overlay'), open: false, showModal() { this.open = true; }, close() { this.open = false; } };
  const frame = { ...node('frame'), src: '', hasAttribute() { return Boolean(this.src); } };
  const elements = { etherOpenBtn: opener, etherOverlay: overlay, etherFrame: frame, etherCloseBtn: node('close') };
  const document = { getElementById: id => elements[id], addEventListener: (type, handler) => listeners.set(`document:${type}`, handler) };
  const window = { ...node('window'), crypto: { getRandomValues: data => data.fill(1) }, location: { protocol: 'https:', origin: 'https://example.test' }, TapeBeta: {} };
  vm.runInNewContext(readRepoFile('beta/js/core/mini-app.js'), { document, window });
  listeners.get('document:DOMContentLoaded')();
  const click = () => listeners.get('open:click')({ button: 0, preventDefault() {} });
  click();
  assert.equal(frame.src, `${opener.href}?embedded=1#bridge=01010101010101010101010101010101`);
  listeners.get('close:click')();
  assert.equal(overlay.open, false);
  frame.src = 'retained state';
  click();
  assert.equal(frame.src, 'retained state');
});

test('holding the launcher Ether icon opens its player library while a click opens the app', () => {
  const listeners = new Map();
  const node = id => ({ id, addEventListener(type, handler) { listeners.set(`${id}:${type}`, handler); } });
  const opener = { ...node('etherOpenBtn'), href: 'https://example.test/ether.html', focus() {} };
  const overlay = { ...node('overlay'), open: false, showModal() { this.open = true; }, close() { this.open = false; } };
  const frame = { ...node('frame'), src: '', hasAttribute() { return Boolean(this.src); } };
  const elements = { etherOpenBtn: opener, etherOverlay: overlay, etherFrame: frame, etherCloseBtn: node('close') };
  const document = { getElementById: id => elements[id], addEventListener: (type, handler) => listeners.set(`document:${type}`, handler) };
  let holdOptions, opened = 0;
  const window = { ...node('window'), crypto: { getRandomValues: data => data.fill(1) }, location: { protocol: 'https:', origin: 'https://example.test' }, TapeBeta: { ui: { bindHoldAction(button, options) { holdOptions = options; } }, openEtherLibrary() { opened++; } } };
  vm.runInNewContext(readRepoFile('beta/js/core/mini-app.js'), { document, window });
  listeners.get('document:DOMContentLoaded')();
  holdOptions.onHold();
  assert.equal(opened, 1);
  assert.equal(overlay.open, false);
  holdOptions.onClick({ button: 0, preventDefault() {} });
  assert.equal(overlay.open, true);
  assert.match(frame.src, /ether\.html\?embedded=1#bridge=/);
});

test('Ether bridge accepts only the expected frame, origin and token', async () => {
  const listeners = new Map();
  const node = id => ({ addEventListener(type, handler) { listeners.set(`${id}:${type}`, handler); } });
  const opener = { ...node('open'), href: 'file:///mini-apps/ether.html', focus() {} };
  const overlay = { ...node('overlay'), open: false, showModal() { this.open = true; }, close() { this.open = false; } };
  const frame = { ...node('frame'), src: '', contentWindow: {}, hasAttribute() { return Boolean(this.src); } };
  const elements = { etherOpenBtn: opener, etherOverlay: overlay, etherFrame: frame, etherCloseBtn: node('close') };
  const document = { getElementById: id => elements[id], addEventListener: (type, handler) => listeners.set(`document:${type}`, handler) };
  let calls = 0;
  class File { constructor(name) { this.name = name; } }
  const window = {
    ...node('window'), crypto: { getRandomValues: data => data.fill(2) }, location: { protocol: 'file:', origin: 'null' },
    TapeBeta: { async openEtherFiles(files, aliases, about, selectedNames) { calls++; assert.equal(files.length, 1); assert.equal(aliases.length, 0); assert.equal(about, '# Radio\n0:00 Song'); assert.equal(selectedNames[0], 'file.mp3'); return true; }, buildEtherArchiveState: () => 'saved-state', utils: { bgImageStore: { getStrict: async () => 'background' } } }
  };
  vm.runInNewContext(readRepoFile('beta/js/core/mini-app.js'), { document, window, File });
  listeners.get('document:DOMContentLoaded')();
  listeners.get('open:click')({ button: 0, preventDefault() {} });
  const send = listeners.get('window:message');
  const responses = [];
  const port = { postMessage: value => responses.push(value), close() {} };
  const message = { type: 'ether-player-request', token: '02'.repeat(16), action: 'open', files: [new File('file.mp3')], aliases: [], selectedNames: ['file.mp3'], about: '# Radio\n0:00 Song' };
  const event = { source: frame.contentWindow, origin: 'null', data: message, ports: [port] };
  await send({ ...event, source: {} });
  await send({ ...event, origin: 'https://evil.example' });
  await send({ ...event, data: { ...message, token: 'wrong' } });
  assert.equal(calls, 0);
  await send(event);
  assert.equal(calls, 1);
  assert.equal(responses[0].result, true);
  assert.equal(overlay.open, false);
  await send({ ...event, data: { ...message, action: 'archive', names: ['record.mp3'] } });
  assert.equal(responses[1].result.state, 'saved-state');
  assert.equal(responses[1].result.background, 'background');
  await send({ ...event, data: { ...message, files: ['not a file'] } });
  assert.match(responses[2].error, /Invalid Ether player request/);
  await send({ ...event, data: { ...message, selectedNames: ['missing.mp3'] } });
  assert.match(responses[3].error, /Invalid Ether player request/);
  overlay.open = true;
  window.TapeBeta.openEtherFiles = async () => false;
  await send(event);
  assert.equal(overlay.open, true);
  assert.equal(responses[4].result, false);
  window.TapeBeta.utils.bgImageStore.getStrict = async () => { throw new Error('Background unavailable'); };
  await send({ ...event, data: { ...message, action: 'archive', names: [] } });
  assert.match(responses[5].error, /Background unavailable/);
});

test('Ether preview pauses and resumes only the player it interrupted', async () => {
  const listeners = new Map();
  const node = id => ({ addEventListener(type, handler) { listeners.set(`${id}:${type}`, handler); } });
  const opener = { ...node('open'), href: 'file:///mini-apps/ether.html', focus() {} };
  const overlay = { ...node('overlay'), open: false, showModal() { this.open = true; }, close() { this.open = false; } };
  const sent = [];
  const frame = { ...node('frame'), src: '', contentWindow: { postMessage: value => sent.push(value) }, hasAttribute() { return Boolean(this.src); } };
  let plays = 0, pauses = 0;
  const audio = {
    ...node('audio'), src: 'blob:one', paused: false,
    pause() { pauses++; this.paused = true; },
    async play() { plays++; this.paused = false; listeners.get('audio:play')(); }
  };
  const elements = { audio, etherOpenBtn: opener, etherOverlay: overlay, etherFrame: frame, etherCloseBtn: node('close') };
  const document = { getElementById: id => elements[id], addEventListener: (type, handler) => listeners.set(`document:${type}`, handler) };
  class File { constructor(name) { this.name = name; } }
  const window = {
    ...node('window'), crypto: { getRandomValues: data => data.fill(4) }, location: { protocol: 'file:', origin: 'null' },
    TapeBeta: { async openEtherFiles() { return true; } }
  };
  vm.runInNewContext(readRepoFile('beta/js/core/mini-app.js'), { document, window, File, console });
  listeners.get('document:DOMContentLoaded')();
  listeners.get('open:click')({ button: 0, preventDefault() {} });
  const results = [];
  const port = { postMessage: value => results.push(value), close() {} };
  const send = async (action, id, extra = {}) => listeners.get('window:message')({
    source: frame.contentWindow, origin: 'null', ports: [port],
    data: { type: 'ether-player-request', token: '04'.repeat(16), action, id, ...extra }
  });

  await send('preview-start', 1);
  assert.equal(audio.paused, true);
  assert.equal(pauses, 1);
  await send('preview-start', 2);
  await send('preview-end', 1);
  assert.equal(plays, 0);
  await send('preview-end', 2);
  assert.equal(plays, 1);
  assert.equal(audio.paused, false);

  audio.paused = true;
  await send('preview-start', 3);
  await send('preview-end', 3);
  assert.equal(plays, 1);

  audio.paused = false;
  await send('preview-start', 4);
  audio.paused = false;
  listeners.get('audio:play')();
  assert.equal(sent.at(-1).type, 'ether-preview-stop');
  assert.equal(sent.at(-1).token, '04'.repeat(16));
  audio.paused = true;
  await send('preview-end', 4);
  assert.equal(plays, 1);

  audio.paused = false;
  await send('preview-start', 5);
  audio.src = 'blob:another-track';
  await send('preview-end', 5);
  assert.equal(plays, 1);

  audio.paused = false;
  await send('preview-start', 6);
  audio.src = 'blob:replaced-while-paused';
  await send('preview-start', 7);
  await send('preview-end', 7);
  assert.equal(plays, 1);

  audio.paused = false;
  await send('preview-start', 8);
  await send('open', 0, { files: [new File('a.mp3')], aliases: [], selectedNames: ['a.mp3'] });
  await send('preview-end', 8);
  assert.equal(plays, 1);
  await send('preview-start', -1);
  assert.match(results.at(-1).error, /Invalid Ether player request/);
});

test('pasted source waits for an authenticated Ether frame before delivery', async () => {
  const listeners = new Map();
  const node = id => ({ addEventListener(type, handler) { listeners.set(`${id}:${type}`, handler); } });
  const opener = { ...node('open'), href: 'https://example.test/ether.html', focus() {} };
  const overlay = { ...node('overlay'), open: false, showModal() { this.open = true; }, close() { this.open = false; } };
  const wakes = [];
  const frame = { ...node('frame'), src: '', contentWindow: { postMessage: (...args) => wakes.push(args) }, hasAttribute() { return Boolean(this.src); } };
  const elements = { etherOpenBtn: opener, etherOverlay: overlay, etherFrame: frame, etherCloseBtn: node('close') };
  const document = { getElementById: id => elements[id], addEventListener: (type, handler) => listeners.set(`document:${type}`, handler) };
  const window = { ...node('window'), crypto: { getRandomValues: data => data.fill(3) }, location: { protocol: 'https:', origin: 'https://example.test' }, TapeBeta: {} };
  vm.runInNewContext(readRepoFile('beta/js/core/mini-app.js'), { document, window, setTimeout, clearTimeout });
  listeners.get('document:DOMContentLoaded')();
  window.TapeBeta.openEtherSource('https://radio.example/live', () => assert.fail('timeout'));
  assert.equal(overlay.open, true);
  assert.equal(wakes[0][0].type, 'ether-player-wake');
  const messages = [];
  const port = { postMessage: value => messages.push(value), close() {} };
  const event = { source: frame.contentWindow, origin: 'https://example.test', data: { type: 'ether-player-ready', token: '03'.repeat(16) }, ports: [port] };
  await listeners.get('window:message')({ ...event, data: { ...event.data, token: 'bad' } });
  assert.equal(messages.length, 0);
  await listeners.get('window:message')(event);
  assert.equal(messages[0].url, 'https://radio.example/live');
});
