const TZ = "Asia/Taipei";

export function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso.length <= 10 ? `${iso}T00:00:00+08:00` : iso);
  if (Number.isNaN(d.getTime())) return iso;
  const opts: Intl.DateTimeFormatOptions = iso.length <= 10
    ? { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", weekday: "short" }
    : { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false };
  return d.toLocaleString("zh-TW", opts);
}

export function fmtTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("zh-TW", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false });
}

export function fmtPct(v: number | null, digits = 2): string {
  return v === null ? "—" : `${v.toFixed(digits)}%`;
}

export function fmtSigned(v: number | null): string {
  if (v === null) return "—";
  return `${v > 0 ? "+" : ""}${v.toFixed(1)}%`;
}

/** 以台灣日期計算相差天數（今天 = 0）。 */
export function daysUntil(ms: number, now = Date.now()): number {
  const toDay = (t: number) => Date.parse(new Date(t).toLocaleDateString("sv-SE", { timeZone: TZ }) + "T00:00:00+08:00");
  return Math.round((toDay(ms) - toDay(now)) / 864e5);
}

export function relative(iso: string | null | undefined): string {
  if (!iso) return "—";
  const diff = (Date.now() - Date.parse(iso)) / 1000;
  if (diff < 60) return "剛剛";
  if (diff < 3600) return `${Math.floor(diff / 60)} 分鐘前`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} 小時前`;
  return `${Math.floor(diff / 86400)} 天前`;
}

export function isToday(iso: string): boolean {
  const k = (t: Date) => t.toLocaleDateString("sv-SE", { timeZone: TZ });
  return k(new Date(iso)) === k(new Date());
}
