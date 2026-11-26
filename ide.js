/* Workspace shell shared by the landing page and the case-study pages:
   theme toggle, explorer (collapsible sidebar / mobile drawer), active-file
   scroll spy and the Ctrl/Cmd+K command palette.

   Strings follow <html lang>, which i18n.js updates on the landing page and
   which is fixed per language on the case-study pages. */
(function () {
  'use strict';

  const STRINGS = {
    en: {
      go: 'Go to', cases: 'Case studies', actions: 'Actions',
      theme: 'Toggle light / dark theme', lang: 'Passer en français', cv: 'Download CV',
      chat: 'Open the AI assistant', email: 'Copy email address', github: 'Open GitHub',
      home: 'Back to the portfolio', empty: 'No results',
      light: 'Switch to light mode', dark: 'Switch to dark mode',
    },
    fr: {
      go: 'Aller à', cases: 'Études de cas', actions: 'Actions',
      theme: 'Basculer le thème clair / sombre', lang: 'Switch to English', cv: 'Télécharger le CV',
      chat: 'Ouvrir l’assistant IA', email: 'Copier l’adresse e-mail', github: 'Ouvrir GitHub',
      home: 'Retour au portfolio', empty: 'Aucun résultat',
      light: 'Passer en mode clair', dark: 'Passer en mode sombre',
    },
  };
  const L = () => STRINGS[document.documentElement.lang === 'fr' ? 'fr' : 'en'];
  const store = {
    get(key) { try { return localStorage.getItem(key); } catch (_) { return null; } },
    set(key, value) { try { localStorage.setItem(key, value); } catch (_) { /* storage blocked */ } },
  };

  /* ===== THEME ===== */
  // Dark is the default. An inline script at the top of <body> has already
  // applied it before first paint; only an explicit "light" choice opts out.
  (function () {
    const btn = document.getElementById('themeToggle');
    const DARK = 'dark';
    document.body.classList.toggle(DARK, store.get('theme') !== 'light');

    const label = () => {
      if (!btn) return;
      btn.setAttribute('aria-label', document.body.classList.contains(DARK) ? L().light : L().dark);
    };
    label();
    document.addEventListener('langchange', label);

    window.toggleTheme = () => {
      document.body.classList.toggle(DARK);
      const isDark = document.body.classList.contains(DARK);
      store.set('theme', isDark ? DARK : 'light');
      label();
      document.dispatchEvent(new CustomEvent('themechange', { detail: { dark: isDark } }));
    };
    if (btn) btn.addEventListener('click', window.toggleTheme);
  })();

  /* ===== EXPLORER ===== */
  // Wide screens: the activity bar's Explorer button collapses the sidebar and
  // the choice is remembered. Narrow screens: the sidebar is a drawer opened
  // from the title bar.
  (function () {
    const body = document.body;
    const toggle = document.getElementById('explorerToggle');
    const menu = document.getElementById('hamburger');
    const sidebar = document.getElementById('sidebar');
    const backdrop = document.getElementById('sbBackdrop');
    const narrow = window.matchMedia('(max-width: 900px)');
    if (!sidebar) return;

    function syncToggle() {
      const open = !body.classList.contains('sb-collapsed');
      if (!toggle) return;
      toggle.classList.toggle('is-active', open);
      toggle.setAttribute('aria-pressed', String(open));
    }
    syncToggle();

    if (toggle) {
      toggle.addEventListener('click', () => {
        body.classList.toggle('sb-collapsed');
        store.set('explorer', body.classList.contains('sb-collapsed') ? 'closed' : 'open');
        syncToggle();
      });
    }

    function setDrawer(open) {
      body.classList.toggle('sb-open', open);
      if (backdrop) backdrop.hidden = !open;
      if (menu) menu.setAttribute('aria-expanded', String(open));
    }
    if (menu) {
      menu.setAttribute('aria-expanded', 'false');
      menu.addEventListener('click', () => setDrawer(!body.classList.contains('sb-open')));
    }
    if (backdrop) backdrop.addEventListener('click', () => setDrawer(false));
    sidebar.addEventListener('click', e => {
      if (narrow.matches && e.target.closest('a')) setDrawer(false);
    });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && body.classList.contains('sb-open')) setDrawer(false);
    });
  })();

  /* ===== ACTIVE FILE (scroll spy) ===== */
  // The document in view becomes the active tab, the highlighted explorer
  // entry, the breadcrumb and the status-bar file name.
  (function () {
    const docs = Array.from(document.querySelectorAll('.doc[id]'));
    const tabs = Array.from(document.querySelectorAll('#tabs .tab'));
    const tree = Array.from(document.querySelectorAll('#navLinks a'));
    const tabsRow = document.getElementById('tabs');
    const crumb = document.getElementById('crumbFile');
    const sbarFile = document.getElementById('sbarFile');
    if (!docs.length) return;

    let current = '';
    let ticking = false;
    const offset = () => parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 120;

    function update() {
      ticking = false;
      const line = window.scrollY + offset() + 40;
      let active = docs[0];
      for (const doc of docs) if (doc.offsetTop <= line) active = doc;
      // At the very bottom the last document wins even if it is short.
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) active = docs[docs.length - 1];
      if (active.id === current) return;
      current = active.id;

      const hash = '#' + current;
      tabs.forEach(tab => tab.classList.toggle('is-active', tab.getAttribute('href') === hash));
      tree.forEach(a => a.classList.toggle('active', a.getAttribute('href') === hash));
      const file = active.dataset.file || current;
      if (crumb) crumb.textContent = file;
      if (sbarFile) sbarFile.textContent = file;

      // keep the active tab visible when the tab strip overflows
      const tab = tabs.find(el => el.classList.contains('is-active'));
      if (tab && tabsRow && tabsRow.scrollWidth > tabsRow.clientWidth) {
        const left = tab.offsetLeft - 24;
        const right = tab.offsetLeft + tab.offsetWidth + 24 - tabsRow.clientWidth;
        if (tabsRow.scrollLeft > left) tabsRow.scrollLeft = left;
        else if (tabsRow.scrollLeft < right) tabsRow.scrollLeft = right;
      }
    }

    window.addEventListener('scroll', () => {
      if (!ticking) { ticking = true; requestAnimationFrame(update); }
    }, { passive: true });
    window.addEventListener('resize', update);
    update();
  })();

  /* ===== COMMAND PALETTE ===== */
  // Ctrl/Cmd+K (or "/") opens a searchable list of the page's files, every
  // case study and a few actions. Built fresh on each open so it follows the
  // current language.
  (function () {
    const palette = document.getElementById('palette');
    const input = document.getElementById('paletteInput');
    const list = document.getElementById('paletteList');
    if (!palette || !input || !list) return;

    let items = [];
    let shown = [];
    let index = 0;
    let lastFocus = null;

    const glyphOf = el => Array.from(el.classList).find(c => c.startsWith('fi-')) || 'fi-txt';
    const click = selector => { const el = document.querySelector(selector); if (el) el.click(); };

    function build() {
      const s = L();
      const go = Array.from(document.querySelectorAll('#tabs .tab')).map(tab => {
        const hash = tab.getAttribute('href');
        const title = hash && hash.startsWith('#') ? document.querySelector(`${hash} .section-title, ${hash} h1`) : null;
        return {
          group: s.go, glyph: glyphOf(tab), label: tab.textContent.trim(),
          hint: title ? title.textContent.replace(/^#\s*/, '').trim() : '',
          run: () => { location.hash = hash; },
        };
      });
      const cases = Array.from(document.querySelectorAll('#sidebar a[data-case]')).map(a => ({
        group: s.cases, glyph: glyphOf(a), label: a.title || a.textContent.trim(),
        hint: a.textContent.trim(), run: () => { location.href = a.href; },
      }));
      const actions = [];
      const home = document.querySelector('[data-home]');
      if (home) actions.push({ label: s.home, glyph: 'fi-md', run: () => { location.href = home.href; } });
      actions.push(
        { label: s.theme, glyph: 'fi-txt', run: () => window.toggleTheme && window.toggleTheme() },
        { label: s.lang, glyph: 'fi-txt', run: () => click('.lang-btn:not(.active)') },
        { label: s.cv, glyph: 'fi-pdf', run: () => click('a.cv-link') },
      );
      if (window.toggleAssistant) actions.push({ label: s.chat, glyph: 'fi-txt', run: () => window.toggleAssistant(true) });
      actions.push(
        { label: s.email, glyph: 'fi-mail', hint: 'Benromdhane.Aziz@esprit.tn',
          run: () => navigator.clipboard && navigator.clipboard.writeText('Benromdhane.Aziz@esprit.tn') },
        { label: s.github, glyph: 'fi-link', hint: 'github.com/benromdhaneaziz',
          run: () => window.open('https://github.com/benromdhaneaziz', '_blank', 'noopener') },
      );
      items = [...go, ...cases, ...actions.map(a => Object.assign({ group: s.actions, hint: '' }, a))];
    }

    function render() {
      const words = input.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
      shown = items.filter(it => words.every(w => `${it.label} ${it.hint}`.toLowerCase().includes(w)));
      index = Math.min(index, Math.max(0, shown.length - 1));
      list.innerHTML = '';
      if (!shown.length) {
        const li = document.createElement('li');
        li.className = 'palette-empty';
        li.textContent = L().empty;
        list.appendChild(li);
        return;
      }
      let group = '';
      shown.forEach((it, i) => {
        if (it.group !== group) {
          group = it.group;
          const head = document.createElement('li');
          head.className = 'palette-group';
          head.setAttribute('role', 'presentation');
          head.textContent = group;
          list.appendChild(head);
        }
        const li = document.createElement('li');
        li.className = 'palette-item' + (i === index ? ' is-active' : '');
        li.id = 'pal-' + i;
        li.setAttribute('role', 'option');
        li.setAttribute('aria-selected', String(i === index));
        const glyph = document.createElement('span');
        glyph.className = 'fi ' + it.glyph;
        const label = document.createElement('span');
        label.className = 'pi-label';
        label.textContent = it.label;
        const hint = document.createElement('span');
        hint.className = 'pi-hint';
        hint.textContent = it.hint || '';
        li.append(glyph, label, hint);
        li.addEventListener('mousemove', () => { if (index !== i) { index = i; highlight(); } });
        li.addEventListener('click', () => run(i));
        list.appendChild(li);
      });
      input.setAttribute('aria-activedescendant', 'pal-' + index);
    }

    function highlight() {
      list.querySelectorAll('.palette-item').forEach(li => {
        const on = li.id === 'pal-' + index;
        li.classList.toggle('is-active', on);
        li.setAttribute('aria-selected', String(on));
        if (on) li.scrollIntoView({ block: 'nearest' });
      });
      input.setAttribute('aria-activedescendant', 'pal-' + index);
    }

    function run(i) {
      const it = shown[i];
      close();
      if (it) it.run();
    }

    function open() {
      if (!palette.hidden) return;
      lastFocus = document.activeElement;
      build();
      input.value = '';
      index = 0;
      palette.hidden = false;
      render();
      input.focus();
    }

    function close() {
      if (palette.hidden) return;
      palette.hidden = true;
      if (lastFocus && lastFocus.focus) lastFocus.focus();
    }
    window.openPalette = open;

    input.addEventListener('input', () => { index = 0; render(); });
    input.addEventListener('keydown', e => {
      const n = Math.max(1, shown.length);
      if (e.key === 'ArrowDown') { e.preventDefault(); index = (index + 1) % n; highlight(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); index = (index - 1 + n) % n; highlight(); }
      else if (e.key === 'Enter') { e.preventDefault(); run(index); }
      else if (e.key === 'Escape') { e.preventDefault(); close(); }
    });
    palette.addEventListener('mousedown', e => { if (e.target === palette) close(); });

    document.addEventListener('keydown', e => {
      const el = document.activeElement;
      const typing = el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable);
      if ((e.key === 'k' || e.key === 'K') && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        if (palette.hidden) open(); else close();
      } else if (e.key === '/' && !typing && palette.hidden) {
        e.preventDefault();
        open();
      }
    });

    const openBtn = document.getElementById('paletteOpen');
    if (openBtn) openBtn.addEventListener('click', open);
  })();

  /* ===== ACTIVITY / STATUS BAR ACTIONS ===== */
  document.addEventListener('click', e => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    if (btn.dataset.action === 'palette' && window.openPalette) window.openPalette();
    if (btn.dataset.action === 'chat' && window.toggleAssistant) window.toggleAssistant();
  });

  /* ===== FOOTER YEAR ===== */
  const year = document.getElementById('footerYear');
  if (year) year.textContent = String(new Date().getFullYear());
})();
