import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readRepoFile } from './harness.mjs';

test('calculator overlay opens lazily, retains its frame, and restores focus', () => {
  const listeners = new Map();
  const node = (id) => ({
    addEventListener(type, handler) { listeners.set(`${id}:${type}`, handler); }
  });
  const openButton = { ...node('open'), href: 'https://example.test/mini-apps/calculator.html', focus() { this.focused = true; } };
  const infoButton = { ...node('info'), href: openButton.href, focus() { this.focused = true; } };
  const instrumentButton = { ...node('instrument'), href: openButton.href };
  const aboutButton = { ...node('about'), contains(target) { return target === this; }, focus() { this.focused = true; } };
  const classes = new Set();
  const menu = {
    classList: {
      contains: (name) => classes.has(name),
      toggle(name, on) { if (on) classes.add(name); else classes.delete(name); }
    },
    contains(target) { return target === instrumentButton; },
    inert: true
  };
  let uiHidden = false;
  const app = { classList: { contains: (name) => name === 'ui-hidden' && uiHidden } };
  let sheetOpen = false;
  const sheet = { classList: { contains: (name) => name === 'open' && sheetOpen } };
  let onMutation;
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
  const elements = { calculatorOpenBtn: openButton, infoCalculatorBtn: infoButton, instrumentCalculatorBtn: instrumentButton, aboutToggleBtn: aboutButton, instrumentsMenu: menu, appRoot: app, infoSheet: sheet, calculatorOverlay: overlay, calculatorFrame: frame, calculatorCloseBtn: closeButton };
  const document = { getElementById: (id) => elements[id], addEventListener(type, handler) { listeners.set(`document:${type}`, handler); } };
  const window = node('window');
  vm.runInNewContext(readRepoFile('beta/js/core/mini-app.js'), { document, window, MutationObserver: class {
    constructor(callback) { onMutation = callback; }
    observe() {}
  } });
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
  assert.equal(frame.src, 'https://example.test/mini-apps/calculator.html?embedded=1');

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

  listeners.get('document:toggle-instruments')();
  assert.equal(classes.has('open'), true);
  assert.equal(menu.inert, false);
  listeners.get('document:toggle-instruments')();
  assert.equal(classes.has('open'), false);
  listeners.get('document:toggle-instruments')();
  listeners.get('document:pointerdown')({ target: {} });
  assert.equal(menu.inert, true);
  listeners.get('document:toggle-instruments')();
  listeners.get('instrument:click')({ button: 0, preventDefault() {} });
  assert.equal(menu.inert, true);
  listeners.get('close:click')();
  assert.equal(aboutButton.focused, true);
  listeners.get('document:toggle-instruments')();
  const escape = { key: 'Escape', preventDefault() { this.prevented = true; }, stopImmediatePropagation() { this.stopped = true; } };
  listeners.get('window:keydown')(escape);
  assert.equal(escape.prevented, true);
  assert.equal(menu.inert, true);

  listeners.get('document:toggle-instruments')();
  uiHidden = true;
  onMutation([{ target: app }]);
  assert.equal(menu.inert, true);
  uiHidden = false;
  listeners.get('document:toggle-instruments')();
  sheetOpen = true;
  onMutation([{ target: sheet }]);
  assert.equal(menu.inert, true);
  listeners.get('document:toggle-instruments')();
  listeners.get('instrument:click')({ button: 0, preventDefault() {} });
  const cancel = { preventDefault() { this.prevented = true; } };
  listeners.get('overlay:cancel')(cancel);
  assert.equal(cancel.prevented, true);
  assert.equal(overlay.open, false);
  assert.equal(aboutButton.focused, true);
});

test('calculator and overlay controller are precached for offline use', () => {
  const sw = readRepoFile('sw.js');
  assert.match(sw, /'\.\/mini-apps\/calculator\.html'/);
  assert.match(sw, /'\.\/beta\/js\/core\/mini-app\.js'/);
});
