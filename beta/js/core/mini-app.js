(() => {
  document.addEventListener('DOMContentLoaded', () => {
    const openButtons = [
      document.getElementById('calculatorOpenBtn'),
      document.getElementById('infoCalculatorBtn'),
      document.getElementById('instrumentCalculatorBtn')
    ];
    const aboutButton = document.getElementById('aboutToggleBtn');
    const menu = document.getElementById('instrumentsMenu');
    const app = document.getElementById('appRoot');
    const sheets = ['aboutSheet', 'playlistSheet', 'hotkeysSheet', 'infoSheet']
      .map((id) => document.getElementById(id)).filter(Boolean);
    const overlay = document.getElementById('calculatorOverlay');
    const frame = document.getElementById('calculatorFrame');
    const closeButton = document.getElementById('calculatorCloseBtn');
    let opener = openButtons[0];
    const setMenuOpen = (open) => {
      menu.classList.toggle('open', open);
      menu.inert = !open;
    };

    document.addEventListener('toggle-instruments', () => setMenuOpen(!menu.classList.contains('open')));
    document.addEventListener('close-instruments', () => setMenuOpen(false));
    document.addEventListener('pointerdown', (event) => {
      if (menu.classList.contains('open') && !menu.contains(event.target) && !aboutButton.contains(event.target)) setMenuOpen(false);
    });
    const observer = new MutationObserver((mutations) => {
      if (mutations.some(({ target }) => target === app
        ? app.classList.contains('ui-hidden')
        : target.classList.contains('open'))) setMenuOpen(false);
    });
    [app, ...sheets].forEach((node) => observer.observe(node, { attributes: true, attributeFilter: ['class'] }));

    openButtons.forEach((button) => {
      button.addEventListener('click', (event) => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        opener = button === openButtons[2] ? aboutButton : button;
        setMenuOpen(false);
        if (!frame.hasAttribute('src')) frame.src = `${button.href}?embedded=1`;
        overlay.showModal();
      });
    });
    const closeApp = () => {
      overlay.close();
      opener.focus();
    };
    closeButton.addEventListener('click', closeApp);
    overlay.addEventListener('cancel', (event) => {
      event.preventDefault();
      closeApp();
    });
    overlay.addEventListener('close', () => { if (!overlay.open) opener.focus(); });
    window.addEventListener('keydown', (event) => {
      if (overlay.open) event.stopImmediatePropagation();
      else if (event.key === 'Escape' && menu.classList.contains('open')) {
        event.preventDefault();
        event.stopImmediatePropagation();
        setMenuOpen(false);
        aboutButton.focus();
      }
    }, true);
  });
})();
