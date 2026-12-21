import { useApp } from "../App";
import { Card, Empty } from "../components/ui";
import { fmtDateTime, relative } from "../lib/format";

const TRIGGER: Record<string, string> = { schedule: "每日排程", workflow_dispatch: "手動觸發", local: "本機執行", push: "推送" };

export default function CrawlerPage() {
  const { data } = useApp();
  const last = data.status.last_run;
  const sources = Object.entries(data.status.sources).sort(([, a], [, b]) => (a.status === "failed" ? -1 : 0) - (b.status === "failed" ? -1 : 0));

  return (
    <div className="space-y-4">
      <Card title="最近一次執行">
        {last ? (
          <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <div><dt className="muted text-xs">實際完成時間（台灣）</dt><dd className="font-medium">{fmtDateTime(last.finished_at)}</dd><dd className="muted text-xs">{relative(last.finished_at)}</dd></div>
            <div><dt className="muted text-xs">觸發方式</dt><dd>{TRIGGER[last.trigger] ?? last.trigger}</dd>
              {last.scheduled_for && <dd className="muted text-xs">預定 12:00，延遲 {last.delay_minutes} 分鐘</dd>}</div>
            <div><dt className="muted text-xs">來源</dt><dd>成功 {last.sources_ok}／失敗 {last.sources_failed}（共 {last.sources_total}）</dd></div>
            <div><dt className="muted text-xs">本次變動</dt><dd>新公告 {last.new}・修改 {last.modified}・擷取 {last.facts}</dd>
              {last.github_run_url && <dd><a className="link text-xs" href={last.github_run_url} target="_blank" rel="noreferrer noopener">GitHub Actions 執行紀錄 ↗</a></dd>}</div>
          </dl>
        ) : <Empty>爬蟲尚未執行過。部署後可在 GitHub Actions 手動執行「Daily crawl」。</Empty>}
        <p className="muted mt-3 text-xs">
          排程設定為每天 UTC 04:00（台灣 12:00）。GitHub Actions 的排程可能延遲數分鐘到一小時以上，這裡顯示的是實際執行時間。
          某個網站失敗時，該網站先前取得的資料會保留不清空。
        </p>
      </Card>

      <Card title="各來源狀態">
        {sources.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs muted">
                <tr><th className="py-1.5 pr-3">來源</th><th className="pr-3">狀態</th><th className="pr-3">上次成功</th><th className="pr-3">連續失敗</th><th className="pr-3">公告數</th><th>錯誤訊息</th></tr>
              </thead>
              <tbody>
                {sources.map(([id, s]) => (
                  <tr key={id} className="border-t border-zinc-100 align-top dark:border-zinc-800">
                    <td className="py-1.5 pr-3"><a className="link" href={s.url} target="_blank" rel="noreferrer noopener">{s.name ?? id}</a><div className="muted text-[11px]">{id}</div></td>
                    <td className="pr-3">{s.status === "ok" ? <span className="text-emerald-700 dark:text-emerald-400">✓ 正常</span> : s.status === "failed" ? <span className="text-rose-700 dark:text-rose-400">✗ 失敗</span> : "—"}</td>
                    <td className="pr-3 whitespace-nowrap">{relative(s.last_success_at)}</td>
                    <td className="pr-3 tabular-nums">{s.consecutive_failures}</td>
                    <td className="pr-3 tabular-nums">{s.items_found ?? "—"}</td>
                    <td className="max-w-md text-xs text-rose-700 dark:text-rose-400">{s.last_error}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty>尚無來源狀態</Empty>}
      </Card>

      <Card title="執行歷史">
        {data.runs.length ? (
          <ul className="space-y-1 text-sm">
            {data.runs.slice(0, 30).map((r) => (
              <li key={r.started_at} className="flex flex-wrap gap-x-3">
                <span className="tabular-nums">{fmtDateTime(r.finished_at)}</span>
                <span className="muted">{TRIGGER[r.trigger] ?? r.trigger}{r.delay_minutes !== null ? `（延遲 ${r.delay_minutes} 分）` : ""}</span>
                <span>成功 {r.sources_ok}／失敗 {r.sources_failed}</span>
                <span className="muted">新 {r.new}・改 {r.modified}・擷取 {r.facts}</span>
              </li>
            ))}
          </ul>
        ) : <Empty>尚無執行紀錄</Empty>}
      </Card>

      <Card title="各校官方網站查證紀錄">
        <ul className="space-y-2 text-sm">
          {data.doc.schools.map((s) => (
            <li key={s.id}>
              <b>{s.name}</b>　<a className="link" href={s.admission_url ?? undefined} target="_blank" rel="noreferrer noopener">{s.admission_url}</a>
              {s.brochure_116_url && <>　<a className="link text-xs" href={s.brochure_116_url} target="_blank" rel="noreferrer noopener">116 簡章 PDF</a></>}
              <div className="muted text-xs">{s.verification}</div>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
