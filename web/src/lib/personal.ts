// 個人資料（錄取狀態、備取名次、備註、已讀公告）只存在瀏覽器 localStorage，
// 不會寫進 GitHub Repository。可匯出／匯入 JSON 做備份。
import { useSyncExternalStore } from "react";

export const STATUSES = [
  "等待一階", "通過一階", "一階未通過", "等待筆試", "等待面試", "已完成面試",
  "等待正式放榜", "正取", "備取", "未錄取", "已報到", "放棄",
] as const;
export type PersonalStatus = (typeof STATUSES)[number];

export const STATUS_GROUPS = {
  pending: ["等待一階", "通過一階", "等待筆試", "等待面試", "已完成面試", "等待正式放榜"] as PersonalStatus[],
  passedStage1: ["通過一階", "等待面試", "已完成面試", "等待正式放榜"] as PersonalStatus[],
  waitingInterview: ["通過一階", "等待面試"] as PersonalStatus[],
  admitted: ["正取", "已報到"] as PersonalStatus[],
  waitlisted: ["備取"] as PersonalStatus[],
  rejected: ["未錄取", "一階未通過"] as PersonalStatus[],
};

export interface ProgramPersonal {
  status?: PersonalStatus;
  waitlistRank?: number | null;
  notes?: string;
  updatedAt?: string;
}
export interface PersonalData {
  version: 1;
  programs: Record<string, ProgramPersonal>;
  readAnnouncements: Record<string, string>;
}

const KEY = "gt.personal.v1";
const BACKUP_KEY = "gt.personal.backups";
const empty = (): PersonalData => ({ version: 1, programs: {}, readAnnouncements: {} });

function safeGet(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}
function safeSet(key: string, val: string): boolean {
  try { localStorage.setItem(key, val); return true; } catch { return false; }
}

let cache: PersonalData = load();
const listeners = new Set<() => void>();

function load(): PersonalData {
  const raw = safeGet(KEY);
  if (!raw) return empty();
  try {
    const parsed = JSON.parse(raw);
    return isPersonalData(parsed) ? parsed : empty();
  } catch {
    return empty();
  }
}

export function isPersonalData(x: unknown): x is PersonalData {
  if (!x || typeof x !== "object") return false;
  const o = x as Record<string, unknown>;
  if (o.version !== 1 || typeof o.programs !== "object" || o.programs === null) return false;
  for (const v of Object.values(o.programs as Record<string, unknown>)) {
    if (!v || typeof v !== "object") return false;
    const s = (v as ProgramPersonal).status;
    if (s !== undefined && !STATUSES.includes(s)) return false;
  }
  return typeof o.readAnnouncements === "object" && o.readAnnouncements !== null;
}

function commit(next: PersonalData) {
  cache = next;
  safeSet(KEY, JSON.stringify(next));
  autoBackup(next);
  listeners.forEach((l) => l());
}

/** 每天自動在瀏覽器內保留一份快照（最多 7 份），避免誤刪。 */
function autoBackup(data: PersonalData) {
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Taipei" });
  let backups: { date: string; data: PersonalData }[] = [];
  try { backups = JSON.parse(safeGet(BACKUP_KEY) || "[]"); } catch { backups = []; }
  backups = backups.filter((b) => b.date !== today);
  backups.unshift({ date: today, data });
  safeSet(BACKUP_KEY, JSON.stringify(backups.slice(0, 7)));
}

export function listBackups(): { date: string; data: PersonalData }[] {
  try { return JSON.parse(safeGet(BACKUP_KEY) || "[]"); } catch { return []; }
}

export function usePersonal(): PersonalData {
  return useSyncExternalStore(
    (cb) => { listeners.add(cb); return () => listeners.delete(cb); },
    () => cache,
    () => cache,
  );
}

export function updateProgram(pid: string, patch: Partial<ProgramPersonal>) {
  const prev = cache.programs[pid] || {};
  const merged: ProgramPersonal = { ...prev, ...patch, updatedAt: new Date().toISOString() };
  if (merged.status !== "備取") merged.waitlistRank = null;
  commit({ ...cache, programs: { ...cache.programs, [pid]: merged } });
}

export function markRead(ids: string[]) {
  const ra = { ...cache.readAnnouncements };
  const now = new Date().toISOString();
  ids.forEach((id) => { if (!ra[id]) ra[id] = now; });
  commit({ ...cache, readAnnouncements: ra });
}

export function markUnread(id: string) {
  const ra = { ...cache.readAnnouncements };
  delete ra[id];
  commit({ ...cache, readAnnouncements: ra });
}

export function replaceAll(data: PersonalData) { commit(data); }

export function exportJson(): string {
  return JSON.stringify({ ...cache, exportedAt: new Date().toISOString() }, null, 2);
}

export function statusOf(pid: string, hasWrittenExam: boolean, data: PersonalData = cache): PersonalStatus {
  return data.programs[pid]?.status ?? (hasWrittenExam ? "等待筆試" : "等待一階");
}

export const STATUS_STYLE: Record<PersonalStatus, string> = {
  等待一階: "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
  等待筆試: "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
  通過一階: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200",
  等待面試: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200",
  已完成面試: "bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200",
  等待正式放榜: "bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200",
  正取: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
  已報到: "bg-emerald-200 text-emerald-900 dark:bg-emerald-900 dark:text-emerald-100",
  備取: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200",
  未錄取: "bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-200",
  一階未通過: "bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-200",
  放棄: "bg-zinc-200 text-zinc-500 line-through dark:bg-zinc-800 dark:text-zinc-500",
};
