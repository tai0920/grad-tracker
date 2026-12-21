import json
import shutil
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "crawler"))

from tracker.fetch import FetchError, Response  # noqa: E402

FIXTURES = Path(__file__).parent / "fixtures"


def html_resp(url: str, html: str) -> Response:
    return Response(url, 200, html.encode("utf-8"), "text/html; charset=utf-8", {})


def make_pdf(text_lines: list[str]) -> bytes:
    import pymupdf
    doc = pymupdf.open()
    page = doc.new_page()
    y = 72
    for line in text_lines:
        page.insert_text((50, y), line, fontname="china-t", fontsize=11)
        y += 18
    data = doc.tobytes()
    doc.close()
    return data


class FakeFetcher:
    """以字典模擬網站；值可為 Response、例外或回傳 Response 的函式。不連網。"""

    def __init__(self, pages: dict):
        self.pages = pages
        self.calls: list[str] = []

    def _resolve(self, url):
        self.calls.append(url)
        page = self.pages.get(url)
        if page is None:
            raise FetchError(f"HTTP 404：{url}")
        if isinstance(page, Exception):
            raise page
        if callable(page):
            return page()
        return page

    def get(self, url, conditional=True):
        return self._resolve(url)

    def get_dynamic(self, url, wait_selector=None):
        return self._resolve(url)


@pytest.fixture
def data_dir(tmp_path):
    d = tmp_path / "data"
    (d / "crawled").mkdir(parents=True)
    shutil.copy(ROOT / "data" / "programs.json", d / "programs.json")
    return d


@pytest.fixture
def fixture_text():
    return lambda name: (FIXTURES / name).read_text(encoding="utf-8")


def read(d: Path, name: str):
    return json.loads((d / "crawled" / name).read_text(encoding="utf-8"))
