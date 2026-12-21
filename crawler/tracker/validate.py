"""資料驗證：JSON Schema ＋ 跨檔一致性檢查。

    python -m tracker.validate      # 有錯誤時以非 0 結束（GitHub Actions 會因此不提交資料）
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

from jsonschema import Draft202012Validator, FormatChecker

from .run import load_sources
from .store import CRAWLED_DIR, DATA_DIR, read_json

SCHEMAS = Path(__file__).resolve().parents[1] / "schemas"


def _schema_errors(doc, schema_name: str, label: str) -> list[str]:
    schema = json.loads((SCHEMAS / schema_name).read_text(encoding="utf-8"))
    v = Draft202012Validator(schema, format_checker=FormatChecker())
    return [f"{label}: {'/'.join(map(str, e.absolute_path)) or '(root)'}: {e.message}" for e in v.iter_errors(doc)]


def validate(data_dir: Path = DATA_DIR) -> list[str]:
    errors: list[str] = []
    crawled = data_dir / "crawled"
    programs_doc = read_json(data_dir / "programs.json", None)
    if programs_doc is None:
        return ["data/programs.json 不存在"]
    errors += _schema_errors(programs_doc, "programs.schema.json", "programs.json")

    school_ids = [s["id"] for s in programs_doc.get("schools", [])]
    prog_ids = [p["id"] for p in programs_doc.get("programs", [])]
    for label, ids in (("school", school_ids), ("program", prog_ids)):
        dup = {i for i in ids if ids.count(i) > 1}
        if dup:
            errors.append(f"programs.json: 重複的 {label} id：{sorted(dup)}")
    for p in programs_doc.get("programs", []):
        if p.get("school_id") not in school_ids:
            errors.append(f"programs.json: {p['id']} 的 school_id 不存在：{p.get('school_id')}")
        # 可追溯性：任何已填數值或日期都必須附來源連結或說明
        for k, st in (p.get("stats") or {}).items():
            filled = any(st.get(x) is not None for x in ("applicants", "quota", "count"))
            if filled and not (st.get("source_url") or st.get("note")):
                errors.append(f"programs.json: {p['id']}.stats.{k} 有數值但沒有來源連結或說明")
            if st.get("status") == "verified" and not st.get("source_url"):
                errors.append(f"programs.json: {p['id']}.stats.{k} 標記 verified 但沒有官方來源連結")
        for k, d in (p.get("dates") or {}).items():
            if d.get("value") and not (d.get("source_url") or d.get("note")):
                errors.append(f"programs.json: {p['id']}.dates.{k} 有日期但沒有來源連結或說明")
        for ex in p.get("written_exams") or []:
            if ex.get("start", "") >= ex.get("end", ""):
                errors.append(f"programs.json: {p['id']} 筆試 {ex.get('subject')} 的結束時間早於開始時間")

    try:
        cfg = load_sources()
    except Exception as e:  # noqa: BLE001
        errors.append(f"sources.yaml: {e}")
        cfg = {"sources": []}
    for s in cfg["sources"]:
        if s.get("school_id") not in school_ids:
            errors.append(f"sources.yaml: {s['id']} 的 school_id 不存在：{s.get('school_id')}")
        for pid in s.get("program_ids") or []:
            if pid not in prog_ids:
                errors.append(f"sources.yaml: {s['id']} 參照不存在的 program_id：{pid}")
        if not str(s.get("url", "")).startswith(("http://", "https://")):
            errors.append(f"sources.yaml: {s['id']} 網址格式錯誤")
        for r in s.get("extract_rules") or []:
            if r.get("program_id") not in prog_ids:
                errors.append(f"sources.yaml: {s['id']} 擷取規則參照不存在的 program_id：{r.get('program_id')}")
            if "(?P<" not in r.get("pattern", ""):
                errors.append(f"sources.yaml: {s['id']} 擷取規則缺少具名群組 (?P<value>…)")

    ann = read_json(crawled / "announcements.json", {"announcements": []})
    errors += _schema_errors(ann, "announcements.schema.json", "announcements.json")
    ids = [a["id"] for a in ann.get("announcements", [])]
    if len(ids) != len(set(ids)):
        errors.append("announcements.json: 公告 id 重複")
    facts = read_json(crawled / "facts.json", {"facts": {}})
    errors += _schema_errors(facts, "facts.schema.json", "facts.json")
    for pid in facts.get("facts", {}):
        if pid not in prog_ids:
            errors.append(f"facts.json: 參照不存在的 program_id：{pid}")
    return errors


def main() -> int:
    errs = validate()
    if errs:
        print(f"資料驗證失敗（{len(errs)} 項）：")
        for e in errs:
            print("  -", e)
        return 1
    print("資料驗證通過")
    return 0


if __name__ == "__main__":
    sys.exit(main())
