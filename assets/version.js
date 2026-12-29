// @ts-check
(() => {
  'use strict';

  const match = location.pathname.match(/\/(stable|beta)(?:\/(?:index\.html)?)?$/);
  if (!match) return;
  const useBeta = match[1] === 'beta';
  const launcher = document.getElementById('launcherOverlay');
  if (!launcher) return;

  const bar = document.createElement('div');
  bar.className = 'launcher-ver-bar';
  bar.setAttribute('role', 'group');
  bar.setAttribute('aria-label', 'Player Version');

  try {
    const prefs = JSON.parse(localStorage.getItem('tape_prefs') || '{}');
    if (!prefs || typeof prefs !== 'object' || Array.isArray(prefs)) {
      throw new Error('Invalid player preferences');
    }
    prefs.beta = useBeta;
    localStorage.setItem('tape_prefs', JSON.stringify(prefs));
  } catch (error) {
    console.error('Could not save the selected player version:', error);
    bar.setAttribute('title', 'Could not save the selected version');
    const warning = document.createElement('span');
    warning.setAttribute('role', 'status');
    warning.textContent = 'Could not save version';
    bar.append(warning);
  }

  const switchVersion = (version) => {
    const dir = location.pathname.slice(0, match.index) + '/' + version + '/';
    const target = location.protocol === 'file:' ? dir + 'index.html' : dir;
    location.replace(target + location.search + location.hash);
  };

  for (const version of ['stable', 'beta']) {
    const button = document.createElement('button');
    const active = version === match[1];
    button.type = 'button';
    button.className = 'launcher-mode-btn';
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
    button.textContent = version === 'stable' ? 'Stable' : 'Beta';
    button.addEventListener('click', () => {
      if (active) return;
      switchVersion(version);
    });
    bar.append(button);
  }
  launcher.prepend(bar);

  const infoVerBtn = document.getElementById('infoVersionBtn');
  if (infoVerBtn && infoVerBtn !== launcher) {
    const nextVersion = useBeta ? 'stable' : 'beta';
    const tip = useBeta ? 'Switch to Stable' : 'Switch to Beta';
    infoVerBtn.textContent = `${match[1]} → ${nextVersion}`;
    infoVerBtn.hidden = false;
    infoVerBtn.setAttribute('aria-label', tip);
    infoVerBtn.setAttribute('data-tip', tip);
    infoVerBtn.addEventListener('click', () => switchVersion(nextVersion));
  }
})();
