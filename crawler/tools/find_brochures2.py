"""一次性工具（第 3 輪）：以 Playwright 渲染招生網站，廣泛搜尋 116 碩士班考試簡章，並下載指定 PDF。"""
import json, re, sys
from pathlib import Path
from urllib.parse import urljoin, urldefrag, urlsplit
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from bs4 import BeautifulSoup
from tracker.fetch import Fetcher, FetchError, USER_AGENT
import pymupdf
from playwright.sync_api import sync_playwright

SITES = {
    "nycu": {"seeds": ["https://exam.nycu.edu.tw/ma-me.html", "https://exam.nycu.edu.tw/"], "allow": r"^https://exam\.nycu\.edu\.tw/", "max": 30},
    "ncku": {"seeds": ["https://adms-acad.ncku.edu.tw/"], "allow": r"^https?://adms-acad\.ncku\.edu\.tw/(p/|index)", "max": 80},
    "ntust": {"seeds": ["https://www.admission.ntust.edu.tw/"], "allow": r"^https://www\.admission\.ntust\.edu\.tw/p/", "max": 80},
    "ccu": {"seeds": ["https://exams.ccu.edu.tw/"], "allow": r"^https://exams\.ccu\.edu\.tw/p/", "max": 80},
    "ntu": {"seeds": ["https://www.aca.ntu.edu.tw/w/aca/LocalAdmission"], "allow": r"^https://www\.aca\.ntu\.edu\.tw/w/aca/(LocalAdmission|A02)", "max": 60},
}
EXTRA = {
    "ntu-116schedule": "https://www.aca.ntu.edu.tw/WebUPD/aca/LocalAdmissionClass/116碩招重要日程表.pdf",
    "ntu-115apply": "http://www.aca.ntu.edu.tw/WebUPD/aca/LocalAdmissionClass/115碩士班招生報名人數.pdf",
    "ntu-115result": "https://www.aca.ntu.edu.tw/WebUPD/aca/LocalAdmissionClass/附件3_115學年度碩士班招生錄取情況一覽表.pdf",
    "nchu-115apply": "https://recruit.nchu.edu.tw/grade-exam/master/115/115M_EnterData.pdf",
    "nchu-115paper": "https://recruit.nchu.edu.tw/grade-exam/master/115/115M_PAPER.pdf",
    "ccu-116schedule": "https://exams.ccu.edu.tw/var/file/32/1032/img/1165/116schedule.pdf",
}
BAD = ("甄試", "在職專班", "博士班", "轉學", "學士班", "僑生", "外國學生", "陸生", "EMBA")

def pdf_text(data):
    with pymupdf.open(stream=data, filetype="pdf") as doc:
        return [p.get_text("text") for p in doc]

def save(out, name, url, pages, note=""):
    (out / f"{name}.txt").write_text(f"SOURCE: {url}\nNOTE: {note}\nPAGES: {len(pages)}\n" +
        "".join(f"\n=== p.{n} ===\n{t}" for n, t in enumerate(pages, 1)), encoding="utf-8")

out = Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True)
f = Fetcher(min_interval=2, read_timeout=90, max_bytes=80 * 1024 * 1024)
report = {}
for name, url in EXTRA.items():
    try:
        r = f.get(url, conditional=False); save(out, name, url, pdf_text(r.content)); report[name] = "ok"
    except Exception as e:
        report[name] = f"FAIL {type(e).__name__}: {e}"
with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page(user_agent=USER_AGENT, locale="zh-TW")
    for sid, cfg in SITES.items():
        allow = re.compile(cfg["allow"])
        queue, seen, pdfs, hits = list(cfg["seeds"]), set(), {}, []
        while queue and len(seen) < cfg["max"]:
            url = queue.pop(0)
            if url in seen or not f.allowed(url): continue
            seen.add(url)
            f._throttle(urlsplit(url).netloc)
            try:
                page.goto(url, timeout=45000, wait_until="networkidle")
                html = page.content()
            except Exception as e:
                hits.append(f"FAIL {url} {type(e).__name__}"); continue
            soup = BeautifulSoup(html, "html.parser")
            text = " ".join(soup.get_text(" ").split())
            if "116" in text and "碩士班" in text and ("簡章" in text or "考試入學" in text):
                hits.append(f"PAGE-HIT {url} :: {soup.title.string if soup.title else ''}")
            for a in soup.find_all("a", href=True):
                href = urldefrag(urljoin(page.url, a["href"].strip()))[0]
                t = " ".join((a.get("title") or a.get_text(" ")).split())
                if href.lower().split("?")[0].endswith(".pdf"):
                    pdfs.setdefault(href, t)
                elif allow.search(href) and href not in seen:
                    queue.append(href)
        kept = []
        for href, t in list(pdfs.items()):
            blob = t + " " + href
            if not ("116" in blob or "簡章" in blob or "碩士" in blob) or any(b in t for b in BAD): continue
            try:
                r = f.get(href, conditional=False); pages = pdf_text(r.content)
            except Exception as e:
                hits.append(f"PDF-FAIL {href} {e}"); continue
            head = re.sub(r"\s+", "", "".join(pages[:2]))[:1500]
            ok = "116" in head and "碩士" in head and not any(b in head[:300] for b in ("甄試", "在職專班", "博士班"))
            hits.append(f"PDF {'KEEP' if ok else 'skip'} {href} :: {t} :: {head[:80]}")
            if ok and len(kept) < 8:
                n = f"{sid}-{len(kept)+1}"; save(out, n, href, pages, t); kept.append(n)
        report[sid] = {"visited": len(seen), "pdf_links": len(pdfs), "kept": kept, "log": hits}
        print(sid, len(seen), "pages", len(pdfs), "pdfs", kept)
    browser.close()
(out / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
