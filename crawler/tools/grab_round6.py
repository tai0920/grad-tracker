"""一次性工具（第 6 輪）：下載陽明交大 116 簡章、中正簡章索引頁的 PDF、台大工科海洋系簡章。"""
import json, sys, traceback
from pathlib import Path
from urllib.parse import urljoin, urldefrag
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from bs4 import BeautifulSoup
from tracker.fetch import Fetcher, USER_AGENT
import pymupdf
from playwright.sync_api import sync_playwright

def save(out, name, url, data, note=""):
    with pymupdf.open(stream=data, filetype="pdf") as doc:
        pages = [p.get_text("text") for p in doc]
    (out / f"{name}.txt").write_text(f"SOURCE: {url}\nNOTE: {note}\nPAGES: {len(pages)}\n" +
        "".join(f"\n=== p.{n} ===\n{t}" for n, t in enumerate(pages, 1)), encoding="utf-8")
    return len(pages)

out = Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True)
f = Fetcher(min_interval=2, read_timeout=180, max_bytes=200 * 1024 * 1024)
rep = {}
# 陽明交大
u = "https://exam.nycu.edu.tw/apfiles/action.aspx?id=1f82a6dd-19b2-4982-bb0c-427f8908bd3a"
try:
    r = f.get(u, conditional=False)
    rep["nycu"] = {"status": r.status, "ctype": r.content_type, "bytes": len(r.content), "head": r.content[:8].hex()}
    if r.content[:5] == b"%PDF-": rep["nycu"]["pages"] = save(out, "nycu-116", u, r.content, "116學年度碩士班考試入學招生簡章全文")
    else: (out / "nycu-116.head.html").write_bytes(r.content[:5000])
except Exception as e:
    rep["nycu"] = f"FAIL {type(e).__name__}: {e}"
# 中正
idx = "https://exams.ccu.edu.tw/var/file/32/1032/img/1131/s1_announce.html"
try:
    r = f.get(idx, conditional=False)
    soup = BeautifulSoup(r.text, "html.parser")
    links = [(" ".join(a.get_text(" ").split()), urldefrag(urljoin(r.url, a["href"]))[0]) for a in soup.find_all("a", href=True)]
    (out / "ccu-index.tsv").write_text("\n".join(f"{t}\t{h}" for t, h in links), encoding="utf-8")
    got = []
    for t, h in links:
        if not h.lower().split("?")[0].endswith(".pdf"): continue
        if not any(k in t + h for k in ("總則", "日程", "電機", "通訊", "簡章", "工學院", "s1_")) : continue
        try:
            rr = f.get(h, conditional=False)
            if rr.content[:5] == b"%PDF-":
                n = f"ccu-{len(got)+1}"; save(out, n, h, rr.content, t); got.append((n, t, h))
        except Exception as e:
            got.append(("FAIL", t, f"{h} {e}"))
        if len(got) >= 12: break
    rep["ccu"] = got
except Exception as e:
    rep["ccu"] = f"FAIL {e}"
# 台大：簡章查詢頁
try:
    with sync_playwright() as p:
        b = p.chromium.launch(); pg = b.new_page(user_agent=USER_AGENT, locale="zh-TW")
        downloads = []
        pg.on("response", lambda resp: downloads.append(resp.url) if "pdf" in (resp.headers.get("content-type") or "").lower() else None)
        pg.goto("https://exam.aca.ntu.edu.tw/grab/Brochure/main.aspx", timeout=60000, wait_until="networkidle"); pg.wait_for_timeout(3000)
        html = pg.content()
        (out / "ntu-brochure-main.html").write_text(html, encoding="utf-8")
        soup = BeautifulSoup(html, "html.parser")
        links = [(" ".join(a.get_text(" ").split()), urldefrag(urljoin(pg.url, a["href"]))[0]) for a in soup.find_all("a", href=True)]
        (out / "ntu-brochure-links.tsv").write_text("\n".join(f"{t}\t{h}" for t, h in links), encoding="utf-8")
        hits = [(t, h) for t, h in links if "工程科學" in t or "工科" in t or "總則" in t or "日程" in t]
        rep["ntu_hits"] = hits[:20]
        for t, h in hits[:6]:
            try:
                pg.goto(h, timeout=60000, wait_until="networkidle"); pg.wait_for_timeout(2000)
                sub = BeautifulSoup(pg.content(), "html.parser")
                sublinks = [(" ".join(a.get_text(" ").split()), urldefrag(urljoin(pg.url, a["href"]))[0]) for a in sub.find_all("a", href=True)]
                (out / f"ntu-sub-{hits.index((t,h))}.tsv").write_text("\n".join(f"{x}\t{y}" for x, y in sublinks), encoding="utf-8")
                (out / f"ntu-sub-{hits.index((t,h))}.txt").write_text(" ".join(sub.get_text(" ").split())[:30000], encoding="utf-8")
            except Exception as e:
                rep.setdefault("ntu_sub_fail", []).append(f"{h} {e}")
        rep["ntu_pdf_responses"] = downloads
        b.close()
    for i, h in enumerate(dict.fromkeys(rep.get("ntu_pdf_responses", []))):
        try:
            rr = f.get(h, conditional=False)
            if rr.content[:5] == b"%PDF-": save(out, f"ntu-{i+1}", h, rr.content)
        except Exception as e:
            rep.setdefault("ntu_dl_fail", []).append(f"{h} {e}")
except Exception as e:
    rep["ntu"] = f"FAIL {traceback.format_exc()[-500:]}"
(out / "report.json").write_text(json.dumps(rep, ensure_ascii=False, indent=2), encoding="utf-8")
print(json.dumps(rep, ensure_ascii=False)[:3000])
