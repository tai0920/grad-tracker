"""HTML 公告列表解析。

兩種模式：
1. 設定了 CSS selector（item_selector 等）時，依設定擷取。
2. 未設定時使用通用規則：找出所有連結，取連結文字為標題、所在列（tr/li/div）的日期，
   並只保留含招生關鍵字的項目。各校改版時只需調整 sources.yaml，不必改程式。
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from urllib.parse import urljoin, urldefrag

from bs4 import BeautifulSoup, Tag

from .classify import is_admission_related, is_relevant_title
from .timeutil import parse_date

_WS = re.compile(r"\s+")
_SKIP_HREF = ("javascript:", "mailto:", "tel:", "#")
_CONTAINER_TAGS = ("tr", "li", "article", "dd", "p", "div")


@dataclass
class RawItem:
    title: str
    url: str
    date: str | None = None  # ISO 日期字串
    context: str = ""
    extra: dict = field(default_factory=dict)


def clean(text: str | None) -> str:
    return _WS.sub(" ", text or "").strip()


def _abs(base: str, href: str) -> str:
    return urldefrag(urljoin(base, href.strip()))[0]


def _container_text(a: Tag, max_len: int = 400) -> str:
    node = a
    for _ in range(4):
        parent = node.parent
        if parent is None or not isinstance(parent, Tag):
            break
        node = parent
        if node.name in _CONTAINER_TAGS:
            text = clean(node.get_text(" "))
            if len(text) <= max_len:
                return text
            break
    return clean(a.get_text(" "))


def _date_iso(text: str) -> str | None:
    d = parse_date(text)
    return d.isoformat() if d else None


def parse_with_selectors(html: str, base_url: str, cfg: dict) -> list[RawItem]:
    soup = BeautifulSoup(html, "html.parser")
    root = soup.select_one(cfg["list_selector"]) if cfg.get("list_selector") else soup
    if root is None:
        raise ValueError(f"找不到 list_selector：{cfg.get('list_selector')}（網站可能改版）")
    items: list[RawItem] = []
    for node in root.select(cfg["item_selector"]):
        title_node = node.select_one(cfg["title_selector"]) if cfg.get("title_selector") else node
        link_node = node.select_one(cfg.get("link_selector") or "a[href]")
        if link_node is None and node.name == "a":
            link_node = node
        title = clean(title_node.get_text(" ") if title_node else "")
        href = link_node.get("href") if link_node else None
        if not title or not href or href.startswith(_SKIP_HREF):
            continue
        date_text = ""
        if cfg.get("date_selector"):
            dn = node.select_one(cfg["date_selector"])
            date_text = clean(dn.get_text(" ")) if dn else ""
        items.append(RawItem(title=title, url=_abs(base_url, href),
                             date=_date_iso(date_text or clean(node.get_text(" "))),
                             context=clean(node.get_text(" "))[:400]))
    return items


def parse_generic(html: str, base_url: str, cfg: dict | None = None) -> list[RawItem]:
    cfg = cfg or {}
    soup = BeautifulSoup(html, "html.parser")
    for bad in soup.select("script, style, noscript, header nav, footer"):
        bad.decompose()
    extra_kw = tuple(cfg.get("keywords") or ())
    min_len = int(cfg.get("min_title_length", 6))
    items: list[RawItem] = []
    for a in soup.find_all("a", href=True):
        href = a["href"].strip()
        if not href or href.startswith(_SKIP_HREF):
            continue
        title = clean(a.get("title") or a.get_text(" "))
        if len(title) < min_len:
            continue
        context = _container_text(a)
        # 預設只看標題是否含招生關鍵字（周圍文字常混入其他公告，會誤判）；
        # 系所網站等需要參考上下文時，可在 sources.yaml 設定 match_context: true
        scope = title + " " + context if cfg.get("match_context") else title
        if not is_admission_related(scope, extra_kw):
            continue
        if not cfg.get("keep_other_tracks") and not is_relevant_title(title, int(cfg.get("min_year", 116))):
            continue
        date = _date_iso(context)
        # 導覽列、選單連結通常沒有日期；預設只收有日期的公告（require_date: false 可關閉）
        if date is None and cfg.get("require_date", True):
            continue
        items.append(RawItem(title=title, url=_abs(base_url, href), date=date, context=context))
    return items


def parse_list(html: str, base_url: str, cfg: dict) -> list[RawItem]:
    items = parse_with_selectors(html, base_url, cfg) if cfg.get("item_selector") else parse_generic(html, base_url, cfg)
    # 同一頁內去重複（相同網址＋標題只保留一筆）
    seen: set[tuple[str, str]] = set()
    out = []
    for it in items:
        key = (it.url, it.title)
        if key in seen:
            continue
        seen.add(key)
        out.append(it)
    return out[: int(cfg.get("max_items", 80))]


def page_text(html: str, max_chars: int = 20000) -> str:
    """取出公告內頁主要文字（去除導覽、頁尾、腳本）。"""
    soup = BeautifulSoup(html, "html.parser")
    for bad in soup.select("script, style, noscript, nav, header, footer, form"):
        bad.decompose()
    main = soup.select_one("main, article, #content, .content, .main, .mpgdetail, .page-content") or soup.body or soup
    return clean(main.get_text(" "))[:max_chars]


_BLOCK_HINTS = ("captcha", "recaptcha", "hcaptcha", "cf-challenge", "驗證碼", "請完成驗證", "Access Denied")


def looks_blocked(html: str) -> str | None:
    """偵測 CAPTCHA、登入或存取限制頁。偵測到就停止，不嘗試繞過。"""
    low = html[:20000].lower()
    for hint in _BLOCK_HINTS:
        if hint.lower() in low:
            return f"偵測到存取限制（{hint}）"
    if 'type="password"' in low and ("login" in low or "登入" in html[:20000]):
        return "頁面需要登入"
    return None
