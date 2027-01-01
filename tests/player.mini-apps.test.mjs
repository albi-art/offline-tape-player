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
