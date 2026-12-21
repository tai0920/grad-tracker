export type ValueStatus = "verified" | "auto" | "待確認";

export interface Stat {
  applicants: number | null;
  quota: number | null;
  status: ValueStatus;
  source_url: string | null;
  note?: string | null;
}
export interface Reflux {
  count: number | null;
  status: ValueStatus;
  source_url: string | null;
  note?: string | null;
}
export interface DateField {
  value: string | null;
  /** 此系所沒有這個階段（例如只有審查、沒有面試） */
  na?: boolean;
  status: ValueStatus;
  source_url: string | null;
  note?: string | null;
}
export interface WrittenExam {
  subject: string;
  start: string;
  end: string;
  status: ValueStatus;
  source_url: string | null;
  note?: string | null;
}
export interface School {
  id: string;
  short: string;
  name: string;
  admission_url: string | null;
  office_url?: string | null;
  brochure_116_url?: string | null;
  verification?: string;
}
export type DateKey = "stage1_release" | "interview" | "final_release" | "enroll_deadline";
export interface Program {
  id: string;
  school_id: string;
  department: string;
  group: string | null;
  code: string | null;
  department_url: string | null;
  department_url_status: string;
  college_url?: string | null;
  announcement_url: string | null;
  assessment: string | null;
  assessment_source: string | null;
  match_keywords: string[];
  written_exams: WrittenExam[];
  stats: { y115: Stat; y116: Stat; recommend116: Stat; reflux116: Reflux };
  dates: Record<DateKey, DateField>;
  notes: string | null;
}
export interface ProgramsDoc {
  schema_version: number;
  academic_year: number;
  schools: School[];
  programs: Program[];
}

export interface Announcement {
  id: string;
  source_id: string;
  school_id: string | null;
  program_ids: string[];
  title: string;
  url: string;
  date: string | null;
  category: string;
  tags: string[];
  content_kind: string | null;
  content_excerpt: string | null;
  first_seen_at: string;
  last_seen_at: string;
  last_changed_at: string;
  missing_since: string | null;
  revision: number;
}

export interface Fact {
  value: number | string | null;
  status: "auto" | "待確認";
  method: string;
  source_url: string;
  announcement_id?: string;
  excerpt?: string;
  dates_found?: string[];
  times_found?: string[];
  announcement_date?: string | null;
  extracted_at: string;
}
export type FactsDoc = { facts: Record<string, Record<string, Fact[]>> };

export interface HistoryEvent {
  ts: string;
  type: "new" | "modified" | "fact" | "source_failed" | "source_recovered";
  source_id: string;
  announcement_id?: string;
  title?: string;
  url?: string;
  error?: string;
  diff?: string;
  changes?: { field: string; old?: string | null; new?: string | null }[];
  program_id?: string;
  field?: string;
  value?: unknown;
}

export interface RunInfo {
  started_at: string;
  finished_at: string;
  trigger: string;
  scheduled_for: string | null;
  delay_minutes: number | null;
  github_run_url: string | null;
  sources_total: number;
  sources_ok: number;
  sources_failed: number;
  new: number;
  modified: number;
  facts: number;
  results?: { source_id: string; ok: boolean; error?: string; items_found?: number }[];
}
export interface SourceStatus {
  name?: string;
  url?: string;
  school_id?: string;
  status: "ok" | "failed" | "never";
  last_attempt_at?: string;
  last_success_at: string | null;
  consecutive_failures: number;
  last_error?: string | null;
  items_found?: number;
}
export interface StatusDoc {
  last_run: RunInfo | null;
  sources: Record<string, SourceStatus>;
}

export interface ManualEvent {
  id: string;
  program_id: string | null;
  type: EventType;
  title: string;
  start: string;
  end?: string | null;
  source_url?: string | null;
  note?: string | null;
}

export type EventType = "written_exam" | "stage1_release" | "interview" | "final_release" | "enroll_deadline" | "other";

export interface TrackerEvent {
  id: string;
  programId: string | null;
  type: EventType;
  title: string;
  start: string; // YYYY-MM-DD 或 ISO 日期時間
  end: string | null;
  allDay: boolean;
  status: ValueStatus;
  sourceUrl: string | null;
  note: string | null;
}

export interface AppData {
  doc: ProgramsDoc;
  schools: Record<string, School>;
  announcements: Announcement[];
  facts: FactsDoc["facts"];
  history: HistoryEvent[];
  status: StatusDoc;
  runs: RunInfo[];
  manualEvents: ManualEvent[];
}
