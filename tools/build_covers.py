#!/usr/bin/env python3
"""Generate the project-card cover images and put them on the landing page.

Run from the repo root:   python tools/build_covers.py

Each cover is an illustration of the project's real architecture: the nodes and
links of its diagram in tools/case_studies.*.json, laid out left to right and
coloured by component kind (client, service, AI, data…). Nothing on a cover is
invented — it is the same graph the case-study page lets you explore.

Cards use, in order of preference:
  1. a real interface screenshot (kind "ui" in assets/screenshots/captions.json)
  2. the generated cover (assets/covers/<slug>.svg)
Plots and notebook figures are never used on cards; they stay on the
case-study pages.
"""

import glob
import json
import math
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "assets", "covers")
INDEX = os.path.join(ROOT, "index.html")
CAPTIONS = os.path.join(ROOT, "assets", "screenshots", "captions.json")

KIND = {
    "client": "#60a5fa", "gateway": "#22d3ee", "service": "#a78bfa", "agent": "#f472b6",
    "data": "#fbbf24", "external": "#34d399", "infra": "#94a3b8",
}


def layers(nodes, edges):
    """Longest-path layering (explicit `layer` wins); cycles are cut."""
    ins = {n["id"]: [] for n in nodes}
    for e in edges:
        if e["to"] in ins and e["from"] in ins and e["from"] != e["to"]:
            ins[e["to"]].append(e["from"])
    memo, visiting = {}, set()
    explicit = {n["id"]: n["layer"] for n in nodes if isinstance(n.get("layer"), int)}

    def depth(nid):
        if nid in explicit:
            return explicit[nid]
        if nid in memo:
            return memo[nid]
        if nid in visiting:
            return 0
        visiting.add(nid)
        d = max([depth(p) + 1 for p in ins[nid]] or [0])
        visiting.discard(nid)
        memo[nid] = d
        return d

    raw = {n["id"]: depth(n["id"]) for n in nodes}
    used = sorted(set(raw.values()))
    return {nid: used.index(v) for nid, v in raw.items()}


def order_columns(nodes, edges, layer):
    cols = {}
    for n in nodes:
        cols.setdefault(layer[n["id"]], []).append(n["id"])
    cols = [cols[k] for k in sorted(cols)]
    nbrs = {n["id"]: set() for n in nodes}
    for e in edges:
        if e["from"] in nbrs and e["to"] in nbrs:
            nbrs[e["from"]].add(e["to"])
            nbrs[e["to"]].add(e["from"])
    for _ in range(4):  # barycentre sweeps
        for c in list(range(1, len(cols))) + list(range(len(cols) - 2, -1, -1)):
            pos = {nid: i for col in cols for i, nid in enumerate(col)}
            def key(nid, c=c):
                near = [pos[m] for m in nbrs[nid] if layer[m] in (c - 1, c + 1)]
                return sum(near) / len(near) if near else pos[nid]
            cols[c].sort(key=key)
    return cols


def cover(slug, diagram, width, height):
    nodes = diagram.get("nodes") or []
    edges = [e for e in diagram.get("edges") or [] if e["from"] != e["to"]]
    kinds = [n.get("kind", "service") for n in nodes]
    accent = KIND.get(max(set(kinds), key=kinds.count), KIND["service"]) if kinds else KIND["service"]

    out = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}" width="{width}" height="{height}" role="img">',
           "<defs>",
           f'<radialGradient id="glow" cx="68%" cy="42%" r="60%"><stop offset="0" stop-color="{accent}" stop-opacity=".30"/>'
           f'<stop offset="1" stop-color="{accent}" stop-opacity="0"/></radialGradient>',
           '<radialGradient id="glow2" cx="8%" cy="96%" r="55%"><stop offset="0" stop-color="#06b6d4" stop-opacity=".18"/>'
           '<stop offset="1" stop-color="#06b6d4" stop-opacity="0"/></radialGradient>',
           '<pattern id="dots" width="22" height="22" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1" fill="#8b93ad" fill-opacity=".14"/></pattern>']
    for k, c in KIND.items():
        out.append(f'<radialGradient id="h-{k}"><stop offset="0" stop-color="{c}" stop-opacity=".55"/>'
                   f'<stop offset="1" stop-color="{c}" stop-opacity="0"/></radialGradient>')
    out.append("</defs>")
    out.append(f'<rect width="{width}" height="{height}" fill="#08090f"/>')
    out.append(f'<rect width="{width}" height="{height}" fill="url(#dots)"/>')
    out.append(f'<rect width="{width}" height="{height}" fill="url(#glow)"/>')
    out.append(f'<rect width="{width}" height="{height}" fill="url(#glow2)"/>')

    if not nodes:
        # No architecture to draw (the repo holds only a README): a quiet
        # stylised file instead.
        x0, y0 = width * 0.3, height * 0.2
        w, h = width * 0.4, height * 0.6
        out.append(f'<rect x="{x0}" y="{y0}" width="{w}" height="{h}" rx="14" fill="#0e1018" stroke="#2a2e42"/>')
        out.append(f'<rect x="{x0}" y="{y0}" width="{w}" height="34" rx="14" fill="#13151e"/>')
        for i, c in enumerate(("#ff5f57", "#febc2e", "#28c840")):
            out.append(f'<circle cx="{x0 + 22 + i * 18}" cy="{y0 + 17}" r="5" fill="{c}" fill-opacity=".8"/>')
        widths = (0.62, 0.44, 0.78, 0.36, 0.55, 0.7, 0.3)
        colors = ("#7cc4ff", "#a5aabf", "#9ee493", "#a5aabf", "#c4b5fd", "#a5aabf", "#f5b86b")
        for i, (fw, c) in enumerate(zip(widths, colors)):
            y = y0 + 62 + i * ((h - 90) / len(widths))
            out.append(f'<rect x="{x0 + 26}" y="{y:.1f}" width="{(w - 52) * fw:.1f}" height="9" rx="4.5" fill="{c}" fill-opacity=".55"/>')
        out.append("</svg>")
        return "\n".join(out)

    layer = layers(nodes, edges)
    cols = order_columns(nodes, edges, layer)
    pad_x, pad_y = width * 0.09, height * 0.16
    # a straight pipeline would be a flat row of dots; give it a gentle wave
    chain = max(len(col) for col in cols) == 1
    pos = {}
    for c, col in enumerate(cols):
        x = pad_x + (width - 2 * pad_x) * (c / max(1, len(cols) - 1) if len(cols) > 1 else 0.5)
        for i, nid in enumerate(col):
            if chain:
                y = height / 2 + (height * 0.22) * math.sin(c * 1.15)
            elif len(col) == 1:
                y = height / 2
            else:
                y = pad_y + (height - 2 * pad_y) * i / (len(col) - 1)
            # gentle vertical squeeze for short columns so the shape breathes
            if 1 < len(col) < 4:
                y = height / 2 + (y - height / 2) * (0.45 + 0.15 * len(col))
            pos[nid] = (x, y)
    degree = {n["id"]: 0 for n in nodes}
    for e in edges:
        if e["from"] in degree and e["to"] in degree:
            degree[e["from"]] += 1
            degree[e["to"]] += 1
    kind_of = {n["id"]: n.get("kind", "service") for n in nodes}
    # in a crowded column the neurons shrink so they never touch
    room = {}
    for col in cols:
        gap = (height - 2 * pad_y) / max(1, len(col) - 1) if len(col) > 1 else height
        for nid in col:
            room[nid] = gap * 0.36

    # links: horizontal S-curves, coloured by their source
    for e in edges:
        if e["from"] not in pos or e["to"] not in pos:
            continue
        (x1, y1), (x2, y2) = pos[e["from"]], pos[e["to"]]
        if abs(x2 - x1) < 1:
            d = f"M{x1:.1f},{y1:.1f} C{x1 + 60:.1f},{y1:.1f} {x2 + 60:.1f},{y2:.1f} {x2:.1f},{y2:.1f}"
        else:
            mx = (x1 + x2) / 2
            d = f"M{x1:.1f},{y1:.1f} C{mx:.1f},{y1:.1f} {mx:.1f},{y2:.1f} {x2:.1f},{y2:.1f}"
        c = KIND.get(kind_of[e["from"]], accent)
        out.append(f'<path d="{d}" fill="none" stroke="{c}" stroke-opacity=".42" stroke-width="2.2"/>')
        out.append(f'<path d="{d}" fill="none" stroke="#ffffff" stroke-opacity=".10" stroke-width="1" stroke-dasharray="2 9"/>')

    # neurons: halo, ring and core, sized by how connected they are
    for n in nodes:
        x, y = pos[n["id"]]
        k = kind_of[n["id"]]
        c = KIND.get(k, accent)
        r = max(5, min(19, 9 + degree[n["id"]] * 2.2, room[n["id"]]))
        out.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{r * 3.2:.1f}" fill="url(#h-{k if k in KIND else "service"})"/>')
        out.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{r:.1f}" fill="#0b0c16" stroke="{c}" stroke-width="2.4"/>')
        out.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{r * 0.42:.1f}" fill="{c}"/>')

    # a few bright packets in flight, placed deterministically
    for i, e in enumerate(edges[::max(1, len(edges) // 3)][:3]):
        if e["from"] not in pos or e["to"] not in pos:
            continue
        (x1, y1), (x2, y2) = pos[e["from"]], pos[e["to"]]
        t = 0.35 + 0.15 * i
        bx = (1 - t) ** 3 * x1 + 3 * (1 - t) ** 2 * t * (x1 + x2) / 2 + 3 * (1 - t) * t ** 2 * (x1 + x2) / 2 + t ** 3 * x2
        by = (1 - t) ** 3 * y1 + 3 * (1 - t) ** 2 * t * y1 + 3 * (1 - t) * t ** 2 * y2 + t ** 3 * y2
        out.append(f'<circle cx="{bx:.1f}" cy="{by:.1f}" r="9" fill="#ffffff" fill-opacity=".10"/>')
        out.append(f'<circle cx="{bx:.1f}" cy="{by:.1f}" r="3.2" fill="#ffffff"/>')
    out.append("</svg>")
    return "\n".join(out)


def main():
    studies = {}
    for path in sorted(glob.glob(os.path.join(ROOT, "tools", "case_studies.*.json"))):
        with open(path, encoding="utf-8") as fh:
            studies.update(json.load(fh))
    shots = {}
    if os.path.exists(CAPTIONS):
        with open(CAPTIONS, encoding="utf-8") as fh:
            shots = json.load(fh)

    os.makedirs(OUT, exist_ok=True)
    with open(INDEX, encoding="utf-8") as fh:
        page = fh.read()

    made = ui = 0
    cards =re.findall(r'<div class="project-card([^"]*)" data-cat="[^"]*" data-type="[^"]*" data-slug="([^"]+)">', page)
    for classes, slug in cards:
        flagship = "flagship" in classes
        diagram = (studies.get(slug) or {}).get("diagram") or {}
        size = (1400, 340) if flagship else (800, 450)
        svg = cover(slug, diagram, *size)
        with open(os.path.join(OUT, f"{slug}.svg"), "w", encoding="utf-8") as fh:
            fh.write(svg + "\n")
        made += 1

        real_ui = next((s for s in shots.get(slug, []) if s.get("kind") == "ui"), None)
        if real_ui:
            ui += 1
            img = (f'<img class="card-shot" src="{real_ui["file"]}" alt="{real_ui["caption"]["en"].split(":")[0].split(".")[0]}" '
                   f'loading="lazy" width="{real_ui["width"]}" height="{real_ui["height"]}" />')
        else:
            img = (f'<img class="card-shot card-cover" src="assets/covers/{slug}.svg" alt="" '
                   f'loading="lazy" width="{size[0]}" height="{size[1]}" />')

        # replace the card's current image, or add one under its file tab
        block = re.compile(r'(data-slug="%s">\s*<div class="card-tab">.*?</div>)(\s*<img class="card-shot[^>]*>)?' % re.escape(slug), re.S)
        page, n = block.subn(lambda mm: mm.group(1) + "\n          " + img, page, count=1)
        assert n == 1, slug

    with open(INDEX, "w", encoding="utf-8", newline="") as fh:
        fh.write(page)
    print(f"{made} covers written to assets/covers/; cards: {ui} real interface screenshots, {made - ui} covers")


if __name__ == "__main__":
    main()
