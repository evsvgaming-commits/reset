import "server-only";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import {
  type Checkin, type RuleStatus, type RuleVersion, canCheck, canUncheck, describeRule,
  ruleStatus, rulesForDay, versionOn, windowOf,
} from "@/lib/domain/rules";
import { type FocusSession, focusMinutesOn, focusSpan } from "@/lib/domain/focus";
import type { LadderState } from "@/lib/domain/ladder";
import { dailyScore, type Score } from "@/lib/domain/score";
import type { Urge } from "@/lib/domain/urges";
import {
  type DateStr, DEFAULT_TZ, addDays, formatLocalTime, formatMinutes, localDate, localMinutes,
} from "@/lib/domain/time";

export interface SettingsVersion {
  effective_from: DateStr;
  focus_target_minutes: number;
  messaging_window_minutes: number;
}

export interface Base {
  userId: string;
  tz: string;
  today: DateStr;
  nowMinutes: number;
  startDay: DateStr;
  settingsVersions: SettingsVersion[];
  versions: RuleVersion[];
  order: Map<string, number>;
}

/** Signed-in user plus the slow-changing data every screen needs. */
export async function loadBase(): Promise<Base> {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getClaims();
  const userId = auth?.claims?.sub;
  if (!userId) redirect("/login");

  // Closes a session whose time ran out while no page was open.
  await supabase.rpc("settle_sessions");

  const [settings, sv, rules, rv] = await Promise.all([
    supabase.from("settings").select("timezone,start_day").single(),
    supabase.from("settings_versions").select("effective_from,focus_target_minutes,messaging_window_minutes"),
    supabase.from("rules").select("id,position"),
    supabase.from("rule_versions").select(
      "rule_id,effective_from,name,kind,active_days,window_start,window_end,session_tag,session_min_minutes,archived",
    ),
  ]);
  for (const r of [settings, sv, rules, rv]) if (r.error) throw new Error(r.error.message);

  const tz = settings.data?.timezone ?? DEFAULT_TZ;
  const now = new Date();
  return {
    userId,
    tz,
    today: localDate(now, tz),
    nowMinutes: localMinutes(now, tz),
    startDay: settings.data!.start_day,
    settingsVersions: (sv.data ?? []) as SettingsVersion[],
    versions: (rv.data ?? []) as RuleVersion[],
    order: new Map((rules.data ?? []).map((r) => [r.id as string, r.position as number])),
  };
}

export interface RuleRowData {
  ruleId: string;
  name: string;
  description: string;
  status: RuleStatus;
  statusText: string;
  canCheck: boolean;
  canUndo: boolean;
  reason: string | null;
}

export interface DayView {
  day: DateStr;
  isToday: boolean;
  rows: RuleRowData[];
  score: Score;
  focusMinutes: number;
  focusTarget: number;
  focusSpan: number;
}

export async function loadDay(base: Base, day: DateStr): Promise<DayView> {
  const supabase = await createClient();
  const [{ data, error }, sessions] = await Promise.all([
    supabase.from("checkins").select("rule_id,day,checked_at,source").eq("day", day),
    loadSessions(addDays(day, -6), day),
  ]);
  if (error) throw new Error(error.message);
  const checkins = new Map((data as Checkin[]).map((c) => [c.rule_id, c]));

  const active = rulesForDay(base.versions, day, base.order);
  const rows = active.map((version): RuleRowData => {
    const c = checkins.get(version.rule_id) ?? null;
    const input = { version, checked: !!c, day, today: base.today, nowMinutes: base.nowMinutes };
    const status = ruleStatus(input);
    const check = canCheck(input);
    const undo = canUncheck({ ...input, source: c?.source ?? null });
    return {
      ruleId: version.rule_id,
      name: version.name,
      description: describeRule(version),
      status,
      statusText: statusText(status, version, c, base.tz),
      canCheck: check.ok,
      canUndo: !!c && undo.ok,
      reason: check.ok ? null : check.reason,
    };
  });

  const target = versionOn(base.settingsVersions, day)?.focus_target_minutes ?? 90;
  const focusMinutes = focusMinutesOn(sessions, day);
  const clean = true; // Phase 5: no slips that day.
  const reviewDone = false; // Phase 6: evening review.
  const score = dailyScore({
    rulesActive: rows.length,
    rulesDone: rows.filter((r) => r.status === "done").length,
    focusMinutes,
    focusTarget: target,
    clean,
    reviewDone,
  });

  return {
    day, isToday: day === base.today, rows, score, focusMinutes, focusTarget: target,
    focusSpan: focusSpan(sessions, day),
  };
}

function statusText(status: RuleStatus, v: RuleVersion, c: Checkin | null, tz: string): string {
  switch (status) {
    case "done":
      return `Done ${formatLocalTime(new Date(c!.checked_at), tz)}`;
    case "open":
      return "Check";
    case "upcoming":
      return v.kind === "time_locked" ? `Opens ${formatMinutes(windowOf(v).start)}` : "Upcoming";
    case "pending":
      return "Auto";
    case "missed":
      return "Missed";
  }
}

export function tomorrowOf(base: Base): DateStr {
  return addDays(base.today, 1);
}

// ---------------------------------------------------------------- focus

const SESSION_COLUMNS =
  "id,kind,tag,origin,rung_minutes,planned_minutes,started_at,planned_end,block_until,ended_at,status,fail_reason,blocked_hits,day,minutes";

/** Sessions started between two local days, inclusive. */
export async function loadSessions(from: DateStr, to: DateStr): Promise<FocusSession[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("focus_sessions")
    .select(SESSION_COLUMNS)
    .gte("day", from)
    .lte("day", to)
    .order("started_at");
  if (error) throw new Error(error.message);
  return data as FocusSession[];
}

export interface FocusView {
  serverNow: number;
  running: FocusSession | null;
  shown: { session: FocusSession; hosts: string[] } | null; // the result being looked at
  ladder: (LadderState & { baseline_minutes: number }) | null; // null until the baseline is done
  span: number;
  blockingUntil: string | null; // a failed session that still blocks
}

export async function loadFocus(base: Base, showId: string | null): Promise<FocusView> {
  const supabase = await createClient();
  const [ladder, sessions, running, shown] = await Promise.all([
    supabase.from("ladder_state").select("rung,clean_streak,fail_streak,baseline_minutes").maybeSingle(),
    loadSessions(addDays(base.today, -6), base.today),
    supabase.from("focus_sessions").select(SESSION_COLUMNS).eq("status", "running").maybeSingle(),
    showId
      ? supabase.from("focus_sessions").select(`${SESSION_COLUMNS},urges(host)`).eq("id", showId).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);
  for (const r of [ladder, running, shown]) if (r.error) throw new Error(r.error.message);
  const serverNow = Date.now();
  const holding = sessions
    .filter((s) => s.status === "failed" && s.block_until && Date.parse(s.block_until) > serverNow)
    .map((s) => s.block_until!)
    .sort();
  const row = shown.data as unknown as (FocusSession & { urges: { host: string | null }[] }) | null;
  return {
    serverNow,
    running: running.data as FocusSession | null,
    shown: row && { session: row, hosts: row.urges.flatMap((u) => (u.host ? [u.host] : [])) },
    ladder: ladder.data,
    span: focusSpan(sessions, base.today),
    blockingUntil: holding.at(-1) ?? null,
  };
}

// ---------------------------------------------------------------- urges and lists

export async function loadUrges(from: DateStr): Promise<Urge[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("urges")
    .select("created_at,day,source,host,trigger,result")
    .gte("day", from)
    .order("created_at");
  if (error) throw new Error(error.message);
  return data as Urge[];
}

export interface Labelled {
  id: string;
  label: string;
}

export async function loadReplacements(): Promise<Labelled[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("replacements").select("id,label").order("position").order("created_at");
  if (error) throw new Error(error.message);
  return data;
}

export interface BlockEntry {
  id: string;
  list: "scroll" | "messaging" | "focus";
  host: string;
  path: string;
}

export interface Device {
  id: string;
  name: string;
  minutesAgo: number;
  incognito: boolean | null;
}

export async function loadBlocker(): Promise<{ entries: BlockEntry[]; devices: Device[] }> {
  const supabase = await createClient();
  const [entries, devices] = await Promise.all([
    supabase.from("block_entries").select("id,list,host,path").order("host").order("path"),
    supabase.from("devices").select("id,name,last_seen_at,incognito").is("revoked_at", null).order("created_at"),
  ]);
  for (const r of [entries, devices]) if (r.error) throw new Error(r.error.message);
  return {
    entries: (entries.data ?? []) as BlockEntry[],
    devices: (devices.data ?? []).map((d) => ({
      id: d.id,
      name: d.name,
      incognito: d.incognito,
      minutesAgo: Math.max(0, Math.floor((Date.now() - Date.parse(d.last_seen_at)) / 60_000)),
    })),
  };
}
