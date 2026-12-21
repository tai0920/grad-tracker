import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { buildEvents, detectConflicts, eventText, programLabel, toMs, EVENT_META, type Conflict } from "./lib/derive";
import { loadData } from "./lib/data";
import { daysUntil, fmtDateTime, isToday } from "./lib/format";
import { usePersonal } from "./lib/personal";
import type { AppData, TrackerEvent } from "./lib/types";
import Dashboard from "./pages/Dashboard";
import Programs from "./pages/Programs";
import Calendar from "./pages/Calendar";
import StatusPage from "./pages/StatusPage";
import Announcements from "./pages/Announcements";
import CrawlerPage from "./pages/CrawlerPage";

interface Ctx {
  data: AppData;
  events: TrackerEvent[];
  conflicts: Conflict[];
  go: (route: string) => void;
}
const AppCtx = createContext<Ctx | null>(null);
export const useApp = () => useContext(AppCtx)!;

const ROUTES = [
  { id: "dashboard", label: "總覽", icon: "▦" },
  { id: "programs", label: "系所追蹤表", icon: "☰" },
  { id: "calendar", label: "行事曆", icon: "◷" },
  { id: "status", label: "個人狀態", icon: "✎" },
  { id: "announcements", label: "公告與更新", icon: "✉" },
  { id: "crawler", label: "爬蟲狀態", icon: "⟳" },
] as const;

function useHashRoute(): [string, (r: string) => void] {
  const read = () => window.location.hash.replace(/^#\/?/, "") || "dashboard";
  const [route, setRoute] = useState(read);
  useEffect(() => {
    const on = () => setRoute(read());
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return [route, (r) => { window.location.hash = `/${r}`; }];
}

function ThemeToggle() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains("dark"));
  return (
    <button className="btn w-full justify-center" onClick={() => {
      const next = !dark;
      setDark(next);
      document.documentElement.classList.toggle("dark", next);
      try { localStorage.setItem("gt.theme", next ? "dark" : "light"); } catch { /* 無痕模式 */ }
    }}>{dark ? "☀ 淺色模式" : "☾ 深色模式"}</button>
  );
}

function TopAlert({ ctx, unreadToday }: { ctx: Ctx; unreadToday: number }) {
  const now = Date.now();
  const next = ctx.events.find((e) => toMs(e.end ?? e.start) >= now);
  const prog = next?.programId ? ctx.data.doc.programs.find((p) => p.id === next.programId) : null;
  const school = prog ? ctx.data.schools[prog.school_id]?.short : "";
  const overlaps = ctx.conflicts.filter((c) => c.level === "overlap").length;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-zinc-200 bg-white px-4 py-2 text-sm dark:border-zinc-800 dark:bg-zinc-900">
      {next ? (
        <span className="flex items-center gap-2">
          <span className="ev-dot" style={{ background: EVENT_META[next.type].color }} />
          <b className="whitespace-nowrap">下一個事件</b>
          <span>{school} {prog ? programLabel(prog) : ""}・{eventText(next)}・{fmtDateTime(next.start)}</span>
          <span className="whitespace-nowrap rounded bg-zinc-900 px-1.5 py-0.5 text-xs font-semibold text-white dark:bg-zinc-100 dark:text-zinc-900">
            {daysUntil(toMs(next.start)) === 0 ? "今天" : `${daysUntil(toMs(next.start))} 天後`}
          </span>
        </span>
      ) : <span className="muted">目前沒有已排定的事件</span>}
      {unreadToday > 0 && (
        <button onClick={() => ctx.go("announcements")} className="rounded-full bg-rose-600 px-2.5 py-0.5 text-xs font-semibold text-white">
          今日新公告 {unreadToday} 則未讀
        </button>
      )}
      {overlaps > 0 && (
        <button onClick={() => ctx.go("calendar")} className="rounded-full bg-amber-500 px-2.5 py-0.5 text-xs font-semibold text-white">
          ⚠ {overlaps} 組時間重疊
        </button>
      )}
    </div>
  );
}

export default function App() {
  const [data, setData] = useState<AppData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [route, go] = useHashRoute();
  const [menuOpen, setMenuOpen] = useState(false);
  const personal = usePersonal();

  useEffect(() => { loadData().then(setData).catch((e) => setError(String(e))); }, []);

  const ctx = useMemo<Ctx | null>(() => {
    if (!data) return null;
    const events = buildEvents(data);
    const schoolOf = (pid: string | null) => data.doc.programs.find((p) => p.id === pid)?.school_id ?? null;
    const deptOf = (pid: string | null) => {
      const p = data.doc.programs.find((x) => x.id === pid);
      return p ? `${p.school_id}|${p.department}` : null;
    };
    return { data, events, conflicts: detectConflicts(events, schoolOf, deptOf), go };
  }, [data]); // eslint-disable-line react-hooks/exhaustive-deps

  if (error) return <div className="p-8 text-rose-600">載入失敗：{error}</div>;
  if (!ctx) return <div className="muted p-8">載入中…</div>;

  const unreadToday = ctx.data.announcements.filter((a) => isToday(a.first_seen_at) && !personal.readAnnouncements[a.id]).length;
  const unreadAll = ctx.data.announcements.filter((a) => !personal.readAnnouncements[a.id]).length;
  const Page = { dashboard: Dashboard, programs: Programs, calendar: Calendar, status: StatusPage, announcements: Announcements, crawler: CrawlerPage }[route] ?? Dashboard;

  return (
    <AppCtx.Provider value={ctx}>
      <div className="flex min-h-screen">
        <aside className={`fixed inset-y-0 left-0 z-30 w-56 shrink-0 border-r border-zinc-200 bg-white p-3 transition-transform dark:border-zinc-800 dark:bg-zinc-900 md:sticky md:top-0 md:h-screen md:translate-x-0 ${menuOpen ? "translate-x-0" : "-translate-x-full"}`}>
          <div className="mb-4 px-2 pt-1">
            <div className="text-xs muted">116 學年度</div>
            <div className="font-bold">研究所考試追蹤</div>
          </div>
          <nav className="space-y-0.5">
            {ROUTES.map((r) => (
              <a key={r.id} href={`#/${r.id}`} onClick={() => setMenuOpen(false)}
                className={`flex items-center justify-between rounded-lg px-2.5 py-2 text-sm ${route === r.id ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900" : "hover:bg-zinc-100 dark:hover:bg-zinc-800"}`}>
                <span><span className="mr-2 inline-block w-4 text-center">{r.icon}</span>{r.label}</span>
                {r.id === "announcements" && unreadAll > 0 && <span className="rounded-full bg-rose-600 px-1.5 text-[11px] text-white">{unreadAll}</span>}
              </a>
            ))}
          </nav>
          <div className="absolute inset-x-3 bottom-3 space-y-2">
            <ThemeToggle />
            <p className="muted px-1 text-[11px] leading-snug">個人狀態與備註只存在這台裝置的瀏覽器，不會上傳。</p>
          </div>
        </aside>
        {menuOpen && <div className="fixed inset-0 z-20 bg-black/30 md:hidden" onClick={() => setMenuOpen(false)} />}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 border-b border-zinc-200 bg-white px-3 py-2 dark:border-zinc-800 dark:bg-zinc-900 md:hidden">
            <button className="btn" onClick={() => setMenuOpen(true)} aria-label="開啟選單">☰</button>
            <b className="text-sm">{ROUTES.find((r) => r.id === route)?.label}</b>
          </div>
          <TopAlert ctx={ctx} unreadToday={unreadToday} />
          <main className="mx-auto max-w-[1600px] p-3 md:p-6"><Page /></main>
        </div>
      </div>
    </AppCtx.Provider>
  );
}
