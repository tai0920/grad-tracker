"""爬蟲主程式。

用法：
    python -m tracker.run                  # 全部來源
    python -m tracker.run --only nthu-adms # 指定來源
    python -m tracker.run --dry-run        # 只抓取、印出結果，不寫檔

設計重點：
- 每個來源獨立 try/except，單一網站失敗不影響其他網站。
- 失敗時不清空既有資料：舊公告保留，只更新該來源的狀態。
- 公告以「來源＋網址（或標題）」去重複；以標題、日期、內文雜湊比對是否修改。
- 從頁面消失的公告只標記 missing_since，不刪除。
"""
from __future__ import annotations

import argparse
import difflib
import hashlib
import logging
import os
import sys
import traceback
from datetime import datetime, time as dtime
from pathlib import Path
from typing import Any

import yaml

from . import extract
from .classify import classify, match_programs
from .fetch import Fetcher, FetchError
from .parse_html import looks_blocked, page_text, parse_list
from .parse_pdf import is_pdf, pdf_text
from .store import CRAWLED_DIR, DATA_DIR, read_json, write_json_atomic
from .timeutil import TAIPEI, iso_now, is_within_days, now_taipei

log = logging.getLogger("tracker")
SOURCES_PATH = Path(__file__).resolve().parents[1] / "sources.yaml"
HISTORY_LIMIT = 3000
RUNS_LIMIT = 90


def sha(text: str) -> str:
    return hashlib.sha1(text.encode("utf-8")).hexdigest()[:16]


def norm_url(url: str) -> str:
    return url.strip().rstrip("/")


def load_sources(path: Path = SOURCES_PATH) -> dict:
    with open(path, encoding="utf-8") as f:
        cfg = yaml.safe_load(f) or {}
    cfg.setdefault("defaults", {})
    cfg.setdefault("sources", [])
    ids = [s["id"] for s in cfg["sources"]]
    dup = {i for i in ids if ids.count(i) > 1}
    if dup:
        raise ValueError(f"sources.yaml 有重複的 id：{sorted(dup)}")
    return cfg


class State:
    """爬蟲資料的記憶體表示，最後一次寫回。"""

    def __init__(self, data_dir: Path = DATA_DIR):
        self.crawled = data_dir / "crawled"
        self.programs_doc = read_json(data_dir / "programs.json", {"programs": []})
        self.programs = self.programs_doc["programs"]
        self.programs_by_id = {p["id"]: p for p in self.programs}
        self.announcements: list[dict] = read_json(self.crawled / "announcements.json", {"announcements": []})["announcements"]
        self.facts: dict = read_json(self.crawled / "facts.json", {"facts": {}})["facts"]
        self.history: list[dict] = read_json(self.crawled / "history.json", {"events": []})["events"]
        self.status: dict = read_json(self.crawled / "status.json", {"last_run": None, "sources": {}})
        self.runs: list[dict] = read_json(self.crawled / "runs.json", {"runs": []})["runs"]
        self.http_cache: dict = read_json(self.crawled / "http_cache.json", {})
        self.by_id = {a["id"]: a for a in self.announcements}

    def add_history(self, **ev: Any) -> None:
        ev.setdefault("ts", iso_now())
        self.history.insert(0, ev)
        del self.history[HISTORY_LIMIT:]

    def save(self) -> None:
        self.announcements.sort(key=lambda a: (a.get("date") or "", a["first_seen_at"]), reverse=True)
        write_json_atomic(self.crawled / "announcements.json", {"announcements": self.announcements})
        write_json_atomic(self.crawled / "facts.json", {"facts": self.facts})
        write_json_atomic(self.crawled / "history.json", {"events": self.history})
        write_json_atomic(self.crawled / "status.json", self.status)
        write_json_atomic(self.crawled / "runs.json", {"runs": self.runs[:RUNS_LIMIT]})
        write_json_atomic(self.crawled / "http_cache.json", self.http_cache)


def _content_from_response(resp) -> tuple[str, str]:
    if is_pdf(resp.content, resp.content_type, resp.url):
        return pdf_text(resp.content), "pdf"
    html = resp.text
    reason = looks_blocked(html)
    if reason:
        raise FetchError(reason)
    return page_text(html), "html"


def _short_diff(old: str, new: str, limit: int = 2500) -> str:
    diff = difflib.unified_diff(old.splitlines() or [old], new.splitlines() or [new], "舊", "新", lineterm="", n=1)
    out = "\n".join(diff)
    return out[:limit] + ("\n…（已截斷）" if len(out) > limit else "")


def _wrap_lines(text: str, width: int = 120) -> str:
    # 擷取的文字常是一整行，切行讓 diff 有意義
    return "\n".join(text[i:i + width] for i in range(0, len(text), width))


class Crawler:
    def __init__(self, state: State, cfg: dict, fetcher: Fetcher | None = None):
        self.state = state
        self.cfg = cfg
        d = cfg["defaults"]
        self.fetcher = fetcher or Fetcher(
            min_interval=float(d.get("min_interval_seconds", 3)),
            connect_timeout=float(d.get("connect_timeout_seconds", 10)),
            read_timeout=float(d.get("read_timeout_seconds", 30)),
            retries=int(d.get("retries", 3)),
            max_bytes=int(d.get("max_file_mb", 30)) * 1024 * 1024,
            http_cache=state.http_cache,
        )
        self.run_stats = {"new": 0, "modified": 0, "facts": 0}

    # ---------- 單一來源 ----------
    def crawl_source(self, src: dict) -> dict:
        kind = src.get("type", "html")
        if kind == "pdf":
            return self._crawl_file(src)
        resp = self.fetcher.get_dynamic(src["url"], src.get("wait_selector")) if kind == "dynamic" \
            else self.fetcher.get(src["url"], conditional=False)
        html = resp.text
        reason = looks_blocked(html)
        if reason:
            raise FetchError(reason)
        items = parse_list(html, resp.url, src)
        if not items and src.get("expect_items", True):
            raise FetchError("頁面中找不到任何招生公告（可能改版，或需調整 selector）")
        seen_ids = set()
        for it in items:
            if src.get("require_match") and not self._program_ids(src, f"{it.title} {it.context}"):
                continue  # 學院等共用網站：只保留提到本人報考系所的公告
            ann = self._upsert(src, it.title, it.url, it.date, it.context)
            seen_ids.add(ann["id"])
        self._mark_missing(src, seen_ids)
        self._fetch_details(src)
        return {"items_found": len(items)}

    def _crawl_file(self, src: dict) -> dict:
        """監看單一檔案（例如簡章 PDF）：內容雜湊改變即視為修改。"""
        resp = self.fetcher.get(src["url"], conditional=True)
        ann = self._upsert(src, src.get("title") or src.get("name") or src["url"], src["url"], None, "")
        if resp.not_modified:
            ann["content_checked_at"] = iso_now()
            return {"items_found": 1, "not_modified": True}
        text, kind = _content_from_response(resp)
        self._apply_content(src, ann, text, kind)
        return {"items_found": 1}

    def _program_ids(self, src: dict, text: str) -> list[str]:
        if src.get("program_ids"):
            return list(src["program_ids"])
        return match_programs(text, self.state.programs, src.get("school_id"))

    def _upsert(self, src: dict, title: str, url: str, date: str | None, context: str) -> dict:
        is_listing_self = norm_url(url) == norm_url(src["url"]) and src.get("type") != "pdf"
        key = f"{src['id']}|{title}" if is_listing_self else f"{src['id']}|{norm_url(url)}"
        aid = sha(key)
        now = iso_now()
        sig = sha(f"{title}|{date}")
        ann = self.state.by_id.get(aid)
        # 列表階段只依標題分類；下載內文後再依內文補充
        category, tags = classify(title, "")
        if ann is None:
            ann = {
                "id": aid, "source_id": src["id"], "school_id": src.get("school_id"),
                "program_ids": self._program_ids(src, f"{title} {context}"),
                "title": title, "url": url, "date": date, "category": category, "tags": tags,
                "list_signature": sig, "content_hash": None, "content_kind": None, "content_excerpt": None,
                "content_pending": bool(src.get("fetch_details", True)) or src.get("type") == "pdf",
                "first_seen_at": now, "last_seen_at": now, "last_changed_at": now,
                "content_checked_at": None, "missing_since": None, "revision": 1,
            }
            self.state.announcements.append(ann)
            self.state.by_id[aid] = ann
            self.state.add_history(type="new", source_id=src["id"], announcement_id=aid, title=title, url=url)
            self.run_stats["new"] += 1
        else:
            ann["last_seen_at"] = now
            if ann.get("missing_since"):
                ann["missing_since"] = None
            if ann["list_signature"] != sig:
                changes = []
                if ann["title"] != title:
                    changes.append({"field": "title", "old": ann["title"], "new": title})
                if ann.get("date") != date:
                    changes.append({"field": "date", "old": ann.get("date"), "new": date})
                ann.update(title=title, date=date, list_signature=sig, category=category, tags=tags,
                           last_changed_at=now, revision=ann["revision"] + 1)
                ann["content_pending"] = bool(src.get("fetch_details", True))
                self.state.add_history(type="modified", source_id=src["id"], announcement_id=aid, title=title,
                                       url=url, changes=changes)
                self.run_stats["modified"] += 1
        return ann

    def _mark_missing(self, src: dict, seen_ids: set[str]) -> None:
        for a in self.state.announcements:
            if a["source_id"] == src["id"] and a["id"] not in seen_ids and not a.get("missing_since"):
                a["missing_since"] = iso_now()

    def _fetch_details(self, src: dict) -> None:
        if not src.get("fetch_details", True):
            return
        budget = int(src.get("max_details", self.cfg["defaults"].get("max_details_per_source", 8)))
        refetch_days = float(self.cfg["defaults"].get("refetch_days", 21))
        cands = [a for a in self.state.announcements
                 if a["source_id"] == src["id"] and not a.get("missing_since")
                 and (a.get("content_pending") or is_within_days(a["first_seen_at"], refetch_days))
                 and norm_url(a["url"]) != norm_url(src["url"])]
        cands.sort(key=lambda a: (not a.get("content_pending"), a.get("content_checked_at") or ""))
        for ann in cands[:budget]:
            try:
                resp = self.fetcher.get(ann["url"], conditional=True)
                if resp.not_modified:
                    ann["content_checked_at"] = iso_now()
                    ann["content_pending"] = False
                    continue
                text, kind = _content_from_response(resp)
                self._apply_content(src, ann, text, kind)
            except Exception as e:  # 單一內頁失敗不影響來源整體
                ann["content_error"] = f"{type(e).__name__}: {e}"[:300]
                log.warning("  內頁失敗 %s：%s", ann["url"], e)

    def _apply_content(self, src: dict, ann: dict, text: str, kind: str) -> None:
        now = iso_now()
        new_hash = sha(text)
        old_excerpt = ann.get("content_excerpt") or ""
        ann["content_checked_at"] = now
        ann["content_pending"] = False
        ann.pop("content_error", None)
        if ann.get("content_hash") and ann["content_hash"] != new_hash:
            ann["revision"] += 1
            ann["last_changed_at"] = now
            self.state.add_history(type="modified", source_id=src["id"], announcement_id=ann["id"], title=ann["title"],
                                   url=ann["url"], changes=[{"field": "content"}],
                                   diff=_short_diff(_wrap_lines(old_excerpt), _wrap_lines(text[:4000])))
            self.run_stats["modified"] += 1
        ann["content_hash"] = new_hash
        ann["content_kind"] = kind
        ann["content_excerpt"] = text[:4000]
        if not src.get("program_ids"):
            matched = self._program_ids(src, f"{ann['title']} {text}")
            ann["program_ids"] = sorted(set(ann.get("program_ids") or []) | set(matched))
        cat, tags = classify(ann["title"], text)
        ann["category"], ann["tags"] = cat, tags
        facts = extract.apply_rules(text, src.get("extract_rules") or [], ann)
        facts += extract.heuristic_candidates(text, ann, self.state.programs_by_id)
        added = extract.merge_facts(self.state.facts, facts)
        if added:
            self.run_stats["facts"] += added
            for f in facts:
                if f["status"] == "auto":
                    self.state.add_history(type="fact", source_id=src["id"], announcement_id=ann["id"],
                                           program_id=f["program_id"], field=f["field"], value=f["value"], url=ann["url"])

    # ---------- 全部來源 ----------
    def run(self, only: set[str] | None = None, trigger: str = "local") -> dict:
        started = now_taipei()
        results = []
        for src in self.cfg["sources"]:
            if only and src["id"] not in only:
                continue
            if not src.get("enabled", True):
                continue
            st = self.state.status["sources"].setdefault(src["id"], {
                "last_success_at": None, "consecutive_failures": 0, "status": "never"})
            st["last_attempt_at"] = iso_now()
            st["url"] = src["url"]
            st["school_id"] = src.get("school_id")
            st["name"] = src.get("name")
            log.info("▶ %s %s", src["id"], src["url"])
            try:
                info = self.crawl_source(src)
                was_failing = st.get("status") == "failed"
                st.update(status="ok", last_success_at=iso_now(), consecutive_failures=0, last_error=None, **info)
                if was_failing:
                    self.state.add_history(type="source_recovered", source_id=src["id"])
                results.append({"source_id": src["id"], "ok": True, **info})
                log.info("  ✓ %s 筆", info.get("items_found"))
            except Exception as e:
                msg = f"{type(e).__name__}: {e}"[:500]
                if not isinstance(e, FetchError):
                    log.debug(traceback.format_exc())
                if st.get("status") != "failed":
                    self.state.add_history(type="source_failed", source_id=src["id"], error=msg)
                st.update(status="failed", consecutive_failures=st.get("consecutive_failures", 0) + 1, last_error=msg)
                results.append({"source_id": src["id"], "ok": False, "error": msg})
                log.warning("  ✗ %s", msg)
        finished = now_taipei()
        run = {
            "started_at": started.isoformat(timespec="seconds"),
            "finished_at": finished.isoformat(timespec="seconds"),
            "trigger": trigger,
            **_scheduled_info(trigger, started),
            "github_run_url": _github_run_url(),
            "sources_total": len(results),
            "sources_ok": sum(r["ok"] for r in results),
            "sources_failed": sum(not r["ok"] for r in results),
            **self.run_stats,
            "results": results,
        }
        self.state.runs.insert(0, run)
        self.state.status["last_run"] = {k: v for k, v in run.items() if k != "results"}
        return run


def _scheduled_info(trigger: str, started: datetime) -> dict:
    if trigger != "schedule":
        return {"scheduled_for": None, "delay_minutes": None}
    sched = datetime.combine(started.date(), dtime(12, 0), tzinfo=TAIPEI)
    return {"scheduled_for": sched.isoformat(timespec="seconds"),
            "delay_minutes": round((started - sched).total_seconds() / 60)}


def _github_run_url() -> str | None:
    if os.environ.get("GITHUB_RUN_ID") and os.environ.get("GITHUB_REPOSITORY"):
        return f"{os.environ.get('GITHUB_SERVER_URL', 'https://github.com')}/{os.environ['GITHUB_REPOSITORY']}/actions/runs/{os.environ['GITHUB_RUN_ID']}"
    return None


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="116 研究所招生公告爬蟲")
    ap.add_argument("--only", help="只執行指定來源 id（逗號分隔）")
    ap.add_argument("--dry-run", action="store_true", help="不寫入任何檔案")
    ap.add_argument("--trigger", default=os.environ.get("TRACKER_TRIGGER", "local"),
                    choices=["schedule", "workflow_dispatch", "local", "push"])
    ap.add_argument("-v", "--verbose", action="store_true")
    args = ap.parse_args(argv)
    logging.basicConfig(level=logging.DEBUG if args.verbose else logging.INFO,
                        format="%(asctime)s %(levelname)s %(message)s", stream=sys.stdout)
    cfg = load_sources()
    state = State()
    only = set(args.only.split(",")) if args.only else None
    run = Crawler(state, cfg).run(only=only, trigger=args.trigger)
    log.info("完成：成功 %s／失敗 %s，新公告 %s，修改 %s，新擷取 %s",
             run["sources_ok"], run["sources_failed"], run["new"], run["modified"], run["facts"])
    if args.dry_run:
        log.info("dry-run：未寫入檔案")
        return 0
    state.save()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
