import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { ROOT, readRepoFile, checkHtmlAssets, loadPlayerModule, registerCorePlayerTests } from './harness.mjs';

test('index.html, stable/index.html, sw.js, assets/vendor/qrcode.min.js, and manifest.webmanifest integrity', () => {
  checkHtmlAssets('index.html');
  checkHtmlAssets('stable/index.html');
  checkHtmlAssets('beta/index.html');

  for (const jsRel of ['sw.js', 'assets/vendor/qrcode.min.js', 'beta/js/ui.js', 'beta/js/modes.js', 'beta/js/app.js', 'beta/js/events.js']) {
    assert.doesNotThrow(() => new Function(readRepoFile(jsRel)), `Syntax error in ${jsRel}`);
  }

  const manifest = JSON.parse(readRepoFile('manifest.webmanifest'));
  assert.equal(manifest.display, 'standalone');
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 2);
  for (const icon of manifest.icons) {
    assert.ok(fs.existsSync(path.join(ROOT, icon.src)), `Missing manifest icon: ${icon.src}`);
  }

  const swSrc = readRepoFile('sw.js');
  const shellMatch = swSrc.match(/const APP_SHELL = \[([\s\S]*?)\];/);
  assert.ok(shellMatch, 'APP_SHELL not found in sw.js');
  const shellEntries = [...shellMatch[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  assert.ok(shellEntries.length >= 5);
  for (const entry of shellEntries) {
    const diskPath = entry.endsWith('/') ? path.join(ROOT, entry, 'index.html') : path.join(ROOT, entry);
    assert.ok(fs.existsSync(diskPath), `Missing APP_SHELL entry: ${entry} (${diskPath})`);
  }
});

test('v1/index.html archived snapshot preserves v2 prefs and removes version switcher and SW', () => {
  checkHtmlAssets('v1/index.html');
  const v1Html = readRepoFile('v1/index.html');
  assert.match(v1Html, /const PREFIX = 'tape_';/);
  assert.doesNotMatch(v1Html, /launcherVerBar|data-ver|betaOn|serviceWorker\.register/);
  assert.doesNotMatch(readRepoFile('sw.js'), /\bv1\//);

  const { api, window } = loadPlayerModule('v1/index.html');
  window.localStorage.setItem('tape_prefs', JSON.stringify({ beta: true, clock: true, minimal: true, vol: 0.8 }));
  api.setVolume(0.5, true);
  const saved = JSON.parse(window.localStorage.getItem('tape_prefs'));
  assert.equal(saved.beta, true);
  assert.equal(saved.clock, true);
  assert.equal(saved.minimal, true);
  assert.equal(saved.vol, 0.5);
});

registerCorePlayerTests(test, 'stable/index.html');

test('both player snapshots load the shared, cached version switcher', () => {
  for (const channel of ['stable', 'beta']) {
    const html = readRepoFile(`${channel}/index.html`);
    assert.match(html, /src="\.\.\/assets\/version\.js"/);
  }
  assert.match(readRepoFile('sw.js'), /'\.\/assets\/version\.js'/);
});

for (const channel of ['stable', 'beta']) {
  for (const protocol of ['https:', 'file:']) {
    test(`[${channel}] version switcher detects route, saves preferences and switches on ${protocol}`, () => {
      const makeElement = () => {
        const attrs = new Map();
        const classes = new Set();
        return {
          children: [],
          classList: { toggle: (name, enabled) => enabled ? classes.add(name) : classes.delete(name), contains: (name) => classes.has(name) },
          setAttribute: (name, value) => attrs.set(name, value),
          getAttribute: (name) => attrs.get(name),
          addEventListener(type, fn) { this[type] = fn; },
          append(child) { this.children.push(child); },
          prepend(child) { this.children.unshift(child); }
        };
      };
      const launcher = makeElement();
      const data = new Map([['tape_prefs', JSON.stringify({ vol: 0.42, beta: channel !== 'beta' })]]);
      let destination = null;
      const ctx = vm.createContext({
        console,
        document: { getElementById: () => launcher, createElement: makeElement },
        localStorage: { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) },
        location: { pathname: `/project/${channel}/index.html`, protocol, search: '?x=1', hash: '#s=abc', replace: (url) => { destination = url; } }
      });
      vm.runInContext(readRepoFile('assets/version.js'), ctx);
      assert.deepEqual(JSON.parse(data.get('tape_prefs')), { vol: 0.42, beta: channel === 'beta' });
      const [stable, beta] = launcher.children[0].children;
      assert.equal(stable.classList.contains('active'), channel === 'stable');
      assert.equal(beta.classList.contains('active'), channel === 'beta');
      assert.equal(stable.getAttribute('aria-pressed'), String(channel === 'stable'));
      assert.equal(beta.getAttribute('aria-pressed'), String(channel === 'beta'));
      (channel === 'stable' ? stable : beta).click();
      assert.equal(destination, null);
      (channel === 'stable' ? beta : stable).click();
      assert.equal(destination, `/project/${channel === 'stable' ? 'beta' : 'stable'}/${protocol === 'file:' ? 'index.html' : ''}?x=1#s=abc`);
    });
  }
}

test('version switcher reports storage errors without overwriting invalid preferences', () => {
  const errors = [];
  let written = false;
  const makeElement = () => ({
    children: [],
    classList: { toggle() {} },
    setAttribute() {},
    addEventListener() {},
    append(child) { this.children.push(child); },
    prepend(child) { this.children.unshift(child); }
  });
  const launcher = makeElement();
  const ctx = vm.createContext({
    console: { error: (...args) => errors.push(args) },
    document: { getElementById: () => launcher, createElement: makeElement },
    localStorage: { getItem: () => '{invalid', setItem: () => { written = true; } },
    location: { pathname: '/beta/', protocol: 'https:', search: '', hash: '' }
  });
  vm.runInContext(readRepoFile('assets/version.js'), ctx);
  assert.equal(written, false);
  assert.equal(errors.length, 1);
  assert.equal(launcher.children[0].children[0].textContent, 'Could not save version');
  assert.equal(launcher.children[0].children.length, 3);
});

for (const channel of ['stable', 'beta']) {
  test(`[${channel}] saving player preferences preserves legacy version selection`, () => {
    const { api, window } = loadPlayerModule(`${channel}/index.html`);
    window.localStorage.setItem('tape_prefs', JSON.stringify({ beta: true }));
    const library = window.TapeBeta.library.createLibraryController({
      el: api.el,
      KEYS: { prefs: 'tape_prefs' },
      ALLOWED_EXTS: new Set(),
      MODES: { MODE_NORMAL: 0, MODE_RANDOM_PLUS: 1, MODE_RADIO: 2 },
      state: { curVolume: 0.6 },
      ui: { setTip() {}, showToast() {} },
      clock: { getState: () => ({ analogClockOn: false, calendarOn: false }) }
    });
    library.savePrefs();
    assert.equal(JSON.parse(window.localStorage.getItem('tape_prefs')).beta, true);
  });
}
