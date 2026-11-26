#!/usr/bin/env python3
"""Generate the project case-study pages.

Run from the repo root:   python tools/build_pages.py

Sources (editing a generated page by hand is overwritten on the next run):
  tools/projects.json            summary, highlights, metrics, stack, Mermaid architecture (EN)
  tools/projects.fr.json         French copy of the prose + UI strings ("_ui")
  tools/case_studies.*.json      role, problem, approach, decisions, challenges, results,
                                 interactive diagram (nodes/edges) and request flows — bilingual
  assets/screenshots/captions.json   real renders of the public projects

Every page is generated twice: English at /projects/<slug>.html and French at
/projects/fr/<slug>.html. Pages share the landing page's workspace shell
(style.css + ide.js); the diagram is drawn by projects/diagram.js.
"""

import glob
import html
import json
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "tools", "projects.json")
DATA_FR = os.path.join(ROOT, "tools", "projects.fr.json")
CAPTIONS = os.path.join(ROOT, "assets", "screenshots", "captions.json")
OUT_DIR = os.path.join(ROOT, "projects")
SITE = "https://benromdhaneaziz-github-io.vercel.app"
AVATAR = "https://avatars.githubusercontent.com/u/94076528?v=4"

UI = {
    "en": {
        "back": "&#8592; All projects",
        "overview": "Overview",
        "what": "What it does",
        "architecture": "Architecture",
        "stack": "Tech stack",
        "notes": "Notes &amp; decisions",
        "diagramNote": "Diagram drawn from the actual codebase.",
        "privateNote": "Private repository — code is not public.",
        "portfolio": "Portfolio",
        "footer": 'Designed &amp; built by <strong>Mohamed Aziz Ben Romdhane</strong> &middot; <span id="footerYear">2026</span>',
        "stackGroups": {},
        "types": {},
        "status": {},
    }
}

# Strings added with the workspace redesign. French ones are merged into the
# "_ui" block read from projects.fr.json.
EXTRA = {
    "en": {
        "role": "My role",
        "problem": "The problem",
        "archSub": "Click any component to see what it does and why.",
        "archSubFlows": "Click any component to see what it does and why — or play a flow to watch a request travel through the system.",
        "notesTitle": "Engineering notes",
        "notesSub": "How it works, the decisions behind it and what came out of it.",
        "approach": "How it works",
        "decisions": "Key decisions",
        "challenges": "Challenges",
        "results": "Results",
        "screens": "Screens",
        "screensSub": "Real renders of the project. Each caption says exactly what the image is and how it was produced.",
        "stackSub": "Libraries, services and tools, grouped by layer.",
        "prev": "previous file",
        "next": "next file",
        "search": "Search projects, sections, commands…",
        "palette": "Type a command or search…",
        "open": "Open to opportunities",
        "explorer": "Explorer",
        "thisFile": "this case study",
        "close": "Close",
        "skip": "Skip to content",
        "diagram": {
            "explore": "Explore", "play": "▶ Play", "pause": "❚❚ Pause",
            "step": "Step", "of": "of", "receives": "Receives from", "sends": "Sends to",
            "involved": "Involved", "inspector": "Inspector",
            "hint": "Click a component in the diagram to see what it does, why it is built that way and what it talks to.",
            "diagramLabel": "Architecture diagram",
            "components": "Components", "flows": "Request flows",
            "kinds": {"client": "Client", "gateway": "Gateway", "service": "Service", "agent": "AI / agent",
                      "data": "Data store", "external": "External service", "infra": "Infrastructure"},
        },
    },
    "fr": {
        "role": "Mon rôle",
        "problem": "Le problème",
        "archSub": "Cliquez sur un composant pour voir ce qu’il fait et pourquoi.",
        "archSubFlows": "Cliquez sur un composant pour voir ce qu’il fait et pourquoi — ou lancez un parcours pour suivre une requête à travers le système.",
        "notesTitle": "Notes d’ingénierie",
        "notesSub": "Comment ça marche, les choix derrière, et ce qui en est sorti.",
        "approach": "Comment ça marche",
        "decisions": "Décisions clés",
        "challenges": "Difficultés",
        "results": "Résultats",
        "screens": "Captures",
        "screensSub": "Rendus réels du projet. Chaque légende précise ce que montre l’image et comment elle a été produite.",
        "stackSub": "Bibliothèques, services et outils, regroupés par couche.",
        "prev": "fichier précédent",
        "next": "fichier suivant",
        "search": "Rechercher projets, sections, commandes…",
        "palette": "Tapez une commande ou cherchez…",
        "open": "Ouvert aux opportunités",
        "explorer": "Explorateur",
        "thisFile": "cette étude de cas",
        "close": "Fermer",
        "skip": "Aller au contenu",
        "diagram": {
            "explore": "Explorer", "play": "▶ Lecture", "pause": "❚❚ Pause",
            "step": "Étape", "of": "sur", "receives": "Reçoit de", "sends": "Envoie à",
            "involved": "Composants impliqués", "inspector": "Inspecteur",
            "hint": "Cliquez sur un composant du diagramme pour voir ce qu’il fait, pourquoi il est conçu ainsi et avec quoi il communique.",
            "diagramLabel": "Diagramme d’architecture",
            "components": "Composants", "flows": "Parcours de requêtes",
            "kinds": {"client": "Client", "gateway": "Passerelle", "service": "Service", "agent": "IA / agent",
                      "data": "Stockage", "external": "Service externe", "infra": "Infrastructure"},
        },
    },
}

TYPE_BADGE = {"company": "company", "internship": "private", "school": "contrib", "personal": ""}
FOLDER = {"company": "worldsoft", "internship": "internships", "school": "esprit", "personal": "personal"}
FOLDER_ORDER = ["company", "internship", "school", "personal"]
# primary language of each project -> file glyph in the explorer and tabs
EXT = {
    "curvatrip": "py", "hotel-contract-saas": "py", "travel-crm": "py", "bvmt-analytics": "py",
    "anomaly-detection": "py", "time-series-fred": "r", "knowledge-graph": "py", "devops-project": "java",
    "simple-api-logger": "py", "smart-real-estate": "cpp", "pidev": "php", "eschool": "php",
    "pharmareport": "cs", "dotnet-core-training": "cs", "javafx-sustainable": "java",
    "hotel-nearest-places": "py", "flight-rag-chatbot": "py", "minecraft-llm-bot": "py",
}

FAVICON = (
    "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Cdefs%3E"
    "%3ClinearGradient id='g' x1='0' y1='0' x2='1' y2='1'%3E%3Cstop offset='0' stop-color='%234f46e5'/%3E"
    "%3Cstop offset='.5' stop-color='%237c3aed'/%3E%3Cstop offset='1' stop-color='%2306b6d4'/%3E"
    "%3C/linearGradient%3E%3C/defs%3E%3Crect width='64' height='64' rx='14' fill='url(%23g)'/%3E"
    "%3Ctext x='32' y='44' font-family='Inter,Arial,sans-serif' font-size='32' font-weight='800'"
    " fill='%23fff' text-anchor='middle'%3EAZ%3C/text%3E%3C/svg%3E"
)

GITHUB_SVG = ('<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 0C5.37 0 0 5.37 0 12c0 5.3 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 21.795 24 17.295 24 12c0-6.63-5.37-12-12-12"/></svg>')


def e(text):
    return html.escape(str(text), quote=False)


def attr(text):
    return html.escape(str(text), quote=True)


def plain(text):
    """Tag-free, trimmed text for meta descriptions."""
    text = re.sub(r"\s+", " ", text).strip()
    return attr(text[:180])


def pick(value, lang):
    """A bilingual {"en","fr"} value in the page language (English as fallback)."""
    if isinstance(value, dict) and ("en" in value or "fr" in value):
        return value.get(lang) or value.get("en") or ""
    return value or ""


# ---------- Mermaid fallback: nodes and edges for projects without diagram data ----------

NODE_RE = re.compile(r'(\w+)\s*(\[\(|\(\(|\[|\(|\{)\s*"?(.*?)"?\s*(\)\]|\)\)|\]|\)|\})')
ARROW_RE = re.compile(r'\s*(?:-->|-\.->|==>|---)\s*(?:\|([^|]*)\|)?\s*')
KIND_HINTS = [
    ("data", r"\b(db|database|oracle|sqlite|mysql|mongo|postgres|faiss|chroma|pinecone|index|cache|csv|dataset|logs?\.db)\b"),
    ("agent", r"\b(llm|gpt|llama|gemini|deepseek|groq|openrouter|agent|rag|chatbot|model|bert|rgcn|embedding)"),
    ("client", r"\b(app|ui|streamlit|dashboard|angular|react|flutter|browser|client|javafx|frontend|twig|razor)\b"),
    ("gateway", r"\b(nginx|gateway|load balancer|proxy)\b"),
    ("external", r"\b(api|amadeus|gds|openweather|openroute|osm|overpass|satim|site|news|fred|kaggle|nsl-kdd|minecraft|rcon)\b"),
    ("infra", r"\b(docker|prometheus|grafana|jenkins|ci|maven|systemd)\b"),
]


def guess_kind(label, shape):
    if shape == "[(":
        return "data"
    low = label.lower()
    for kind, pattern in KIND_HINTS:
        if re.search(pattern, low):
            return kind
    return "service"


def from_mermaid(src):
    nodes, order, edges = {}, [], []

    def node(token):
        m = NODE_RE.match(token.strip())
        if m:
            nid, shape, label = m.group(1), m.group(2), m.group(3)
            label = label.replace('"', "")
            parts = re.split(r"<br\s*/?>", label)
            if nid not in nodes:
                nodes[nid] = {"id": nid, "label": html.unescape(parts[0].strip()),
                              "sub": html.unescape(" · ".join(p.strip() for p in parts[1:])),
                              "kind": guess_kind(label, shape)}
                order.append(nid)
            return nid
        nid = token.strip().split()[0] if token.strip() else ""
        if nid and nid not in nodes:
            nodes[nid] = {"id": nid, "label": nid, "sub": "", "kind": "service"}
            order.append(nid)
        return nid

    for line in src.splitlines()[1:]:
        line = line.strip()
        if not line or line.startswith(("subgraph", "end", "classDef", "class ", "style ", "%%", "direction")):
            continue
        pieces, labels, pos = [], [], 0
        for m in ARROW_RE.finditer(line):
            pieces.append(line[pos:m.start()])
            labels.append(m.group(1))
            pos = m.end()
        pieces.append(line[pos:])
        # "A & B --> C" fans out
        groups = [[node(t) for t in piece.split("&") if t.strip()] for piece in pieces]
        for k, label in enumerate(labels):
            for a in groups[k]:
                for b in groups[k + 1]:
                    edge = {"from": a, "to": b}
                    if label:
                        edge["label"] = html.unescape(label.strip())
                    edges.append(edge)
    return {"nodes": [nodes[i] for i in order], "edges": edges, "flows": []}


def diagram_for(slug, p, study, lang):
    """Resolved (single-language) diagram data, or None."""
    if study.get("diagram"):
        d = study["diagram"]
        nodes = []
        for n in d["nodes"]:
            item = {"id": n["id"], "label": pick(n["label"], lang), "sub": pick(n.get("sub"), lang),
                    "kind": n.get("kind", "service"), "info": pick(n.get("info"), lang)}
            if isinstance(n.get("layer"), int):
                item["layer"] = n["layer"]
            nodes.append(item)
        edges = []
        for x in d["edges"]:
            edge = {"from": x["from"], "to": x["to"]}
            if x.get("label"):
                edge["label"] = pick(x["label"], lang)
            edges.append(edge)
        flows = [{"title": pick(f["title"], lang),
                  "steps": [{"nodes": s.get("nodes", []), "edges": s.get("edges", []),
                             "title": pick(s["title"], lang), "body": pick(s["body"], lang)} for s in f["steps"]]}
                 for f in study.get("flows") or []]
        return {"nodes": nodes, "edges": edges, "flows": flows}
    if p.get("architecture"):
        return from_mermaid(p["architecture"])
    return None


# ---------- page ----------

def build(slug, p, study, shots, order, lang="en"):
    ui = UI[lang]
    fr = lang == "fr"
    up = "../../" if fr else "../"      # path back to the site root
    here = "fr/" if fr else ""          # this language's page directory
    title = f'{p["title"]} — {p["tagline"]}'
    desc = plain(p["summary"][0])
    folder = FOLDER.get(p["type"], "projects")
    ext = EXT.get(slug, "txt")
    diagram = diagram_for(slug, p, study, lang)

    idx = order.index(slug)
    prev_slug = order[idx - 1] if idx > 0 else None
    next_slug = order[idx + 1] if idx < len(order) - 1 else None

    # sections present on this page: (id, file name, explorer glyph)
    sections = [("overview", "README.md", "fi-md")]
    if diagram and diagram["nodes"]:
        sections.append(("architecture", "architecture.viz", "fi-viz"))
    has_notes = bool(any(study.get(k) for k in ("approach", "decisions", "challenges", "results"))
                     or p.get("highlights") or p.get("notes"))
    if has_notes:
        sections.append(("notes", "notes.md", "fi-md"))
    if shots:
        sections.append(("screens", "screens/", "fi-dir"))
    if p.get("stack"):
        sections.append(("stack", "stack.json", "fi-json"))

    type_label = ui["types"].get(p["type"], p["typeLabel"]) if fr and p["type"] != "company" else p["typeLabel"]
    status = ui["status"].get(p.get("status", ""), p.get("status", "")) if p.get("status") else ""
    og_image = f'{SITE}/{shots[0]["file"]}' if shots else AVATAR

    out = []
    add = out.append

    add("<!DOCTYPE html>")
    add(f'<html lang="{lang}">')
    add("<head>")
    add('  <meta charset="UTF-8" />')
    add('  <meta name="viewport" content="width=device-width, initial-scale=1.0" />')
    add(f"  <title>{e(title)} | Mohamed Aziz Ben Romdhane</title>")
    add(f'  <meta name="description" content="{desc}" />')
    add(f'  <link rel="canonical" href="{SITE}/projects/{here}{slug}.html" />')
    add(f'  <link rel="alternate" hreflang="en" href="{SITE}/projects/{slug}.html" />')
    add(f'  <link rel="alternate" hreflang="fr" href="{SITE}/projects/fr/{slug}.html" />')
    add('  <meta property="og:type" content="article" />')
    add(f'  <meta property="og:title" content="{attr(title)}" />')
    add(f'  <meta property="og:description" content="{desc}" />')
    add(f'  <meta property="og:url" content="{SITE}/projects/{here}{slug}.html" />')
    add(f'  <meta property="og:image" content="{og_image}" />')
    add('  <meta name="theme-color" content="#0a0b10" />')
    add(f'  <link rel="icon" href="{FAVICON}" />')
    add("""  <script>
    (function () {
      var CANONICAL_ORIGIN = 'https://benromdhaneaziz-github-io.vercel.app';
      if (location.hostname.indexOf('github.io') !== -1) {
        location.replace(CANONICAL_ORIGIN + location.pathname + location.search + location.hash);
      }
    })();
  </script>""")
    add('  <link rel="preconnect" href="https://fonts.googleapis.com" />')
    add('  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />')
    add('  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=JetBrains+Mono:wght@400;500;600;700&display=swap" rel="stylesheet" />')
    add(f'  <link rel="stylesheet" href="{up}style.css" />')
    add(f'  <link rel="stylesheet" href="{up}projects/project.css" />')
    add("</head>")
    add("<body>")
    # Dark is the default look; set it (and the explorer state) before first
    # paint so the page never flashes. Only an explicit "light" choice opts out.
    add("""  <script>
    try {
      if (localStorage.getItem('theme') !== 'light') document.body.classList.add('dark');
      if (localStorage.getItem('explorer') === 'closed') document.body.classList.add('sb-collapsed');
    } catch (e) { document.body.classList.add('dark'); }
  </script>""")
    add(f'  <a class="skip-link" href="#main">{ui["skip"]}</a>')

    # --- title bar ---
    en_href = f"../{slug}.html" if fr else f"{slug}.html"
    fr_href = f"{slug}.html" if fr else f"fr/{slug}.html"
    add('  <header class="titlebar">')
    add('    <div class="tb-left">')
    add('      <span class="tb-lights" aria-hidden="true"><i></i><i></i><i></i></span>')
    add('      <button type="button" class="tb-icon tb-menu" id="hamburger" aria-label="Toggle explorer" aria-controls="sidebar">')
    add('        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 6h16M4 12h16M4 18h16"/></svg>')
    add('      </button>')
    add(f'      <a href="{up}index.html" class="tb-brand" data-home>aziz<span>@</span>worldsoft<span class="tb-brand-path">: ~/portfolio/projects/{folder}</span></a>')
    add('    </div>')
    add('    <button type="button" class="tb-search" id="paletteOpen" aria-haspopup="dialog" aria-controls="palette">')
    add('      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>')
    add(f'      <span class="tb-search-label">{ui["search"]}</span>')
    add('      <kbd>Ctrl K</kbd>')
    add('    </button>')
    add('    <div class="tb-right">')
    cv = "Mohamed_Aziz_Ben_Romdhane_CV_FR.pdf" if fr else "Mohamed_Aziz_Ben_Romdhane_CV.pdf"
    add(f'      <a href="{up}assets/cv/{cv}" class="tb-cv cv-link" download>')
    add('        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>')
    add('        <span>CV</span>')
    add('      </a>')
    add('      <div class="lang-switch" role="group" aria-label="Language / Langue">')
    add(f'        <a class="lang-btn{"" if fr else " active"}" href="{en_href}" hreflang="en">EN</a>')
    add(f'        <a class="lang-btn{" active" if fr else ""}" href="{fr_href}" hreflang="fr">FR</a>')
    add('      </div>')
    add('      <button type="button" class="tb-icon theme-toggle" id="themeToggle" aria-label="Toggle dark mode">')
    add('        <svg class="icon-sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4.5"/><path d="M12 1.5v2.5M12 20v2.5M4.2 4.2l1.8 1.8M18 18l1.8 1.8M1.5 12H4M20 12h2.5M4.2 19.8 6 18M18 6l1.8-1.8"/></svg>')
    add('        <svg class="icon-moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z"/></svg>')
    add('      </button>')
    add('    </div>')
    add('  </header>')

    # --- activity bar ---
    add('  <nav class="activitybar" aria-label="Workspace">')
    add('    <button type="button" class="ab-btn is-active" id="explorerToggle" aria-label="Toggle explorer" aria-pressed="true" data-tip="Explorer">')
    add('      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M14 3H6a2 2 0 00-2 2v14a2 2 0 002 2h12a2 2 0 002-2V9z"/><path d="M14 3v6h6"/></svg>')
    add('    </button>')
    add('    <button type="button" class="ab-btn" data-action="palette" aria-label="Search" data-tip="Search  Ctrl K">')
    add('      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>')
    add('    </button>')
    add(f'    <a class="ab-btn" href="{up}index.html#projects" aria-label="{ui["portfolio"]}" data-tip="projects/">')
    add('      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>')
    add('    </a>')
    repo = next((ln["url"] for ln in (p.get("links") or []) if "github.com" in ln["url"]), None)
    if repo:
        add(f'    <a class="ab-btn" href="{attr(repo)}" target="_blank" rel="noopener" aria-label="GitHub" data-tip="GitHub">')
        add('      ' + GITHUB_SVG.replace('fill="currentColor"', 'fill="currentColor" style="width:20px;height:20px"'))
        add('    </a>')
    add('    <span class="ab-spacer"></span>')
    add(f'    <a class="ab-btn ab-avatar" href="{up}index.html#about" aria-label="Mohamed Aziz Ben Romdhane" data-tip="about.md">')
    add(f'      <img src="{AVATAR}" alt="" width="28" height="28" />')
    add('    </a>')
    add('  </nav>')

    # --- explorer ---
    add('  <aside class="sidebar" id="sidebar" aria-label="Explorer">')
    add(f'    <div class="sb-title">{ui["explorer"]}</div>')
    add('    <details class="tree-group" open>')
    add(f'      <summary>{e(slug)}</summary>')
    add('      <ul class="tree" id="navLinks">')
    for sid, fname, glyph in sections:
        add(f'        <li><a href="#{sid}" class="fi {glyph}">{fname}</a></li>')
    add('      </ul>')
    add('    </details>')
    add('    <details class="tree-group" open>')
    add('      <summary>case-studies</summary>')
    add('      <ul class="tree">')
    for typ in FOLDER_ORDER:
        group = [s for s in order if DATA_CACHE[s]["type"] == typ]
        if not group:
            continue
        add(f'        <li><details class="tree-dir" open><summary class="fi fi-folder">{FOLDER[typ]}</summary><ul>')
        for s in group:
            current = ' aria-current="page" class="fi fi-{0} active"'.format(EXT.get(s, "txt")) if s == slug \
                else ' class="fi fi-{0}"'.format(EXT.get(s, "txt"))
            add(f'          <li><a{current} href="{s}.html" data-case="{s}" title="{attr(DATA_CACHE[s]["title"])}">{s}.{EXT.get(s, "txt")}</a></li>')
        add('        </ul></details></li>')
    add('      </ul>')
    add('    </details>')
    add('    <details class="tree-group" open>')
    add('      <summary>portfolio</summary>')
    add('      <ul class="tree">')
    for anchor, fname, glyph in [("hero", "README.md", "fi-md"), ("about", "about.md", "fi-md"),
                                 ("experience", "experience.log", "fi-log"), ("skills", "skills.json", "fi-json"),
                                 ("projects", "projects/", "fi-dir"), ("contact", "contact.sh", "fi-sh")]:
        add(f'        <li><a class="fi {glyph}" href="{up}index.html#{anchor}">{fname}</a></li>')
    add('      </ul>')
    add('    </details>')
    add('  </aside>')
    add('  <div class="sb-backdrop" id="sbBackdrop" hidden></div>')

    # --- editor ---
    add('  <main class="editor" id="main">')
    add('    <div class="tabs" role="navigation" aria-label="Open files">')
    add('      <div class="tabs-row" id="tabs">')
    for k, (sid, fname, glyph) in enumerate(sections):
        add(f'        <a class="tab fi {glyph}{" is-active" if k == 0 else ""}" href="#{sid}">{fname}</a>')
    add('      </div>')
    add(f'      <div class="crumbs" aria-hidden="true">projects <span>›</span> {folder} <span>›</span> {e(slug)} <span>›</span> <b id="crumbFile">README.md</b></div>')
    add('    </div>')

    # README.md — overview
    add('    <section class="doc doc-overview" id="overview" data-file="README.md">')
    add(f'      <p class="term"><span class="t-user">aziz@worldsoft</span><span class="t-dim">:~/projects$</span> <span class="t-cmd">cat {folder}/{e(slug)}/README.md</span></p>')
    add('      <div class="case-badges">')
    add(f'        <span class="project-badge {TYPE_BADGE.get(p["type"], "")}">{e(type_label)}</span>')
    if status:
        add(f'        <span class="project-badge wip">{e(status)}</span>')
    if p.get("period"):
        add(f'        <span class="case-period">{e(p["period"])}</span>')
    add('      </div>')
    add(f'      <h1 class="case-title"><span class="case-icon" aria-hidden="true">{p["icon"]}</span>{e(p["title"])}</h1>')
    add(f'      <p class="case-tagline">{e(p["tagline"])}</p>')
    links = p.get("links") or []
    if links:
        add('      <div class="case-links">')
        for k, ln in enumerate(links):
            cls = "btn btn-run" if k == 0 else "btn btn-ghost"
            icon = GITHUB_SVG if "github.com" in ln["url"] else ""
            add(f'        <a class="{cls}" href="{attr(ln["url"])}" target="_blank" rel="noopener">{icon}<span>{e(ln["label"])}</span> &#8599;</a>')
        add('      </div>')
    else:
        add(f'      <p class="case-private">&#128274; {ui["privateNote"]}</p>')
    metrics = p.get("metrics") or []
    if metrics:
        add('      <div class="case-metrics">')
        for m in metrics:
            add(f'        <div class="case-metric"><b>{e(m["value"])}</b><span>{e(m["label"])}</span></div>')
        add('      </div>')
    add('      <div class="case-intro">')
    add('        <div class="case-summary">')
    add(f'          <h2 class="section-title">{ui["overview"]}</h2>')
    for para in p["summary"]:
        add(f'          <p>{e(para)}</p>')
    add('        </div>')
    facts = [(ui["role"], pick(study.get("role"), lang)), (ui["problem"], pick(study.get("problem"), lang))]
    facts = [(h, t) for h, t in facts if t]
    if facts:
        add('        <aside class="case-facts">')
        for head, text in facts:
            add(f'          <div class="fact-card"><h3>{head}</h3><p>{e(text)}</p></div>')
        add('        </aside>')
    add('      </div>')
    add('    </section>')

    # architecture.viz — interactive diagram
    if diagram and diagram["nodes"]:
        flows = diagram["flows"]
        add('    <section class="doc" id="architecture" data-file="architecture.viz">')
        add('      <header class="doc-head">')
        add(f'        <h2 class="section-title">{ui["architecture"]}</h2>')
        add(f'        <p class="section-subtitle">{ui["archSubFlows"] if flows else ui["archSub"]}</p>')
        add('      </header>')
        add('      <div class="arch" data-diagram>')
        add(f'        <div class="arch-toolbar" role="group" aria-label="{attr(ui["diagram"]["diagramLabel"])}"></div>')
        add('        <div class="arch-main">')
        add('          <div class="arch-canvas"></div>')
        add('          <aside class="arch-inspector" aria-live="polite"></aside>')
        add('        </div>')
        add('        <div class="flow-controls" hidden>')
        add('          <button type="button" data-flow="prev" aria-label="Previous step">&#9664;</button>')
        add('          <span class="flow-count"></span>')
        add('          <button type="button" data-flow="next" aria-label="Next step">&#9654;</button>')
        add(f'          <button type="button" data-flow="play" aria-pressed="false">{ui["diagram"]["play"]}</button>')
        add('        </div>')
        add('        <ol class="flow-steps" hidden></ol>')
        # readable without JavaScript (and by crawlers): every component and flow as text
        add('        <div class="arch-fallback">')
        add(f'          <h3>{ui["diagram"]["components"]}</h3>')
        add('          <dl>')
        for n in diagram["nodes"]:
            sub = f' &#8212; {e(n["sub"])}' if n.get("sub") else ""
            add(f'            <div><dt>{e(n["label"])}{sub}</dt><dd>{e(n.get("info", ""))}</dd></div>')
        add('          </dl>')
        for f in flows:
            add(f'          <h3>{e(f["title"])}</h3>')
            add('          <ol>')
            for s in f["steps"]:
                add(f'            <li><strong>{e(s["title"])}</strong> &#8212; {e(s["body"])}</li>')
            add('          </ol>')
        add('        </div>')
        add('      </div>')
        payload = dict(diagram, ui=ui["diagram"])
        add('      <script type="application/json" id="diagram-data">'
            + json.dumps(payload, ensure_ascii=False).replace("</", "<\\/") + '</script>')
        add('    </section>')

    # notes.md — engineering notes
    if has_notes:
        add('    <section class="doc" id="notes" data-file="notes.md">')
        add('      <header class="doc-head">')
        add(f'        <h2 class="section-title">{ui["notesTitle"]}</h2>')
        add(f'        <p class="section-subtitle">{ui["notesSub"]}</p>')
        add('      </header>')
        add('      <div class="notes">')
        approach = [pick(x, lang) for x in study.get("approach") or []]
        if approach:
            add('        <section class="note-section">')
            add(f'          <h3>{ui["approach"]}</h3>')
            add('          <ul class="bullet-list">' + "".join(f"<li>{e(x)}</li>" for x in approach) + '</ul>')
            add('        </section>')
        if p.get("highlights"):
            add('        <section class="note-section">')
            add(f'          <h3>{ui["what"]}</h3>')
            add('          <ul class="bullet-list">' + "".join(f"<li>{e(h)}</li>" for h in p["highlights"]) + '</ul>')
            add('        </section>')
        for key, prefix, extra_cls in (("decisions", "D", ""), ("challenges", "C", " is-challenge")):
            cards = study.get(key) or []
            if not cards:
                continue
            add('        <section class="note-section">')
            add(f'          <h3>{ui[key]}</h3>')
            add('          <div class="card-grid">')
            for k, c in enumerate(cards, 1):
                add(f'            <article class="note-card{extra_cls}"><span class="note-id">{prefix}{k:02d}</span>'
                    f'<h4>{e(pick(c["title"], lang))}</h4><p>{e(pick(c["body"], lang))}</p></article>')
            add('          </div>')
            add('        </section>')
        # The original notes were the source for the decisions and challenges;
        # once those exist, showing both would say the same thing twice.
        if p.get("notes") and not (study.get("decisions") or study.get("challenges")):
            add('        <section class="note-section">')
            add(f'          <h3>{ui["notes"]}</h3>')
            add('          <div class="card-grid">')
            for k, n in enumerate(p["notes"], 1):
                add(f'            <article class="note-card"><span class="note-id">N{k:02d}</span>'
                    f'<h4>{e(n["title"])}</h4><p>{e(n["body"])}</p></article>')
            add('          </div>')
            add('        </section>')
        results = [pick(x, lang) for x in study.get("results") or []]
        if results:
            add('        <section class="note-section">')
            add(f'          <h3>{ui["results"]}</h3>')
            add('          <ul class="bullet-list check-list">' + "".join(f"<li>{e(x)}</li>" for x in results) + '</ul>')
            add('        </section>')
        add('      </div>')
        add('    </section>')

    # screens/ — real renders
    if shots:
        add('    <section class="doc" id="screens" data-file="screens/">')
        add('      <header class="doc-head">')
        add(f'        <h2 class="section-title">{ui["screens"]}</h2>')
        add(f'        <p class="section-subtitle">{ui["screensSub"]}</p>')
        add('      </header>')
        add('      <div class="shots">')
        for s in shots:
            cap = pick(s["caption"], lang)
            name = os.path.basename(s["file"])
            add('        <figure class="shot">')
            add(f'          <div class="shot-bar" aria-hidden="true"><i></i><i></i><i></i><span>{e(name)}</span></div>')
            add(f'          <button type="button" data-zoom="{attr(cap)}"><img src="{up}{s["file"]}" alt="{attr(cap)}" loading="lazy" width="{s.get("width", 1600)}" height="{s.get("height", 1000)}" /></button>')
            add(f'          <figcaption><span class="shot-kind">{e(s.get("kind", ""))}</span>{e(cap)}</figcaption>')
            add('        </figure>')
        add('      </div>')
        add('    </section>')

    # stack.json
    if p.get("stack"):
        groups = list(p["stack"].items())
        add('    <section class="doc" id="stack" data-file="stack.json">')
        add('      <header class="doc-head">')
        add(f'        <h2 class="section-title">{ui["stack"]}</h2>')
        add(f'        <p class="section-subtitle">{ui["stackSub"]}</p>')
        add('      </header>')
        add('      <div class="code-window">')
        add('        <div class="code-bar"><span class="fi fi-json">stack.json</span><span class="code-meta">JSON &#183; UTF-8</span></div>')
        add('        <div class="code">')
        add('          <div class="ln"><span class="lc"><span class="tk-p">{</span></span></div>')
        for k, (group, items) in enumerate(groups):
            name = ui["stackGroups"].get(group, group)
            values = '<span class="tk-p">, </span>'.join(f'<span class="tk-s skill-tag">"{e(it)}"</span>' for it in items)
            comma = "," if k < len(groups) - 1 else ""
            add(f'          <div class="ln"><span class="lc in"><span class="tk-k">"{e(name)}"</span><span class="tk-p">: [</span>{values}<span class="tk-p">]{comma}</span></span></div>')
        add('          <div class="ln"><span class="lc"><span class="tk-p">}</span></span></div>')
        add('        </div>')
        add('      </div>')
        add('    </section>')

    # previous / next file
    add('    <footer class="doc-end">')
    add('      <nav class="case-nav">')
    if prev_slug:
        add(f'        <a href="{prev_slug}.html"><small>&#8592; {ui["prev"]} &#183; {prev_slug}.{EXT.get(prev_slug, "txt")}</small><strong>{e(DATA_CACHE[prev_slug]["title"])}</strong></a>')
    if next_slug:
        add(f'        <a class="next" href="{next_slug}.html"><small>{ui["next"]} &#183; {next_slug}.{EXT.get(next_slug, "txt")} &#8594;</small><strong>{e(DATA_CACHE[next_slug]["title"])}</strong></a>')
    add('      </nav>')
    add('      <p class="eof">-- EOF --</p>')
    add(f'      <p>{ui["footer"]}</p>')
    add('    </footer>')
    add('  </main>')

    # --- status bar ---
    add('  <footer class="statusbar">')
    add('    <div class="sbar-left">')
    add('      <span class="sbar-item sbar-branch"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="6" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="9" r="2"/><path d="M6 7v10M18 11c0 4-6 3-12 6"/></svg>main</span>')
    add(f'      <span class="sbar-item">{e(type_label)}</span>')
    if status:
        add(f'      <span class="sbar-item sbar-hide-sm">{e(status)}</span>')
    add('    </div>')
    add('    <div class="sbar-right">')
    add('      <span class="sbar-item sbar-hide-sm" id="sbarFile">README.md</span>')
    add(f'      <span class="sbar-item">{lang.upper()}</span>')
    add('      <span class="sbar-item sbar-hide-sm">UTF-8</span>')
    add('    </div>')
    add('  </footer>')

    # --- command palette ---
    add('  <div class="palette" id="palette" hidden>')
    add('    <div class="palette-box" role="dialog" aria-modal="true" aria-label="Command palette">')
    add('      <div class="palette-input">')
    add('        <span aria-hidden="true">&gt;</span>')
    add(f'        <input type="text" id="paletteInput" placeholder="{attr(ui["palette"])}" autocomplete="off" spellcheck="false" role="combobox" aria-expanded="true" aria-controls="paletteList" aria-autocomplete="list" />')
    add('        <kbd>Esc</kbd>')
    add('      </div>')
    add('      <ul class="palette-list" id="paletteList" role="listbox"></ul>')
    add('    </div>')
    add('  </div>')

    if shots:
        add('  <dialog class="lightbox" id="lightbox">')
        add(f'    <button type="button" class="lightbox-close" aria-label="{ui["close"]}">&#10005;</button>')
        add('    <img src="" alt="" />')
        add('    <p></p>')
        add('  </dialog>')

    add(f'  <script defer src="{up}ide.js"></script>')
    if diagram and diagram["nodes"]:
        add(f'  <script defer src="{up}projects/diagram.js"></script>')
    add(f'  <script defer src="{up}projects/project.js"></script>')
    add("</body>")
    add("</html>")
    return "\n".join(out) + "\n"


# ---------- data ----------

with open(DATA, encoding="utf-8") as fh:
    DATA_CACHE = json.load(fh)

with open(DATA_FR, encoding="utf-8") as fh:
    FR_DATA = json.load(fh)

UI["fr"] = FR_DATA.pop("_ui")
for lang in ("en", "fr"):
    UI[lang].update(EXTRA[lang])

STUDIES = {}
for path in sorted(glob.glob(os.path.join(ROOT, "tools", "case_studies.*.json"))):
    with open(path, encoding="utf-8") as fh:
        STUDIES.update(json.load(fh))

SHOTS = {}
if os.path.exists(CAPTIONS):
    with open(CAPTIONS, encoding="utf-8") as fh:
        SHOTS = json.load(fh)


def french(slug, base):
    """English project merged with its French copy; untranslated keys fall back."""
    tr = FR_DATA.get(slug)
    if not tr:
        return None
    merged = dict(base)
    for key in ("tagline", "summary", "highlights", "notes"):
        if tr.get(key):
            merged[key] = tr[key]
    labels = tr.get("metrics") or []
    if labels and base.get("metrics"):
        merged["metrics"] = [
            {"value": m["value"], "label": labels[i] if i < len(labels) else m["label"]}
            for i, m in enumerate(base["metrics"])
        ]
    return merged


order = list(DATA_CACHE.keys())
os.makedirs(OUT_DIR, exist_ok=True)
os.makedirs(os.path.join(OUT_DIR, "fr"), exist_ok=True)

written = untranslated = 0
for slug, project in DATA_CACHE.items():
    study = STUDIES.get(slug, {})
    shots = SHOTS.get(slug, [])
    with open(os.path.join(OUT_DIR, f"{slug}.html"), "w", encoding="utf-8") as fh:
        fh.write(build(slug, project, study, shots, order, "en"))
    written += 1

    fr_project = french(slug, project)
    if fr_project:
        with open(os.path.join(OUT_DIR, "fr", f"{slug}.html"), "w", encoding="utf-8") as fh:
            fh.write(build(slug, fr_project, study, shots, order, "fr"))
        written += 1
    else:
        untranslated += 1
        print(f"  {slug}: no French content")

with_study = sum(1 for s in order if STUDIES.get(s, {}).get("diagram"))
print(f"\n{written} pages written ({untranslated} without a French version); "
      f"{with_study}/{len(order)} with an interactive diagram from case-study data, "
      f"{sum(1 for s in order if SHOTS.get(s))} with screenshots")

# --- sitemap: the landing page plus both language versions of every study ---
sitemap = ['<?xml version="1.0" encoding="UTF-8"?>',
           '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"',
           '        xmlns:xhtml="http://www.w3.org/1999/xhtml">']


def sm_entry(loc, en_url, fr_url, priority):
    sitemap.append("  <url>")
    sitemap.append(f"    <loc>{loc}</loc>")
    sitemap.append(f'    <xhtml:link rel="alternate" hreflang="en" href="{en_url}" />')
    sitemap.append(f'    <xhtml:link rel="alternate" hreflang="fr" href="{fr_url}" />')
    sitemap.append("    <changefreq>monthly</changefreq>")
    sitemap.append(f"    <priority>{priority}</priority>")
    sitemap.append("  </url>")


sm_entry(f"{SITE}/", f"{SITE}/", f"{SITE}/", "1.0")
for slug in order:
    en_url = f"{SITE}/projects/{slug}.html"
    fr_url = f"{SITE}/projects/fr/{slug}.html"
    sm_entry(en_url, en_url, fr_url, "0.8")
    if os.path.exists(os.path.join(OUT_DIR, "fr", f"{slug}.html")):
        sm_entry(fr_url, en_url, fr_url, "0.6")
sitemap.append("</urlset>")

with open(os.path.join(ROOT, "sitemap.xml"), "w", encoding="utf-8") as fh:
    fh.write("\n".join(sitemap) + "\n")

print(f"sitemap.xml: {sum(1 for line in sitemap if line.strip().startswith('<loc>'))} urls")
