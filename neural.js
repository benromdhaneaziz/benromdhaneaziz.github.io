/* ===== NEURAL NETWORK VIZ =====
   Draws the hero's "network.viz" pane: a small feed-forward network whose
   inputs are skills (the labels on the left) and whose outputs are the products
   built with them (the links on the right). Spikes travel input → hidden →
   hidden → output; an output that receives one lights up, and the activity
   spills into a drifting field of neurons behind the diagram.

   In the background field a spike that reaches a neuron fires it, and a firing
   neuron may pass the spike on, so activity travels in short chains. The
   cursor counts as one more neuron; a click stimulates everything near it.

   It pauses off-screen and in background tabs, and draws a single still frame
   under prefers-reduced-motion. Any `canvas[data-neural="ambient"]` gets the
   background field alone. */
(function () {
  'use strict';

  const TAU = Math.PI * 2;
  const PALETTE = [
    [129, 140, 248], // indigo
    [167, 139, 250], // violet
    [34, 211, 238],  // cyan
  ];
  const FILL = PALETTE.map(([r, g, b]) => `rgb(${r},${g},${b})`);
  const OUTPUT_COLOR = [196, 181, 253];
  const LINK_BUCKETS = 8;    // field links are batched into this many opacity steps per colour
  const MAX_LINK_ALPHA = 0.5;
  const MAX_PULSES = 90;
  const HIDDEN_LAYERS = [5, 4];
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  const rand = (min, max) => min + Math.random() * (max - min);
  const pick = list => list[Math.floor(Math.random() * list.length)];
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const rgba = ([r, g, b], a) => `rgba(${r},${g},${b},${a})`;

  /* Soft round glow, rendered once per colour. Drawing a cached sprite is far
     cheaper than shadowBlur or a fresh gradient on every frame. */
  const sprites = new Map();
  function glow(color) {
    const key = color.join(',');
    let sprite = sprites.get(key);
    if (sprite) return sprite;
    const size = 64;
    sprite = document.createElement('canvas');
    sprite.width = sprite.height = size;
    const g = sprite.getContext('2d');
    const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grad.addColorStop(0, rgba(color, 1));
    grad.addColorStop(0.22, rgba(color, 0.5));
    grad.addColorStop(1, rgba(color, 0));
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
    sprites.set(key, sprite);
    return sprite;
  }
  const SPRITES = PALETTE.map(glow);

  function cssColor(el) {
    const parts = getComputedStyle(el).color.match(/[\d.]+/g);
    return parts && parts.length >= 3 ? parts.slice(0, 3).map(Number) : PALETTE[1];
  }

  /* Briefly mark a DOM element as firing so CSS can light it up. */
  function flash(unit, ms) {
    unit.el.classList.add('is-firing');
    clearTimeout(unit.timer);
    unit.timer = setTimeout(() => unit.el.classList.remove('is-firing'), ms);
  }

  class NeuralField {
    constructor(canvas, options) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      if (!this.ctx) return;

      this.o = Object.assign({
        density: 9000,     // canvas px² per background neuron
        minNodes: 18,
        maxNodes: 110,
        linkRatio: 0.2,    // link reach as a share of the width, clamped below
        minLink: 80,
        maxLink: 130,
        firingRate: 1.1,   // spontaneous firings per second
        brightness: 1,
        pointerRadius: 140,
        pointerTarget: null,
        network: null,     // { inputs: Element[], hidden: Element, outputs: Element[] }
        hud: null,         // root to search for [data-hud] readouts
      }, options);

      this.w = 0;
      this.h = 0;
      this.dpr = 1;
      this.time = 0;
      this.nodes = [];
      this.pulses = [];
      this.rings = [];
      this.links = [];     // flat [i, j, strength, …], rebuilt every frame
      this.adjacency = [];
      this.buckets = PALETTE.map(() => Array.from({ length: LINK_BUCKETS }, () => []));
      this.pointer = { kind: 'pointer', x: 0, y: 0, active: false, lastSpike: 0 };
      this.spikes = 0;
      this.hudAt = 0;
      this.visible = true;
      this.raf = 0;
      this.last = 0;
      this.net = this.o.network ? this.createNetwork(this.o.network) : null;
      this.hud = this.o.hud ? {
        neurons: this.o.hud.querySelectorAll('[data-hud="neurons"]'),
        synapses: this.o.hud.querySelectorAll('[data-hud="synapses"]'),
        spikes: this.o.hud.querySelectorAll('[data-hud="spikes"]'),
      } : null;

      this.frame = this.frame.bind(this);
      this.resize();
      this.listen();
      this.updateRunning();
    }

    /* ---------- setup ---------- */

    createNetwork({ inputs, hidden, outputs }) {
      if (!hidden || !inputs.length || !outputs.length) return null;
      return {
        hiddenEl: hidden,
        inputs: inputs.map(el => ({ kind: 'input', el, x: 0, y: 0, act: 0, color: cssColor(el), timer: 0 })),
        layers: HIDDEN_LAYERS.map((size, layer) => Array.from({ length: size }, () => ({
          kind: 'hidden', layer, x: 0, y: 0, act: 0, refractory: 0, color: PALETTE[1],
        }))),
        outputs: outputs.map(el => ({ kind: 'output', el, x: 0, y: 0, act: 0, color: OUTPUT_COLOR, timer: 0 })),
        shown: false,
        nextInput: 700,
        nextPass: 3200,
        queue: [],
      };
    }

    listen() {
      const target = this.o.pointerTarget;
      if (target) {
        target.addEventListener('pointermove', e => this.track(e), { passive: true });
        target.addEventListener('pointerleave', () => { this.pointer.active = false; });
        target.addEventListener('pointerdown', e => {
          // Links and buttons keep their own job; empty space is fair game.
          if (e.target.closest('a, button, input, textarea, select, label')) return;
          this.track(e);
          this.stimulate(this.pointer.x, this.pointer.y);
        });
      }
      new ResizeObserver(() => this.resize()).observe(this.canvas);
      new IntersectionObserver(([entry]) => {
        this.visible = entry.isIntersecting;
        this.updateRunning();
      }).observe(this.canvas);
      document.addEventListener('visibilitychange', () => this.updateRunning());
      if (reducedMotion.addEventListener) {
        reducedMotion.addEventListener('change', () => this.updateRunning());
      }
      // Web fonts can shift the labels after first paint; a still frame has to follow them.
      window.addEventListener('load', () => { if (!this.raf) this.drawStill(); });
    }

    track(e) {
      const r = this.canvas.getBoundingClientRect();
      this.pointer.x = e.clientX - r.left;
      this.pointer.y = e.clientY - r.top;
      // A finger has no hover: touches stimulate, they don't trail.
      this.pointer.active = e.pointerType !== 'touch';
    }

    resize() {
      const w = this.canvas.clientWidth;
      const h = this.canvas.clientHeight;
      if (!w || !h) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (w === this.w && h === this.h && dpr === this.dpr) return;

      if (this.w) {
        // Stretch the field to the new size instead of reseeding it.
        const sx = w / this.w;
        const sy = h / this.h;
        for (const n of this.nodes) { n.x *= sx; n.y *= sy; }
      }
      this.w = w;
      this.h = h;
      this.dpr = dpr;
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.reach = clamp(w * this.o.linkRatio, this.o.minLink, this.o.maxLink);

      const count = clamp(Math.round((w * h) / this.o.density), this.o.minNodes, this.o.maxNodes);
      while (this.nodes.length < count) this.nodes.push(this.spawn());
      if (this.nodes.length > count) {
        const gone = new Set(this.nodes.splice(count));
        this.pulses = this.pulses.filter(p => !gone.has(p.from) && !gone.has(p.to));
      }
      this.nodes.forEach((n, i) => { n.i = i; });
      if (!this.raf) this.drawStill();
    }

    spawn() {
      const x = rand(0, this.w);
      const y = rand(0, this.h);
      const angle = rand(0, TAU);
      const speed = rand(0.004, 0.014);
      // Colour drifts from indigo on the left to cyan on the right.
      const c = clamp(Math.floor((x / this.w) * 3 + rand(-0.7, 0.7)), 0, 2);
      return {
        kind: 'field', i: 0, x, y,
        vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
        r: rand(0.7, 1.8), c, act: 0, refractory: 0,
      };
    }

    /* ---------- loop ---------- */

    updateRunning() {
      const run = this.visible && !document.hidden && !reducedMotion.matches;
      if (run && !this.raf) {
        this.last = performance.now();
        this.raf = requestAnimationFrame(this.frame);
      } else if (!run && this.raf) {
        cancelAnimationFrame(this.raf);
        this.raf = 0;
      }
      if (!run && reducedMotion.matches) this.drawStill();
    }

    frame(now) {
      const dt = Math.min(now - this.last, 50); // a long stall must not teleport anything
      this.last = now;
      this.step(dt);
      this.draw();
      this.raf = requestAnimationFrame(this.frame);
    }

    drawStill() {
      if (!this.w) return;
      if (!this.seeded) {
        // A frozen frame still needs some activity to read as a network.
        this.seeded = true;
        for (const n of this.nodes) if (Math.random() < 0.14) n.act = rand(0.35, 1);
        if (this.net) for (const layer of this.net.layers) for (const u of layer) u.act = rand(0.1, 0.7);
      }
      this.connect();
      this.syncNetwork();
      this.draw();
      this.updateHud(true);
    }

    step(dt) {
      this.time += dt;
      const decay = Math.pow(0.5, dt / 380);
      for (const n of this.nodes) {
        n.x += n.vx * dt;
        n.y += n.vy * dt;
        if (n.x < 0 || n.x > this.w) { n.vx = -n.vx; n.x = clamp(n.x, 0, this.w); }
        if (n.y < 0 || n.y > this.h) { n.vy = -n.vy; n.y = clamp(n.y, 0, this.h); }
        n.act *= decay;
        n.refractory -= dt;
      }
      this.connect();
      this.excite();
      if (Math.random() < (this.o.firingRate * dt) / 1000) this.fire(pick(this.nodes), null, 0);
      if (this.net) this.stepNetwork(dt, decay);
      this.advancePulses(dt);
      this.rings = this.rings.filter(r => (r.t += dt / r.duration) < 1);
      this.updateHud(false);
    }

    /* Rebuild the links between background neurons within reach of each other. */
    connect() {
      const { nodes, links, adjacency } = this;
      const reach = this.reach;
      const reach2 = reach * reach;
      links.length = 0;
      adjacency.length = nodes.length;
      for (let i = 0; i < nodes.length; i++) {
        if (adjacency[i]) adjacency[i].length = 0;
        else adjacency[i] = [];
      }
      for (let i = 0; i < nodes.length; i++) {
        const a = nodes[i];
        for (let j = i + 1; j < nodes.length; j++) {
          const dx = nodes[j].x - a.x;
          if (dx > reach || dx < -reach) continue;
          const dy = nodes[j].y - a.y;
          const d2 = dx * dx + dy * dy;
          if (d2 >= reach2) continue;
          links.push(i, j, 1 - Math.sqrt(d2) / reach);
          adjacency[i].push(j);
          adjacency[j].push(i);
        }
      }
    }

    /* The cursor brightens the neurons around it and now and then spikes one. */
    excite() {
      const p = this.pointer;
      if (!p.active) return;
      const radius = this.o.pointerRadius;
      const near = [];
      for (const n of this.nodes) {
        const d = Math.hypot(n.x - p.x, n.y - p.y);
        if (d >= radius) continue;
        n.act = Math.max(n.act, (1 - d / radius) * 0.75);
        near.push(n);
      }
      if (near.length && this.time - p.lastSpike > 420) {
        p.lastSpike = this.time;
        this.send(p, pick(near), 1, PALETTE[2]);
      }
    }

    stimulate(x, y) {
      if (!this.raf) return; // nothing animates under reduced motion
      const reach = 130;
      this.rings.push({ x, y, from: 4, to: reach * 1.3, t: 0, duration: 900, color: PALETTE[2] });
      for (const n of this.nodes) {
        const d = Math.hypot(n.x - x, n.y - y);
        if (d < reach && Math.random() < 1.1 - d / reach) this.fire(n, null, 0);
      }
      // a click inside the diagram also kicks off a forward pass
      if (this.net && this.net.shown) this.queuePass();
    }

    fire(node, from, hop) {
      if (!node || node.refractory > 0) return;
      node.act = 1;
      node.refractory = 550;
      this.spikes++;
      // Each hop is less likely to carry on, so chains die out instead of flooding.
      const carry = 0.92 - hop * 0.18;
      const neighbours = this.adjacency[node.i];
      if (carry <= 0 || !neighbours || !neighbours.length) return;
      let sent = 0;
      for (let tries = 0; tries < 4 && sent < 2; tries++) {
        const next = this.nodes[pick(neighbours)];
        if (next === from || next.refractory > 0 || Math.random() > carry) continue;
        this.send(node, next, hop, PALETTE[node.c]);
        sent++;
      }
    }

    send(from, to, hop, color, speed = 0.22) {
      if (this.pulses.length >= MAX_PULSES) return;
      this.pulses.push({ from, to, hop, color, speed, t: 0, sprite: glow(color), tail: rgba(color, 0.55) });
    }

    advancePulses(dt) {
      const snap = this.reach * 1.25;
      const list = this.pulses;
      for (let k = list.length - 1; k >= 0; k--) {
        const p = list[k];
        const len = Math.hypot(p.to.x - p.from.x, p.to.y - p.from.y) || 1;
        // Two drifting neurons can move out of reach mid-flight; the spike dies.
        const broken = p.from.kind === 'field' && p.to.kind === 'field' && len > snap;
        p.t += (p.speed * dt) / len;
        if (!broken && p.t < 1) continue;
        list[k] = list[list.length - 1];
        list.pop();
        if (!broken) this.arrive(p);
      }
    }

    arrive(p) {
      const to = p.to;
      if (to.kind === 'field') this.fire(to, p.from, p.hop + 1);
      else if (to.kind === 'hidden') this.fireHidden(to, p.color);
      else if (to.kind === 'output') this.fireOutput(to);
    }

    /* ---------- the skills → hidden → products network ---------- */

    stepNetwork(dt, decay) {
      const net = this.net;
      this.syncNetwork();
      for (const u of net.inputs) u.act *= decay;
      for (const layer of net.layers) for (const u of layer) { u.act *= decay; u.refractory -= dt; }
      for (const u of net.outputs) u.act *= Math.pow(0.5, dt / 600);
      if (!net.shown) return;

      net.nextInput -= dt;
      if (net.nextInput <= 0) {
        this.fireInput(pick(net.inputs));
        net.nextInput = rand(420, 1000);
      }
      // Every few seconds every input fires together: a full forward pass.
      net.nextPass -= dt;
      if (net.nextPass <= 0) {
        this.queuePass();
        net.nextPass = rand(6500, 9000);
      }
      if (net.queue.length) {
        net.queue = net.queue.filter(item => {
          if (item.at > this.time) return true;
          this.fireInput(item.unit);
          return false;
        });
      }
    }

    queuePass() {
      const net = this.net;
      net.inputs.forEach((unit, k) => net.queue.push({ unit, at: this.time + k * 80 }));
    }

    /* Read where the labels and the hidden-layer area sit on screen. */
    syncNetwork() {
      const net = this.net;
      if (!net) return;
      const base = this.canvas.getBoundingClientRect();
      const mid = net.hiddenEl.getBoundingClientRect();
      net.shown = mid.width > 20 && mid.height > 0;
      if (!net.shown) return;

      for (const u of net.inputs) {
        const r = u.el.getBoundingClientRect();
        u.x = r.right - base.left;
        u.y = r.top + r.height / 2 - base.top;
      }
      for (const u of net.outputs) {
        const r = u.el.getBoundingClientRect();
        u.x = r.left - base.left;
        u.y = r.top + r.height / 2 - base.top;
      }
      // Hidden layers: evenly spaced columns across the middle area, spread
      // over the same height as the inputs.
      const top = Math.min(...net.inputs.map(u => u.y));
      const bottom = Math.max(...net.inputs.map(u => u.y));
      const columns = net.layers.length;
      net.layers.forEach((layer, l) => {
        const x = mid.left - base.left + (mid.width * (l + 1)) / (columns + 1);
        const pad = (bottom - top) * (l === 0 ? 0.04 : 0.14);
        layer.forEach((u, k) => {
          u.x = x;
          u.y = top + pad + ((bottom - top - 2 * pad) * k) / Math.max(1, layer.length - 1);
        });
      });
    }

    fireInput(unit) {
      if (!unit) return;
      unit.act = 1;
      this.spikes++;
      flash(unit, 420);
      const fan = Math.random() < 0.5 ? 2 : 1;
      for (let k = 0; k < fan; k++) this.send(unit, pick(this.net.layers[0]), 0, unit.color, 0.3);
    }

    fireHidden(unit, color) {
      unit.act = 1;
      unit.color = color;
      if (unit.refractory > 0) return; // spikes arriving together relay once
      unit.refractory = 160;
      this.spikes++;
      const next = this.net.layers[unit.layer + 1];
      if (next) this.send(unit, pick(next), 0, color, 0.3);
      else this.send(unit, pick(this.net.outputs), 0, color, 0.3);
    }

    fireOutput(unit) {
      unit.act = 1;
      this.spikes++;
      flash(unit, 520);
      this.rings.push({ x: unit.x, y: unit.y, from: 4, to: 46, t: 0, duration: 800, color: OUTPUT_COLOR });
      // What reaches a product spills back into the field around it.
      for (const n of this.nodes) {
        if (Math.hypot(n.x - unit.x, n.y - unit.y) < 110 && Math.random() < 0.3) this.fire(n, null, 1);
      }
    }

    /* ---------- drawing ---------- */

    draw() {
      const { ctx } = this;
      ctx.clearRect(0, 0, this.w, this.h);
      this.drawLinks();
      if (this.pointer.active && this.raf) this.drawPointer();
      if (this.net && this.net.shown) this.drawNetworkLinks();
      this.drawPulses();
      this.drawNodes();
      if (this.net && this.net.shown) this.drawNetworkUnits();
      this.drawRings();
    }

    drawLinks() {
      const { ctx, nodes, links, buckets } = this;
      const bright = this.o.brightness;
      for (const set of buckets) for (const seg of set) seg.length = 0;
      for (let k = 0; k < links.length; k += 3) {
        const a = nodes[links[k]];
        const b = nodes[links[k + 1]];
        const s = links[k + 2];
        const alpha = Math.min(MAX_LINK_ALPHA, (s * s * 0.26 + (a.act + b.act) * 0.42 * s) * bright);
        if (alpha < 0.02) continue;
        const level = Math.min(LINK_BUCKETS - 1, Math.floor((alpha / MAX_LINK_ALPHA) * LINK_BUCKETS));
        buckets[a.c][level].push(a.x, a.y, b.x, b.y);
      }
      // One stroke per colour and opacity step instead of one per link.
      ctx.lineWidth = 1;
      buckets.forEach((set, c) => set.forEach((seg, level) => {
        if (!seg.length) return;
        ctx.strokeStyle = rgba(PALETTE[c], ((level + 1) / LINK_BUCKETS) * MAX_LINK_ALPHA);
        ctx.beginPath();
        for (let k = 0; k < seg.length; k += 4) {
          ctx.moveTo(seg[k], seg[k + 1]);
          ctx.lineTo(seg[k + 2], seg[k + 3]);
        }
        ctx.stroke();
      }));
    }

    drawPointer() {
      const { ctx, pointer: p } = this;
      const radius = this.o.pointerRadius;
      ctx.globalAlpha = 0.12;
      ctx.drawImage(SPRITES[2], p.x - 70, p.y - 70, 140, 140);
      ctx.globalAlpha = 1;
      ctx.lineWidth = 1;
      for (const n of this.nodes) {
        const d = Math.hypot(n.x - p.x, n.y - p.y);
        if (d >= radius) continue;
        ctx.strokeStyle = rgba(PALETTE[2], (1 - d / radius) * 0.45 * this.o.brightness);
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(n.x, n.y);
        ctx.stroke();
      }
    }

    /* Fully connected layers, drawn as faint lines that brighten with activity. */
    drawNetworkLinks() {
      const { ctx } = this;
      const net = this.net;
      const [first] = net.layers;
      const last = net.layers[net.layers.length - 1];
      ctx.lineWidth = 1;
      for (const u of net.inputs) {
        ctx.strokeStyle = rgba(u.color, 0.08 + 0.38 * u.act);
        ctx.beginPath();
        for (const h of first) { ctx.moveTo(u.x, u.y); ctx.lineTo(h.x, h.y); }
        ctx.stroke();
      }
      for (let l = 0; l < net.layers.length - 1; l++) {
        for (const a of net.layers[l]) {
          ctx.strokeStyle = rgba(a.color, 0.07 + 0.32 * a.act);
          ctx.beginPath();
          for (const b of net.layers[l + 1]) { ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); }
          ctx.stroke();
        }
      }
      for (const h of last) {
        ctx.strokeStyle = rgba(h.color, 0.08 + 0.38 * h.act);
        ctx.beginPath();
        for (const o of net.outputs) { ctx.moveTo(h.x, h.y); ctx.lineTo(o.x, o.y); }
        ctx.stroke();
      }
    }

    drawPulses() {
      const { ctx } = this;
      ctx.lineWidth = 1.5;
      for (const p of this.pulses) {
        const dx = p.to.x - p.from.x;
        const dy = p.to.y - p.from.y;
        const len = Math.hypot(dx, dy) || 1;
        const t = Math.min(p.t, 1);
        const tail = Math.max(0, t - 28 / len);
        const x = p.from.x + dx * t;
        const y = p.from.y + dy * t;
        ctx.strokeStyle = p.tail;
        ctx.beginPath();
        ctx.moveTo(p.from.x + dx * tail, p.from.y + dy * tail);
        ctx.lineTo(x, y);
        ctx.stroke();
        ctx.drawImage(p.sprite, x - 9, y - 9, 18, 18);
        ctx.fillStyle = '#fff';
        ctx.beginPath();
        ctx.arc(x, y, 1.2, 0, TAU);
        ctx.fill();
      }
    }

    drawNodes() {
      const { ctx } = this;
      const bright = this.o.brightness;
      for (const n of this.nodes) {
        if (n.act > 0.04) {
          const s = n.r * 16 * (0.45 + n.act);
          ctx.globalAlpha = Math.min(1, n.act * 0.85);
          ctx.drawImage(SPRITES[n.c], n.x - s / 2, n.y - s / 2, s, s);
        }
        ctx.globalAlpha = Math.min(1, (0.25 + 0.7 * n.act) * (0.5 + n.r / 4) * bright);
        ctx.fillStyle = FILL[n.c];
        ctx.beginPath();
        ctx.arc(n.x, n.y, n.r * (1 + n.act * 0.6), 0, TAU);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    drawNetworkUnits() {
      const { ctx } = this;
      const net = this.net;
      for (const u of [...net.inputs, ...net.outputs]) {
        if (u.act < 0.04) continue;
        const s = 44 * u.act;
        ctx.globalAlpha = u.act;
        ctx.drawImage(glow(u.color), u.x - s / 2, u.y - s / 2, s, s);
      }
      ctx.globalAlpha = 1;
      ctx.lineWidth = 1.5;
      for (const layer of net.layers) {
        for (const h of layer) {
          const s = 24 + 22 * h.act;
          ctx.globalAlpha = 0.3 + 0.7 * h.act;
          ctx.drawImage(glow(h.color), h.x - s / 2, h.y - s / 2, s, s);
          ctx.globalAlpha = 1;
          ctx.fillStyle = '#0b0c16';
          ctx.strokeStyle = rgba(h.color, 0.5 + 0.5 * h.act);
          ctx.beginPath();
          ctx.arc(h.x, h.y, 5, 0, TAU);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = rgba(h.color, 0.35 + 0.65 * h.act);
          ctx.beginPath();
          ctx.arc(h.x, h.y, 2.2, 0, TAU);
          ctx.fill();
        }
      }
    }

    drawRings() {
      const { ctx } = this;
      ctx.lineWidth = 1.5;
      for (const r of this.rings) {
        const eased = 1 - Math.pow(1 - r.t, 3);
        ctx.strokeStyle = rgba(r.color, (1 - r.t) * 0.55);
        ctx.beginPath();
        ctx.arc(r.x, r.y, r.from + (r.to - r.from) * eased, 0, TAU);
        ctx.stroke();
      }
    }

    /* Live readout of the simulation itself — every number is real. */
    updateHud(force) {
      if (!this.hud) return;
      const elapsed = this.time - this.hudAt;
      if (!force && elapsed < 600) return;
      const net = this.net;
      let units = 0;
      let netLinks = 0;
      if (net && net.shown) {
        const sizes = [net.inputs.length, ...net.layers.map(l => l.length), net.outputs.length];
        units = sizes.reduce((a, b) => a + b, 0);
        for (let k = 0; k < sizes.length - 1; k++) netLinks += sizes[k] * sizes[k + 1];
      }
      const values = {
        neurons: this.nodes.length + units,
        synapses: this.links.length / 3 + netLinks,
        spikes: elapsed > 0 ? Math.round((this.spikes * 1000) / elapsed) : 0,
      };
      for (const key of Object.keys(values)) {
        this.hud[key].forEach(el => {
          if (el.textContent !== String(values[key])) el.textContent = values[key];
        });
      }
      this.spikes = 0;
      this.hudAt = this.time;
    }
  }

  /* ---------- boot ---------- */

  const viz = document.getElementById('viz');
  const vizCanvas = document.getElementById('heroNeural');
  if (viz && vizCanvas) {
    new NeuralField(vizCanvas, {
      pointerTarget: viz.querySelector('.viz-body'),
      hud: document,
      network: {
        inputs: Array.from(viz.querySelectorAll('.viz-inputs > li')),
        hidden: viz.querySelector('.viz-hidden'),
        outputs: Array.from(viz.querySelectorAll('.viz-outputs a')),
      },
    });
  }

  document.querySelectorAll('canvas[data-neural="ambient"]').forEach(canvas => {
    new NeuralField(canvas, {
      density: 7000,
      maxNodes: 80,
      linkRatio: 0.095,
      minLink: 95,
      maxLink: 150,
      firingRate: 0.9,
      brightness: 0.85,
      pointerTarget: canvas.parentElement,
    });
  });
})();
