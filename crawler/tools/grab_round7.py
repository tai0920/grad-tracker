import json, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from tracker.fetch import Fetcher
import pymupdf
out = Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True)
f = Fetcher(min_interval=2, read_timeout=240, max_bytes=250 * 1024 * 1024)
U = {"nycu-116": "https://exam.nycu.edu.tw/apfiles/getFile.aspx?type=1&id=1f82a6dd-19b2-4982-bb0c-427f8908bd3a",
     "ntu-quota": "https://exam.aca.ntu.edu.tw/grab/Brochure/116/doc-招生名額及頁碼.pdf",
     "ntu-schedule": "https://exam.aca.ntu.edu.tw/grab/Brochure/116/doc-碩招重要日程表.pdf"}
rep = {}
for n, u in U.items():
    try:
        r = f.get(u, conditional=False)
        if r.content[:5] != b"%PDF-":
            rep[n] = f"not pdf {r.content_type} {len(r.content)}"; continue
        with pymupdf.open(stream=r.content, filetype="pdf") as doc:
            pages = [p.get_text("text") for p in doc]
        (out / f"{n}.txt").write_text(f"SOURCE: {u}\nPAGES: {len(pages)}\n" + "".join(f"\n=== p.{i} ===\n{t}" for i, t in enumerate(pages, 1)), encoding="utf-8")
        rep[n] = f"ok {len(pages)} pages"
    except Exception as e:
        rep[n] = f"FAIL {type(e).__name__}: {e}"
(out / "report.json").write_text(json.dumps(rep, ensure_ascii=False, indent=2), encoding="utf-8"); print(rep)
