import { useState } from "react";
import { useApp } from "../App";
import { Card, Empty } from "../components/ui";
import { programLabel } from "../lib/derive";
import { fmtDateTime, isToday, relative } from "../lib/format";
import { markRead, markUnread, usePersonal } from "../lib/personal";

export const CATEGORY_LABELS: Record<string, string> = {
  applicants: "報名人數", quota: "名額異動", reflux: "甄試缺額回流", stage1: "一階合格", interview: "面試資訊",
  written_exam: "筆試公告", admission: "正式錄取", waitlist: "備取遞補", enrollment: "報到通知", brochure: "簡章", other: "其他招生公告",
};

const HIST_LABEL: Record<string, string> = {
  new: "新公告", modified: "公告修改", fact: "擷取數值", source_failed: "來源失敗", source_recovered: "來源恢復",
};

export default function Announcements() {
  const { data } = useApp();
  const personal = usePersonal();
  const [tab, setTab] = useState<"list" | "history">("list");
  const [school, setSchool] = useState("");
  const [cat, setCat] = useState("");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [q, setQ] = useState("");
  const progOf = (id: string) => data.doc.programs.find((p) => p.id === id);

  const list = data.announcements.filter((a) =>
    (!school || a.school_id === school) && (!cat || a.category === cat) &&
    (!unreadOnly || !personal.readAnnouncements[a.id]) && (!q || a.title.includes(q)));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-lg border border-zinc-300 p-0.5 dark:border-zinc-700">
          {(["list", "history"] as const).map((t) => (
            <button key={t} onClick={() => setTab(t)}
              className={`rounded-md px-3 py-1 text-sm ${tab === t ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900" : ""}`}>
              {t === "list" ? "招生公告" : "更新紀錄"}
            </button>
          ))}
        </div>
        {tab === "list" && <>
          <input className="input" placeholder="搜尋標題" value={q} onChange={(e) => setQ(e.target.value)} />
          <select className="input" value={school} onChange={(e) => setSchool(e.target.value)} aria-label="學校">
            <option value="">全部學校</option>
            {data.doc.schools.map((s) => <option key={s.id} value={s.id}>{s.short}</option>)}
          </select>
          <select className="input" value={cat} onChange={(e) => setCat(e.target.value)} aria-label="類別">
            <option value="">全部類別</option>
            {Object.entries(CATEGORY_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <label className="flex items-center gap-1 text-sm"><input type="checkbox" checked={unreadOnly} onChange={(e) => setUnreadOnly(e.target.checked)} />只看未讀</label>
          <button className="btn ml-auto" onClick={() => markRead(list.map((a) => a.id))}>全部標為已讀</button>
        </>}
      </div>

      {tab === "list" ? (
        <Card>
          {list.length ? (
            <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {list.map((a) => {
                const unread = !personal.readAnnouncements[a.id];
                const progs = a.program_ids.map(progOf).filter(Boolean);
                return (
                  <li key={a.id} className={`py-2.5 ${isToday(a.first_seen_at) && unread ? "-mx-4 bg-rose-50 px-4 dark:bg-rose-950/30" : ""}`}>
                    <div className="flex items-start gap-2">
                      <button onClick={() => (unread ? markRead([a.id]) : markUnread(a.id))} title={unread ? "標為已讀" : "標為未讀"}
                        className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full border ${unread ? "border-rose-600 bg-rose-600" : "border-zinc-300 dark:border-zinc-600"}`} />
                      <div className="min-w-0 flex-1">
                        <a href={a.url} target="_blank" rel="noreferrer noopener" onClick={() => markRead([a.id])}
                          className={`text-sm hover:underline ${unread ? "font-semibold" : ""}`}>{a.title}</a>
                        {isToday(a.first_seen_at) && <b className="ml-1.5 text-xs text-rose-600">今日新公告</b>}
                        {a.revision > 1 && <b className="ml-1.5 text-xs text-amber-600">已修改 {a.revision - 1} 次</b>}
                        {a.missing_since && <span className="ml-1.5 text-xs muted">（已從網頁移除）</span>}
                        <div className="muted mt-0.5 text-xs">
                          {data.schools[a.school_id ?? ""]?.short ?? a.school_id}・{CATEGORY_LABELS[a.category] ?? a.category}
                          ・{progs.length ? progs.map((p) => programLabel(p!)).join("、") : "全校公告"}
                          ・公告日 {a.date ?? "不明"}・發現 {fmtDateTime(a.first_seen_at)}
                          {a.content_kind === "pdf" && "・PDF"}
                        </div>
                        {a.content_excerpt && (
                          <details className="mt-1 text-xs">
                            <summary className="muted cursor-pointer">內容摘錄</summary>
                            <p className="mt-1 whitespace-pre-wrap">{a.content_excerpt.slice(0, 600)}</p>
                          </details>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : <Empty>{data.announcements.length ? "沒有符合篩選的公告" : "爬蟲尚未取得任何公告"}</Empty>}
        </Card>
      ) : (
        <Card>
          {data.history.length ? (
            <ul className="space-y-2 text-sm">
              {data.history.slice(0, 300).map((h, i) => (
                <li key={i} className="border-b border-zinc-100 pb-2 dark:border-zinc-800">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${h.type === "source_failed" ? "bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300" : h.type === "modified" ? "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300" : "bg-zinc-100 dark:bg-zinc-800"}`}>
                      {HIST_LABEL[h.type] ?? h.type}
                    </span>
                    <span className="muted text-xs" title={h.ts}>{relative(h.ts)}</span>
                    <span className="muted text-xs">{h.source_id}</span>
                  </div>
                  <div className="mt-0.5">
                    {h.url ? <a className="link" href={h.url} target="_blank" rel="noreferrer noopener">{h.title ?? h.url}</a> : h.title}
                    {h.type === "fact" && <span>：{progOf(h.program_id ?? "") ? programLabel(progOf(h.program_id!)!) : h.program_id} {h.field} = {String(h.value)}</span>}
                    {h.error && <span className="text-rose-700 dark:text-rose-400">{h.error}</span>}
                  </div>
                  {h.changes?.filter((c) => c.field !== "content").map((c, j) => (
                    <div key={j} className="muted text-xs">{c.field}：{c.old ?? "—"} → {c.new ?? "—"}</div>
                  ))}
                  {h.diff && (
                    <details className="mt-1"><summary className="muted cursor-pointer text-xs">內容差異</summary>
                      <pre className="mt-1 overflow-x-auto rounded bg-zinc-100 p-2 text-[11px] dark:bg-zinc-800">{h.diff}</pre>
                    </details>
                  )}
                </li>
              ))}
            </ul>
          ) : <Empty>尚無更新紀錄</Empty>}
        </Card>
      )}
    </div>
  );
}
