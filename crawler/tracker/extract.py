"""從公告內容擷取數值與日期。

原則：
- 只有 sources.yaml 中「明確設定的擷取規則」（regex）命中的值，才會以 status=auto 填入欄位。
- 通用啟發式只產生「待確認候選」：附原文片段與來源連結，不推測欄位數值。
"""
from __future__ import annotations

import re

from .timeutil import find_dates, find_times, iso_now

NUMERIC_FIELDS = {
    "y116.applicants", "y116.quota", "y115.applicants", "y115.quota",
    "recommend116.applicants", "recommend116.quota", "reflux116.count",
}
DATE_FIELDS = {"dates.stage1_release", "dates.interview", "dates.final_release", "dates.enroll_deadline"}

CATEGORY_TO_DATE_FIELD = {
    "stage1": "dates.stage1_release",
    "interview": "dates.interview",
    "admission": "dates.final_release",
    "enrollment": "dates.enroll_deadline",
}
CATEGORY_TO_NUMERIC_HINT = {"applicants": "y116.applicants", "quota": "y116.quota", "reflux": "reflux116.count"}

_NUM = re.compile(r"(?<![\d.])\d{1,5}(?![\d.])")


def _lines_with(text: str, keywords: list[str], window: int = 1) -> list[str]:
    lines = [ln.strip() for ln in text.splitlines()]
    out = []
    for i, ln in enumerate(lines):
        if ln and any(k in ln for k in keywords):
            chunk = " ".join(x for x in lines[max(0, i - window): i + window + 1] if x)
            out.append(chunk[:300])
    return out


def apply_rules(text: str, rules: list[dict], ann: dict) -> list[dict]:
    """套用設定檔中的擷取規則。規則格式：
    {program_id, field, pattern, group?(預設 value), categories?[...]}；pattern 需含具名群組。
    """
    facts = []
    for rule in rules or []:
        cats = rule.get("categories")
        if cats and ann.get("category") not in cats:
            continue
        m = re.search(rule["pattern"], text, re.S)
        if not m:
            continue
        group = rule.get("group", "value")
        raw = m.group(group)
        value: int | str
        if rule["field"] in NUMERIC_FIELDS:
            value = int(raw)
        else:
            value = raw.strip()
        facts.append({
            "program_id": rule["program_id"], "field": rule["field"], "value": value, "status": "auto",
            "method": "rule", "source_url": ann["url"], "announcement_id": ann["id"],
            "excerpt": m.group(0)[:300], "extracted_at": iso_now(),
        })
    return facts


def heuristic_candidates(text: str, ann: dict, programs_by_id: dict[str, dict]) -> list[dict]:
    """依公告類別產生待確認候選。"""
    facts = []
    cat = ann.get("category")
    for pid in ann.get("program_ids") or []:
        prog = programs_by_id.get(pid)
        if not prog:
            continue
        kws = [k for k in prog.get("match_keywords") or [] if k]
        lines = _lines_with(text, kws) if text else []
        if cat in CATEGORY_TO_NUMERIC_HINT:
            for ln in lines[:3]:
                if _NUM.search(ln):
                    facts.append({
                        "program_id": pid, "field": CATEGORY_TO_NUMERIC_HINT[cat], "value": None, "status": "待確認",
                        "method": "heuristic_line", "source_url": ann["url"], "announcement_id": ann["id"],
                        "excerpt": ln, "extracted_at": iso_now(),
                    })
        if cat in CATEGORY_TO_DATE_FIELD:
            field = CATEGORY_TO_DATE_FIELD[cat]
            scope = " ".join(lines[:5]) if lines else ""
            dates = [d.isoformat() for d in find_dates(scope, limit=3)]
            times = find_times(scope)[:4]
            facts.append({
                "program_id": pid, "field": field, "value": None, "status": "待確認",
                "method": "heuristic_dates", "source_url": ann["url"], "announcement_id": ann["id"],
                "dates_found": dates, "times_found": times, "announcement_date": ann.get("date"),
                "excerpt": (scope or ann["title"])[:300], "extracted_at": iso_now(),
            })
    return facts


def merge_facts(store: dict, new_facts: list[dict], keep: int = 10) -> int:
    """合併進 facts 儲存；同一 (欄位, 值, 來源, 片段) 視為重複。回傳實際新增數。"""
    added = 0
    for f in new_facts:
        bucket = store.setdefault(f["program_id"], {}).setdefault(f["field"], [])
        key = (f.get("value"), f["source_url"], f.get("excerpt"))
        if any((x.get("value"), x["source_url"], x.get("excerpt")) == key for x in bucket):
            continue
        bucket.insert(0, {k: v for k, v in f.items() if k not in ("program_id", "field")})
        del bucket[keep:]
        added += 1
    return added
