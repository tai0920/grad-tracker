import { useRef, useState } from "react";
import { useApp } from "../App";
import { Card, StatusPill } from "../components/ui";
import { programLabel } from "../lib/derive";
import {
  exportJson, isPersonalData, listBackups, replaceAll, statusOf, STATUSES, updateProgram, usePersonal, type PersonalStatus,
} from "../lib/personal";

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function StatusPage() {
  const { data } = useApp();
  const personal = usePersonal();
  const fileRef = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const backups = listBackups();
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Taipei" });

  const onImport = async (file: File) => {
    try {
      const parsed = JSON.parse(await file.text());
      const { exportedAt: _ignored, ...rest } = parsed ?? {};
      if (!isPersonalData(rest)) throw new Error("格式不符（需要 version: 1、programs、readAnnouncements）");
      const unknown = Object.keys(rest.programs).filter((id) => !data.doc.programs.some((p) => p.id === id));
      if (!confirm(`匯入會取代目前這台裝置上的個人紀錄（${Object.keys(rest.programs).length} 筆系所紀錄）。確定匯入？`)) return;
      replaceAll(rest);
      setMsg(`已匯入。${unknown.length ? `其中 ${unknown.length} 筆系所 id 不在目前清單中，已保留但不顯示。` : ""}`);
    } catch (e) {
      setMsg(`匯入失敗：${e instanceof Error ? e.message : String(e)}`);
    }
  };

  return (
    <div className="space-y-4">
      <Card title="備份與搬移" action={<span className="muted text-xs">資料只存在這台裝置的瀏覽器</span>}>
        <div className="flex flex-wrap items-center gap-2">
          <button className="btn-primary" onClick={() => download(`grad-tracker-personal-${today}.json`, exportJson())}>匯出 JSON</button>
          <button className="btn" onClick={() => fileRef.current?.click()}>匯入 JSON</button>
          <input ref={fileRef} type="file" accept="application/json,.json" className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) onImport(f); e.target.value = ""; }} />
          {backups.length > 0 && (
            <select className="input" defaultValue="" aria-label="還原自動備份"
              onChange={(e) => {
                const b = backups.find((x) => x.date === e.target.value);
                if (b && confirm(`還原 ${b.date} 的自動備份？目前的紀錄會被取代。`)) { replaceAll(b.data); setMsg(`已還原 ${b.date} 的備份`); }
                e.target.value = "";
              }}>
              <option value="" disabled>還原自動備份…</option>
              {backups.map((b) => <option key={b.date} value={b.date}>{b.date}</option>)}
            </select>
          )}
        </div>
        {msg && <p className="mt-2 text-sm">{msg}</p>}
        <p className="muted mt-2 text-xs">
          換電腦或清除瀏覽器資料前請先匯出。系統每天會在瀏覽器內自動保留一份快照（最多 7 天）。
          匯出檔含有你的錄取狀態，請不要提交到 GitHub。
        </p>
      </Card>

      <Card title="各系所個人狀態">
        <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
          {data.doc.programs.map((p) => {
            const cur = personal.programs[p.id] ?? {};
            const status = statusOf(p.id, p.written_exams.length > 0, personal);
            return (
              <div key={p.id} className="grid gap-2 py-3 md:grid-cols-[minmax(0,1.3fr)_auto_minmax(0,2fr)] md:items-start">
                <div>
                  <div className="text-sm font-medium">{data.schools[p.school_id].short} {programLabel(p)}</div>
                  <div className="muted text-xs">{p.code ? `代碼 ${p.code}・` : ""}{p.assessment}</div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <select className="input text-sm" value={status} aria-label={`${programLabel(p)} 狀態`}
                    onChange={(e) => updateProgram(p.id, { status: e.target.value as PersonalStatus })}>
                    {STATUSES.map((s) => <option key={s}>{s}</option>)}
                  </select>
                  {status === "備取" && (
                    <label className="flex items-center gap-1 text-xs">名次
                      <input className="input w-16" type="number" min={1} value={cur.waitlistRank ?? ""}
                        onChange={(e) => updateProgram(p.id, { waitlistRank: e.target.value ? Number(e.target.value) : null })} />
                    </label>
                  )}
                  <StatusPill status={status} rank={cur.waitlistRank} />
                </div>
                <textarea className="input w-full text-sm" rows={2} placeholder="備註（例如面試準備、報到提醒）"
                  defaultValue={cur.notes ?? ""} key={`${p.id}-${cur.updatedAt ?? ""}`}
                  onBlur={(e) => e.target.value !== (cur.notes ?? "") && updateProgram(p.id, { notes: e.target.value })} />
              </div>
            );
          })}
        </div>
      </Card>
    </div>
  );
}
