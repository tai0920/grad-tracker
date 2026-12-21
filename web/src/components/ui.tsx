import type { ReactNode } from "react";
import type { Resolved } from "../lib/derive";
import { STATUS_STYLE, type PersonalStatus } from "../lib/personal";
import type { Fact, ValueStatus } from "../lib/types";

export function ValueBadge({ status }: { status: ValueStatus }) {
  const map: Record<ValueStatus, [string, string]> = {
    verified: ["已核對", "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"],
    auto: ["自動擷取", "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300"],
    待確認: ["待確認", "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400"],
  };
  const [label, cls] = map[status];
  return <span className={`inline-block whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-medium ${cls}`}>{label}</span>;
}

export function StatusPill({ status, rank }: { status: PersonalStatus; rank?: number | null }) {
  return (
    <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLE[status]}`}>
      {status}{status === "備取" && rank ? ` ${rank}` : ""}
    </span>
  );
}

export function SourceLink({ url, label = "來源" }: { url: string | null | undefined; label?: string }) {
  if (!url) return null;
  return <a className="link text-xs" href={url} target="_blank" rel="noreferrer noopener" title={url}>{label}↗</a>;
}

export function ExtLink({ url, children }: { url: string | null | undefined; children: ReactNode }) {
  if (!url) return <span className="muted text-xs">待確認</span>;
  return <a className="link" href={url} target="_blank" rel="noreferrer noopener" title={url}>{children}</a>;
}

/** 顯示一個可追溯的值：值本身＋狀態＋來源連結；沒有值就顯示「待確認」，並列出候選。 */
export function Traceable({ r, render }: { r: Resolved<unknown>; render?: (v: unknown) => ReactNode }) {
  if (r.na) {
    return (
      <span className="inline-flex items-center gap-1" title={r.note ?? undefined}>
        <span className="muted whitespace-nowrap text-xs">無此階段</span>
        <SourceLink url={r.sourceUrl} />
      </span>
    );
  }
  if (r.value === null) {
    return (
      <span className="inline-flex flex-col gap-0.5">
        <span className="inline-flex items-center gap-1">
          <span className="muted whitespace-nowrap text-xs">待確認</span>
          <SourceLink url={r.sourceUrl} />
          <Candidates list={r.candidates} />
        </span>
        {r.note && <span className="muted text-[11px] leading-snug">{r.note}</span>}
      </span>
    );
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-1" title={r.note ?? undefined}>
      <span>{render ? render(r.value) : String(r.value)}</span>
      <ValueBadge status={r.status} />
      <SourceLink url={r.sourceUrl} />
      <Candidates list={r.candidates} />
      {r.note && <span className="muted block w-full text-[11px] leading-snug">{r.note}</span>}
    </span>
  );
}

export function Candidates({ list }: { list: Fact[] }) {
  if (!list.length) return null;
  const tip = list.slice(0, 3).map((c) => `・${c.excerpt ?? ""}${c.dates_found?.length ? `（日期：${c.dates_found.join("、")}）` : ""}`).join("\n");
  return (
    <a href={list[0].source_url} target="_blank" rel="noreferrer noopener" title={`爬蟲找到的待確認原文：\n${tip}`}
      className="rounded bg-amber-100 px-1 text-[11px] text-amber-800 dark:bg-amber-950 dark:text-amber-300">
      候選 {list.length}
    </a>
  );
}

export function Card({ title, action, children, className = "" }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`card ${className}`}>
      {(title || action) && (
        <header className="flex items-center justify-between gap-2 border-b border-zinc-200 px-4 py-2.5 dark:border-zinc-800">
          <h2 className="text-sm font-semibold">{title}</h2>
          {action}
        </header>
      )}
      <div className="p-4">{children}</div>
    </section>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="muted py-6 text-center text-sm">{children}</p>;
}
