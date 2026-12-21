"""公告分類：依標題與內文關鍵字判斷公告類型。"""
from __future__ import annotations

# 依優先順序排列；第一個命中的類別即為主類別，其餘列為 tags
CATEGORIES: list[tuple[str, str, tuple[str, ...]]] = [
    ("reflux", "甄試缺額回流", ("缺額回流", "缺額流用", "甄試缺額", "名額流用", "流用至考試", "併入考試")),
    ("applicants", "報名人數", ("報名人數", "報考人數", "報名統計", "報名結果")),
    ("quota", "名額異動", ("名額異動", "招生名額", "名額調整", "增額", "名額變更")),
    ("waitlist", "備取遞補", ("備取", "遞補")),
    ("enrollment", "報到通知", ("報到",)),
    ("admission", "正式錄取", ("錄取名單", "正取", "放榜", "榜單", "錄取公告", "錄取生")),
    ("stage1", "一階合格", ("一階", "初試", "合格名單", "複試名單", "口試名單", "面試名單", "符合口試資格", "審查通過", "第一階段")),
    ("interview", "面試資訊", ("面試", "口試", "複試")),
    ("written_exam", "筆試公告", ("筆試", "試場", "考場", "准考證", "試題", "考試日程")),
    ("brochure", "簡章", ("簡章", "勘誤")),
]

ADMISSION_KEYWORDS = (
    "招生", "碩士班", "考試入學", "甄試", "錄取", "放榜", "榜單", "面試", "口試", "複試",
    "報到", "備取", "遞補", "名額", "報名", "缺額", "筆試", "試場", "簡章", "一階", "初試", "准考證",
)

CATEGORY_LABELS = {c[0]: c[1] for c in CATEGORIES} | {"other": "其他招生公告"}


def classify(title: str, content: str = "") -> tuple[str, list[str]]:
    text = f"{title}\n{content[:2000]}"
    hits = [cid for cid, _, kws in CATEGORIES if any(k in text for k in kws)]
    # 標題命中優先於內文命中
    title_hits = [cid for cid, _, kws in CATEGORIES if any(k in title for k in kws)]
    main = title_hits[0] if title_hits else (hits[0] if hits else "other")
    return main, sorted(set(hits))


def is_admission_related(text: str, extra_keywords: tuple[str, ...] = ()) -> bool:
    return any(k in text for k in ADMISSION_KEYWORDS + tuple(extra_keywords))


def match_programs(text: str, programs: list[dict], school_id: str | None = None) -> list[str]:
    """回傳文字中提及的系所 id（只在同校系所間比對）。"""
    out = []
    for p in programs:
        if school_id and p["school_id"] != school_id:
            continue
        kws = p.get("match_keywords") or []
        if any(k and k in text for k in kws):
            out.append(p["id"])
    return out


import re as _re

# 與「碩士班考試入學」無關的招生管道；含這些字但同時提到缺額回流／流用的仍保留
OTHER_TRACKS = ("博士班", "學士班", "轉學", "EMBA", "在職專班", "僑生", "陸生", "外國學生", "國外大學",
                "四技", "繁星", "申請入學", "分發入學", "特殊選才", "運動績優", "產業碩士專班", "身心障礙甄試")
REFLUX_WORDS = ("缺額", "流用", "回流")
CORE_WORDS = ("碩士", "研究所", "招生", "考試", "入學", "放榜", "榜單", "面試", "口試", "複試", "名額", "簡章", "報名")
_YEAR = _re.compile(r"(1\d\d)\s*學年")


def is_relevant_title(title: str, min_year: int = 116) -> bool:
    """標題層級的過濾：排除其他招生管道、甄試（除非談缺額回流）、以及較早學年度的公告。"""
    if not any(k in title for k in CORE_WORDS):
        return False  # 例如「中獎備取名單」只有「備取」二字，不是招生公告
    if any(k in title for k in OTHER_TRACKS) and "碩士班考試" not in title:
        return False
    if "甄試" in title and not any(k in title for k in REFLUX_WORDS):
        return False
    years = [int(y) for y in _YEAR.findall(title)]
    if years and max(years) < min_year:
        return False
    return True
