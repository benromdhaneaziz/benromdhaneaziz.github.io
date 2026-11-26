/* Landing page behaviour: typed role, project filters, contact form, AI
   assistant, card effects. The workspace shell (theme, explorer, tabs, command
   palette) lives in ide.js, translations in i18n.js (window.T) and the network
   animation in neural.js. */

const t = (id, en) => (window.T ? window.T(id, en) : en);
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ===== TYPED ROLE ===== */
(function () {
  const typedEl = document.getElementById('typedText');
  if (!typedEl) return;

  const EN_PHRASES = [
    'AI & Backend Engineer @ Worldsoft',
    'Multi-Agent AI Systems Builder',
    'LLM Pipelines · RAG · Voice Agents',
    'FastAPI + LangGraph Developer',
    'Data Science Engineer — ESPRIT Graduate',
    'Python · Java · C# Developer',
  ];
  let phrases = EN_PHRASES.map((en, i) => t('type.' + i, en));
  let phraseIndex = 0;
  let charIndex = 0;
  let isDeleting = false;

  // Switching language mid-phrase would type French into an English word, so
  // the current phrase restarts from scratch.
  document.addEventListener('langchange', () => {
    phrases = EN_PHRASES.map((en, i) => t('type.' + i, en));
    if (reducedMotion) {
      typedEl.textContent = phrases[0];
      return;
    }
    charIndex = 0;
    isDeleting = false;
  });

  if (reducedMotion) {
    typedEl.textContent = phrases[0];
    return;
  }

  function typeEffect() {
    const phrase = phrases[phraseIndex];
    let delay;
    if (isDeleting) {
      charIndex--;
      delay = 35;
    } else {
      charIndex++;
      delay = 70;
    }
    typedEl.textContent = phrase.slice(0, charIndex);

    if (!isDeleting && charIndex >= phrase.length) {
      delay = 1900;
      isDeleting = true;
    } else if (isDeleting && charIndex <= 0) {
      isDeleting = false;
      phraseIndex = (phraseIndex + 1) % phrases.length;
      delay = 320;
    }
    setTimeout(typeEffect, delay);
  }
  typeEffect();
})();

/* ===== PROJECT CARDS: reveal on scroll ===== */
const revealCard = (() => {
  const observer = new IntersectionObserver(
    entries => {
      entries.forEach((entry, i) => {
        if (!entry.isIntersecting) return;
        setTimeout(() => entry.target.classList.add('visible'), i * 60);
        observer.unobserve(entry.target);
      });
    },
    { threshold: 0.08 }
  );
  document.querySelectorAll('.project-card').forEach(card => observer.observe(card));
  return card => observer.observe(card);
})();

/* ===== PROJECT FILTERS (type + domain + free text) ===== */
(function () {
  const bar = document.getElementById('projectsFilter');
  const grid = document.getElementById('projectsGrid');
  const empty = document.getElementById('filterEmpty');
  const reset = document.getElementById('filterReset');
  const search = document.getElementById('projectSearch');
  if (!bar || !grid) return;

  const cards = Array.from(grid.querySelectorAll('.project-card'));
  const buttons = Array.from(bar.querySelectorAll('.filter-btn'));
  const active = { type: 'all', cat: 'all', q: '' };

  const matchesAxis = (card, axis, value) =>
    value === 'all' ||
    (axis === 'type'
      ? card.dataset.type === value
      : (card.dataset.cat || '').split(' ').includes(value));

  // Every word typed must appear somewhere in the card (title, text, stack…).
  const matchesQuery = card => {
    if (!active.q) return true;
    const text = card.textContent.toLowerCase();
    return active.q.split(/\s+/).every(word => text.includes(word));
  };

  const visibleWith = (type, cat) =>
    cards.filter(c => matchesAxis(c, 'type', type) && matchesAxis(c, 'cat', cat) && matchesQuery(c));

  // Counts are relative to the other filters, so a button never promises
  // results the combination cannot deliver.
  function refreshCounts() {
    buttons.forEach(btn => {
      const { axis, filter } = btn.dataset;
      const n = axis === 'type'
        ? visibleWith(filter, active.cat).length
        : visibleWith(active.type, filter).length;

      let label = btn.querySelector('.count');
      if (!label) {
        label = document.createElement('span');
        label.className = 'count';
        btn.appendChild(label);
      }
      label.textContent = n;
      btn.classList.toggle('is-empty', n === 0);
    });
  }

  function apply() {
    let shown = 0;
    cards.forEach(card => {
      const show = matchesAxis(card, 'type', active.type) && matchesAxis(card, 'cat', active.cat) && matchesQuery(card);
      card.classList.toggle('hidden', !show);
      if (show) {
        shown++;
        // A card revealed by a filter change may never have crossed the observer.
        if (!card.classList.contains('visible')) revealCard(card);
      }
    });
    if (empty) empty.hidden = shown > 0;
    refreshCounts();
  }

  bar.addEventListener('click', e => {
    const btn = e.target.closest('.filter-btn');
    if (btn) {
      const { axis, filter } = btn.dataset;
      active[axis] = filter;
      buttons
        .filter(b => b.dataset.axis === axis)
        .forEach(b => b.classList.toggle('active', b === btn));
      apply();
      return;
    }
    if (reset && e.target === reset) {
      active.type = 'all';
      active.cat = 'all';
      active.q = '';
      if (search) search.value = '';
      buttons.forEach(b => b.classList.toggle('active', b.dataset.filter === 'all'));
      apply();
    }
  });

  if (search) {
    search.addEventListener('input', () => {
      active.q = search.value.trim().toLowerCase();
      apply();
    });
  }

  // Counts are numbers inside translated buttons; re-add them after a language switch.
  document.addEventListener('langchange', apply);
  apply();
})();

/* ===== CONTACT FORM ===== */
(function () {
  const contactForm = document.getElementById('contactForm');
  const formNote = document.getElementById('formNote');
  const submitBtn = document.getElementById('contactSubmit');
  if (!contactForm || !formNote) return;

  const EMAIL = 'Benromdhane.Aziz@esprit.tn';

  function note(text, kind) {
    formNote.textContent = text;
    formNote.className = 'form-note' + (kind ? ' ' + kind : '');
  }

  function mailtoFallback(name, email, message) {
    const subject = encodeURIComponent(`Portfolio contact from ${name}`);
    const body = encodeURIComponent(`Name: ${name}\nEmail: ${email}\n\n${message}`);
    window.location.href = `mailto:${EMAIL}?subject=${subject}&body=${body}`;
  }

  contactForm.addEventListener('submit', async e => {
    e.preventDefault();

    const name = document.getElementById('name');
    const email = document.getElementById('email');
    const message = document.getElementById('message');
    const company = document.getElementById('company');
    let valid = true;

    [name, email, message].forEach(field => field.classList.remove('error'));

    if (!name.value.trim()) { name.classList.add('error'); valid = false; }
    if (!email.value.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value)) {
      email.classList.add('error'); valid = false;
    }
    if (!message.value.trim()) { message.classList.add('error'); valid = false; }

    if (!valid) {
      note(t('form.invalid', 'Please fill in all fields correctly.'), 'error-msg');
      return;
    }

    const payload = {
      name: name.value.trim(),
      email: email.value.trim(),
      message: message.value.trim(),
      company: company ? company.value : '',
    };

    if (submitBtn) { submitBtn.disabled = true; submitBtn.classList.add('is-loading'); }
    note(t('form.sending', 'Sending…'));

    try {
      const res = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));

      if (res.ok) {
        note(t('form.sent', 'Thanks! Your message is on its way — I usually reply within a day.'), 'success');
        contactForm.reset();
      } else if (data.fallback === 'mailto') {
        // Mail service unavailable: hand the message to the visitor's mail client.
        note(t('form.mailto', 'Opening your email client…'));
        mailtoFallback(payload.name, payload.email, payload.message);
      } else {
        note(data.error || t('form.failed', 'Could not send the message. Please try again.'), 'error-msg');
      }
    } catch (err) {
      console.error('Contact form error:', err);
      note(t('form.network', 'Network error — opening your email client instead…'));
      mailtoFallback(payload.name, payload.email, payload.message);
    } finally {
      if (submitBtn) { submitBtn.disabled = false; submitBtn.classList.remove('is-loading'); }
      setTimeout(() => { if (formNote.classList.contains('success')) note(''); }, 6000);
    }
  });
})();

/* ===== AI ASSISTANT ===== */
(function () {
  const fab       = document.getElementById('chatbotFab');
  const panel     = document.getElementById('chatbotPanel');
  const closeBtn  = document.getElementById('chatbotCloseBtn');
  const input     = document.getElementById('chatbotInput');
  const sendBtn   = document.getElementById('chatbotSendBtn');
  const messages  = document.getElementById('chatbotMessages');
  const notif     = document.getElementById('chatbotNotif');
  if (!fab || !panel || !input || !sendBtn || !messages) return;

  // The system prompt lives in api/_persona.js — the browser never sees it.
  const history = [];
  let isOpen = false;
  let isLoading = false;

  try {
    if (notif && localStorage.getItem('chatSeen') === '1') notif.style.display = 'none';
  } catch (_) { /* storage blocked */ }

  function togglePanel(force) {
    isOpen = typeof force === 'boolean' ? force : !isOpen;
    fab.classList.toggle('open', isOpen);
    panel.classList.toggle('open', isOpen);
    panel.setAttribute('aria-hidden', String(!isOpen));
    fab.setAttribute('aria-expanded', String(isOpen));
    fab.setAttribute('aria-label', isOpen ? t('aria.closeChat', 'Close AI assistant') : t('aria.openChat', 'Open AI assistant'));

    if (isOpen) {
      setTimeout(() => input.focus(), 300);
      if (notif) notif.style.display = 'none';
      try { localStorage.setItem('chatSeen', '1'); } catch (_) { /* storage blocked */ }
    } else {
      fab.focus();
    }
  }
  window.toggleAssistant = togglePanel;

  fab.addEventListener('click', () => togglePanel());
  if (closeBtn) closeBtn.addEventListener('click', () => togglePanel(false));

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && isOpen) togglePanel(false);
  });

  function appendMessage(role, text) {
    const div = document.createElement('div');
    div.className = `chat-msg ${role}`;
    const bubble = document.createElement('div');
    bubble.className = 'chat-bubble';
    if (role === 'assistant' && typeof marked !== 'undefined' && typeof DOMPurify !== 'undefined') {
      bubble.innerHTML = DOMPurify.sanitize(marked.parse(text));
    } else {
      bubble.textContent = text;
    }
    div.appendChild(bubble);
    messages.appendChild(div);
    messages.scrollTop = messages.scrollHeight;
    return bubble;
  }

  function showTyping() {
    const div = document.createElement('div');
    div.className = 'chat-msg assistant';
    div.id = 'chatTypingIndicator';
    div.innerHTML = '<div class="chat-bubble chat-typing"><span></span><span></span><span></span></div>';
    messages.appendChild(div);
    messages.scrollTop = messages.scrollHeight;
  }
  function hideTyping() {
    const el = document.getElementById('chatTypingIndicator');
    if (el) el.remove();
  }

  async function sendMessage() {
    const text = input.value.trim();
    if (!text || isLoading) return;

    isLoading = true;
    sendBtn.disabled = true;
    input.value = '';

    appendMessage('user', text);
    history.push({ role: 'user', content: text });
    showTyping();

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: history, lang: window.currentLang ? window.currentLang() : 'en' }),
      });

      const data = await response.json().catch(() => ({}));
      hideTyping();

      if (!response.ok) {
        appendMessage(
          'assistant',
          response.status === 429
            ? (data.error || t('chat.rate', 'Too many messages — give me a minute and try again.'))
            : (data.error || t('chat.error', 'Sorry, something went wrong. Please try again in a moment.'))
        );
        history.pop();
        return;
      }

      const reply = (data.reply || '').trim() || t('chat.empty', 'Sorry, I could not generate a response.');
      appendMessage('assistant', reply);
      history.push({ role: 'assistant', content: reply });

      // Keep the history bounded (last 10 exchanges).
      if (history.length > 20) history.splice(0, history.length - 20);
    } catch (err) {
      hideTyping();
      appendMessage('assistant', t('chat.error', 'Sorry, something went wrong. Please try again in a moment.'));
      history.pop();
      console.error('Chatbot error:', err);
    } finally {
      isLoading = false;
      sendBtn.disabled = false;
      input.focus();
    }
  }

  sendBtn.addEventListener('click', sendMessage);
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  });
})();

/* ===== SPOTLIGHT CARDS ===== */
// Feeds the pointer position to the card under it; the glow itself is CSS.
(function () {
  if (!window.matchMedia('(hover: hover)').matches) return;
  const SELECTOR = '.stat-card, .project-card, .cert-card, .contact-card, .commit-body';
  let pending = null;
  let frame = 0;

  function paint() {
    frame = 0;
    const target = pending.target;
    const card = target instanceof Element ? target.closest(SELECTOR) : null;
    if (!card) return;
    const r = card.getBoundingClientRect();
    card.style.setProperty('--mx', `${pending.clientX - r.left}px`);
    card.style.setProperty('--my', `${pending.clientY - r.top}px`);
  }

  document.addEventListener('pointermove', e => {
    pending = e;
    if (!frame) frame = requestAnimationFrame(paint);
  }, { passive: true });
})();

/* ===== STAT COUNTERS ===== */
// The real figures stay in the HTML for crawlers and no-JS visitors; with JS
// they count up from zero the first time they scroll into view.
(function () {
  const stats = Array.from(document.querySelectorAll('.stat-number'));
  if (!stats.length || reducedMotion) return;

  const DURATION = 1400;
  const easeOut = x => 1 - Math.pow(1 - x, 4);

  function countUp(el) {
    const { target, suffix } = el.dataset;
    const start = performance.now();
    function tick(now) {
      const progress = Math.min(1, (now - start) / DURATION);
      el.textContent = Math.round(Number(target) * easeOut(progress)) + suffix;
      if (progress < 1) requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }

  const observer = new IntersectionObserver(entries => {
    entries.forEach(entry => {
      if (!entry.isIntersecting) return;
      observer.unobserve(entry.target);
      countUp(entry.target);
    });
  }, { threshold: 0.6 });

  stats.forEach(el => {
    const match = el.textContent.trim().match(/^(\d+)(.*)$/);
    if (!match) return;
    el.dataset.target = match[1];
    el.dataset.suffix = match[2];
    el.textContent = '0' + match[2];
    observer.observe(el);
  });
})();

/* ===== SCROLL REVEAL ===== */
// Documents rise into place as they enter the viewport. The classes are removed
// afterwards so each element's own hover transitions take over again.
(function () {
  if (reducedMotion) return;
  const targets = document.querySelectorAll(
    '.doc-head, .about-text, .about-side, .gitlog .commit, .code-window, .cert-card, .contact-card, .term-window'
  );
  const STEP = 60;     // stagger between elements entering together
  const MAX_DELAY = 360;

  const observer = new IntersectionObserver(entries => {
    let order = 0;
    entries.forEach(entry => {
      if (!entry.isIntersecting) return;
      const el = entry.target;
      observer.unobserve(el);
      const delay = Math.min(order++ * STEP, MAX_DELAY);
      el.style.setProperty('--reveal-delay', `${delay}ms`);
      el.classList.add('revealed');
      setTimeout(() => {
        el.classList.remove('reveal', 'revealed');
        el.style.removeProperty('--reveal-delay');
      }, delay + 800);
    });
  }, { threshold: 0.1, rootMargin: '0px 0px -30px 0px' });

  targets.forEach(el => {
    el.classList.add('reveal');
    observer.observe(el);
  });
})();
