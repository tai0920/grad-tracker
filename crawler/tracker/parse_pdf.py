"""PDF 文字擷取（PyMuPDF）。"""
from __future__ import annotations

import pymupdf


def pdf_text(data: bytes, max_pages: int = 80, max_chars: int = 200_000) -> str:
    parts: list[str] = []
    total = 0
    with pymupdf.open(stream=data, filetype="pdf") as doc:
        for i, page in enumerate(doc):
            if i >= max_pages:
                break
            t = page.get_text("text")
            parts.append(t)
            total += len(t)
            if total >= max_chars:
                break
    return "\n".join(parts)[:max_chars]


def is_pdf(data: bytes, content_type: str = "", url: str = "") -> bool:
    return data[:5] == b"%PDF-" or "pdf" in content_type.lower() or url.lower().split("?")[0].endswith(".pdf")
