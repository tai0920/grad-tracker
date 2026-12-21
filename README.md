# 116 學年度研究所考試入學追蹤系統

個人用的碩士班考試（二推）升學管理 Dashboard：9 所大學、25 個系所組別。
每天台灣時間中午 12:00 由 GitHub Actions 自動檢查各校招生網站與系所公告，結果部署在 GitHub Pages。

- **前端**：React + TypeScript + Tailwind CSS（Vite 建置，靜態網站）
- **爬蟲**：Python（requests、BeautifulSoup、PyMuPDF；Playwright 只在必要時啟用）
- **資料**：JSON 檔，存在 repository 內（只有公開的招生資訊）
- **排程與部署**：GitHub Actions（每日 UTC 04:00＋手動觸發）、GitHub Pages
- **個人資料**：錄取狀態、備取名次、備註、已讀紀錄只存在瀏覽器 localStorage，**不會**進到 repository

---

## 架構

```
                  每天 UTC 04:00（台灣 12:00）或手動觸發
                                │
┌───────────────────────────────▼──────────────────────────────────┐
│ GitHub Actions: Daily crawl                                       │
│  1. python -m tracker.run      ← crawler/sources.yaml（各站規則） │
│     ├ 每個來源獨立執行，失敗不影響其他來源，也不清空舊資料          │
│     ├ HTML 列表解析 → 內頁 / PDF 下載 → 分類、比對系所、擷取數值    │
│     └ 寫入 data/crawled/*.json（公告、擷取值、歷史、執行紀錄）       │
│  2. python -m tracker.validate ← 驗證失敗就不提交，保留上一版資料   │
│  3. git commit data/crawled                                        │
│  4. 建置前端並部署 GitHub Pages                                     │
└───────────────────────────────┬──────────────────────────────────┘
                                │
┌───────────────────────────────▼──────────────────────────────────┐
│ GitHub Pages（靜態網站）                                          │
│  讀取 data/programs.json（手動維護的基礎資料）                     │
│     ＋ data/crawled/*.json（爬蟲資料）                             │
│     ＋ 瀏覽器 localStorage（個人狀態、備註、已讀）← 只在你的裝置    │
└──────────────────────────────────────────────────────────────────┘
```

**為什麼這樣設計**：完全免費、不需要伺服器或資料庫；爬蟲資料進版本控制，每次變動都有 git 紀錄可追溯；
爬蟲與網頁是否有人打開無關（不使用前端 `setInterval` 模擬更新）。
評估過 Cloudflare Workers Cron／Supabase 等替代方案：可以做到更準時，但要多維護一個平台和憑證，對個人用途來說不划算，所以沒有採用。

### 資料分層（避免自動更新覆蓋手動紀錄）

| 檔案 | 誰寫入 | 內容 |
|---|---|---|
| `data/programs.json` | 只有你（手動） | 學校、系所、代碼、官網、筆試、已核對的數字與日期 |
| `data/events.json` | 只有你（手動） | 額外的手動事件（選填） |
| `data/crawled/announcements.json` | 爬蟲 | 公告（標題、日期、連結、類別、對應系所、內容摘錄、修改次數） |
| `data/crawled/facts.json` | 爬蟲 | 擷取到的數值與日期（每筆都附官方來源連結） |
| `data/crawled/history.json` | 爬蟲 | 新增、修改（含內容 diff）、來源失敗與恢復的歷史 |
| `data/crawled/status.json`、`runs.json` | 爬蟲 | 實際執行時間、排程延遲、各來源狀態 |
| 瀏覽器 localStorage | 你（在網頁上） | 個人錄取狀態、備取名次、備註、已讀公告 |

網頁顯示一個值時的優先順序：**已核對（programs.json, status=verified）＞ 自動擷取（facts.json, status=auto）＞ 待確認的種子值 ＞「待確認」**。

### 「不推測」的規則

- 爬蟲只有在 `sources.yaml` 有**明確設定的擷取規則**（regex）命中時，才會自動填值（標示「自動擷取」，附來源連結）。
- 沒有規則時，爬蟲只會產生「**候選**」：在官方公告裡找到提及該系所的原文片段，標示「待確認」，**不會**當成欄位值。
- 預估錄取率只在報名人數與招生名額兩個值都存在時才計算；缺任何一個就顯示「—」，也不畫進圖表。
- `tracker.validate` 會擋下沒有來源連結（或說明）的數值與日期。

---

## 目錄

```
.
├── .github/workflows/
│   ├── daily-crawl.yml      每日爬蟲 → 驗證 → 提交 → 部署
│   ├── deploy-pages.yml     前端建置與部署（推送到 main 或被每日爬蟲呼叫）
│   └── ci.yml               PR／分支的測試
├── crawler/
│   ├── sources.yaml         ★ 各來源設定與解析規則
│   ├── tracker/
│   │   ├── run.py           主程式（去重複、diff、歷史、失敗隔離）
│   │   ├── fetch.py         重試、逾時、robots.txt、限速、條件式 GET、Playwright
│   │   ├── parse_html.py    公告列表解析（selector 或通用規則）、CAPTCHA／登入偵測
│   │   ├── parse_pdf.py     PyMuPDF 文字擷取
│   │   ├── classify.py      公告分類與系所比對
│   │   ├── extract.py       數值／日期擷取（規則＝自動；啟發式＝候選）
│   │   └── validate.py      JSON Schema ＋ 一致性驗證
│   ├── schemas/             JSON Schema
│   └── tests/               pytest（使用合成測試頁，不連網）
├── data/                    見上表
└── web/                     React 前端
```

---

## 本機執行

需要 Python 3.11+、Node.js 20+。

```bash
# 爬蟲
cd crawler
python -m venv .venv && source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements-dev.txt
python -m pytest -q                 # 單元測試（不連網）
python -m tracker.run --dry-run     # 實際抓取但不寫檔，先看結果
python -m tracker.run --only nthu-adms,ncu-lst -v   # 只跑指定來源
python -m tracker.run               # 實際寫入 data/crawled/
python -m tracker.validate          # 驗證資料

# 前端
cd ../web
npm install
npm run dev        # http://localhost:5173 （會先把 ../data 同步到 public/data）
npm test
npm run build      # 輸出到 web/dist
```

---

## 部署到 GitHub

1. 在 GitHub 建立新的 repository（例如 `grad-tracker`），把本專案推上去：
   ```bash
   git init && git add . && git commit -m "init"
   git branch -M main
   git remote add origin https://github.com/<你的帳號>/grad-tracker.git
   git push -u origin main
   ```
2. **Settings → Pages → Build and deployment → Source** 選 **GitHub Actions**。
3. **Settings → Actions → General → Workflow permissions** 選 **Read and write permissions**（讓爬蟲能提交資料）。
4. 到 **Actions → Daily crawl → Run workflow** 手動執行一次。完成後網址是 `https://<你的帳號>.github.io/grad-tracker/`。
5. 之後每天 UTC 04:00 會自動執行。

注意事項：

- **排程延遲**：GitHub 的排程在尖峰時段常延遲數分鐘到一小時以上，偶爾會略過。網頁「爬蟲狀態」頁會顯示實際執行時間與延遲分鐘數。急的時候可手動觸發。
- **60 天規則**：repository 連續 60 天沒有活動時，GitHub 會停用排程。每日爬蟲有資料變動就會提交，一般不會觸發；若被停用，到 Actions 頁面重新啟用即可。
- **私人 repository**：免費帳號的私人 repo 無法使用 GitHub Pages。Pages 網站本身是公開的（只要知道網址），網頁已設定 `noindex`，且網站上只有公開的招生資訊，個人資料只在你的瀏覽器裡。
- **海外 IP 限制**：GitHub Actions 的機器在美國。若某些學校網站擋海外連線，「爬蟲狀態」頁會看到該來源持續失敗（舊資料會保留）。解法：
  - 在台灣的電腦上設定 [self-hosted runner](https://docs.github.com/actions/hosting-your-own-runners)，把 `runs-on` 改成 `self-hosted`；或
  - 在自己電腦執行 `python -m tracker.run` 後 `git push`（部署會自動觸發）。

---

## 調整爬蟲規則（`crawler/sources.yaml`）

每個來源可以獨立設定，常見調整：

**1. 改成更精確的公告列表頁**：目前多數來源設定為網站首頁（首頁通常有最新消息）。在瀏覽器找到「最新消息／招生公告」列表頁後，把 `url` 換掉即可。

**2. 指定 CSS selector**（通用規則抓錯時）：
```yaml
  - id: nthu-adms
    school_id: nthu
    url: https://adms.site.nthu.edu.tw/p/403-1207-xxxx.php   # 列表頁
    list_selector: ".mtitle"        # 公告區塊
    item_selector: "li"             # 每一則
    title_selector: "a"
    date_selector: ".mdate"
```

**3. 加入自動擷取規則**：當某校公布「報名人數統計」PDF 後，打開 Dashboard「公告與更新」的內容摘錄看格式，再寫 regex（需有具名群組 `value`）：
```yaml
    extract_rules:
      - program_id: nthu-ieem-c
        field: y116.applicants        # 可用：y116.applicants / y116.quota / y115.* / recommend116.* / reflux116.count / dates.interview …
        categories: [applicants]
        pattern: "0521[^\\n]*?丙組\\s+(?P<value>\\d+)"
```
規則命中的值會顯示「自動擷取」並附 PDF 連結。改完執行 `python -m pytest -q && python -m tracker.validate`。

**4. JavaScript 動態網頁**：設定 `type: dynamic`（可加 `wait_selector`）。只有存在這種來源時，Actions 才會安裝 Playwright。

**5. 把「候選」或你自己查到的官方數字標為已核對**：直接編輯 `data/programs.json`：
```json
"y116": { "applicants": 75, "quota": 10, "status": "verified",
          "source_url": "https://（官方公告或 PDF 網址）", "note": null }
```
`verified` 必須附官方來源連結，否則驗證不會通過。

### 爬蟲的禮貌與安全設定

- 遵守 robots.txt；同一主機兩次請求至少間隔 3 秒；連線逾時 10 秒、讀取逾時 30 秒；網路錯誤與 429/5xx 以指數退避重試 3 次。
- 內頁與 PDF 使用 ETag／Last-Modified 條件式請求，沒變就不重新下載；每個來源每次最多下載 8 個內頁；檔案上限 30 MB。
- 偵測到 CAPTCHA、登入頁或 401/403 時，**直接記錄為失敗並停止**，不嘗試繞過。
- User-Agent 標明是個人非商業用途的追蹤程式。

### 變更偵測怎麼運作

- 公告以「來源＋網址」去重複（同頁同網址、只差 `#錨點` 也視為同一則）。
- 修改判斷看**標題、公告日期、內文雜湊**，不是整頁 HTML，所以首頁輪播或計數器變動不會誤判。
- 內文改變時，歷史紀錄會保留新舊內容的 diff；網頁上該公告會標「已修改」。
- 從網頁上消失的公告只標記 `missing_since`，不刪除。
- 當天第一次出現的公告會在 Dashboard 頂部顯示「今日新公告」並標為未讀。

---

## 目前資料狀態（2026-12-21 依各校 116 簡章更新）

**25 個系所都已逐一讀過 116 學年度官方簡章**，填入招生代碼（中央、中山簡章未列代碼）、116 招生名額、審查／口試比重、
一階（初試合格／面試名單）公布日、面試日、正式放榜日、報到截止日。每個值都附官方 PDF 連結與頁碼（PDF 檢視器的頁數），標示「已核對」。
沒有這個階段的（例如只有審查），標示「無此階段」。

| 學校 | 116 簡章來源 |
|---|---|
| 台大 | 工科海洋丁組分則 `grab/Brochure/116/521.pdf`、116 碩招重要日程表 |
| 清大 | 116 碩士班考試簡章 |
| 陽明交大 | 116 碩士班考試入學招生簡章全文（225 頁） |
| 成大 | 116 碩士班（含在職專班）招生簡章 |
| 中央 | 116 碩士班考試入學招生簡章 |
| 中興 | 116M_PAPER1031、重要日程表、筆試時間表、報名人數表 |
| 中正 | 116 系所分則、重要日程表、報名人數表 |
| 中山 | 116 碩士班考試入學簡章 |
| 台科 | 116 碩士班招生簡章 |

**已取得的官方報名人數**
- 116：中興資管 385、生機 100、資料科學所 198；中正電機信號與智慧計算組 111、計算機工程組 139。
- 115：台大工科海洋丁組 42（甄試流用後名額 7、錄取率 16.67%）；中興資管 426／20、生機 86／8、資料科學所 96／8。
- 其他學校的報名人數尚未找到公開檔案，等學校公告後由爬蟲抓取或手動補上。

**仍待確認（簡章明說之後另行公告）**
- 清大工工丙組 面試：屬初試項目（1/26～1/27 期間），規定於筆試前一週公告於系網。
- 中山海工 面試：3/8～3/14 間擇一天，系網於面試前 3 天公告。
- 台科 AI 跨域所、資工系 口試：2/19～2/21 間，2/15 公告。
- 中央 AI 國際碩士學程 報到日：另行通知。
- 中央網學所 計算機概論 1/30 的節次：簡章確認日期，09:30～11:10 為你提供的時間，PDF 文字擷取無法辨識欄位。
- 中正通訊乙組 報名人數：報名人數表的組名（通訊系統組／通訊網路組）和簡章（通訊甲組／乙組）不同，無法確定對應，所以沒填。

**成大的名額算法**：成大簡章的招生名額包含甄試名額，表中「116 名額」= 簡章名額 − 甄試名額（例：海事所 9 − 5 = 4），
甄試名額另外放在「甄試 報名／名額」欄。實際考試名額還會加上甄試缺額回流。

**爬蟲**：每天監看上面這些簡章與統計 PDF，內容一改就列為「公告修改」並保留差異；另外抓各校碩士班公告列表與系所網站的招生公告。
公告過濾規則：標題需含招生字詞、需有日期，並排除博士班、甄試（缺額回流除外）、學士班等其他管道與 116 以前學年度（可在 sources.yaml 逐站調整）。

## 個人資料與備份

- 個人錄取狀態、備取名次、備註、已讀紀錄存在瀏覽器 localStorage（鍵名 `gt.personal.v1`）。
- 「個人狀態」頁可**匯出／匯入 JSON**；瀏覽器內每天自動保留一份快照（最多 7 天）可還原。
- 換電腦、換瀏覽器或清除網站資料前，請先匯出。
- `.gitignore` 已排除 `grad-tracker-personal-*.json`，避免誤把匯出檔提交到 GitHub。請勿把准考證號碼、姓名寫進 `data/` 下的任何檔案。
