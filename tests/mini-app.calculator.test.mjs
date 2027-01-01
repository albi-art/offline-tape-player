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
