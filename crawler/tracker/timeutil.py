"""時間與日期工具：統一使用 Asia/Taipei，並支援民國年格式。"""
from __future__ import annotations

import re
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

TAIPEI = ZoneInfo("Asia/Taipei")

# 2026-12-21 / 2026/12/21 / 2026.12.21 / 115-12-21 / 115/12/21 / 115.12.21 / 115年12月21日
_DATE_RE = re.compile(
    r"(?<!\d)(?P<y>\d{2,4})\s*[-/.年]\s*(?P<m>\d{1,2})\s*[-/.月]\s*(?P<d>\d{1,2})\s*日?(?!\d)"
)
# 月日（無年份），例：3月19日、3/19（需搭配預設年份）
_MD_RE = re.compile(r"(?<![\d/])(?P<m>1[0-2]|0?[1-9])\s*月\s*(?P<d>3[01]|[12]\d|0?[1-9])\s*日")
_TIME_RE = re.compile(r"(?<!\d)(?P<h>[01]?\d|2[0-3])\s*[:：]\s*(?P<mi>[0-5]\d)(?!\d)")


def now_taipei() -> datetime:
    return datetime.now(TAIPEI)


def iso_now() -> str:
    return now_taipei().isoformat(timespec="seconds")


def _to_ad(y: int) -> int | None:
    if 1911 < y < 2200:
        return y
    if 80 <= y <= 200:  # 民國年
        return y + 1911
    return None


def parse_date(text: str) -> date | None:
    """取出文字中第一個合法日期（西元或民國）。"""
    for m in _DATE_RE.finditer(text or ""):
        y = _to_ad(int(m.group("y")))
        if y is None:
            continue
        try:
            return date(y, int(m.group("m")), int(m.group("d")))
        except ValueError:
            continue
    return None


def find_dates(text: str, limit: int = 10) -> list[date]:
    out: list[date] = []
    for m in _DATE_RE.finditer(text or ""):
        y = _to_ad(int(m.group("y")))
        if y is None:
            continue
        try:
            d = date(y, int(m.group("m")), int(m.group("d")))
        except ValueError:
            continue
        if d not in out:
            out.append(d)
        if len(out) >= limit:
            break
    return out


def find_times(text: str) -> list[str]:
    return [f"{int(m.group('h')):02d}:{m.group('mi')}" for m in _TIME_RE.finditer(text or "")]


def is_within_days(iso_ts: str, days: float, ref: datetime | None = None) -> bool:
    ref = ref or now_taipei()
    try:
        ts = datetime.fromisoformat(iso_ts)
    except (TypeError, ValueError):
        return False
    if ts.tzinfo is None:
        ts = ts.replace(tzinfo=timezone.utc)
    return ref - ts <= timedelta(days=days)
