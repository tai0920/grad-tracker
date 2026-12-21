import { useApp } from "../App";
import CompetitionChart, { type ChartRow } from "../components/CompetitionChart";
import { Card, Empty, StatusPill } from "../components/ui";
import { EVENT_META, eventText, programLabel, rate, resolveNumber, toMs } from "../lib/derive";
import { daysUntil, fmtDateTime, isToday, relative } from "../lib/format";
import { markRead, statusOf, STATUS_GROUPS, usePersonal, type PersonalStatus } from "../lib/personal";
import { CATEGORY_LABELS } from "./Announcements";

const chartLabel = (s: string) => (s.length > 20 ? `${s.slice(0, 19)}…` : s);

function Kpi({ label, value, hint, onClick }: { label: string; value: number | string; hint?: string; onClick?: () => void }) {
  return (
    <button onClick={onClick} title={hint} className="card px-4 py-3 text-left hover:border-zinc-400 dark:hover:border-zinc-600">
      <div className="muted text-xs">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums">{value}</div>
    </button>
  );
}

export default function Dashboard() {
  const { data, events, conflicts, go } = useApp();
  const personal = usePersonal();
  const programs = data.doc.programs;
  const st = (pid: string) => statusOf(pid, programs.find((p) => p.id === pid)!.written_exams.length > 0, personal);
  const count = (set: PersonalStatus[]) => programs.filter((p) => set.includes(st(p.id))).length;
  const now = Date.now();
  const upcoming = events.filter((e) => toMs(e.end ?? e.start) >= now).slice(0, 6);
  const nextRelease = events.find((e) => (e.type === "stage1_release" || e.type === "final_release") && toMs(e.start) >= now);
  const recent = data.announcements.slice(0, 8);
  const last = data.status.last_run;
  const progOf = (pid: string | null) => programs.find((p) => p.id === pid);

  const rows: ChartRow[] = programs.map((p) => {
    const a115 = resolveNumber(p, data.facts, "y115", "applicants").value, q115 = resolveNumber(p, data.facts, "y115", "quota").value;
    const a116 = resolveNumber(p, data.facts, "y116", "applicants").value, q116 = resolveNumber(p, data.facts, "y116", "quota").value;
    return {
      id: p.id, label: chartLabel(`${data.schools[p.school_id].short} ${p.department}${p.group ? ` ${p.group.replace(/（.*）/, "")}` : ""}`),
      r115: rate(a115, q115), r116: rate(a116, q116),
      detail115: `報名 ${a115 ?? "—"}／名額 ${q115 ?? "—"}`, detail116: `報名 ${a116 ?? "—"}／名額 ${q116 ?? "—"}`,
    };
  }).filter((r) => r.r115 !== null || r.r116 !== null)
    .sort((a, b) => (a.r116 ?? a.r115 ?? 0) - (b.r116 ?? b.r115 ?? 0));

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-8">
        <Kpi label="報考學校／系所" value={`${data.doc.schools.length}／${programs.length}`} onClick={() => go("programs")} />
        <Kpi label="尚未放榜" value={count(STATUS_GROUPS.pending)} hint="狀態仍在等待中的系所" onClick={() => go("status")} />
        <Kpi label="通過一階" value={count(STATUS_GROUPS.passedStage1)} hint="通過一階、等待面試、已完成面試、等待正式放榜" onClick={() => go("status")} />
        <Kpi label="待面試" value={count(STATUS_GROUPS.waitingInterview)} hint="通過一階或等待面試" onClick={() => go("status")} />
        <Kpi label="正取" value={count(STATUS_GROUPS.admitted)} hint="含已報到" onClick={() => go("status")} />
        <Kpi label="備取" value={count(STATUS_GROUPS.waitlisted)} onClick={() => go("status")} />
        <Kpi label="未錄取" value={count(STATUS_GROUPS.rejected)} hint="含一階未通過" onClick={() => go("status")} />
        <Kpi label="資料更新" value={last ? relative(last.finished_at) : "尚未執行"} hint={last ? `實際執行：${fmtDateTime(last.finished_at)}` : "爬蟲尚未執行過"} onClick={() => go("crawler")} />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="接下來的重要事件" action={<button className="link text-xs" onClick={() => go("calendar")}>行事曆 →</button>}>
          {nextRelease && (
            <div className="mb-3 rounded-lg bg-zinc-100 p-3 dark:bg-zinc-800">
              <div className="muted text-xs">放榜倒數</div>
              <div className="text-lg font-semibold">{daysUntil(toMs(nextRelease.start))} 天</div>
              <div className="text-sm">{data.schools[progOf(nextRelease.programId)?.school_id ?? ""]?.short} {progOf(nextRelease.programId) && programLabel(progOf(nextRelease.programId)!)}・{eventText(nextRelease)}</div>
            </div>
          )}
          {upcoming.length ? (
            <ul className="space-y-2.5">
              {upcoming.map((e) => {
                const p = progOf(e.programId);
                const d = daysUntil(toMs(e.start));
                return (
                  <li key={e.id} className="flex items-start gap-2.5 text-sm">
                    <span className="ev-dot mt-1.5" style={{ background: EVENT_META[e.type].color }} />
                    <div className="min-w-0 flex-1">
                      <div className="font-medium">{p ? `${data.schools[p.school_id].short} ${programLabel(p)}` : e.title}</div>
                      <div className="muted text-xs">{eventText(e)}・{fmtDateTime(e.start)}{e.status === "待確認" ? "・待確認" : ""}</div>
                    </div>
                    <span className="shrink-0 text-xs font-semibold tabular-nums">{d === 0 ? "今天" : `${d} 天`}</span>
                  </li>
                );
              })}
            </ul>
          ) : <Empty>尚無已知日期</Empty>}
          {conflicts.length > 0 && (
            <div className="mt-3 space-y-1 border-t border-zinc-200 pt-3 text-xs dark:border-zinc-800">
              {conflicts.slice(0, 4).map((c, i) => (
                <div key={i} className={c.level === "overlap" ? "text-rose-700 dark:text-rose-400" : "text-amber-700 dark:text-amber-400"}>
                  ⚠ {fmtDateTime(c.a.start).slice(0, 10)}：{progOf(c.a.programId)?.department} × {progOf(c.b.programId)?.department}（{c.message}）
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card title="最近的招生公告" className="lg:col-span-2"
          action={<button className="link text-xs" onClick={() => go("announcements")}>全部公告 →</button>}>
          {recent.length ? (
            <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {recent.map((a) => {
                const unread = !personal.readAnnouncements[a.id];
                const p = a.program_ids.map((id) => progOf(id)).filter(Boolean);
                return (
                  <li key={a.id} className="flex items-start gap-2 py-2 text-sm">
                    {unread ? <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-rose-600" title="未讀" /> : <span className="w-2 shrink-0" />}
                    <div className="min-w-0 flex-1">
                      <a href={a.url} target="_blank" rel="noreferrer noopener" onClick={() => markRead([a.id])}
                        className={`hover:underline ${unread ? "font-semibold" : ""}`}>{a.title}</a>
                      <div className="muted mt-0.5 text-xs">
                        {data.schools[a.school_id ?? ""]?.short}・{CATEGORY_LABELS[a.category] ?? a.category}
                        {p.length ? `・${p.map((x) => programLabel(x!)).join("、")}` : "・全校公告"}
                        ・公告 {a.date ?? "日期不明"}・發現於 {relative(a.first_seen_at)}
                        {isToday(a.first_seen_at) && <b className="ml-1 text-rose-600">NEW</b>}
                        {a.revision > 1 && <b className="ml-1 text-amber-600">已修改</b>}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : <Empty>爬蟲尚未取得任何公告。GitHub Actions 第一次執行後就會出現在這裡。</Empty>}
        </Card>
      </div>

      <Card title="招生競爭程度（預估錄取率 = 招生名額 ÷ 報名人數）">
        {rows.length ? <CompetitionChart rows={rows} /> : (
          <Empty>目前 25 個系所都還沒有官方報名人數與名額，所以不畫圖、也不估算。<br />爬蟲依規則擷取到，或你在 data/programs.json 填入已核對的數字後，這裡會自動出現比較圖。</Empty>
        )}
      </Card>

      <Card title="個人狀態速覽" action={<button className="link text-xs" onClick={() => go("status")}>修改 →</button>}>
        <div className="flex flex-wrap gap-2">
          {programs.map((p) => (
            <span key={p.id} className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 px-2 py-1 text-xs dark:border-zinc-800">
              {data.schools[p.school_id].short} {programLabel(p)}
              <StatusPill status={st(p.id)} rank={personal.programs[p.id]?.waitlistRank} />
            </span>
          ))}
        </div>
      </Card>
    </div>
  );
}
