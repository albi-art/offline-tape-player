(() => {
  document.addEventListener('DOMContentLoaded', () => {
    const openButtons = [
      document.getElementById('calculatorOpenBtn'),
      document.getElementById('infoCalculatorBtn')
    ];
    const overlay = document.getElementById('calculatorOverlay');
    const frame = document.getElementById('calculatorFrame');
    const closeButton = document.getElementById('calculatorCloseBtn');
    let opener = openButtons[0];
    openButtons.forEach((button) => {
      button.addEventListener('click', (event) => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        opener = button;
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
    }, true);
  });
})();
