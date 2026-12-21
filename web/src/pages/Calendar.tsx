import { useState } from "react";
import { useApp } from "../App";
import { Card, Empty, SourceLink, ValueBadge } from "../components/ui";
import { dayKey, EVENT_META, eventText, programLabel, toMs } from "../lib/derive";
import { daysUntil, fmtDateTime, fmtTime } from "../lib/format";
import type { EventType, TrackerEvent } from "../lib/types";

const WEEK = ["日", "一", "二", "三", "四", "五", "六"];
const TYPES = Object.keys(EVENT_META) as EventType[];

export default function Calendar() {
  const { data, events, conflicts } = useApp();
  const [mode, setMode] = useState<"month" | "timeline">("month");
  const [types, setTypes] = useState<EventType[]>(TYPES);
  const now = Date.now();
  const firstUpcoming = events.find((e) => toMs(e.start) >= now);
  const startKey = firstUpcoming ? dayKey(firstUpcoming.start) : new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Taipei" });
  const [ym, setYm] = useState(() => ({ y: Number(startKey.slice(0, 4)), m: Number(startKey.slice(5, 7)) - 1 }));

  const visible = events.filter((e) => types.includes(e.type));
  const conflictIds = new Set(conflicts.flatMap((c) => [c.a.id, c.b.id]));
  const overlapIds = new Set(conflicts.filter((c) => c.level === "overlap").flatMap((c) => [c.a.id, c.b.id]));
  const prog = (e: TrackerEvent) => data.doc.programs.find((p) => p.id === e.programId);
  const label = (e: TrackerEvent) => {
    const p = prog(e);
    return p ? `${data.schools[p.school_id].short} ${programLabel(p)}` : e.title;
  };

  const byDay = new Map<string, TrackerEvent[]>();
  visible.forEach((e) => { const k = dayKey(e.start); byDay.set(k, [...(byDay.get(k) ?? []), e]); });

  const first = new Date(Date.UTC(ym.y, ym.m, 1));
  const daysInMonth = new Date(Date.UTC(ym.y, ym.m + 1, 0)).getUTCDate();
  const lead = first.getUTCDay();
  const cells = Array.from({ length: Math.ceil((lead + daysInMonth) / 7) * 7 }, (_, i) => {
    const d = i - lead + 1;
    return d >= 1 && d <= daysInMonth ? `${ym.y}-${String(ym.m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}` : null;
  });
  const todayKey = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Taipei" });
  const shift = (n: number) => setYm(({ y, m }) => { const t = m + n; return { y: y + Math.floor(t / 12), m: ((t % 12) + 12) % 12 }; });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-lg border border-zinc-300 p-0.5 dark:border-zinc-700">
          {(["month", "timeline"] as const).map((m) => (
            <button key={m} onClick={() => setMode(m)}
              className={`rounded-md px-3 py-1 text-sm ${mode === m ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900" : ""}`}>
              {m === "month" ? "月曆" : "時間軸"}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {TYPES.map((t) => {
            const on = types.includes(t);
            return (
              <button key={t} onClick={() => setTypes(on ? types.filter((x) => x !== t) : [...types, t])}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs ${on ? "border-zinc-400 dark:border-zinc-500" : "border-zinc-200 opacity-50 dark:border-zinc-800"}`}>
                <span className="ev-dot" style={{ background: EVENT_META[t].color }} />{EVENT_META[t].label}
              </button>
            );
          })}
        </div>
      </div>

      {conflicts.length > 0 && (
        <Card title={`撞期偵測（${conflicts.length}）`}>
          <ul className="space-y-1.5 text-sm">
            {conflicts.map((c, i) => (
              <li key={i} className={c.level === "overlap" ? "text-rose-700 dark:text-rose-400" : "text-amber-700 dark:text-amber-400"}>
                <b>{c.level === "overlap" ? "⛔ 時間重疊" : "⚠ 可能撞期"}</b>　{dayKey(c.a.start)}：{label(c.a)}（{eventText(c.a)}）× {label(c.b)}（{eventText(c.b)}）— {c.message}
              </li>
            ))}
          </ul>
        </Card>
      )}

      {mode === "month" ? (
        <section className="card overflow-hidden">
          <header className="flex items-center justify-between border-b border-zinc-200 px-4 py-2 dark:border-zinc-800">
            <button className="btn" onClick={() => shift(-1)} aria-label="上個月">‹</button>
            <b>{ym.y} 年 {ym.m + 1} 月</b>
            <button className="btn" onClick={() => shift(1)} aria-label="下個月">›</button>
          </header>
          <div className="grid grid-cols-7 text-center text-xs muted">
            {WEEK.map((w) => <div key={w} className="py-1.5">{w}</div>)}
          </div>
          <div className="grid grid-cols-7 border-t border-zinc-200 dark:border-zinc-800">
            {cells.map((k, i) => (
              <div key={i} className={`min-h-20 border-b border-r border-zinc-100 p-1 text-xs dark:border-zinc-800 sm:min-h-28 ${k === todayKey ? "bg-sky-50 dark:bg-sky-950/30" : ""}`}>
                {k && <div className={`mb-1 text-right tabular-nums ${k === todayKey ? "font-bold" : "muted"}`}>{Number(k.slice(8))}</div>}
                {k && (byDay.get(k) ?? []).map((e) => (
                  <div key={e.id} title={`${label(e)}\n${eventText(e)}\n${fmtDateTime(e.start)}${e.note ? `\n${e.note}` : ""}`}
                    className={`ev-chip mb-1 truncate rounded bg-zinc-100 px-1 py-0.5 dark:bg-zinc-800 ${overlapIds.has(e.id) ? "ring-2 ring-rose-500" : conflictIds.has(e.id) ? "ring-1 ring-amber-500" : ""}`}
                    style={{ ["--c" as string]: EVENT_META[e.type].color }}>
                    {!e.allDay && <span className="tabular-nums">{fmtTime(e.start)} </span>}
                    {e.type === "written_exam" ? e.title : EVENT_META[e.type].label}・{label(e)}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </section>
      ) : (
        <Card title="時間軸">
          {visible.length ? (
            <ol className="relative ml-2 border-l border-zinc-200 dark:border-zinc-800">
              {visible.map((e) => {
                const past = toMs(e.end ?? e.start) < now;
                return (
                  <li key={e.id} className={`mb-4 ml-4 ${past ? "opacity-50" : ""}`}>
                    <span className="absolute -left-[5px] mt-1.5 h-2.5 w-2.5 rounded-full" style={{ background: EVENT_META[e.type].color }} />
                    <div className="text-xs muted tabular-nums">
                      {fmtDateTime(e.start)}{e.end ? ` – ${fmtTime(e.end)}` : ""}
                      {!past && `・${daysUntil(toMs(e.start)) === 0 ? "今天" : `${daysUntil(toMs(e.start))} 天後`}`}
                    </div>
                    <div className="text-sm font-medium">{eventText(e)}・{label(e)}</div>
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <ValueBadge status={e.status} /><SourceLink url={e.sourceUrl} />
                      {overlapIds.has(e.id) && <b className="text-rose-600">時間重疊</b>}
                      {!overlapIds.has(e.id) && conflictIds.has(e.id) && <b className="text-amber-600">可能撞期</b>}
                    </div>
                    {e.note && <div className="muted text-xs">{e.note}</div>}
                  </li>
                );
              })}
            </ol>
          ) : <Empty>沒有符合篩選的事件</Empty>}
        </Card>
      )}
      <p className="muted text-xs">
        事件來源：data/programs.json 的筆試與日期欄位、爬蟲依規則擷取的日期、data/events.json 的手動事件。
        標記「待確認」的日期尚未經官方來源核對。撞期偵測只檢查筆試與面試。
      </p>
    </div>
  );
}
