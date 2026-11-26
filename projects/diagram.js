/* ===== INTERACTIVE ARCHITECTURE DIAGRAM =====
   Renders the case study's architecture from the JSON in #diagram-data:
   a layered SVG diagram (auto layout, top to bottom), an inspector that
   explains whichever component is selected, and — when the project has them —
   step-by-step request flows that light up the components and links involved.

   The same content is already in the page as a plain list (.arch-fallback) for
   readers without JavaScript; it is hidden once the diagram is drawn. */
(function () {
  'use strict';

  const host = document.querySelector('[data-diagram]');
  const dataEl = document.getElementById('diagram-data');
  if (!host || !dataEl) return;

  const data = JSON.parse(dataEl.textContent);
  const ui = data.ui;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const SVG = 'http://www.w3.org/2000/svg';

  const KIND_TAG = { client: 'UI', gateway: 'LB', service: 'FN', agent: 'AI', data: 'DB', external: 'API', infra: 'OPS' };
  const NODE_H = 58;
  const H_GAP = 28;
  const V_GAP = 62;
  const PAD = 28;

  /* ---------- graph ---------- */

  const nodes = data.nodes.map((n, i) => Object.assign({}, n, {
    i, kind: KIND_TAG[n.kind] ? n.kind : 'service', ins: [], outs: [],
  }));
  const byId = new Map(nodes.map(n => [n.id, n]));
  const edges = data.edges
    .filter(e => byId.has(e.from) && byId.has(e.to) && e.from !== e.to)
    .map((e, i) => Object.assign({}, e, { i, a: byId.get(e.from), b: byId.get(e.to) }));
  edges.forEach(e => { e.a.outs.push(e); e.b.ins.push(e); });
  const edgeKey = (from, to) => `${from}→${to}`;
  const edgeByKey = new Map(edges.map(e => [edgeKey(e.from, e.to), e]));

  /* ---------- layout ---------- */

  // Layer = explicit `layer` when given, otherwise the longest path from a
  // node with no inputs. Cycles are cut where they are found.
  const memo = new Map();
  const visiting = new Set();
  function layerOf(n) {
    if (Number.isInteger(n.layer)) return n.layer;
    if (memo.has(n)) return memo.get(n);
    if (visiting.has(n)) return 0;
    visiting.add(n);
    let layer = 0;
    for (const e of n.ins) layer = Math.max(layer, layerOf(e.a) + 1);
    visiting.delete(n);
    memo.set(n, layer);
    return layer;
  }
  const used = [...new Set(nodes.map(layerOf))].sort((a, b) => a - b);
  const rows = used.map(l => nodes.filter(n => layerOf(n) === l));
  rows.forEach((row, r) => row.forEach(n => { n.row = r; }));

  // Barycentre ordering: a few sweeps that pull connected nodes into line,
  // which removes most crossings on graphs this size.
  const position = () => rows.forEach(row => row.forEach((n, k) => { n.pos = k; }));
  position();
  function sweep(r, towards) {
    const row = rows[r];
    const keyed = row.map(n => {
      const near = [...n.ins.map(e => e.a), ...n.outs.map(e => e.b)].filter(m => m.row === towards);
      return { n, key: near.length ? near.reduce((s, m) => s + m.pos, 0) / near.length : n.pos };
    });
    keyed.sort((x, y) => x.key - y.key);
    rows[r] = keyed.map(k => k.n);
    position();
  }
  for (let pass = 0; pass < 4; pass++) {
    for (let r = 1; r < rows.length; r++) sweep(r, r - 1);
    for (let r = rows.length - 2; r >= 0; r--) sweep(r, r + 1);
  }

  // Node widths come from their text.
  const measure = document.createElement('canvas').getContext('2d');
  function textWidth(text, font) {
    measure.font = font;
    return measure.measureText(text).width;
  }
  for (const n of nodes) {
    const lw = textWidth(n.label, '600 12.5px "JetBrains Mono", monospace');
    const sw = n.sub ? textWidth(n.sub, '11px Inter, sans-serif') : 0;
    n.w = Math.round(Math.min(230, Math.max(132, Math.max(lw + 64, sw + 30))));
    n.h = NODE_H;
  }
  // Deep, narrow graphs (long pipelines) read better left to right when there
  // is room; everything else, and every phone, gets top to bottom.
  const canvas = host.querySelector('.arch-canvas');
  const breadth = Math.max(...rows.map(r => r.length));
  const horizontal = canvas.clientWidth >= 720 && rows.length >= 4 && rows.length > breadth;
  host.classList.toggle('is-horizontal', horizontal);

  let width;
  let height;
  if (horizontal) {
    // columns need room for the widest link label between them
    const labelRoom = Math.max(0, ...edges.filter(e => e.label).map(e => textWidth(e.label, '10.5px "JetBrains Mono", monospace')));
    const colGap = Math.min(160, Math.max(64, labelRoom + 28));
    const rowGap = 22;
    const colW = rows.map(row => Math.max(...row.map(n => n.w)));
    const colH = row => row.length * NODE_H + (row.length - 1) * rowGap;
    height = Math.max(...rows.map(colH)) + PAD * 2;
    let x = PAD;
    rows.forEach((row, r) => {
      let y = (height - colH(row)) / 2;
      for (const n of row) {
        n.x = x + (colW[r] - n.w) / 2;
        n.y = y;
        n.cx = n.x + n.w / 2;
        n.cy = y + NODE_H / 2;
        y += NODE_H + rowGap;
      }
      x += colW[r] + colGap;
    });
    width = x - colGap + PAD;
  } else {
    const rowWidth = row => row.reduce((sum, n) => sum + n.w, 0) + H_GAP * (row.length - 1);
    width = Math.max(...rows.map(rowWidth)) + PAD * 2;
    height = PAD * 2 + rows.length * NODE_H + (rows.length - 1) * V_GAP;
    rows.forEach((row, r) => {
      let x = (width - rowWidth(row)) / 2;
      for (const n of row) {
        n.x = x;
        n.y = PAD + r * (NODE_H + V_GAP);
        n.cx = x + n.w / 2;
        n.cy = n.y + NODE_H / 2;
        x += n.w + H_GAP;
      }
    });
  }

  // fan the ports out a little so parallel links don't stack
  const spread = (list, e) => (list.indexOf(e) - (list.length - 1) / 2) * 10;
  const curve = (x1, y1, x2, y2, c1x, c1y, c2x, c2y) => `M${x1},${y1} C${c1x},${c1y} ${c2x},${c2y} ${x2},${y2}`;

  function edgePath(e) {
    const { a, b } = e;
    if (horizontal) {
      if (b.row > a.row) {
        const x1 = a.x + a.w, y1 = a.cy + spread(a.outs, e);
        const x2 = b.x, y2 = b.cy + spread(b.ins, e);
        const dx = (x2 - x1) / 2;
        return curve(x1, y1, x2, y2, x1 + dx, y1, x2 - dx, y2);
      }
      if (b.row === a.row) {
        const down = b.y > a.y;
        const y1 = down ? a.y + a.h : a.y, y2 = down ? b.y : b.y + b.h;
        const dy = (y2 - y1) / 2;
        return curve(a.cx, y1, b.cx, y2, a.cx, y1 + dy, b.cx, y2 - dy);
      }
      // backward link: loop over the top
      const lift = Math.min(a.y, b.y) - 36;
      return curve(a.cx, a.y, b.cx, b.y, a.cx, lift, b.cx, lift);
    }
    if (b.row > a.row) {
      const x1 = a.cx + spread(a.outs, e), y1 = a.y + a.h;
      const x2 = b.cx + spread(b.ins, e), y2 = b.y;
      const dy = (y2 - y1) / 2;
      return curve(x1, y1, x2, y2, x1, y1 + dy, x2, y2 - dy);
    }
    if (b.row === a.row) {
      const right = b.x > a.x;
      const x1 = right ? a.x + a.w : a.x, x2 = right ? b.x : b.x + b.w;
      const dx = (x2 - x1) / 2;
      return curve(x1, a.cy, x2, b.cy, x1 + dx, a.cy, x2 - dx, b.cy);
    }
    // upward link: leave from the side, loop round
    const side = b.cx >= a.cx ? 1 : -1;
    const x1 = side > 0 ? a.x + a.w : a.x, x2 = side > 0 ? b.x + b.w : b.x;
    const out = 40 * side;
    return curve(x1, a.cy, x2, b.cy, x1 + out, a.cy, x2 + out, b.cy);
  }

  /* ---------- SVG ---------- */

  const el = (name, attrs, parent) => {
    const node = document.createElementNS(SVG, name);
    for (const k in attrs) node.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(node);
    return node;
  };

  const svg = el('svg', {
    viewBox: `0 0 ${width} ${height}`, class: 'dg', role: 'group',
    'aria-label': ui.diagramLabel,
  });
  // Never smaller than ~70% (text stays legible; the canvas scrolls instead)
  // and never blown up past a little over natural size on wide screens.
  svg.style.minWidth = `${Math.round(Math.min(width, Math.max(width * 0.7, 560)))}px`;
  svg.style.maxWidth = `${Math.round(width * 1.1)}px`;
  const defs = el('defs', {}, svg);
  for (const id of ['dg-arrow', 'dg-arrow-on']) {
    const m = el('marker', { id, viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto-start-reverse' }, defs);
    el('path', { d: 'M0,0 L10,5 L0,10 z', class: id === 'dg-arrow' ? 'dg-arrowhead' : 'dg-arrowhead on' }, m);
  }

  const gEdges = el('g', { class: 'dg-edges' }, svg);
  const gLabels = el('g', { class: 'dg-edge-labels' }, svg);
  const gPackets = el('g', { class: 'dg-packets' }, svg);
  const gNodes = el('g', { class: 'dg-nodes' }, svg);

  for (const e of edges) {
    e.d = edgePath(e);
    e.g = el('g', { class: 'dg-edge' }, gEdges);
    el('path', { d: e.d, class: 'dg-line', 'marker-end': 'url(#dg-arrow)' }, e.g);
    el('path', { d: e.d, class: 'dg-flow' }, e.g);
  }

  for (const n of nodes) {
    const g = el('g', {
      class: `dg-node k-${n.kind}`, transform: `translate(${n.x},${n.y})`,
      tabindex: 0, role: 'button', 'aria-label': n.sub ? `${n.label} — ${n.sub}` : n.label,
    }, gNodes);
    el('rect', { class: 'dg-box', width: n.w, height: n.h, rx: 9 }, g);
    el('rect', { class: 'dg-accent', width: 3, height: n.h - 18, x: 0, y: 9, rx: 1.5 }, g);
    const tagW = KIND_TAG[n.kind].length * 7 + 10;
    el('rect', { class: 'dg-tag', x: n.w - tagW - 8, y: 8, width: tagW, height: 15, rx: 4 }, g);
    const tag = el('text', { class: 'dg-tag-text', x: n.w - tagW / 2 - 8, y: 19, 'text-anchor': 'middle' }, g);
    tag.textContent = KIND_TAG[n.kind];
    const label = el('text', { class: 'dg-label', x: 14, y: n.sub ? 25 : 34 }, g);
    label.textContent = n.label;
    if (n.sub) {
      const sub = el('text', { class: 'dg-sub', x: 14, y: 43 }, g);
      sub.textContent = n.sub;
      // trim to the box width
      while (sub.getComputedTextLength && sub.textContent.length > 4 && textWidth(sub.textContent, '11px Inter, sans-serif') > n.w - 26) {
        sub.textContent = sub.textContent.slice(0, -2).trimEnd() + '…';
      }
    }
    n.g = g;
    g.addEventListener('click', () => select(n));
    g.addEventListener('keydown', ev => {
      if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); select(n); }
    });
  }

  // edge labels, drawn after the paths exist so their midpoints can be measured
  canvas.appendChild(svg);
  for (const e of edges) {
    if (!e.label) continue;
    const path = e.g.querySelector('.dg-line');
    const mid = path.getPointAtLength(path.getTotalLength() / 2);
    const lw = textWidth(e.label, '10.5px "JetBrains Mono", monospace') + 10;
    const g = el('g', { class: 'dg-elabel' }, gLabels);
    el('rect', { x: mid.x - lw / 2, y: mid.y - 8, width: lw, height: 16, rx: 4 }, g);
    const t = el('text', { x: mid.x, y: mid.y + 3.5, 'text-anchor': 'middle' }, g);
    t.textContent = e.label;
    e.labelG = g;
  }
  host.classList.add('is-ready');

  /* ---------- inspector ---------- */

  // Everything the inspector shows goes in one wrapper, which CSS keeps sticky.
  const inspector = document.createElement('div');
  inspector.className = 'insp-sticky';
  host.querySelector('.arch-inspector').appendChild(inspector);
  const make = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  };

  function showHint() {
    inspector.innerHTML = '';
    inspector.append(make('p', 'insp-kicker', ui.inspector), make('p', 'insp-hint', ui.hint));
    const legend = make('ul', 'insp-legend');
    const kinds = [...new Set(nodes.map(n => n.kind))];
    for (const k of kinds) {
      const li = make('li', `k-${k}`);
      li.append(make('span', 'insp-tag', KIND_TAG[k]), make('span', '', ui.kinds[k] || k));
      legend.appendChild(li);
    }
    inspector.appendChild(legend);
  }

  function linkList(title, list, pick) {
    if (!list.length) return null;
    const wrap = make('div', 'insp-links');
    wrap.appendChild(make('p', 'insp-sub', title));
    const ul = make('ul');
    for (const e of list) {
      const other = pick(e);
      const li = make('li');
      const btn = make('button', 'insp-chip', other.label);
      btn.type = 'button';
      btn.addEventListener('click', () => select(other));
      li.appendChild(btn);
      if (e.label) li.appendChild(make('span', 'insp-via', e.label));
      ul.appendChild(li);
    }
    wrap.appendChild(ul);
    return wrap;
  }

  function showNode(n) {
    inspector.innerHTML = '';
    const head = make('div', `insp-head k-${n.kind}`);
    head.append(make('span', 'insp-tag', KIND_TAG[n.kind]), make('span', 'insp-kind', ui.kinds[n.kind] || n.kind));
    inspector.append(head, make('h3', 'insp-title', n.label));
    if (n.sub) inspector.appendChild(make('p', 'insp-subtitle', n.sub));
    if (n.info) inspector.appendChild(make('p', 'insp-body', n.info));
    const ins = linkList(ui.receives, n.ins, e => e.a);
    const outs = linkList(ui.sends, n.outs, e => e.b);
    if (ins) inspector.appendChild(ins);
    if (outs) inspector.appendChild(outs);
  }

  function showStep(flow, k) {
    const step = flow.steps[k];
    inspector.innerHTML = '';
    inspector.append(
      make('p', 'insp-kicker', `${ui.step} ${k + 1} ${ui.of} ${flow.steps.length}`),
      make('h3', 'insp-title', step.title),
      make('p', 'insp-body', step.body),
    );
    const involved = make('div', 'insp-links');
    const ul = make('ul');
    for (const id of step.nodes) {
      const n = byId.get(id);
      if (!n) continue;
      const btn = make('button', 'insp-chip', n.label);
      btn.type = 'button';
      btn.addEventListener('click', () => { pause(); showNode(n); });
      const li = make('li');
      li.appendChild(btn);
      ul.appendChild(li);
    }
    involved.append(make('p', 'insp-sub', ui.involved), ul);
    inspector.appendChild(involved);
  }

  /* ---------- highlighting ---------- */

  function clearPackets() { gPackets.innerHTML = ''; }

  function light(nodeSet, edgeSet) {
    const any = nodeSet.size > 0 || edgeSet.size > 0;
    svg.classList.toggle('has-focus', any);
    for (const n of nodes) n.g.classList.toggle('is-on', nodeSet.has(n));
    for (const e of edges) {
      const on = edgeSet.has(e);
      e.g.classList.toggle('is-on', on);
      e.g.querySelector('.dg-line').setAttribute('marker-end', on ? 'url(#dg-arrow-on)' : 'url(#dg-arrow)');
      if (e.labelG) e.labelG.classList.toggle('is-on', on);
    }
    clearPackets();
    if (reduced) return;
    // a packet travelling along every active link
    for (const e of edgeSet) {
      const dot = el('circle', { r: 3.6, class: 'dg-packet' }, gPackets);
      el('animateMotion', { dur: '1.5s', repeatCount: 'indefinite', path: e.d }, dot);
    }
  }

  let selected = null;
  function select(n) {
    if (mode !== 'explore') setMode('explore');
    if (selected === n) { selected = null; light(new Set(), new Set()); showHint(); return; }
    selected = n;
    const nodeSet = new Set([n]);
    const edgeSet = new Set([...n.ins, ...n.outs]);
    for (const e of edgeSet) { nodeSet.add(e.a); nodeSet.add(e.b); }
    light(nodeSet, edgeSet);
    showNode(n);
  }

  /* ---------- modes: explore / flows ---------- */

  const flows = (data.flows || []).filter(f => f.steps && f.steps.length);
  const toolbar = host.querySelector('.arch-toolbar');
  const stepsEl = host.querySelector('.flow-steps');
  const controls = host.querySelector('.flow-controls');
  let mode = 'explore';
  let flow = null;
  let stepIndex = 0;
  let timer = 0;

  const modeButtons = [];
  function addMode(label, value) {
    const btn = make('button', 'arch-mode', label);
    btn.type = 'button';
    btn.setAttribute('aria-pressed', 'false');
    btn.addEventListener('click', () => setMode(value));
    toolbar.appendChild(btn);
    modeButtons.push({ btn, value });
  }
  addMode(ui.explore, 'explore');
  flows.forEach((f, i) => addMode(`▶ ${f.title}`, i));

  function setMode(value) {
    pause();
    mode = value === 'explore' ? 'explore' : 'flow';
    modeButtons.forEach(({ btn, value: v }) => btn.setAttribute('aria-pressed', String(v === value)));
    host.classList.toggle('is-flow', mode === 'flow');
    selected = null;
    if (mode === 'explore') {
      flow = null;
      light(new Set(), new Set());
      showHint();
      renderSteps();
      return;
    }
    flow = flows[value];
    stepIndex = 0;
    renderSteps();
    goTo(0);
    play();
  }

  function renderSteps() {
    stepsEl.innerHTML = '';
    controls.hidden = !flow;
    stepsEl.hidden = !flow;
    if (!flow) return;
    flow.steps.forEach((s, k) => {
      const li = make('li', 'flow-step');
      const btn = make('button', '', '');
      btn.type = 'button';
      btn.append(make('span', 'flow-num', String(k + 1).padStart(2, '0')), make('span', 'flow-title', s.title));
      btn.addEventListener('click', () => { pause(); goTo(k); });
      li.appendChild(btn);
      stepsEl.appendChild(li);
    });
  }

  function goTo(k) {
    if (!flow) return;
    stepIndex = (k + flow.steps.length) % flow.steps.length;
    const step = flow.steps[stepIndex];
    const nodeSet = new Set(step.nodes.map(id => byId.get(id)).filter(Boolean));
    const edgeSet = new Set((step.edges || []).map(([a, b]) => edgeByKey.get(edgeKey(a, b)) || edgeByKey.get(edgeKey(b, a))).filter(Boolean));
    light(nodeSet, edgeSet);
    showStep(flow, stepIndex);
    stepsEl.querySelectorAll('.flow-step').forEach((li, i) => li.classList.toggle('is-active', i === stepIndex));
    controls.querySelector('.flow-count').textContent = `${stepIndex + 1} / ${flow.steps.length}`;
  }

  const playBtn = controls.querySelector('[data-flow="play"]');
  function play() {
    if (reduced || !flow) return;
    pause();
    timer = setInterval(() => {
      if (stepIndex === flow.steps.length - 1) { pause(); return; }
      goTo(stepIndex + 1);
    }, 3600);
    playBtn.textContent = ui.pause;
    playBtn.setAttribute('aria-pressed', 'true');
  }
  function pause() {
    clearInterval(timer);
    timer = 0;
    if (playBtn) {
      playBtn.textContent = ui.play;
      playBtn.setAttribute('aria-pressed', 'false');
    }
  }
  controls.querySelector('[data-flow="prev"]').addEventListener('click', () => { pause(); goTo(stepIndex - 1); });
  controls.querySelector('[data-flow="next"]').addEventListener('click', () => { pause(); goTo(stepIndex + 1); });
  playBtn.addEventListener('click', () => {
    if (timer) { pause(); return; }
    if (stepIndex === flow.steps.length - 1) goTo(0);
    play();
  });

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && mode === 'explore' && selected) select(selected);
  });

  // Start on the first flow when there is one (it explains the system best),
  // but only once the diagram is on screen, so the autoplay is actually seen.
  setMode('explore');
  if (flows.length) {
    const io = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      io.disconnect();
      if (mode === 'explore' && !selected) setMode(0);
    }, { threshold: 0.45 });
    io.observe(canvas);
  }
})();
