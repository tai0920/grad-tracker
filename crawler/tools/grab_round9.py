import json, sys
from pathlib import Path
from urllib.parse import urljoin
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from bs4 import BeautifulSoup
from tracker.fetch import Fetcher, USER_AGENT
import pymupdf
from playwright.sync_api import sync_playwright
out = Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True)
f = Fetcher(min_interval=2, read_timeout=120, max_bytes=80 * 1024 * 1024)
rep = {"pdf_urls": []}
with sync_playwright() as p:
    b = p.chromium.launch(); ctx = b.new_context(user_agent=USER_AGENT, locale="zh-TW", accept_downloads=True); pg = ctx.new_page()
    pg.on("response", lambda r: rep["pdf_urls"].append(r.url) if "pdf" in (r.headers.get("content-type") or "").lower() else None)
    pg.goto("https://exam.aca.ntu.edu.tw/grab/Brochure/detail.aspx", timeout=60000, wait_until="networkidle"); pg.wait_for_timeout(2000)
    html = pg.content(); (out / "ntu-detail.html").write_text(html, encoding="utf-8")
    soup = BeautifulSoup(html, "html.parser")
    rep["selects"] = {s.get("id") or s.get("name"): [(o.get("value"), o.get_text(strip=True)) for o in s.find_all("option")][:400] for s in soup.find_all("select")}
    rep["links"] = [(a.get_text(" ", strip=True), urljoin(pg.url, a["href"])) for a in soup.find_all("a", href=True) if "工" in a.get_text() or ".pdf" in a["href"].lower()][:200]
    # 嘗試在下拉選單中選擇工科海洋相關選項
    for sel in soup.find_all("select"):
        sid = sel.get("id")
        for o in sel.find_all("option"):
            if "工程科學及海洋" in o.get_text() or "工科海洋" in o.get_text():
                try:
                    pg.select_option(f"#{sid}", o.get("value")); pg.wait_for_timeout(4000)
                    (out / f"ntu-after-{sid}.html").write_text(pg.content(), encoding="utf-8")
                    s2 = BeautifulSoup(pg.content(), "html.parser")
                    rep.setdefault("after", []).extend([(a.get_text(" ", strip=True), urljoin(pg.url, a["href"])) for a in s2.find_all("a", href=True) if ".pdf" in a["href"].lower() or "工" in a.get_text()][:100])
                except Exception as e:
                    rep.setdefault("errors", []).append(str(e)[:200])
    b.close()
cands = [u for _, u in rep.get("links", []) + rep.get("after", []) if ".pdf" in u.lower() and ("工" in u or "/116/" in u)] + rep["pdf_urls"]
for i, u in enumerate(dict.fromkeys(cands)):
    if i >= 10: break
    try:
        r = f.get(u, conditional=False)
        if r.content[:5] != b"%PDF-": continue
        with pymupdf.open(stream=r.content, filetype="pdf") as doc:
            pages = [x.get_text("text") for x in doc]
        if not any("工程科學及海洋" in x for x in pages): continue
        (out / f"ntu-{i}.txt").write_text(f"SOURCE: {u}\nPAGES: {len(pages)}\n" + "".join(f"\n=== p.{n} ===\n{t}" for n, t in enumerate(pages, 1)), encoding="utf-8")
        rep.setdefault("kept", []).append(u)
    except Exception as e:
        rep.setdefault("dl_errors", []).append(f"{u} {e}"[:200])
(out / "report.json").write_text(json.dumps(rep, ensure_ascii=False, indent=2), encoding="utf-8")
print(json.dumps({k: (v if k != 'selects' else {kk: len(vv) for kk, vv in v.items()}) for k, v in rep.items()}, ensure_ascii=False)[:3000])
