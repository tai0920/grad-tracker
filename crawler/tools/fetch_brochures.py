"""一次性工具：在 GitHub Actions 上找出並下載各校 116 碩士班考試簡章，轉成逐頁文字。

    python tools/fetch_brochures.py out_dir

只沿著同校網域、含招生關鍵字的連結走（最多 3 層、每校最多 60 頁），遵守 robots.txt 與限速。
下載的 PDF 會檢查第一頁是否為「116 學年度」「碩士班」且非甄試／在職專班，才會保留。
"""
from __future__ import annotations

import json
import re
import sys
from collections import deque
from pathlib import Path
from urllib.parse import urljoin, urldefrag, urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from bs4 import BeautifulSoup  # noqa: E402
from tracker.fetch import Fetcher, FetchError  # noqa: E402
from tracker.parse_html import looks_blocked  # noqa: E402

import pymupdf  # noqa: E402

SCHOOLS = {
    "ntu": {"domain": "ntu.edu.tw", "seeds": ["https://exam.aca.ntu.edu.tw/", "https://www.aca.ntu.edu.tw/"],
            "direct": ["https://exam.aca.ntu.edu.tw/grab/Brochure/PDF/116/520.pdf"]},
    "nthu": {"domain": "nthu.edu.tw", "seeds": [],
             "direct": ["https://adms.site.nthu.edu.tw/var/file/207/1207/img/342/202159932.pdf"]},
    "nycu": {"domain": "nycu.edu.tw", "seeds": ["https://exam.nycu.edu.tw/"], "direct": []},
    "ncku": {"domain": "ncku.edu.tw", "seeds": ["https://adms-acad.ncku.edu.tw/"], "direct": []},
    "ncu": {"domain": "ncu.edu.tw", "seeds": [],
            "direct": ["https://admission.ncu.edu.tw/static/file/24/1024/img/458/455320457.pdf"]},
    "nchu": {"domain": "nchu.edu.tw", "seeds": ["https://recruit.nchu.edu.tw/grade-exam/master/index-master.aspx?examc=B"],
             "direct": ["https://recruit.nchu.edu.tw/grade-exam/master/116/116M_PAPER.pdf"]},
    "ccu": {"domain": "ccu.edu.tw", "seeds": ["https://exams.ccu.edu.tw/"], "direct": []},
    "nsysu": {"domain": "nsysu.edu.tw", "seeds": [],
              "direct": ["https://exam-acad.nsysu.edu.tw/exam_netlist/pdf_file/aca_master/TXpNME1URXhObVZzWlY5aWNtbGxabDloWTJGZmJXRnpkR1Z5TWpBeU5qRXhNakE9.pdf"]},
    "ntust": {"domain": "ntust.edu.tw", "seeds": ["https://www.admission.ntust.edu.tw/"], "direct": []},
}
FOLLOW = ("碩士班", "研究所", "招生", "考試入學", "一般入學", "一般生", "簡章", "入學資訊", "碩士")
AVOID = ("甄試", "在職", "博士", "轉學", "學士", "僑生", "外國", "陸生", "English", "推甄", "產業碩士", "專班")
MAX_PAGES, MAX_DEPTH, MAX_PDFS = 60, 3, 12


def same_school(url: str, domain: str) -> bool:
    return urlsplit(url).netloc.endswith(domain)


def is_target_pdf_text(first: str) -> bool:
    head = re.sub(r"\s+", "", first[:1500])
    return "116" in head and "碩士" in head and not any(k in head[:400] for k in ("甄試", "在職專班", "博士班"))


def pdf_pages(data: bytes) -> list[str]:
    with pymupdf.open(stream=data, filetype="pdf") as doc:
        return [p.get_text("text") for p in doc]


def main(out: Path) -> None:
    out.mkdir(parents=True, exist_ok=True)
    f = Fetcher(min_interval=2, read_timeout=60, max_bytes=60 * 1024 * 1024)
    index = {}
    for sid, cfg in SCHOOLS.items():
        log = []
        seen, pdfs = set(), []
        q = deque((u, 0) for u in cfg["seeds"])
        pages = 0
        while q and pages < MAX_PAGES:
            url, depth = q.popleft()
            if url in seen:
                continue
            seen.add(url)
            try:
                r = f.get(url, conditional=False)
            except FetchError as e:
                log.append(f"FAIL {url} {e}")
                continue
            pages += 1
            if r.content[:5] == b"%PDF-":
                pdfs.append((url, "（直接連結）"))
                continue
            html = r.text
            if looks_blocked(html):
                log.append(f"BLOCKED {url}")
                continue
            for a in BeautifulSoup(html, "html.parser").find_all("a", href=True):
                href = urldefrag(urljoin(r.url, a["href"].strip()))[0]
                text = " ".join((a.get("title") or a.get_text(" ")).split())
                if not href.startswith("http") or not same_school(href, cfg["domain"]):
                    continue
                low = href.lower()
                looks_pdf = low.split("?")[0].endswith(".pdf")
                blob = text + " " + href
                if looks_pdf and ("簡章" in blob or "brochure" in low or "116" in blob) and not any(k in text for k in AVOID):
                    pdfs.append((href, text))
                elif depth < MAX_DEPTH and any(k in text for k in FOLLOW) and not any(k in text for k in AVOID):
                    q.append((href, depth + 1))
        cands = list(dict.fromkeys([(u, "（已知網址）") for u in cfg["direct"]] + pdfs))
        kept = []
        for i, (url, text) in enumerate(cands[: MAX_PDFS * 3]):
            if len(kept) >= MAX_PDFS:
                break
            if any(k == url for k, _ in kept):
                continue
            try:
                r = f.get(url, conditional=False)
                pages_text = pdf_pages(r.content)
            except Exception as e:  # noqa: BLE001
                log.append(f"PDF FAIL {url} {type(e).__name__}: {e}")
                continue
            if not pages_text or not is_target_pdf_text("".join(pages_text[:2])):
                log.append(f"SKIP（非 116 碩士班考試）{url} {text}")
                continue
            name = f"{sid}-{len(kept) + 1}.txt"
            body = f"SOURCE: {url}\nLINK_TEXT: {text}\nPAGES: {len(pages_text)}\n" + "".join(
                f"\n=== p.{n} ===\n{t}" for n, t in enumerate(pages_text, 1))
            (out / name).write_text(body, encoding="utf-8")
            kept.append((url, name))
            log.append(f"KEEP {name} {url} {text} ({len(pages_text)} 頁)")
        index[sid] = {"kept": kept, "pages_visited": pages, "candidates": len(cands), "log": log}
        print(f"[{sid}] 造訪 {pages} 頁，候選 PDF {len(cands)}，保留 {len(kept)}")
    (out / "index.json").write_text(json.dumps(index, ensure_ascii=False, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
