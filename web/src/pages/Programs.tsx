import { useMemo, useState, type ReactNode } from "react";
import { useApp } from "../App";
import { ExtLink, SourceLink, StatusPill, Traceable, ValueBadge } from "../components/ui";
import { changePct, dayKey, lastUpdated, programAnnouncements, programLabel, rate, resolveDate, resolveNumber, resolveReflux, toMs, type Resolved } from "../lib/derive";
import { fmtDateTime, fmtPct, fmtSigned, fmtTime, relative } from "../lib/format";
import { statusOf, STATUSES, updateProgram, usePersonal, type PersonalStatus } from "../lib/personal";
import type { Announcement, DateKey, Program } from "../lib/types";

interface Row {
  p: Program;
  school: string;
  a115: Resolved<number>; q115: Resolved<number>; r115: number | null;
  a116: Resolved<number>; q116: Resolved<number>; r116: number | null;
  change: number | null;
  ar: Resolved<number>; qr: Resolved<number>;
  reflux: Resolved<number>;
  dates: Record<DateKey, Resolved<string>>;
  status: PersonalStatus;
  rank: number | null | undefined;
  notes: string;
  latest: Announcement | undefined;
  updated: string | null;
}

function Ratio({ a, q, r }: { a: Resolved<number>; q: Resolved<number>; r: number | null }) {
  if (a.value === null && q.value === null) {
    const cands = [...a.candidates, ...q.candidates];
    return <Traceable r={{ ...a, candidates: cands }} />;
  }
  // 只依「有值」的欄位決定標記；缺的那一半另外註明，不推測
  const present = [a, q].filter((x) => x.value !== null);
  const st = present.some((x) => x.status === "待確認") ? "待確認" : present.some((x) => x.status === "auto") ? "auto" : "verified";
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <span className="whitespace-nowrap tabular-nums">{a.value ?? "—"}／{q.value ?? "—"}</span>
      {r !== null && <span className="muted text-xs tabular-nums">{fmtPct(r)}</span>}
      <ValueBadge status={st} />
      <SourceLink url={a.sourceUrl ?? q.sourceUrl} />
      {a.value === null && <span className="muted block w-full text-[11px]">報名人數尚未公布</span>}
      {q.value === null && <span className="muted block w-full text-[11px]">名額待確認</span>}
    </span>
  );
}

function DateCell({ r }: { r: Resolved<string> }) {
  return <Traceable r={r} render={(v) => <span className="whitespace-nowrap">{fmtDateTime(String(v))}</span>} />;
}

type Col = { key: string; label: string; sort?: (r: Row) => number | string | null; render: (r: Row) => ReactNode; className?: string };

export default function Programs() {
  const { data } = useApp();
  const personal = usePersonal();
  const [q, setQ] = useState("");
  const [schools, setSchools] = useState<string[]>([]);
  const [statusF, setStatusF] = useState<string>("");
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 }>({ key: "school", dir: 1 });

  const rows: Row[] = useMemo(() => data.doc.programs.map((p) => {
    const a115 = resolveNumber(p, data.facts, "y115", "applicants"), q115 = resolveNumber(p, data.facts, "y115", "quota");
    const a116 = resolveNumber(p, data.facts, "y116", "applicants"), q116 = resolveNumber(p, data.facts, "y116", "quota");
    const anns = programAnnouncements(data.announcements, p.id);
    return {
      p, school: data.schools[p.school_id].short,
      a115, q115, r115: rate(a115.value, q115.value),
      a116, q116, r116: rate(a116.value, q116.value),
      change: changePct(a115.value, a116.value),
      ar: resolveNumber(p, data.facts, "recommend116", "applicants"), qr: resolveNumber(p, data.facts, "recommend116", "quota"),
      reflux: resolveReflux(p, data.facts),
      dates: {
        stage1_release: resolveDate(p, data.facts, "stage1_release"), interview: resolveDate(p, data.facts, "interview"),
        final_release: resolveDate(p, data.facts, "final_release"), enroll_deadline: resolveDate(p, data.facts, "enroll_deadline"),
      },
      status: statusOf(p.id, p.written_exams.length > 0, personal),
      rank: personal.programs[p.id]?.waitlistRank,
      notes: personal.programs[p.id]?.notes ?? "",
      latest: anns[0],
      updated: lastUpdated(data, p.id),
    };
  }), [data, personal]);

  const dateSort = (k: DateKey) => (r: Row) => (r.dates[k].value ? toMs(r.dates[k].value!) : null);
  const cols: Col[] = [
    { key: "school", label: "學校", className: "w-16 min-w-16", sort: (r) => data.doc.programs.indexOf(r.p), render: (r) => <b className="whitespace-nowrap">{r.school}</b> },
    {
      key: "program", label: "系所／組別／代碼", sort: (r) => programLabel(r.p), className: "min-w-52",
      render: (r) => (
        <div>
          <div className="font-medium">{r.p.department}</div>
          <div className="muted text-xs">{r.p.group ?? "—"}{r.p.code ? `・代碼 ${r.p.code}` : "・代碼待確認"}</div>
          {r.p.assessment && <div className="muted mt-0.5 text-[11px]" title={r.p.assessment_source ?? ""}>{r.p.assessment}</div>}
        </div>
      ),
    },
    { key: "y115", label: "115 報名／名額・預估錄取率", sort: (r) => r.r115, className: "min-w-40", render: (r) => <Ratio a={r.a115} q={r.q115} r={r.r115} /> },
    { key: "y116", label: "116 報名／名額・預估錄取率", sort: (r) => r.r116, className: "min-w-40", render: (r) => <Ratio a={r.a116} q={r.q116} r={r.r116} /> },
    { key: "change", label: "報名人數增減", sort: (r) => r.change, className: "min-w-24", render: (r) => <span className="tabular-nums">{fmtSigned(r.change)}</span> },
    { key: "rec", label: "甄試 報名／名額", sort: (r) => rate(r.ar.value, r.qr.value), className: "min-w-36", render: (r) => <Ratio a={r.ar} q={r.qr} r={rate(r.ar.value, r.qr.value)} /> },
    { key: "reflux", label: "甄試缺額回流", sort: (r) => r.reflux.value, className: "min-w-28", render: (r) => <Traceable r={r.reflux} render={(v) => `${v} 名`} /> },
    {
      key: "exam", label: "筆試科目及時間", sort: (r) => (r.p.written_exams[0] ? toMs(r.p.written_exams[0].start) : null), className: "min-w-44",
      render: (r) => r.p.written_exams.length ? (
        <ul className="space-y-1">{r.p.written_exams.map((e, i) => (
          <li key={i} title={e.note ?? ""}>
            <div className="font-medium">{e.subject}</div>
            <div className="text-xs tabular-nums">{fmtDateTime(dayKey(e.start))} {fmtTime(e.start)}–{fmtTime(e.end)}</div>
            <ValueBadge status={e.status} /> <SourceLink url={e.source_url} />
          </li>))}</ul>
      ) : <span className="muted text-xs">無筆試</span>,
    },
    { key: "stage1", label: "一階放榜", sort: dateSort("stage1_release"), className: "min-w-32", render: (r) => <DateCell r={r.dates.stage1_release} /> },
    { key: "interview", label: "二階面試", sort: dateSort("interview"), className: "min-w-32", render: (r) => <DateCell r={r.dates.interview} /> },
    { key: "final", label: "正式放榜", sort: dateSort("final_release"), className: "min-w-32", render: (r) => <DateCell r={r.dates.final_release} /> },
    { key: "enroll", label: "報到截止", sort: dateSort("enroll_deadline"), className: "min-w-32", render: (r) => <DateCell r={r.dates.enroll_deadline} /> },
    {
      key: "status", label: "個人狀態", sort: (r) => STATUSES.indexOf(r.status), className: "min-w-36",
      render: (r) => (
        <div className="flex items-center gap-1">
          <select className="input py-1 text-xs" value={r.status} aria-label="個人狀態"
            onChange={(e) => updateProgram(r.p.id, { status: e.target.value as PersonalStatus })}>
            {STATUSES.map((s) => <option key={s}>{s}</option>)}
          </select>
          {r.status === "備取" && (
            <input className="input w-14 py-1 text-xs" type="number" min={1} placeholder="名次" value={r.rank ?? ""}
              onChange={(e) => updateProgram(r.p.id, { waitlistRank: e.target.value ? Number(e.target.value) : null })} />
          )}
        </div>
      ),
    },
    {
      key: "links", label: "連結", render: (r) => (
        <div className="flex flex-col gap-0.5 text-xs whitespace-nowrap">
          <ExtLink url={data.schools[r.p.school_id].admission_url}>招生網站</ExtLink>
          <ExtLink url={r.p.department_url ?? r.p.college_url}>{r.p.department_url ? "系所網站" : r.p.college_url ? "學院網站" : "系所網站"}</ExtLink>
          {r.latest ? <a className="link" href={r.latest.url} target="_blank" rel="noreferrer noopener" title={r.latest.title}>最新公告</a>
            : r.p.announcement_url ? <ExtLink url={r.p.announcement_url}>公告列表</ExtLink> : <span className="muted">尚無公告</span>}
        </div>
      ),
    },
    { key: "updated", label: "最後更新", sort: (r) => r.updated, render: (r) => <span className="muted whitespace-nowrap text-xs" title={r.updated ?? ""}>{relative(r.updated)}</span> },
    {
      key: "notes", label: "個人備註", sort: (r) => r.notes, className: "min-w-48",
      render: (r) => (
        <textarea className="input w-full text-xs" rows={2} defaultValue={r.notes} placeholder={r.p.notes ?? "備註（只存在本機）"}
          onBlur={(e) => e.target.value !== r.notes && updateProgram(r.p.id, { notes: e.target.value })} />
      ),
    },
  ];

  const needle = q.trim().toLowerCase();
  const filtered = rows.filter((r) =>
    (!schools.length || schools.includes(r.p.school_id)) &&
    (!statusF || r.status === statusF) &&
    (!needle || [r.school, data.schools[r.p.school_id].name, r.p.department, r.p.group, r.p.code, r.notes, r.p.assessment, r.status]
      .filter(Boolean).join(" ").toLowerCase().includes(needle)));
  const col = cols.find((c) => c.key === sort.key);
  const sorted = [...filtered].sort((a, b) => {
    const va = col?.sort?.(a) ?? null, vb = col?.sort?.(b) ?? null;
    if (va === vb) return 0;
    if (va === null) return 1; // 缺值永遠排最後
    if (vb === null) return -1;
    return (va < vb ? -1 : 1) * sort.dir;
  });

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <input className="input w-full sm:w-64" placeholder="搜尋學校、系所、代碼、備註…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="input" value={statusF} onChange={(e) => setStatusF(e.target.value)} aria-label="狀態篩選">
          <option value="">全部狀態</option>
          {STATUSES.map((s) => <option key={s}>{s}</option>)}
        </select>
        <div className="flex flex-wrap gap-1">
          {data.doc.schools.map((s) => {
            const on = schools.includes(s.id);
            return (
              <button key={s.id} onClick={() => setSchools(on ? schools.filter((x) => x !== s.id) : [...schools, s.id])}
                className={`rounded-full border px-2.5 py-1 text-xs ${on ? "border-zinc-900 bg-zinc-900 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-900" : "border-zinc-300 dark:border-zinc-700"}`}>
                {s.short}
              </button>
            );
          })}
          {schools.length > 0 && <button className="link text-xs" onClick={() => setSchools([])}>清除</button>}
        </div>
        <span className="muted ml-auto text-xs">{sorted.length}／{rows.length} 個系所組別</span>
      </div>

      <div className="card overflow-x-auto">
        <table className="w-full min-w-[2000px] border-collapse text-sm">
          <thead className="sticky top-0 bg-zinc-50 text-left text-xs dark:bg-zinc-900">
            <tr>
              {cols.map((c) => (
                <th key={c.key} className={`${c.key === "school" ? "sticky left-0 bg-zinc-50 dark:bg-zinc-900" : c.key === "program" ? "bg-zinc-50 md:sticky md:left-16 dark:bg-zinc-900" : ""} border-b border-zinc-200 px-3 py-2 font-semibold dark:border-zinc-800 ${c.sort ? "sortable" : ""} ${c.className ?? ""}`}
                  onClick={() => c.sort && setSort({ key: c.key, dir: sort.key === c.key ? (-sort.dir as 1 | -1) : 1 })}
                  aria-sort={sort.key === c.key ? (sort.dir === 1 ? "ascending" : "descending") : undefined}>
                  {c.label}{sort.key === c.key ? (sort.dir === 1 ? " ▲" : " ▼") : ""}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sorted.map((r) => (
              <tr key={r.p.id} className="align-top hover:bg-zinc-50 dark:hover:bg-zinc-800/40">
                {cols.map((c, i) => <td key={c.key} className={`${i === 0 ? "sticky left-0 bg-white dark:bg-zinc-900" : i === 1 ? "bg-white md:sticky md:left-16 dark:bg-zinc-900" : ""} border-b border-zinc-100 px-3 py-2 dark:border-zinc-800 ${c.className ?? ""}`}>{c.render(r)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted text-xs">
        「待確認」表示尚未取得官方數據，系統不會推測。「自動擷取」是爬蟲依設定規則從官方公告取得，「已核對」是人工核對過官方來源。
        「候選」是爬蟲在官方公告中找到、但尚未確認的原文片段，滑鼠移上去可看內容。缺值在排序時一律排最後。
        <StatusPill status="等待一階" /> 等個人狀態只存在本機瀏覽器。
      </p>
    </div>
  );
}
