"""一次性工具（第 5 輪）：記錄渲染頁面的所有連結與網路請求，並下載候選 PDF。"""
import json, sys
from pathlib import Path
from urllib.parse import urljoin, urldefrag
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from bs4 import BeautifulSoup
from tracker.fetch import Fetcher, USER_AGENT
import pymupdf
from playwright.sync_api import sync_playwright

PAGES = {
    "nycu": ["https://exam.nycu.edu.tw/ma-me.html"],
    "ccu": ["https://exams.ccu.edu.tw/p/406-1032-97276,r2821.php?Lang=zh-tw", "https://exams.ccu.edu.tw/p/403-1032-2821.php?Lang=zh-tw"],
    "ntu": ["https://exam.aca.ntu.edu.tw/grab/"],
}
DIRECT = {"ntu-521": "https://exam.aca.ntu.edu.tw/grab/Brochure/PDF/116/521.pdf",
          "ntu-520": "https://exam.aca.ntu.edu.tw/grab/Brochure/PDF/116/520.pdf"}
KEYS = ("簡章", "分則", "日程", "碩士班考試", "一般入學", "brochure", "Brochure", "ma/116", "116")

def save(out, name, url, data, note=""):
    with pymupdf.open(stream=data, filetype="pdf") as doc:
        pages = [p.get_text("text") for p in doc]
    (out / f"{name}.txt").write_text(f"SOURCE: {url}\nNOTE: {note}\nPAGES: {len(pages)}\n" +
        "".join(f"\n=== p.{n} ===\n{t}" for n, t in enumerate(pages, 1)), encoding="utf-8")

out = Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True)
f = Fetcher(min_interval=2, read_timeout=90, max_bytes=80 * 1024 * 1024)
rep = {}
for n, u in DIRECT.items():
    try:
        r = f.get(u, conditional=False)
        if r.content[:5] == b"%PDF-": save(out, n, u, r.content); rep[n] = "ok"
        else: rep[n] = "not pdf"
    except Exception as e: rep[n] = f"FAIL {e}"
with sync_playwright() as p:
    b = p.chromium.launch(); ctx = b.new_context(user_agent=USER_AGENT, locale="zh-TW"); pg = ctx.new_page()
    for sid, urls in PAGES.items():
        reqs, links, texts = [], [], []
        pg.on("request", lambda r, reqs=reqs: reqs.append(r.url))
        for url in urls:
            try:
                pg.goto(url, timeout=60000, wait_until="networkidle"); pg.wait_for_timeout(4000)
                for fr in pg.frames:
                    try: soup = BeautifulSoup(fr.content(), "html.parser")
                    except Exception: continue
                    texts.append(" ".join(soup.get_text(" ").split())[:20000])
                    for a in soup.find_all("a", href=True):
                        links.append((" ".join((a.get("title") or a.get_text(" ")).split()), urldefrag(urljoin(fr.url, a["href"].strip()))[0]))
            except Exception as e:
                rep[f"{sid}-page"] = f"FAIL {url} {e}"
        pg.remove_listener("request", pg._events.get("request", [None])[0]) if False else None
        (out / f"{sid}-links.tsv").write_text("\n".join(f"{t}\t{h}" for t, h in links), encoding="utf-8")
        (out / f"{sid}-requests.txt").write_text("\n".join(dict.fromkeys(reqs)), encoding="utf-8")
        (out / f"{sid}-text.txt").write_text("\n\n".join(texts), encoding="utf-8")
        got = []
        for t, h in dict.fromkeys(links):
            if len(got) >= 12: break
            blob = t + " " + h
            if not any(k in blob for k in KEYS): continue
            if any(k in t for k in ("甄試", "在職", "博士", "學士", "僑", "EMBA", "轉學")): continue
            try:
                r = f.get(h, conditional=False)
                if r.content[:5] != b"%PDF-": continue
                name = f"{sid}-{len(got)+1}"; save(out, name, h, r.content, t); got.append((name, h, t))
            except Exception as e:
                pass
        rep[sid] = got
    b.close()
(out / "report.json").write_text(json.dumps(rep, ensure_ascii=False, indent=2), encoding="utf-8")
print(json.dumps(rep, ensure_ascii=False)[:3000])
