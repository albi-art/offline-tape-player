import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readRepoFile, extractInlineScripts, checkHtmlAssets, loadPlayerModule, registerCorePlayerTests } from './harness.mjs';

test('[beta/index.html] assets and syntax integrity', () => {
  checkHtmlAssets('beta/index.html');
});

test('index.html early redirect routes to beta/ only when tape_prefs.beta === true and preserves query + hash', () => {
  const html = readRepoFile('index.html');
  const [redirectScript] = extractInlineScripts(html);

  const runRedirect = ({ protocol, search = '', hash = '', prefs }) => {
    let redirectedTo = null;
    const ctx = vm.createContext({
      localStorage: { getItem: (k) => (k === 'tape_prefs' ? prefs : null) },
      location: { protocol, search, hash, replace: (url) => { redirectedTo = url; } }
    });
    vm.runInContext(redirectScript, ctx);
    return redirectedTo;
  };

  assert.equal(
    runRedirect({ protocol: 'https:', search: '?x=1', hash: '#s=abc', prefs: JSON.stringify({ beta: true }) }),
    './beta/?x=1#s=abc'
  );
  assert.equal(
    runRedirect({ protocol: 'file:', hash: '#s=xyz', prefs: JSON.stringify({ beta: true }) }),
    './beta/index.html#s=xyz'
  );
  assert.equal(
    runRedirect({ protocol: 'https:', hash: '#s=abc', prefs: JSON.stringify({ beta: false }) }),
    null
  );
  assert.equal(
    runRedirect({ protocol: 'https:', prefs: null }),
    null
  );
  assert.equal(
    runRedirect({ protocol: 'https:', prefs: '{corrupt json' }),
    null
  );
});

registerCorePlayerTests(test, 'beta/index.html');

test('[beta/index.html] cassette reel winding preserves total tape area and moves playhead', () => {
  const { api } = loadPlayerModule('beta/index.html');
  const { rMin, rMax, span } = api.CASSETTE;

  api.renderCassetteTape(0);
  assert.equal(Number(api.el.reelPackL.getAttribute('r')), rMax);
  assert.equal(Number(api.el.reelPackR.getAttribute('r')), rMin);
  assert.equal(Number(api.el.tapePlayed.getAttribute('width')), 0);

  api.renderCassetteTape(0.5);
  const rL50 = Number(api.el.reelPackL.getAttribute('r'));
  const rR50 = Number(api.el.reelPackR.getAttribute('r'));
  assert.ok(Math.abs(rL50 - rR50) < 0.05, 'Reels should have equal radius at 50%');
  const totalArea = rMax * rMax + rMin * rMin;
  assert.ok(Math.abs((rL50 * rL50 + rR50 * rR50) - totalArea) < 0.5, 'Total wound tape area must stay constant');

  api.renderCassetteTape(1);
  assert.equal(Number(api.el.reelPackL.getAttribute('r')), rMin);
  assert.equal(Number(api.el.reelPackR.getAttribute('r')), rMax);
  assert.equal(Number(api.el.tapePlayed.getAttribute('width')), span);
});
