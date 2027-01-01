import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readRepoFile } from './harness.mjs';

const html = readRepoFile('mini-apps/calculator.html');
const formatting = html.slice(html.indexOf('  const SIMPLE_FRACTIONS'), html.indexOf('  function formatRange'));
const { compact, shownValue, pctLabel } = vm.runInNewContext(`
  const ERR = 'Error';
  const format = n => String(n);
  const formatClassic = s => s;
  ${formatting}
  ({ compact, shownValue, pctLabel });
`);

test('calculator displays closest simple fractions from 2 up to 10', () => {
  const examples = [
    [2, '2'], [2.2, '2⅕'], [2.25, '2¼'], [2 + 1 / 3, '2⅓'],
    [2.4, '2⅖'], [2.5, '2½'], [2.6, '2⅗'], [2 + 2 / 3, '2⅔'],
    [2.75, '2¾'], [2.8, '2⅘'], [2.3, '≈2⅓'], [4.1, '≈4⅕'],
    [5.6, '5⅗'], [9.99, '≈10'], [-2.3, '≈−2⅓'], [-5.6, '−5⅗']
  ];
  for (const [value, expected] of examples) assert.equal(compact(value), expected, String(value));
  assert.equal(compact(2.1), '≈2⅕', 'midpoints round away from zero');
  assert.equal(compact(-2.1), '≈−2⅕', 'negative midpoints round away from zero');
});

test('fraction displays are parsed for approximation checks', () => {
  for (const n of [2, 2.2, 2.25, 2 + 1 / 3, 2.4, 2.5, 2.6, 2 + 2 / 3, 2.75, 2.8, -2.6]) {
    assert.ok(Math.abs(shownValue(compact(n)) - n) < 1e-12, String(n));
  }
  assert.ok(Math.abs(shownValue(compact(2.3)) - (2 + 1 / 3)) < 1e-12);
  assert.equal(shownValue(compact(-9.99)), -10);
});

test('calculator preserves existing percent and large-number formatting', () => {
  for (const [value, expected] of [[0, '0'], [0.5, '50%'], [0.01, '1%'], [1.2, '+20%'], [-1.5, '−1.5'], [10, '10'], [10.5, '11'], [1100, '1k100']]) {
    assert.equal(compact(value), expected, String(value));
  }
});

test('large compact values use whole lower units and parse mixed suffixes', () => {
  for (const [value, expected, represented] of [
    [1_334_000, '1M334k', 1_334_000],
    [22_223_424, '22M223k', 22_223_000],
    [-22_223_500, '−22M224k', -22_224_000],
    [21_856_256_000, '21B856M', 21_856_000_000],
    [99_999_999, '100M', 100_000_000],
    [1_100, '1k100', 1_100]
  ]) {
    assert.equal(compact(value), expected, String(value));
    assert.equal(shownValue(expected), represented, expected);
  }
});

test('percentages round to whole numbers without changing their underlying value', () => {
  for (const [value, expected] of [
    [0.023, '≈2%'], [0.026, '≈3%'], [0.02, '2%'], [0.005, '≈1%'],
    [0.004, '≈0%'], [-0.023, '≈−2%'], [-0.004, '≈0%'],
    [0.999, '≈1'], [-0.999, '≈−1'], [1.023, '≈+2%'], [1.2, '+20%']
  ]) {
    assert.equal(compact(value), expected, String(value));
  }
  assert.equal(pctLabel(2.3), '≈2%');
  assert.equal(pctLabel(2.3, 1), '≈+2%');
  assert.equal(pctLabel(0.3, -1), '≈−0%');
  assert.equal(pctLabel(2.3, -1, true), '−2.3%');
  assert.equal(shownValue(compact(0.023)), 0.02);
  assert.equal(shownValue(compact(1.023)), 1.02);
});

function createCalculator(random = 0.5) {
  const sound = { contexts: 0, oscillators: [], warnings: [] };
  class AudioContext {
    constructor() { sound.contexts++; this.state = 'running'; this.currentTime = 0; this.destination = {}; }
    createOscillator() {
      const oscillator = { frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {}, start() {}, stop() {} };
      sound.oscillators.push(oscillator);
      return oscillator;
    }
    createGain() { return { gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} }; }
  }
  let nextTimer = 0;
  const timers = new Map();
  const node = () => {
    const listeners = new Map();
    return {
      textContent: '', hidden: false, dataset: {},
      style: { setProperty() {}, removeProperty() {} },
      classList: { add() {}, remove() {}, toggle() {} },
      addEventListener(type, fn) { listeners.set(type, fn); },
      emit(type, event = {}) { listeners.get(type)?.({ preventDefault() {}, stopPropagation() {}, ...event }); },
      querySelector() { return null; },
      setPointerCapture() {}, hasPointerCapture() { return false; }
    };
  };
  const ids = Object.fromEntries(['calculatorExit', 'display', 'hint', 'memChip', 'mpChip', 'undoChip', 'slotLever'].map(id => [id, node()]));
  const zero = node();
  zero.dataset.digit = '0';
  const screen = node(), keys = node(), equals = node(), doc = node();
  doc.getElementById = id => ids[id];
  doc.querySelectorAll = () => [];
  doc.querySelector = selector => ({
    '.screen': screen, '.keys': keys, '[data-action="equals"]': equals, '[data-digit="0"]': zero
  })[selector] || null;
  const window = { AudioContext };
  window.parent = window;
  const math = Object.create(Math);
  math.random = () => random;
  const source = html.match(/<script>([\s\S]*?)<\/script>/)[1].replace(
    '  render();\n})();',
    '  window.getCurrent = () => current;\n  render();\n})();'
  );
  vm.runInNewContext(source, {
    window, document: doc, navigator: {}, location: { search: '' }, URLSearchParams, Math: math,
    setTimeout: fn => { const id = ++nextTimer; timers.set(id, fn); return id; },
    clearTimeout: id => timers.delete(id),
    console: { warn: (...args) => sound.warnings.push(args) }
  });
  const key = value => doc.emit('keydown', { key: value });
  const swipe = (target, dx, dy) => {
    target.emit('pointerdown', { pointerId: 1, pointerType: 'touch', clientX: 100, clientY: 100 });
    target.emit('pointermove', { pointerId: 1, pointerType: 'touch', clientX: 100 + dx, clientY: 100 + dy });
    target.emit('pointerup', { pointerId: 1, pointerType: 'touch', clientX: 100 + dx, clientY: 100 + dy });
  };
  return {
    ids, zero, screen, key, swipe, sound,
    runTimers: () => { for (const [id, fn] of [...timers]) { timers.delete(id); fn(); } },
    current: () => window.getCurrent()
  };
}

test('slot lever draws a three-digit value, supports pending operations and does not double fire', () => {
  const c = createCalculator(0);
  c.swipe(c.ids.slotLever, 0, 30);
  assert.equal(Number(c.current()), 100);
  assert.equal(c.sound.oscillators.length, 6);
  c.ids.slotLever.emit('click', { detail: 1 });
  assert.equal(c.sound.oscillators.length, 6);
  for (const key of ['+', '5', '0']) c.key(key);
  c.ids.slotLever.emit('click', { detail: 0 });
  assert.equal(Number(c.current()), 100);
  c.key('Enter');
  assert.equal(Number(c.current()), 200);
  c.ids.slotLever.emit('click', { detail: 0 });
  c.key('Enter');
  assert.equal(Number(c.current()), 100);
});

test('slot lever handles negative pending numbers, cancellation and maximum result', () => {
  const c = createCalculator(0.999999);
  for (const key of ['1', '0', '*', '-']) c.key(key);
  c.ids.slotLever.emit('pointerdown', { pointerId: 1, pointerType: 'touch', clientY: 100 });
  c.ids.slotLever.emit('pointermove', { pointerId: 1, pointerType: 'touch', clientY: 135 });
  c.ids.slotLever.emit('pointercancel', { pointerId: 1, pointerType: 'touch', clientY: 135 });
  assert.equal(c.sound.oscillators.length, 4);
  c.ids.slotLever.emit('click', { detail: 1 });
  assert.equal(c.sound.oscillators.length, 4);
  c.ids.slotLever.emit('click', { detail: 0 });
  assert.equal(Number(c.current()), -999);
  c.key('Enter');
  assert.equal(Number(c.current()), -9990);
});

test('slot lever replaces percentage entry and preserves subtraction sign semantics', () => {
  const c = createCalculator(0);
  for (const key of ['2', '0', '0', '+', '2', '0', '%']) c.key(key);
  c.ids.slotLever.emit('click', { detail: 0 });
  c.key('Enter');
  assert.equal(Number(c.current()), 300);
  c.key('Escape');
  for (const key of ['2', '0', '0', '-', '+']) c.key(key);
  c.ids.slotLever.emit('click', { detail: 0 });
  c.key('Enter');
  assert.equal(Number(c.current()), 300);
  c.key('Escape');
  c.key('-');
  c.ids.slotLever.emit('click', { detail: 0 });
  assert.equal(Number(c.current()), -100);
});

test('calculator clicks once per digit, including held zero, without sounding operators or gestures', () => {
  const c = createCalculator();
  assert.equal(c.sound.contexts, 0);
  c.key('2');
  c.key('3');
  assert.equal(c.sound.contexts, 1);
  assert.equal(c.sound.oscillators.length, 4);
  c.key('+');
  c.swipe(c.zero, -30, 0);
  c.swipe(c.zero, 30, 0);
  c.swipe(c.zero, 0, -30);
  assert.equal(c.sound.oscillators.length, 4);
  c.zero.emit('pointerdown', { pointerId: 1, pointerType: 'touch', clientX: 100, clientY: 100 });
  c.runTimers();
  c.zero.emit('pointerup', { pointerId: 1, pointerType: 'touch', clientX: 100, clientY: 100 });
  assert.equal(c.sound.oscillators.length, 6);
  assert.deepEqual(c.sound.warnings, []);
});

test('power swipe compounds signed percentages without losing precision', () => {
  const c = createCalculator();
  for (const key of ['1', '0', '%']) c.key(key);
  c.swipe(c.screen, 0, -30);
  assert.equal(c.ids.display.textContent, '+10%');
  c.swipe(c.zero, 0, -30);
  c.key('3');
  c.key('Enter');
  assert.equal(c.ids.display.textContent, '≈+33%');
  assert.equal(Number(c.current()), 1.331);
  for (const key of ['*', '1', '0', '0', 'k', 'Enter']) c.key(key);
  assert.equal(c.ids.display.textContent, '133k');
  assert.equal(Number(c.current()), 133100);
});

test('powers support repeat equals, negative exponents and invalid results', () => {
  const c = createCalculator();
  c.key('2');
  c.swipe(c.zero, 0, -30);
  c.key('3');
  c.key('Enter');
  assert.equal(Number(c.current()), 8);
  c.key('Enter');
  assert.equal(Number(c.current()), 512);
  c.key('Escape');
  for (const key of ['2', '^', '-', '2', 'Enter']) c.key(key);
  assert.equal(Number(c.current()), 0.25);
  c.key('Escape');
  for (const key of ['0', '^', '-', '1', 'Enter']) c.key(key);
  assert.equal(c.ids.display.textContent, 'Error');
  c.key('Escape');
  for (const key of ['1', '0', '^', '9', '9', '9', '*']) c.key(key);
  assert.equal(c.ids.display.textContent, 'Error');
});

test('zero swipes retain percent, double-zero and modulo actions', () => {
  const c = createCalculator();
  c.key('5');
  c.swipe(c.zero, 30, 0);
  assert.equal(Number(c.current()), 500);
  c.swipe(c.zero, -30, 0);
  assert.equal(c.ids.display.textContent, '500%');
  c.key('Escape');
  c.key('7');
  c.swipe(c.zero, 0, 30);
  c.key('3');
  c.key('Enter');
  assert.equal(Number(c.current()), 1);
});

test('empty calculator supports signed percentages and compound growth', () => {
  const c = createCalculator();
  assert.equal(c.ids.display.textContent, '');
  c.key('+');
  assert.equal(c.ids.display.textContent, '+');
  for (const key of ['2', '0', '%']) c.key(key);
  assert.equal(c.ids.display.textContent, '+20%');
  c.swipe(c.zero, 0, -30);
  for (const key of ['3', 'Enter']) c.key(key);
  assert.equal(c.ids.display.textContent, '≈+73%');
  assert.equal(Number(c.current()), 1.728);
  c.key('Escape');
  assert.equal(c.ids.display.textContent, '');
  for (const key of ['-', '2', '0', '%']) c.key(key);
  assert.equal(c.ids.display.textContent, '−20%');
  c.key('^');
  c.key('3');
  c.key('Enter');
  assert.equal(c.ids.display.textContent, '≈51%');
  assert.equal(Number(c.current()), 0.512);
});

test('explicit zero and ordinary signed input remain distinct from empty state', () => {
  const c = createCalculator();
  for (const key of ['0', '+', '2', '0', '%', 'Enter']) c.key(key);
  assert.equal(Number(c.current()), 0);
  assert.equal(c.ids.display.textContent, '0');
  c.key('Escape');
  for (const key of ['-', '2', '0', '+', '5', 'Enter']) c.key(key);
  assert.equal(Number(c.current()), -15);
  c.key('Escape');
  c.swipe(c.screen, 0, -30);
  assert.equal(c.ids.display.textContent, '+');
  c.key('2');
  c.key('Backspace');
  assert.equal(c.ids.display.textContent, '+');
  c.key('Backspace');
  assert.equal(c.ids.display.textContent, '');
  c.key('0');
  assert.equal(c.ids.display.textContent, '0');
});
