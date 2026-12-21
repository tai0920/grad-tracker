"""一次性工具（第 4 輪）：渲染指定公告頁，下載頁面上所有 PDF（每頁最多 20 個）並轉文字；另下載指定 PDF。"""
import json, sys
from pathlib import Path
from urllib.parse import urljoin, urldefrag, urlsplit
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from bs4 import BeautifulSoup
from tracker.fetch import Fetcher, USER_AGENT
import pymupdf
from playwright.sync_api import sync_playwright

PAGES = {
    "ntust": "https://www.admission.ntust.edu.tw/p/406-1052-153260,r1538.php?Lang=zh-tw",
    "nycu": "https://exam.nycu.edu.tw/ma-me.html",
    "ccu": "https://exams.ccu.edu.tw/p/406-1032-97276,r2821.php?Lang=zh-tw",
    "ntu": "https://www.aca.ntu.edu.tw/w/aca/A02_26111009594560850",
}
DIRECT = {"ncku-116": "https://adms-acad.ncku.edu.tw/var/file/44/1044/img/4427/409937417.pdf",
          "ntu-115apply": "https://www.aca.ntu.edu.tw/WebUPD/aca/LocalAdmissionClass/115碩士班招生報名人數.pdf"}

def save(out, name, url, data, note=""):
    with pymupdf.open(stream=data, filetype="pdf") as doc:
        pages = [p.get_text("text") for p in doc]
    (out / f"{name}.txt").write_text(f"SOURCE: {url}\nNOTE: {note}\nPAGES: {len(pages)}\n" +
        "".join(f"\n=== p.{n} ===\n{t}" for n, t in enumerate(pages, 1)), encoding="utf-8")

out = Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True)
f = Fetcher(min_interval=2, read_timeout=90, max_bytes=80 * 1024 * 1024)
rep = {}
for n, u in DIRECT.items():
    try: save(out, n, u, f.get(u, conditional=False).content); rep[n] = "ok"
    except Exception as e: rep[n] = f"FAIL {e}"
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(user_agent=USER_AGENT, locale="zh-TW")
    for sid, url in PAGES.items():
        links = []
        try:
            pg.goto(url, timeout=60000, wait_until="networkidle"); pg.wait_for_timeout(3000)
            for fr in pg.frames:
                try:
                    soup = BeautifulSoup(fr.content(), "html.parser")
                except Exception:
                    continue
                for a in soup.find_all("a", href=True):
                    links.append((" ".join((a.get("title") or a.get_text(" ")).split()), urldefrag(urljoin(fr.url, a["href"].strip()))[0]))
        except Exception as e:
            rep[sid] = f"FAIL {e}"; continue
        (out / f"links-{sid}.tsv").write_text("\n".join(f"{t}\t{h}" for t, h in links), encoding="utf-8")
        got = []
        for t, h in links:
            if len(got) >= 20: break
            low = h.lower()
            if not (low.split("?")[0].endswith(".pdf") or "download" in low or "/var/file/" in low): continue
            if h in [x[1] for x in got]: continue
            try:
                r = f.get(h, conditional=False)
                if r.content[:5] != b"%PDF-": continue
                name = f"{sid}-{len(got)+1}"; save(out, name, h, r.content, t); got.append((name, h, t))
            except Exception as e:
                got.append(("FAIL", h, str(e)[:100]))
        rep[sid] = got
(out / "report.json").write_text(json.dumps(rep, ensure_ascii=False, indent=2), encoding="utf-8")
print(json.dumps(rep, ensure_ascii=False)[:2000])
