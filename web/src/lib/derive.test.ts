import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { buildEvents, changePct, detectConflicts, rate, resolveNumber } from "./derive";
import type { AppData, ProgramsDoc, TrackerEvent } from "./types";

const doc: ProgramsDoc = JSON.parse(readFileSync(new URL("../../../data/programs.json", import.meta.url), "utf-8"));
const base: AppData = {
  doc, schools: Object.fromEntries(doc.schools.map((s) => [s.id, s])), announcements: [], facts: {}, history: [],
  status: { last_run: null, sources: {} }, runs: [], manualEvents: [],
};

describe("rate / change", () => {
  it("名額÷報名人數，缺值不推測", () => {
    expect(rate(75, 10)).toBeCloseTo(13.333, 2);
    expect(rate(null, 10)).toBeNull();
    expect(rate(0, 10)).toBeNull();
    expect(changePct(100, 120)).toBe(20);
    expect(changePct(null, 120)).toBeNull();
  });
});

describe("resolveNumber", () => {
  it("自動擷取值優先於待確認種子值，候選不會變成數值", () => {
    const p = doc.programs.find((x) => x.id === "nchu-bime")!;
    expect(resolveNumber(p, {}, "y116", "quota").value).toBe(8);
    expect(resolveNumber(p, {}, "y116", "quota").status).toBe("待確認");
    const facts = { "nchu-bime": { "y116.quota": [
      { value: null, status: "待確認" as const, method: "heuristic_line", source_url: "https://x/a.pdf", extracted_at: "2026-12-21T12:00:00+08:00" },
      { value: 9, status: "auto" as const, method: "rule", source_url: "https://x/b.pdf", extracted_at: "2026-12-21T12:00:00+08:00" },
    ] } };
    const r = resolveNumber(p, facts, "y116", "quota");
    expect(r.value).toBe(9);
    expect(r.sourceUrl).toBe("https://x/b.pdf");
    expect(r.candidates).toHaveLength(1);
  });
});

describe("events & conflicts", () => {
  it("建立三場已知筆試，且彼此不同日不衝突", () => {
    const ev = buildEvents(base).filter((e) => e.type === "written_exam");
    expect(ev.map((e) => e.start.slice(0, 10))).toEqual(["2027-01-27", "2027-01-30", "2027-02-02"]);
    expect(detectConflicts(ev, () => null)).toHaveLength(0);
  });
  it("偵測時間重疊與同日未定時間", () => {
    const mk = (id: string, start: string, end: string | null, allDay = false): TrackerEvent =>
      ({ id, programId: id, type: "interview", title: id, start, end, allDay, status: "待確認", sourceUrl: null, note: null });
    const a = mk("a", "2027-03-12T09:00:00+08:00", "2027-03-12T12:00:00+08:00");
    const b = mk("b", "2027-03-12T11:00:00+08:00", "2027-03-12T13:00:00+08:00");
    const c = mk("c", "2027-03-12", null, true);
    const out = detectConflicts([a, b, c], (pid) => pid);
    expect(out.find((x) => x.a.id === "a" && x.b.id === "b")?.level).toBe("overlap");
    expect(out.filter((x) => x.level === "same_day")).toHaveLength(2);
  });
});
