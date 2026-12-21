// 將 repo 根目錄的 data/ 複製到 web/public/data/，讓 Vite 建置時一併打包。
// 只複製公開資料（programs、events、crawled），不含任何個人資料（個人資料只存在瀏覽器）。
import { cpSync, mkdirSync, rmSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, "..", "..", "data");
const dst = join(here, "..", "public", "data");
if (!existsSync(src)) throw new Error(`找不到資料夾：${src}`);
rmSync(dst, { recursive: true, force: true });
mkdirSync(dst, { recursive: true });
for (const f of ["programs.json", "events.json"]) cpSync(join(src, f), join(dst, f));
mkdirSync(join(dst, "crawled"), { recursive: true });
for (const f of ["announcements.json", "facts.json", "history.json", "status.json", "runs.json"]) {
  const p = join(src, "crawled", f);
  if (existsSync(p)) cpSync(p, join(dst, "crawled", f));
}
console.log("data 已同步到 web/public/data");
