#!/usr/bin/env python3
"""Produce real renders of the public projects: an actual interface, an actual
plot the project produced, or actual program output. Nothing here is an image of
source code (the site shows code as live HTML) and nothing is an invented UI.

Per project:

  simple-api-logger  the project's own FastAPI app, run locally against the
                     logs.db committed in its repo, screenshotted in Chromium
  bvmt-analytics     the Market Data Index page of the project's Streamlit app,
                     run locally on the TUNINDEX history committed in its repo
  time-series-fred   figures cut out of the project's own knitted R report
  anomaly-detection  figures stored in the project's notebook outputs
  knowledge-graph    a figure stored in the project's Graph_Embedding notebook

Projects that need MongoDB, paid API keys, a game server, a commercial licence
or a missing theme are skipped on purpose; see SKIPPED at the bottom.

Setup (any Python 3.10+):  pip install pillow playwright && playwright install chromium
Run from anywhere:         python tools/build_shots.py
Scratch space (clones, virtualenvs, server copies) lives outside the repo:
$SHOTS_WORK, defaulting to <tempdir>/portfolio-shots. Needs git and network.

Writes assets/screenshots/<slug>-<n>.png (or .jpg when a PNG would exceed
450 KB) plus captions.json, which tools/build_pages.py can read.
"""

import base64
import contextlib
import io
import json
import os
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request

from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "assets", "screenshots")
WORK = os.environ.get("SHOTS_WORK") or os.path.join(tempfile.gettempdir(), "portfolio-shots")
REPOS = os.path.join(WORK, "repos")
RUN = os.path.join(WORK, "run")

VIEWPORT = {"width": 1600, "height": 1000}
MAX_BYTES = 450 * 1024

os.makedirs(OUT, exist_ok=True)
os.makedirs(REPOS, exist_ok=True)
os.makedirs(RUN, exist_ok=True)

PROJECTS = json.load(open(os.path.join(ROOT, "tools", "projects.json"), encoding="utf-8"))
ORDER = list(PROJECTS.keys())
CAPTIONS = {}


# --------------------------------------------------------------------------
# plumbing
# --------------------------------------------------------------------------

def repo_dir(slug):
    """Shallow clone of the project's public repo (first link in projects.json)."""
    dest = os.path.join(REPOS, slug)
    if not os.path.isdir(os.path.join(dest, ".git")):
        url = PROJECTS[slug]["links"][0]["url"]
        env = dict(os.environ, GIT_TERMINAL_PROMPT="0")
        subprocess.run(["git", "clone", "--depth", "1", "-q", url, dest], check=True, env=env)
    return dest


def venv_python(name, packages):
    d = os.path.join(WORK, "venv-" + name)
    win = os.name == "nt"
    py = os.path.join(d, "Scripts" if win else "bin", "python.exe" if win else "python")
    if not os.path.exists(py):
        subprocess.run([sys.executable, "-m", "venv", d], check=True)
        subprocess.run([py, "-m", "pip", "install", "-q", *packages], check=True)
    return py


def free_port(preferred=None):
    for port in ([preferred] if preferred else []) + [0]:
        with socket.socket() as s:
            try:
                s.bind(("127.0.0.1", port))
            except OSError:
                continue
            return s.getsockname()[1]


@contextlib.contextmanager
def serve(cmd, cwd, port, log_name):
    """Run a dev server, wait until it answers, stop it afterwards."""
    log = open(os.path.join(WORK, log_name), "wb")
    proc = subprocess.Popen(cmd, cwd=cwd, stdout=log, stderr=subprocess.STDOUT)
    try:
        deadline = time.time() + 90
        while True:
            try:
                urllib.request.urlopen(f"http://127.0.0.1:{port}/", timeout=2)
                break
            except Exception:                                    # noqa: BLE001
                if proc.poll() is not None or time.time() > deadline:
                    raise RuntimeError(f"server for {log_name} did not start")
                time.sleep(0.5)
        yield f"http://127.0.0.1:{port}"
    finally:
        if os.name == "nt":
            subprocess.run(["taskkill", "/F", "/T", "/PID", str(proc.pid)], capture_output=True)
        else:
            proc.terminate()
        proc.wait()
        log.close()


def pad_16x10(img, bg=(255, 255, 255)):
    """Pad (never scale) a figure onto a 16:10 canvas in its own background colour."""
    img = img.convert("RGB")
    w, h = img.size
    if w / h < 1.6:
        cw, ch = round(h * 1.6), h
    else:
        cw, ch = w, round(w / 1.6)
    canvas = Image.new("RGB", (cw, ch), bg)
    canvas.paste(img, ((cw - w) // 2, (ch - h) // 2))
    return canvas


def emit(slug, n, img, kind, en, fr):
    """Save one image under the size budget and record its caption."""
    img = img.convert("RGB")
    rel = f"assets/screenshots/{slug}-{n}.png"
    path = os.path.join(ROOT, rel)
    img.save(path, optimize=True)
    if os.path.getsize(path) > MAX_BYTES:
        rel = f"assets/screenshots/{slug}-{n}.jpg"
        os.remove(path)
        path = os.path.join(ROOT, rel)
        for quality in (92, 88, 84, 80, 74):
            img.save(path, quality=quality, optimize=True)
            if os.path.getsize(path) <= MAX_BYTES:
                break
    size = os.path.getsize(path)
    assert size <= MAX_BYTES, f"{rel} is {size} bytes"
    CAPTIONS.setdefault(slug, []).append({
        "file": rel, "kind": kind, "caption": {"en": en, "fr": fr},
        "width": img.size[0], "height": img.size[1],
    })
    print(f"  {rel:48} {img.size[0]}x{img.size[1]}  {size // 1024} KB")


def shot(page):
    return Image.open(io.BytesIO(page.screenshot()))


def clear_old(slug):
    for name in os.listdir(OUT):
        if re.match(rf"{re.escape(slug)}-\d+\.(png|jpg)$", name):
            os.remove(os.path.join(OUT, name))


# --------------------------------------------------------------------------
# simple-api-logger: run the real FastAPI app on the committed logs.db
# --------------------------------------------------------------------------

def build_simple_api_logger(browser):
    slug = "simple-api-logger"
    clear_old(slug)
    src = repo_dir(slug)
    run = os.path.join(RUN, slug)
    shutil.rmtree(run, ignore_errors=True)
    shutil.copytree(src, run, ignore=shutil.ignore_patterns(".git", "__pycache__"))
    # fastapi and starlette are pinned to the repo's versions (newer Starlette drops
    # the TemplateResponse call it uses); pydantic floats because the pinned 2.10.6
    # has no wheel for current Python releases.
    py = venv_python("logger", ["fastapi==0.115.8", "starlette==0.45.3", "pydantic", "uvicorn", "jinja2"])
    port = free_port(8000)          # the port its README and the committed logs use
    cmd = [py, "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", str(port)]
    with serve(cmd, run, port, "logger.log") as base:
        page = browser.new_page(viewport=VIEWPORT, device_scale_factor=1)
        page.goto(base, wait_until="networkidle")
        page.wait_for_function(
            "document.getElementById('totalRequests').innerText !== '0'"
            " && document.querySelectorAll('#logsTableBody tr').length > 0")
        page.wait_for_timeout(600)
        emit(slug, 1, shot(page), "ui",
             "The project's own FastAPI dashboard, run locally against the logs.db committed in its repository "
             "(about a thousand requests the author logged while developing it, February 2025). The newest rows "
             "at the top are the page-load requests of this render.",
             "Le tableau de bord FastAPI du projet, lancé en local sur le fichier logs.db versionné dans son dépôt "
             "(environ un millier de requêtes consignées par l'auteur pendant le développement, février 2025). "
             "Les lignes les plus récentes, en haut, sont les requêtes de chargement de cette capture.")

        page.select_option("#statusFilter", "500")
        page.wait_for_function(
            "(() => { const r = [...document.querySelectorAll('#logsTableBody tr')];"
            " return r.length > 0 && r.every(x => x.children[5].innerText.trim() === '500'); })()")
        page.wait_for_timeout(400)
        emit(slug, 2, shot(page), "ui",
             "The same dashboard filtered to status 500: the failures produced on purpose by the trigger500 "
             "switch, as logged by the middleware.",
             "Le même tableau de bord filtré sur le statut 500 : les erreurs provoquées volontairement par "
             "l'interrupteur trigger500, telles que le middleware les a consignées.")
        page.close()


# --------------------------------------------------------------------------
# bvmt-analytics: run the real Streamlit page that needs no MongoDB
# --------------------------------------------------------------------------

def build_bvmt(browser):
    slug = "bvmt-analytics"
    clear_old(slug)
    repo = repo_dir(slug)
    py = venv_python("bvmt", ["streamlit", "pandas", "plotly", "prophet"])
    port = free_port()
    cmd = [py, "-m", "streamlit", "run", "pages_pi/MarketDataIndex.py",
           "--server.headless", "true", "--server.port", str(port),
           "--browser.gatherUsageStats", "false", "--client.toolbarMode", "viewer"]
    main = '[data-testid="stMain"]'
    with serve(cmd, repo, port, "bvmt.log") as base:
        page = browser.new_page(viewport=VIEWPORT, device_scale_factor=1)
        page.goto(base, wait_until="networkidle")
        page.wait_for_selector(".js-plotly-plot", timeout=90000)
        page.locator(f'{main} [data-testid="stSelectbox"]').first.click()
        page.get_by_role("option", name="TUNINDEX", exact=True).click()
        page.wait_for_timeout(3000)
        page.evaluate("document.activeElement && document.activeElement.blur()")
        page.mouse.move(1500, 900)
        emit(slug, 1, shot(page), "ui",
             "The Market Data Index page of the project's Streamlit app, run locally on the TUNINDEX price history "
             "committed in the repository: index selector, column selector and an interactive Plotly series.",
             "La page Market Data Index de l'application Streamlit du projet, lancée en local sur l'historique du "
             "TUNINDEX versionné dans le dépôt : choix de l'indice, choix de la colonne et courbe Plotly interactive.")

        page.evaluate(f"document.querySelector('{main}').scrollTo(0, 800)")
        page.wait_for_timeout(1500)
        emit(slug, 2, shot(page), "ui",
             "Further down the same page: open and close prices of TUNINDEX with a range slider, then the RSI "
             "risk indicator the module derives from the price data.",
             "Plus bas sur la même page : cours d'ouverture et de clôture du TUNINDEX avec curseur de période, puis "
             "l'indicateur de risque RSI que le module calcule à partir des cours.")
        page.close()


# --------------------------------------------------------------------------
# time-series-fred: figures out of the project's own knitted R report
# --------------------------------------------------------------------------

def report_figures(path):
    html = open(path, encoding="utf-8", errors="replace").read()
    found = re.findall(r'<img[^>]+src="data:image/(?:png|jpeg);base64,([^"]+)"', html)
    return [Image.open(io.BytesIO(base64.b64decode(b))) for b in found]


def build_time_series():
    slug = "time-series-fred"
    clear_old(slug)
    repo = repo_dir(slug)
    retail = report_figures(os.path.join(repo, "Retail Sales Book Stores.html"))
    housing = report_figures(os.path.join(
        repo, "New Privately-Owned Housing Units Started Total Units in the Northeast Census Region.html"))
    assert len(retail) == 16 and len(housing) == 12, "report layout changed; re-pick the figures"

    emit(slug, 1, pad_16x10(retail[1]), "plot",
         "Figure from the project's knitted R report on the book-store retail sales series (MRTSSM451211USN): "
         "the monthly series with its ACF and PACF underneath, the starting point for arguing trend and seasonality.",
         "Figure issue du rapport R knité du projet sur les ventes au détail des librairies (MRTSSM451211USN) : "
         "la série mensuelle avec son ACF et son PACF en dessous, point de départ pour justifier tendance et saisonnalité.")
    emit(slug, 2, pad_16x10(housing[4]), "plot",
         "Additive decomposition (observed, trend, seasonal, random) of the Northeast housing-starts series "
         "(HOUSTNENSA), produced by R's decompose() in the project's report.",
         "Décomposition additive (observée, tendance, saisonnière, aléatoire) de la série des mises en chantier "
         "du Nord-Est (HOUSTNENSA), produite par decompose() de R dans le rapport du projet.")
    emit(slug, 3, pad_16x10(housing[11]), "plot",
         "Two-year forecast with prediction bands for the housing-starts series, from sarima.for() on the fitted "
         "SARIMA(3,0,2)(1,1,2)[12] model, as rendered in the project's report.",
         "Prévision sur deux ans avec bandes de prédiction pour la série des mises en chantier, obtenue avec "
         "sarima.for() sur le modèle SARIMA(3,0,2)(1,1,2)[12] ajusté, telle que rendue dans le rapport du projet.")


# --------------------------------------------------------------------------
# notebooks
# --------------------------------------------------------------------------

def notebook_figure(path, cell, size):
    """The image output of one notebook cell, checked against its expected size."""
    nb = json.load(open(path, encoding="utf-8"))
    for output in nb["cells"][cell].get("outputs", []):
        data = (output.get("data") or {}).get("image/png")
        if data:
            img = Image.open(io.BytesIO(base64.b64decode(data)))
            if img.size == size:
                return img
    raise AssertionError(f"{os.path.basename(path)} cell {cell}: no {size} figure; re-pick")


def b64(img):
    buf = io.BytesIO()
    img.convert("RGB").save(buf, "PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()


SHEET = """<!doctype html><meta charset="utf-8"><style>
 html,body{margin:0;background:#fff;font-family:system-ui,"Segoe UI",Arial,sans-serif;color:#374151}
 .sheet{display:grid;grid-template-columns:1fr 1fr;grid-auto-rows:1fr;gap:20px;padding:20px;height:960px}
 .card{border:1px solid #e5e7eb;border-radius:10px;padding:14px;background:#fff;display:flex;flex-direction:column;
       justify-content:space-between;gap:8px}
 .card img{display:block}
 .lab{font-size:14px;line-height:1.35;color:#4b5563}
 .lab b{color:#111827}
</style><div class="sheet">%s</div>"""


def build_anomaly(browser):
    slug = "anomaly-detection"
    clear_old(slug)
    repo = repo_dir(slug)
    ids = os.path.join(repo, "Intrusion Detection System.ipynb")
    gmm = os.path.join(repo, "Anomaly Detection Using Gaussian Mixture Probability Model to "
                             "Implement Intrusion Detection System.ipynb")
    figures = [
        (notebook_figure(ids, 302, (497, 387)), "ROC curves, DoS attacks",
         "KNN, Decision Tree, SVM, Random Forest, Logistic Regression"),
        (notebook_figure(ids, 69, (388, 275)), "Attack classes", "NSL-KDD training set"),
        (notebook_figure(gmm, 69, (497, 387)), "PCA, cumulative explained variance",
         "training features, GMM notebook"),
        (notebook_figure(ids, 159, (397, 278)), "KNN accuracy vs number of neighbours",
         "Probe attacks, training and test"),
    ]
    cards = "".join(
        f'<div class="card"><img src="{b64(img)}" style="height:360px;width:auto;align-self:center">'
        f'<div class="lab"><b>{title}</b> &middot; {sub}</div></div>' for img, title, sub in figures)
    page = browser.new_page(viewport=VIEWPORT, device_scale_factor=1)
    page.set_content(SHEET % cards)
    page.wait_for_timeout(500)
    emit(slug, 1, shot(page), "plot",
         "Four figures stored in the outputs of the project's notebooks, arranged on one sheet: ROC curves of five "
         "classifiers on DoS attacks, the attack-class distribution of the NSL-KDD training set, the cumulative "
         "variance kept by PCA (Gaussian-mixture notebook), and KNN accuracy as the neighbour count varies. "
         "The notebooks' own images, not re-run.",
         "Quatre figures stockées dans les sorties des notebooks du projet, réunies sur une même planche : courbes "
         "ROC de cinq classifieurs sur les attaques DoS, répartition des classes d'attaque du jeu d'entraînement "
         "NSL-KDD, variance cumulée conservée par l'ACP (notebook à mélange gaussien) et précision du KNN selon le "
         "nombre de voisins. Images des notebooks, non recalculées.")
    page.close()


def build_knowledge_graph():
    slug = "knowledge-graph"
    clear_old(slug)
    repo = repo_dir(slug)
    fig = notebook_figure(os.path.join(repo, "research", "Graph_Embedding.ipynb"), 6, (1197, 682))
    emit(slug, 1, pad_16x10(fig), "plot",
         "Figure stored in the project's Graph_Embedding notebook: the knowledge-graph node embeddings projected to "
         "two dimensions with PCA, with a random sample of nodes labelled.",
         "Figure stockée dans le notebook Graph_Embedding du projet : les embeddings des nœuds du graphe de "
         "connaissances projetés en deux dimensions par ACP, avec un échantillon aléatoire de nœuds étiquetés.")


# --------------------------------------------------------------------------

if __name__ == "__main__":
    with sync_playwright() as pw:
        chromium = pw.chromium.launch()
        print("Interfaces (run locally):")
        build_simple_api_logger(chromium)
        build_bvmt(chromium)
        print("Plots from the projects' own reports and notebooks:")
        build_time_series()
        build_anomaly(chromium)
        build_knowledge_graph()
        chromium.close()

    ordered = {slug: CAPTIONS[slug] for slug in ORDER if slug in CAPTIONS}
    with open(os.path.join(OUT, "captions.json"), "w", encoding="utf-8") as fh:
        json.dump(ordered, fh, indent=2, ensure_ascii=False)
        fh.write("\n")
    print(f"\n{sum(len(v) for v in ordered.values())} images for {len(ordered)} projects "
          f"in assets/screenshots/")

# SKIPPED, with the reason, so nobody re-tries them blindly:
#   curvatrip, hotel-contract-saas, travel-crm  private company projects
#   flight-rag-chatbot   idle UI is a title and an empty box; answering needs a Groq key and an indexed ChromaDB
#   hotel-nearest-places JSON API only, no interface; needs Groq, OpenRouteService and OpenWeatherMap keys
#   minecraft-llm-bot    needs a running Minecraft server and OpenRouter; no interface
#   devops-project       Spring Boot REST backend that needs MySQL; no interface of its own
#   pharmareport         DevExpress reporting, commercial licence
#   eschool              theme CSS/JS (assets/) was never committed, so every page renders unstyled
#   pidev                Symfony app: no vendor/ in the repo, needs Composer, PHP and PostgreSQL
#   dotnet-core-training needs the .NET SDK and a SQL Server database
#   javafx-sustainable, smart-real-estate   the repo holds only a README
