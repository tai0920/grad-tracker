import type { AppData, Announcement, FactsDoc, HistoryEvent, ManualEvent, ProgramsDoc, RunInfo, StatusDoc } from "./types";

async function getJson<T>(path: string, fallback: T): Promise<T> {
  try {
    // 加上時間參數避免 GitHub Pages / 瀏覽器快取拿到舊資料
    const r = await fetch(`${path}?t=${Date.now()}`, { cache: "no-store" });
    if (!r.ok) return fallback;
    return (await r.json()) as T;
  } catch {
    return fallback;
  }
}

export async function loadData(): Promise<AppData> {
  const doc = await getJson<ProgramsDoc | null>("./data/programs.json", null);
  if (!doc) throw new Error("無法載入 data/programs.json");
  const [ann, facts, hist, status, runs, events] = await Promise.all([
    getJson<{ announcements: Announcement[] }>("./data/crawled/announcements.json", { announcements: [] }),
    getJson<FactsDoc>("./data/crawled/facts.json", { facts: {} }),
    getJson<{ events: HistoryEvent[] }>("./data/crawled/history.json", { events: [] }),
    getJson<StatusDoc>("./data/crawled/status.json", { last_run: null, sources: {} }),
    getJson<{ runs: RunInfo[] }>("./data/crawled/runs.json", { runs: [] }),
    getJson<{ events: ManualEvent[] }>("./data/events.json", { events: [] }),
  ]);
  return {
    doc,
    schools: Object.fromEntries(doc.schools.map((s) => [s.id, s])),
    announcements: ann.announcements,
    facts: facts.facts,
    history: hist.events,
    status,
    runs: runs.runs,
    manualEvents: events.events,
  };
}
