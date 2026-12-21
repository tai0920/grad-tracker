import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { buildEvents, changePct, detectConflicts, rate, resolveDate, resolveNumber } from "./derive";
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
  it("已核對的簡章值優先；空值才採用自動擷取，候選不會變成數值", () => {
    const p = doc.programs.find((x) => x.id === "ccu-comm-b")!;
    expect(resolveNumber(p, {}, "y116", "quota")).toMatchObject({ value: 8, status: "verified" });
    expect(resolveNumber(p, {}, "y116", "applicants").value).toBeNull();
    const facts = { "ccu-comm-b": { "y116.applicants": [
      { value: null, status: "待確認" as const, method: "heuristic_line", source_url: "https://x/a.pdf", extracted_at: "2026-12-21T12:00:00+08:00" },
      { value: 82, status: "auto" as const, method: "rule", source_url: "https://x/b.pdf", extracted_at: "2026-12-21T12:00:00+08:00" },
    ], "y116.quota": [
      { value: 99, status: "auto" as const, method: "rule", source_url: "https://x/c.pdf", extracted_at: "2026-12-21T12:00:00+08:00" },
    ] } };
    const r = resolveNumber(p, facts, "y116", "applicants");
    expect(r.value).toBe(82);
    expect(r.sourceUrl).toBe("https://x/b.pdf");
    expect(r.candidates).toHaveLength(1);
    expect(resolveNumber(p, facts, "y116", "quota").value).toBe(8); // 已核對值不被覆蓋
  });
  it("無此階段的日期不產生事件", () => {
    const p = doc.programs.find((x) => x.id === "nchu-bime")!;
    expect(resolveDate(p, {}, "interview").na).toBe(true);
    expect(buildEvents(base).some((e) => e.programId === "nchu-bime" && e.type === "interview")).toBe(false);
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
