"""網路請求：重試、逾時、robots.txt、每主機限速、條件式 GET、大小上限。"""
from __future__ import annotations

import logging
import time
import urllib.robotparser
from dataclasses import dataclass
from urllib.parse import urlsplit

import requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

log = logging.getLogger("tracker.fetch")

USER_AGENT = (
    "GradAdmissionTracker/1.0 (personal, non-commercial admission tracker; "
    "one request per page per day; +https://github.com/)"
)


class FetchError(Exception):
    """可預期的抓取失敗（網路、HTTP 錯誤、robots 禁止、存取限制）。"""


@dataclass
class Response:
    url: str
    status: int
    content: bytes
    content_type: str
    headers: dict
    not_modified: bool = False

    @property
    def text(self) -> str:
        for enc in ("utf-8", "big5", "cp950"):
            try:
                return self.content.decode(enc)
            except UnicodeDecodeError:
                continue
        return self.content.decode("utf-8", errors="replace")


class Fetcher:
    def __init__(self, *, min_interval: float = 3.0, connect_timeout: float = 10, read_timeout: float = 30,
                 retries: int = 3, max_bytes: int = 30 * 1024 * 1024, http_cache: dict | None = None,
                 respect_robots: bool = True):
        self.min_interval = min_interval
        self.timeout = (connect_timeout, read_timeout)
        self.max_bytes = max_bytes
        self.http_cache = http_cache if http_cache is not None else {}
        self.respect_robots = respect_robots
        self._last_hit: dict[str, float] = {}
        self._robots: dict[str, urllib.robotparser.RobotFileParser | None] = {}
        self.session = requests.Session()
        self.session.headers.update({"User-Agent": USER_AGENT, "Accept-Language": "zh-TW,zh;q=0.9,en;q=0.5"})
        retry = Retry(total=retries, connect=retries, read=retries, status=retries, backoff_factor=2,
                      status_forcelist=(429, 500, 502, 503, 504), allowed_methods=("GET", "HEAD"),
                      respect_retry_after_header=True, raise_on_status=False)
        adapter = HTTPAdapter(max_retries=retry)
        self.session.mount("http://", adapter)
        self.session.mount("https://", adapter)

    # ---- 禮貌性限制 ----
    def _throttle(self, host: str) -> None:
        wait = self.min_interval - (time.monotonic() - self._last_hit.get(host, 0))
        if wait > 0:
            time.sleep(wait)
        self._last_hit[host] = time.monotonic()

    def allowed(self, url: str) -> bool:
        if not self.respect_robots:
            return True
        parts = urlsplit(url)
        origin = f"{parts.scheme}://{parts.netloc}"
        if origin not in self._robots:
            rp = urllib.robotparser.RobotFileParser()
            try:
                r = self.session.get(origin + "/robots.txt", timeout=self.timeout)
                if r.status_code >= 400:
                    rp = None  # 沒有 robots.txt：視為允許
                else:
                    rp.parse(r.text.splitlines())
            except requests.RequestException as e:
                log.warning("robots.txt 無法取得（%s），依慣例視為允許：%s", origin, e)
                rp = None
            self._robots[origin] = rp
        rp = self._robots[origin]
        return True if rp is None else rp.can_fetch(USER_AGENT, url)

    # ---- 主要介面 ----
    def get(self, url: str, *, conditional: bool = True) -> Response:
        if not self.allowed(url):
            raise FetchError(f"robots.txt 不允許抓取：{url}")
        host = urlsplit(url).netloc
        self._throttle(host)
        headers = {}
        cached = self.http_cache.get(url) if conditional else None
        if cached:
            if cached.get("etag"):
                headers["If-None-Match"] = cached["etag"]
            if cached.get("last_modified"):
                headers["If-Modified-Since"] = cached["last_modified"]
        try:
            r = self.session.get(url, headers=headers, timeout=self.timeout, stream=True, allow_redirects=True)
        except requests.RequestException as e:
            raise FetchError(f"網路錯誤：{type(e).__name__}: {e}") from e
        with r:
            if r.status_code == 304:
                return Response(r.url, 304, b"", r.headers.get("Content-Type", ""), dict(r.headers), not_modified=True)
            if r.status_code in (401, 403):
                raise FetchError(f"HTTP {r.status_code}：存取被拒（不嘗試繞過）")
            if r.status_code >= 400:
                raise FetchError(f"HTTP {r.status_code}")
            chunks, size = [], 0
            for chunk in r.iter_content(64 * 1024):
                size += len(chunk)
                if size > self.max_bytes:
                    raise FetchError(f"檔案超過上限 {self.max_bytes // 1024 // 1024} MB")
                chunks.append(chunk)
            if conditional:
                self.http_cache[url] = {"etag": r.headers.get("ETag"), "last_modified": r.headers.get("Last-Modified")}
            return Response(r.url, r.status_code, b"".join(chunks), r.headers.get("Content-Type", ""), dict(r.headers))

    def get_dynamic(self, url: str, wait_selector: str | None = None, timeout_ms: int = 30000) -> Response:
        """以 Playwright 取得 JavaScript 動態產生的頁面；只在 sources.yaml 設定 type: dynamic 時使用。"""
        if not self.allowed(url):
            raise FetchError(f"robots.txt 不允許抓取：{url}")
        try:
            from playwright.sync_api import Error as PWError
            from playwright.sync_api import sync_playwright
        except ImportError as e:
            raise FetchError("未安裝 Playwright（pip install playwright && playwright install chromium）") from e
        self._throttle(urlsplit(url).netloc)
        try:
            with sync_playwright() as p:
                browser = p.chromium.launch()
                page = browser.new_page(user_agent=USER_AGENT, locale="zh-TW")
                page.goto(url, timeout=timeout_ms, wait_until="networkidle")
                if wait_selector:
                    page.wait_for_selector(wait_selector, timeout=timeout_ms)
                html = page.content()
                final = page.url
                browser.close()
        except PWError as e:
            raise FetchError(f"Playwright 錯誤：{e}") from e
        return Response(final, 200, html.encode("utf-8"), "text/html; charset=utf-8", {})
