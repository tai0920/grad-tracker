from conftest import FakeFetcher, html_resp, make_pdf, read
from tracker.fetch import FetchError, Response
from tracker.run import Crawler, State
from tracker.validate import validate

LIST_URL = "https://adms.example.edu.tw/news/"
DETAIL = "https://adms.example.edu.tw/p/1001.php"
PDF_URL = "https://adms.example.edu.tw/files/stat.pdf"

PAGE_V1 = f"""<table>
<tr><td>115-12-18</td><td><a href="{DETAIL}">116學年度碩士班考試入學工業工程與工程管理學系面試名單</a></td></tr>
<tr><td>115-12-17</td><td><a href="{PDF_URL}">116學年度碩士班考試入學報名人數統計</a></td></tr>
</table>"""


def cfg(*sources):
    return {"defaults": {"max_details_per_source": 8, "refetch_days": 21}, "sources": list(sources)}


SRC = {"id": "nthu-test", "school_id": "nthu", "url": LIST_URL}


def pdf_resp():
    data = make_pdf(["系所組別 報名人數 招生名額", "0521 工業工程與工程管理學系丙組 75 10"])
    return Response(PDF_URL, 200, data, "application/pdf", {})


def test_new_then_modified_then_stable(data_dir):
    pages = {LIST_URL: html_resp(LIST_URL, PAGE_V1),
             DETAIL: html_resp(DETAIL, "<main>面試日期：116年3月12日 09:00 地點：工程一館</main>"),
             PDF_URL: pdf_resp()}
    state = State(data_dir)
    run = Crawler(state, cfg(SRC), FakeFetcher(pages)).run()
    state.save()
    anns = read(data_dir, "announcements.json")["announcements"]
    assert run["new"] == 2 and len(anns) == 2
    ann = next(a for a in anns if a["url"] == DETAIL)
    assert ann["program_ids"] == ["nthu-ieem-c"] and ann["category"] == "stage1"
    pdf_ann = next(a for a in anns if a["url"] == PDF_URL)
    assert pdf_ann["content_kind"] == "pdf" and "0521" in pdf_ann["content_excerpt"]
    assert pdf_ann["program_ids"] == ["nthu-ieem-c"]  # 由 PDF 內文比對到系所
    facts = read(data_dir, "facts.json")["facts"]["nthu-ieem-c"]
    assert all(f["status"] == "待確認" and f["value"] is None for fs in facts.values() for f in fs)

    # 第二次：內容不變 → 沒有新增或修改
    state = State(data_dir)
    run = Crawler(state, cfg(SRC), FakeFetcher(pages)).run()
    state.save()
    assert run["new"] == 0 and run["modified"] == 0

    # 第三次：內頁內容修改 → 偵測到修改並留下 diff
    pages[DETAIL] = html_resp(DETAIL, "<main>面試日期改為：116年3月13日 09:00 地點：工程一館</main>")
    state = State(data_dir)
    run = Crawler(state, cfg(SRC), FakeFetcher(pages)).run()
    state.save()
    assert run["modified"] == 1
    hist = read(data_dir, "history.json")["events"]
    mod = next(e for e in hist if e["type"] == "modified")
    assert "3月13日" in mod["diff"]
    ann = next(a for a in read(data_dir, "announcements.json")["announcements"] if a["url"] == DETAIL)
    assert ann["revision"] == 2


def test_failure_isolation_keeps_previous_data(data_dir):
    good = {"id": "good", "school_id": "nthu", "url": LIST_URL}
    bad = {"id": "bad", "school_id": "ncu", "url": "https://down.example.edu.tw/"}
    pages = {LIST_URL: html_resp(LIST_URL, PAGE_V1), DETAIL: html_resp(DETAIL, "<p>x</p>"), PDF_URL: pdf_resp(),
             "https://down.example.edu.tw/": html_resp("https://down.example.edu.tw/",
                                                       '<li>116-03-10 <a href="/n/1">116學年度碩士班錄取名單公告</a></li>')}
    state = State(data_dir)
    Crawler(state, cfg(good, bad), FakeFetcher(pages)).run()
    state.save()
    before = len(read(data_dir, "announcements.json")["announcements"])
    assert before == 3

    # 第二天：bad 網站掛掉、good 網站正常
    pages["https://down.example.edu.tw/"] = FetchError("網路錯誤：ConnectTimeout")
    state = State(data_dir)
    run = Crawler(state, cfg(good, bad), FakeFetcher(pages)).run()
    state.save()
    assert run["sources_ok"] == 1 and run["sources_failed"] == 1
    anns = read(data_dir, "announcements.json")["announcements"]
    assert len(anns) == before  # 失敗網站的舊公告沒有被清空
    assert not any(a.get("missing_since") for a in anns if a["source_id"] == "bad")
    st = read(data_dir, "status.json")["sources"]
    assert st["bad"]["status"] == "failed" and st["bad"]["consecutive_failures"] == 1
    assert st["bad"]["last_success_at"] is not None
    assert st["good"]["status"] == "ok"
    assert any(e["type"] == "source_failed" for e in read(data_dir, "history.json")["events"])


def test_unexpected_exception_is_isolated(data_dir):
    def boom():
        raise ValueError("解析器錯誤")
    pages = {LIST_URL: boom, "https://ok.example.edu.tw/": html_resp(
        "https://ok.example.edu.tw/", '<li>115-12-20 <a href="/x">碩士班招生榜單公告</a></li>')}
    s1 = {"id": "s1", "school_id": "nthu", "url": LIST_URL}
    s2 = {"id": "s2", "school_id": "ncu", "url": "https://ok.example.edu.tw/", "fetch_details": False}
    state = State(data_dir)
    run = Crawler(state, cfg(s1, s2), FakeFetcher(pages)).run()
    assert [r["ok"] for r in run["results"]] == [False, True]


def test_captcha_page_is_not_bypassed(data_dir, fixture_text):
    pages = {LIST_URL: html_resp(LIST_URL, fixture_text("captcha.html"))}
    state = State(data_dir)
    run = Crawler(state, cfg(SRC), FakeFetcher(pages)).run()
    assert not run["results"][0]["ok"] and "存取限制" in run["results"][0]["error"]


def test_disappeared_items_are_marked_not_deleted(data_dir):
    pages = {LIST_URL: html_resp(LIST_URL, PAGE_V1), DETAIL: html_resp(DETAIL, "<p>x</p>"), PDF_URL: pdf_resp()}
    state = State(data_dir)
    Crawler(state, cfg(SRC), FakeFetcher(pages)).run()
    state.save()
    pages[LIST_URL] = html_resp(LIST_URL, PAGE_V1.split("<tr><td>115-12-17")[0] + "</table>")
    state = State(data_dir)
    Crawler(state, cfg(SRC), FakeFetcher(pages)).run()
    state.save()
    anns = read(data_dir, "announcements.json")["announcements"]
    assert len(anns) == 2
    assert next(a for a in anns if a["url"] == PDF_URL)["missing_since"]


def test_pdf_source_conditional_not_modified(data_dir):
    src = {"id": "brochure", "school_id": "nthu", "type": "pdf", "url": PDF_URL, "program_ids": ["nthu-ieem-c"]}
    pages = {PDF_URL: pdf_resp()}
    state = State(data_dir)
    Crawler(state, cfg(src), FakeFetcher(pages)).run()
    pages[PDF_URL] = Response(PDF_URL, 304, b"", "", {}, not_modified=True)
    run = Crawler(state, cfg(src), FakeFetcher(pages)).run()
    assert run["results"][0].get("not_modified") is True and run["modified"] == 0


def test_rule_extraction_end_to_end(data_dir):
    src = dict(SRC, extract_rules=[{"program_id": "nthu-ieem-c", "field": "y116.applicants",
                                    "categories": ["applicants"],
                                    "pattern": r"0521[^\n]*?丙組\s+(?P<value>\d+)\s+\d+"}])
    pages = {LIST_URL: html_resp(LIST_URL, PAGE_V1), DETAIL: html_resp(DETAIL, "<p>x</p>"), PDF_URL: pdf_resp()}
    state = State(data_dir)
    Crawler(state, cfg(src), FakeFetcher(pages)).run()
    state.save()
    f = read(data_dir, "facts.json")["facts"]["nthu-ieem-c"]["y116.applicants"]
    auto = [x for x in f if x["status"] == "auto"]
    assert auto[0]["value"] == 75 and auto[0]["source_url"] == PDF_URL


def test_repository_data_is_valid():
    assert validate() == []
