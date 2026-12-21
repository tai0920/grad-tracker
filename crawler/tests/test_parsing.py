from datetime import date

from conftest import make_pdf
from tracker.classify import classify, match_programs
from tracker.extract import apply_rules, heuristic_candidates, merge_facts
from tracker.parse_html import looks_blocked, parse_list
from tracker.parse_pdf import pdf_text
from tracker.timeutil import find_dates, parse_date


def test_parse_roc_and_ad_dates():
    assert parse_date("公告日期：115-12-18") == date(2026, 12, 18)
    assert parse_date("2027/01/30 09:30") == date(2027, 1, 30)
    assert parse_date("116年3月19日（星期五）") == date(2027, 3, 19)
    assert parse_date("電話 03-5715131") is None
    assert find_dates("115.12.01 與 116.02.02 筆試") == [date(2026, 12, 1), date(2027, 2, 2)]


def test_generic_list_filters_and_dedupes(fixture_text):
    items = parse_list(fixture_text("list_table.html"), "https://example.edu.tw/news/", {})
    titles = [i.title for i in items]
    assert "116學年度碩士班考試入學報名人數統計" in titles
    assert "116學年度碩士班甄試缺額回流考試入學名額公告" in titles
    assert "本校運動會停課通知" not in titles           # 非招生公告
    assert "首頁" not in titles                          # 導覽列
    assert titles.count("116學年度碩士班考試入學簡章勘誤") == 1  # 同網址去重複（忽略 #錨點）
    by_title = {i.title: i for i in items}
    assert by_title["116學年度碩士班考試入學報名人數統計"].url == "https://example.edu.tw/p/1001.php"
    assert by_title["116學年度碩士班考試入學報名人數統計"].date == "2026-12-18"
    assert by_title["116學年度碩士班甄試缺額回流考試入學名額公告"].url == "https://example.edu.tw/news/files/quota.pdf"


def test_selector_mode(fixture_text):
    cfg = {"list_selector": "#board", "item_selector": ".row", "title_selector": ".t", "date_selector": ".d"}
    items = parse_list(fixture_text("list_custom.html"), "https://dept.example.edu.tw/", cfg)
    assert [i.title for i in items] == ["面試時間與地點公告", "實驗室安全講習"]
    assert items[0].date == "2027-01-05"


def test_blocked_page_detected(fixture_text):
    assert looks_blocked(fixture_text("captcha.html"))
    assert looks_blocked(fixture_text("list_table.html")) is None


def test_classify_priority():
    assert classify("116學年度碩士班考試入學報名人數統計")[0] == "applicants"
    assert classify("甄試缺額回流考試名額公告")[0] == "reflux"
    assert classify("碩士班備取生遞補公告")[0] == "waitlist"
    assert classify("面試時間與地點公告")[0] == "interview"
    assert classify("初試合格名單")[0] == "stage1"
    assert classify("正取生報到注意事項")[0] == "enrollment"


def test_match_programs_same_school_only(data_dir):
    import json
    progs = json.loads((data_dir / "programs.json").read_text(encoding="utf-8"))["programs"]
    assert match_programs("0521 工業工程與工程管理學系丙組 面試名單", progs, "nthu") == ["nthu-ieem-c"]
    assert match_programs("0521 工業工程與工程管理學系", progs, "ncku") == []


def test_pdf_text_extraction():
    data = make_pdf(["測試學校 116 學年度碩士班報名人數", "0521 工業工程與工程管理學系丙組 75 10"])
    text = pdf_text(data)
    assert "報名人數" in text and "0521" in text


def test_rules_give_auto_values_and_heuristics_stay_unconfirmed(data_dir):
    import json
    progs = {p["id"]: p for p in json.loads((data_dir / "programs.json").read_text(encoding="utf-8"))["programs"]}
    text = "系所組別 報名人數 招生名額\n0521 工業工程與工程管理學系丙組 75 10\n"
    ann = {"id": "a1", "url": "https://example.edu.tw/x.pdf", "category": "applicants",
           "program_ids": ["nthu-ieem-c"], "title": "報名人數", "date": "2026-12-18"}
    rules = [{"program_id": "nthu-ieem-c", "field": "y116.applicants", "categories": ["applicants"],
              "pattern": r"0521[^\n]*?丙組\s+(?P<value>\d+)\s+\d+"}]
    auto = apply_rules(text, rules, ann)
    assert auto[0]["value"] == 75 and auto[0]["status"] == "auto" and auto[0]["source_url"] == ann["url"]
    cands = heuristic_candidates(text, ann, progs)
    assert cands and all(c["value"] is None and c["status"] == "待確認" for c in cands)
    store = {}
    assert merge_facts(store, auto + cands) == 2
    assert merge_facts(store, auto + cands) == 0  # 重複不再新增


def test_relevance_filters_drop_nav_other_tracks_and_old_years():
    html = """<ul>
    <li><a href="/nav">入學招生管道</a></li>
    <li>115-12-01 <a href="/a">116學年度博士班甄試招生備取生遞補錄取名單公告</a></li>
    <li>115-12-02 <a href="/b">116學年度碩士班甄試缺額流用至考試入學名額公告</a></li>
    <li>114-03-06 <a href="/c">114學年度碩士班考試入學口試時間公告</a></li>
    <li>115-12-18 <a href="/d">116學年度碩士班考試入學報名人數統計</a></li>
    <li>115-08-04 <a href="/e">期末教學意見調查抽獎中獎備取名單暨注意事項</a></li>
    </ul>"""
    titles = [i.title for i in parse_list(html, "https://x.edu.tw/", {})]
    assert titles == ["116學年度碩士班甄試缺額流用至考試入學名額公告", "116學年度碩士班考試入學報名人數統計"]
    loose = [i.title for i in parse_list(html, "https://x.edu.tw/", {"require_date": False, "keep_other_tracks": True})]
    assert "入學招生管道" in loose and len(loose) == 6  # 兩個選項都關閉時不做標題過濾
