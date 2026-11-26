/* Case-study page behaviour that the shared shell (../ide.js) doesn't cover:
   remembering the reading language and the screenshot lightbox. The diagram
   is projects/diagram.js. */

/* ===== LANGUAGE ===== */
// These pages are static per language; record which one the visitor is reading
// so the landing page agrees with them on the way back.
(function () {
  const lang = document.documentElement.lang === 'fr' ? 'fr' : 'en';
  try { localStorage.setItem('lang', lang); } catch (_) { /* storage blocked */ }
})();

/* ===== SCREENSHOT LIGHTBOX ===== */
(function () {
  const dialog = document.getElementById('lightbox');
  if (!dialog || typeof dialog.showModal !== 'function') return;
  const img = dialog.querySelector('img');
  const caption = dialog.querySelector('p');

  document.querySelectorAll('[data-zoom]').forEach(btn => {
    btn.addEventListener('click', () => {
      const source = btn.querySelector('img');
      img.src = source.currentSrc || source.src;
      img.alt = source.alt;
      caption.textContent = btn.dataset.zoom;
      dialog.showModal();
    });
  });
  dialog.addEventListener('click', e => {
    if (e.target === dialog || e.target.closest('.lightbox-close')) dialog.close();
  });
})();
