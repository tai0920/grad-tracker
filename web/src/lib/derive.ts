import type { Announcement, AppData, DateKey, EventType, Fact, Program, TrackerEvent, ValueStatus } from "./types";

export interface Resolved<T> {
  value: T | null;
  status: ValueStatus;
  sourceUrl: string | null;
  note: string | null;
  origin: "seed" | "crawler" | "none";
  candidates: Fact[]; // 待確認候選（爬蟲啟發式）
  na?: boolean; // 此系所沒有這個階段
}

const none = <T,>(candidates: Fact[] = []): Resolved<T> => ({ value: null, status: "待確認", sourceUrl: null, note: null, origin: "none", candidates });

/** 取值優先序：人工核對（verified）＞ 爬蟲規則擷取（auto）＞ 種子資料的待確認值 ＞ 無。 */
export function resolveNumber(p: Program, facts: AppData["facts"], statKey: "y115" | "y116" | "recommend116", field: "applicants" | "quota"): Resolved<number> {
  const seed = p.stats[statKey];
  const fs = facts[p.id]?.[`${statKey}.${field}`] ?? [];
  const candidates = fs.filter((f) => f.status === "待確認");
  const auto = fs.find((f) => f.status === "auto" && typeof f.value === "number");
  const seedVal = seed[field];
  if (seedVal !== null && seed.status === "verified")
    return { value: seedVal, status: "verified", sourceUrl: seed.source_url, note: seed.note ?? null, origin: "seed", candidates };
  if (auto) return { value: auto.value as number, status: "auto", sourceUrl: auto.source_url, note: auto.excerpt ?? null, origin: "crawler", candidates };
  if (seedVal !== null)
    return { value: seedVal, status: seed.status, sourceUrl: seed.source_url, note: seed.note ?? null, origin: "seed", candidates };
  return none(candidates);
}

export function resolveReflux(p: Program, facts: AppData["facts"]): Resolved<number> {
  const seed = p.stats.reflux116;
  const fs = facts[p.id]?.["reflux116.count"] ?? [];
  const auto = fs.find((f) => f.status === "auto" && typeof f.value === "number");
  const candidates = fs.filter((f) => f.status === "待確認");
  if (seed.count !== null && seed.status === "verified")
    return { value: seed.count, status: "verified", sourceUrl: seed.source_url, note: seed.note ?? null, origin: "seed", candidates };
  if (auto) return { value: auto.value as number, status: "auto", sourceUrl: auto.source_url, note: auto.excerpt ?? null, origin: "crawler", candidates };
  if (seed.count !== null) return { value: seed.count, status: seed.status, sourceUrl: seed.source_url, note: seed.note ?? null, origin: "seed", candidates };
  return none(candidates);
}

export function resolveDate(p: Program, facts: AppData["facts"], key: DateKey): Resolved<string> {
  const seed = p.dates[key];
  const fs = facts[p.id]?.[`dates.${key}`] ?? [];
  const auto = fs.find((f) => f.status === "auto" && typeof f.value === "string");
  const candidates = fs.filter((f) => f.status === "待確認");
  if (seed.na) return { value: null, status: "verified", sourceUrl: seed.source_url, note: seed.note ?? null, origin: "seed", candidates: [], na: true };
  if (seed.value && seed.status === "verified")
    return { value: seed.value, status: "verified", sourceUrl: seed.source_url, note: seed.note ?? null, origin: "seed", candidates };
  if (auto) return { value: auto.value as string, status: "auto", sourceUrl: auto.source_url, note: auto.excerpt ?? null, origin: "crawler", candidates };
  if (seed.value) return { value: seed.value, status: seed.status, sourceUrl: seed.source_url, note: seed.note ?? null, origin: "seed", candidates };
  return { ...none<string>(candidates), sourceUrl: seed.source_url, note: seed.note ?? null };
}

/** 預估錄取率 = 招生名額 ÷ 報名人數。任一值缺漏就回傳 null（不推測）。 */
export function rate(applicants: number | null, quota: number | null): number | null {
  if (applicants === null || quota === null || applicants <= 0) return null;
  return Math.min(100, (quota / applicants) * 100);
}

export function changePct(prev: number | null, next: number | null): number | null {
  if (prev === null || next === null || prev === 0) return null;
  return ((next - prev) / prev) * 100;
}

export function programLabel(p: Program): string {
  return [p.department, p.group].filter(Boolean).join(" ");
}

export const EVENT_META: Record<EventType, { label: string; color: string; chip: string }> = {
  written_exam: { label: "筆試", color: "var(--ev-1)", chip: "ev-1" },
  stage1_release: { label: "一階放榜", color: "var(--ev-2)", chip: "ev-2" },
  interview: { label: "二階面試", color: "var(--ev-3)", chip: "ev-3" },
  final_release: { label: "正式放榜", color: "var(--ev-4)", chip: "ev-4" },
  enroll_deadline: { label: "報到期限", color: "var(--ev-5)", chip: "ev-5" },
  other: { label: "其他", color: "var(--ev-6)", chip: "ev-6" },
};

const DATE_TO_EVENT: Record<DateKey, EventType> = {
  stage1_release: "stage1_release",
  interview: "interview",
  final_release: "final_release",
  enroll_deadline: "enroll_deadline",
};

export function buildEvents(data: AppData): TrackerEvent[] {
  const out: TrackerEvent[] = [];
  for (const p of data.doc.programs) {
    p.written_exams.forEach((ex, i) => out.push({
      id: `${p.id}-exam-${i}`, programId: p.id, type: "written_exam", title: ex.subject,
      start: ex.start, end: ex.end, allDay: false, status: ex.status, sourceUrl: ex.source_url, note: ex.note ?? null,
    }));
    (Object.keys(DATE_TO_EVENT) as DateKey[]).forEach((k) => {
      const r = resolveDate(p, data.facts, k);
      if (!r.value) return;
      out.push({
        id: `${p.id}-${k}`, programId: p.id, type: DATE_TO_EVENT[k], title: EVENT_META[DATE_TO_EVENT[k]].label,
        start: r.value, end: null, allDay: r.value.length <= 10, status: r.status, sourceUrl: r.sourceUrl, note: r.note,
      });
    });
  }
  for (const e of data.manualEvents) {
    out.push({ id: `manual-${e.id}`, programId: e.program_id, type: e.type, title: e.title, start: e.start, end: e.end ?? null,
      allDay: e.start.length <= 10, status: "待確認", sourceUrl: e.source_url ?? null, note: e.note ?? null });
  }
  return out.sort((a, b) => toMs(a.start) - toMs(b.start));
}

/** 將 'YYYY-MM-DD' 視為台灣時間當天 00:00。 */
export function toMs(s: string): number {
  return s.length <= 10 ? Date.parse(`${s}T00:00:00+08:00`) : Date.parse(s);
}
export function dayKey(s: string): string {
  if (s.length <= 10) return s;
  return new Date(s).toLocaleDateString("sv-SE", { timeZone: "Asia/Taipei" });
}

export interface Conflict {
  a: TrackerEvent;
  b: TrackerEvent;
  level: "overlap" | "same_day";
  message: string;
}

/** 撞期偵測：只檢查需要本人到場的筆試與面試。 */
export function detectConflicts(events: TrackerEvent[], schoolOf: (pid: string | null) => string | null,
  deptOf: (pid: string | null) => string | null = () => null): Conflict[] {
  const attend = events.filter((e) => e.type === "written_exam" || e.type === "interview");
  const out: Conflict[] = [];
  for (let i = 0; i < attend.length; i++) {
    for (let j = i + 1; j < attend.length; j++) {
      const a = attend[i], b = attend[j];
      if (dayKey(a.start) !== dayKey(b.start)) continue;
      // 同一系所不同組別（例如水利甲、乙組）通常是同一場面試，不視為撞期
      if (a.programId !== b.programId && deptOf(a.programId) && deptOf(a.programId) === deptOf(b.programId)) continue;
      if (!a.allDay && !b.allDay && a.end && b.end) {
        const overlap = toMs(a.start) < toMs(b.end) && toMs(b.start) < toMs(a.end);
        if (overlap) { out.push({ a, b, level: "overlap", message: "時間重疊" }); continue; }
        if (schoolOf(a.programId) !== schoolOf(b.programId)) {
          const gapH = Math.abs((toMs(b.start) - toMs(a.end ?? a.start)) / 36e5);
          out.push({ a, b, level: "same_day", message: `同日不同校，間隔約 ${gapH.toFixed(1)} 小時，請確認交通` });
        }
        continue;
      }
      out.push({ a, b, level: "same_day", message: "同一天，至少一場時間未定，可能撞期" });
    }
  }
  return out;
}

/** 事件說明文字：類型＋細節（細節與類型相同時不重複）。 */
export function eventText(e: TrackerEvent): string {
  const label = EVENT_META[e.type].label;
  return e.title && e.title !== label ? `${label}・${e.title}` : label;
}

export function programAnnouncements(anns: Announcement[], pid: string): Announcement[] {
  return anns.filter((a) => a.program_ids.includes(pid));
}

export function lastUpdated(data: AppData, pid: string): string | null {
  const ts: string[] = [];
  programAnnouncements(data.announcements, pid).forEach((a) => ts.push(a.last_changed_at));
  Object.values(data.facts[pid] ?? {}).forEach((fs) => fs.forEach((f) => ts.push(f.extracted_at)));
  return ts.length ? ts.sort().at(-1)! : null;
}
