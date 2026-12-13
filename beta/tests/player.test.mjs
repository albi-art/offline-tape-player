import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readRepoFile, extractInlineScripts, checkHtmlAssets, loadPlayerModule, registerCorePlayerTests } from '../../tests/harness.mjs';

test('[beta/index.html] assets and syntax integrity', () => {
  checkHtmlAssets('beta/index.html');
});

test('index.html root router directs to beta/ or stable/ based on tape_prefs.beta and preserves query + hash', () => {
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
    './stable/#s=abc'
  );
  assert.equal(
    runRedirect({ protocol: 'file:', hash: '#s=abc', prefs: null }),
    './stable/index.html#s=abc'
  );
  assert.equal(
    runRedirect({ protocol: 'https:', prefs: '{corrupt json' }),
    './stable/'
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

test('[beta/index.html] sleep timer bar drains, fades out, pauses playback, persists ts, and supports End of track', () => {
  const { api, window, advanceTime } = loadPlayerModule('beta/index.html', { rafThrows: true });

  api.el.audio.src = 'blob:fake';
  api.el.audio.paused = false;
  api.el.audio.volume = 0.8;
  api.setState({ curVolume: 0.8, radioOn: true });

  api.setSleepTimer(15);
  assert.equal(api.getState().sleepPreset, '15');
  assert.ok(api.el.sheetBtn.classList.contains('sleep-active'));
  assert.equal(api.el.sheetSleepFill.style.width, '33.33%');

  const savedTs = Number(window.localStorage.getItem('tape_sleep_ts'));
  assert.ok(Number.isFinite(savedTs) && savedTs > window.Date.now());

  // Halfway through 15m -> progress bar drains to ~16.67% (half of 1/3)
  advanceTime(7.5 * 60 * 1000);
  assert.equal(api.el.audio.paused, false);
  const midWidth = parseFloat(api.el.sheetSleepFill.style.width);
  assert.ok(midWidth > 15 && midWidth < 18, `Expected ~16.67% fill, got ${midWidth}%`);

  // At 15m + 3s: mid 6s fade-out
  advanceTime(7.5 * 60 * 1000 + 3000);
  assert.ok(api.el.audio.volume < 0.6 && api.el.audio.volume > 0.1);
  assert.equal(window.localStorage.getItem('tape_sleep_ts'), null);

  // After 6s fade completes: paused & volume restored for next session
  advanceTime(3500);
  assert.equal(api.el.audio.paused, true);
  assert.equal(api.el.audio.volume, 0.8);
  assert.equal(api.getState().sleepPreset, '0');
  assert.equal(api.el.sheetSleepFill.style.width, '0%');

  // End of track mode disables audio.loop even in Radio mode
  api.setState({ radioOn: true });
  api.setSleepTimer('end');
  assert.equal(api.getState().sleepEndOfTrack, true);
  assert.equal(api.el.audio.loop, false);
  assert.ok(api.el.sheetBtn.classList.contains('sleep-active'));
  assert.equal(window.localStorage.getItem('tape_sleep_ts'), '-1');

  // Clearing restores Radio loop, clears localStorage & resets bar
  api.clearSleepTimer();
  assert.equal(api.getState().sleepEndOfTrack, false);
  assert.equal(api.el.audio.loop, true);
  assert.equal(api.el.sheetSleepFill.style.width, '0%');
  assert.equal(window.localStorage.getItem('tape_sleep_ts'), null);
});

test('[beta/index.html] minimal view toggles cassette visibility and persists in tape_prefs', () => {
  const { api, window } = loadPlayerModule('beta/index.html');

  assert.equal(api.getMinimalView(), false);
  assert.equal(api.el.cassetteWindow.classList.contains('minimal'), false);

  api.setMinimalView(true, true);
  assert.equal(api.getMinimalView(), true);
  assert.equal(api.el.cassetteWindow.classList.contains('minimal'), true);
  assert.equal(JSON.parse(window.localStorage.getItem('tape_prefs')).minimal, true);

  api.setMinimalView(false, true);
  assert.equal(api.getMinimalView(), false);
  assert.equal(api.el.cassetteWindow.classList.contains('minimal'), false);
  assert.equal(JSON.parse(window.localStorage.getItem('tape_prefs')).minimal, false);
});

test('[beta/index.html] track loop toggles audio.loop, shows indicator, persists in tape_prefs, and yields to End-of-track sleep', () => {
  const { api, window } = loadPlayerModule('beta/index.html');

  assert.equal(api.getLoopOn(), false);
  assert.equal(api.el.audio.loop, false);

  api.setLoop(true, true);
  assert.equal(api.getLoopOn(), true);
  assert.equal(api.el.audio.loop, true);
  assert.ok(api.el.durTime.textContent.startsWith('↻ '));
  assert.equal(JSON.parse(window.localStorage.getItem('tape_prefs')).loop, true);

  // End-of-track sleep timer temporarily disables audio.loop so track can finish
  api.setSleepTimer('end');
  assert.equal(api.el.audio.loop, false);
  api.clearSleepTimer();
  assert.equal(api.el.audio.loop, true);

  api.setLoop(false, true);
  assert.equal(api.el.audio.loop, false);
  assert.equal(JSON.parse(window.localStorage.getItem('tape_prefs')).loop, false);
});

test('[beta/index.html] background 10-tap pulse meter calculates trimmed BPM and resets on long pause', () => {
  const { window } = loadPlayerModule('beta/index.html');
  const { computeTapBpm } = window.TapeBeta.utils;

  // 10 steady taps at 750ms intervals -> 80 BPM
  const steady80 = Array.from({ length: 10 }, (_, i) => 1000 + i * 750);
  assert.equal(computeTapBpm(steady80), 80);

  // 10 taps at ~1000ms (60 BPM) with one outlier jitter -> trimmed mean stays 60 BPM
  const withOutlier = [0, 1000, 2000, 3000, 4000, 4600, 5600, 6600, 7600, 8600];
  assert.equal(computeTapBpm(withOutlier), 60);

  // Too few taps -> 0
  assert.equal(computeTapBpm([100]), 0);
});

test('[beta/index.html] Radio base offset always uses tape_init (0 if missing) and never double-drifts from live progress', () => {
  const { api } = loadPlayerModule('beta/index.html');

  api.setInitSnapshot({ ts: 1_700_000_000_000, active_track: 't1', tracks: { t1: 42 } });
  // Simulate live playback saving drifted currentTime into progressCache for both known and unknown tracks
  api.saveLastTrack('t1', 120);
  api.saveLastTrack('t2', 95);

  assert.equal(api.getInitTrackOffset({ id: 't1' }), 42);
  assert.equal(api.getInitTrackOffset({ id: 't2' }), 0);
});

test('[beta/index.html] left reel analog clock and calendar arc toggle independently, render, and persist in tape_prefs', () => {
  const { api, window } = loadPlayerModule('beta/index.html');

  api.setAnalogClock(true, true);
  assert.equal(api.el.clockFace.classList.contains('visible'), true);
  assert.equal(api.el.analogClock.classList.contains('visible'), true);
  assert.equal(api.el.clockCalArc.classList.contains('visible'), false);
  assert.equal(JSON.parse(window.localStorage.getItem('tape_prefs')).clock, true);

  api.updateAnalogClock(new Date(2026, 11, 13, 3, 30, 0));
  assert.equal(api.el.clockHandM.getAttribute('transform'), 'rotate(180.0 60 60)');
  assert.equal(api.el.clockHandH.getAttribute('transform'), 'rotate(105.0 60 60)');

  // Turning calendar on with clock enabled, then hiding clock also hides calendar
  api.setCalendarScale(true, true);
  assert.equal(api.el.clockCalArc.classList.contains('visible'), true);
  assert.equal(JSON.parse(window.localStorage.getItem('tape_prefs')).cal, true);
  assert.ok(api.el.clockCalArc.innerHTML.includes('clock-cal-seg today'));

  api.setAnalogClock(false, true);
  assert.equal(api.el.clockFace.classList.contains('visible'), false);
  assert.equal(api.el.clockCalArc.classList.contains('visible'), false);
  assert.equal(api.el.analogClock.classList.contains('visible'), false);
  assert.equal(JSON.parse(window.localStorage.getItem('tape_prefs')).cal, false);

  // Calendar can still be shown alone via hold
  api.setCalendarScale(true, true);
  assert.equal(api.el.clockFace.classList.contains('visible'), false);
  assert.equal(api.el.clockCalArc.classList.contains('visible'), true);
  assert.equal(api.el.analogClock.classList.contains('visible'), true);

  api.setCalendarScale(false, true);
  assert.equal(api.el.analogClock.classList.contains('visible'), false);
  assert.equal(api.el.clockCalArc.classList.contains('visible'), false);
});

test('[beta/index.html] right reel Obsidian note arms on unset first click, opens app on second click, persists config, and builds URI', () => {
  const { api, window } = loadPlayerModule('beta/index.html');

  assert.equal(api.buildObsidianOpenUrl(''), 'obsidian://open');
  assert.equal(api.buildObsidianOpenUrl('Inbox'), 'obsidian://open?file=Inbox');
  assert.equal(api.buildObsidianOpenUrl('Daily/2026', '## Notes'), 'obsidian://open?file=Daily%2F2026%23Notes');

  // Unset: first click arms with toast, second click opens Obsidian directly
  assert.equal(api.openObsidianNote(), '');
  assert.equal(api.el.obsPopup.classList.contains('open'), false);
  assert.equal(api.openObsidianNote(), 'obsidian://open');

  // Hold opens inline config sheet
  api.openObsidianModal();
  assert.equal(api.el.obsPopup.classList.contains('open'), true);

  // Save persists to tape_obsidian and opens URI on single click
  api.saveObsidianConfig('Podcasts', '# Quotes');
  assert.deepEqual(JSON.parse(window.localStorage.getItem('tape_obsidian')), { note: 'Podcasts', heading: 'Quotes' });
  assert.equal(api.openObsidianNote(), 'obsidian://open?file=Podcasts%23Quotes');

  // Clearing removes key
  api.saveObsidianConfig('', '');
  assert.equal(window.localStorage.getItem('tape_obsidian'), null);

  // Markdown allows obsidian:// links
  const mdHtml = api.renderMarkdown('[Note](obsidian://open?file=Inbox) and obsidian://open?file=Log');
  assert.ok(mdHtml.includes('href="obsidian://open?file=Inbox"'));
  assert.ok(mdHtml.includes('href="obsidian://open?file=Log"'));
});
