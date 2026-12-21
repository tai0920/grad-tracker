import { useRef, useState } from "react";

export interface ChartRow {
  id: string;
  label: string;
  r115: number | null; // 預估錄取率 %
  r116: number | null;
  detail115: string;
  detail116: string;
}

const SERIES = [
  { key: "r115" as const, name: "115 學年度", color: "var(--series-1)" },
  { key: "r116" as const, name: "116 學年度", color: "var(--series-2)" },
];

/** 橫向分組長條圖：每個系所兩條（115、116 預估錄取率）。只畫有官方數據的系所。 */
export default function CompetitionChart({ rows }: { rows: ChartRow[] }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<{ row: ChartRow; key: "r115" | "r116"; x: number; y: number } | null>(null);
  const labelW = 250, barH = 9, gap = 2, rowH = barH * 2 + gap + 14, plotW = 460, padT = 22;
  const max = Math.max(10, ...rows.flatMap((r) => [r.r115 ?? 0, r.r116 ?? 0]));
  const niceMax = Math.ceil(max / 10) * 10;
  const ticks = Array.from({ length: 5 }, (_, i) => (niceMax / 4) * i);
  const x = (v: number) => (v / niceMax) * plotW;
  const height = padT + rows.length * rowH + 6;

  return (
    <div className="relative" ref={wrap}>
      <div className="mb-2 flex gap-4 text-xs" aria-hidden>
        {SERIES.map((s) => (
          <span key={s.key} className="inline-flex items-center gap-1.5">
            <span style={{ background: s.color, width: 10, height: 10, borderRadius: 2, display: "inline-block" }} />{s.name}
          </span>
        ))}
      </div>
      <div className="overflow-x-auto">
        <svg width={labelW + plotW + 50} height={height} role="img" aria-label="各系所預估錄取率比較（115 與 116 學年度）"
          style={{ fontSize: 11, color: "var(--text-secondary)" }} onMouseLeave={() => setHover(null)}>
          {ticks.map((t) => (
            <g key={t} transform={`translate(${labelW + x(t)},0)`}>
              <line y1={padT - 4} y2={height - 6} stroke="var(--grid)" strokeWidth={1} />
              <text y={12} textAnchor="middle" fill="var(--text-secondary)">{t}%</text>
            </g>
          ))}
          {rows.map((r, i) => {
            const y0 = padT + i * rowH;
            return (
              <g key={r.id}>
                <text x={labelW - 8} y={y0 + barH + 2} textAnchor="end" fill="var(--text-primary)">{r.label}</text>
                {SERIES.map((s, j) => {
                  const v = r[s.key];
                  const y = y0 + j * (barH + gap);
                  if (v === null) return <text key={s.key} x={labelW + 4} y={y + barH - 1} fill="var(--text-secondary)" fontSize={10}>無資料</text>;
                  const w = Math.max(2, x(v));
                  return (
                    <g key={s.key}>
                      <path d={`M${labelW},${y} h${w - 4} a4,4 0 0 1 4,4 v${barH - 8} a4,4 0 0 1 -4,4 h${-(w - 4)} z`} fill={s.color} />
                      <rect x={labelW} y={y - 1} width={plotW} height={barH + 2} fill="transparent"
                        onMouseMove={(e) => { const b = wrap.current!.getBoundingClientRect(); setHover({ row: r, key: s.key, x: e.clientX - b.left, y: e.clientY - b.top }); }} />
                    </g>
                  );
                })}
              </g>
            );
          })}
        </svg>
      </div>
      {hover && (
        <div className="pointer-events-none absolute z-10 rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs shadow-lg dark:border-zinc-700 dark:bg-zinc-800"
          style={{ left: Math.min(hover.x + 14, labelW + plotW - 120), top: hover.y + 14 }}>
          <div className="font-semibold">{hover.row.label}</div>
          <div>{hover.key === "r115" ? "115" : "116"} 學年度：{hover.row[hover.key]?.toFixed(2)}%</div>
          <div className="muted">{hover.key === "r115" ? hover.row.detail115 : hover.row.detail116}</div>
        </div>
      )}
    </div>
  );
}
