"""一次性工具：列出指定網站（含第一層招生相關子頁）上的所有連結，並下載指定 PDF 轉文字。"""
import sys
from pathlib import Path
from urllib.parse import urljoin, urldefrag, urlsplit
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from bs4 import BeautifulSoup
from tracker.fetch import Fetcher, FetchError
import pymupdf

SEEDS = {
    "ntu": ["https://exam.aca.ntu.edu.tw/", "https://www.aca.ntu.edu.tw/w/aca/LocalAdmission"],
    "nycu": ["https://exam.nycu.edu.tw/"],
    "ncku": ["https://adms-acad.ncku.edu.tw/", "https://adms-acad.ncku.edu.tw/p/412-1054-14862.php"],
    "ccu": ["https://exams.ccu.edu.tw/"],
    "ntust": ["https://www.admission.ntust.edu.tw/"],
}
PDFS = ["https://exams.ccu.edu.tw/var/file/32/1032/img/1165/116schedule.pdf",
        "https://exams.ccu.edu.tw/var/file/32/1032/img/1149/signup_no_us116.pdf"]
KEY = ("碩士", "招生", "考試", "簡章", "入學", "研究所")

out = Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True)
f = Fetcher(min_interval=2, read_timeout=60, max_bytes=60 * 1024 * 1024)
for sid, seeds in SEEDS.items():
    dom = ".".join(urlsplit(seeds[0]).netloc.split(".")[-3:])
    rows, seen, queue = [], set(), [(u, 0) for u in seeds]
    while queue and len(seen) < 25:
        url, d = queue.pop(0)
        if url in seen: continue
        seen.add(url)
        try:
            r = f.get(url, conditional=False)
        except FetchError as e:
            rows.append(f"#FAIL\t{url}\t{e}"); continue
        if r.content[:5] == b"%PDF-": continue
        rows.append(f"#PAGE\t{url}")
        for a in BeautifulSoup(r.text, "html.parser").find_all("a", href=True):
            href = urldefrag(urljoin(r.url, a["href"].strip()))[0]
            text = " ".join((a.get("title") or a.get_text(" ")).split())
            if not href.startswith("http"): continue
            rows.append(f"{text}\t{href}")
            if d == 0 and href.split("/")[2].endswith(dom) and any(k in text for k in KEY):
                queue.append((href, 1))
    (out / f"links-{sid}.tsv").write_text("\n".join(rows), encoding="utf-8")
    print(sid, len(seen), "pages", len(rows), "rows")
for i, u in enumerate(PDFS, 1):
    try:
        r = f.get(u, conditional=False)
        with pymupdf.open(stream=r.content, filetype="pdf") as doc:
            body = "".join(f"\n=== p.{n} ===\n{p.get_text('text')}" for n, p in enumerate(doc, 1))
        (out / f"pdf-{i}.txt").write_text(f"SOURCE: {u}\n{body}", encoding="utf-8")
    except Exception as e:
        print("PDF FAIL", u, e)
