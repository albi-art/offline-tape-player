import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, readRepoFile, checkHtmlAssets, registerCorePlayerTests } from './harness.mjs';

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

registerCorePlayerTests(test, 'stable/index.html');
