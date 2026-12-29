import "server-only";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import {
  type Checkin, type RuleStatus, type RuleVersion, type SessionTag, canCheck, canUncheck, describeRule,
  ruleStatus, rulesForDay, versionOn, windowOf,
} from "@/lib/domain/rules";
import { type Counted, type FocusSession, focusMinutesOn, focusSpan } from "@/lib/domain/focus";
import type { LadderState } from "@/lib/domain/ladder";
import type { Program, Slip } from "@/lib/domain/program";
import { type DayScore, REVIEW_OPENS, reviewableWeek } from "@/lib/domain/reviews";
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
  program: Program | null; // the running one, or the latest
  slipDays: Set<DateStr>;
  openSlips: number; // waiting for a debrief
  gateRuleId: string | null;
}

/** Whether a program is running, which locks the rules. */
export function isLocked(base: Base): boolean {
  return base.program?.status === "running";
}

/**
 * Signed-in user plus the slow-changing data every screen needs. A slip without
 * a debrief sends every screen to /debrief; `gate: false` skips that.
 */
export async function loadBase({ gate = true }: { gate?: boolean } = {}): Promise<Base> {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getClaims();
  const userId = auth?.claims?.sub;
  if (!userId) redirect("/login");

  // Closes a session whose time ran out while no page was open.
  await supabase.rpc("settle_sessions");

  const [settings, sv, rules, rv, program, slips] = await Promise.all([
    supabase.from("settings").select("timezone,start_day,gate_rule_id").single(),
    supabase.from("settings_versions").select("effective_from,focus_target_minutes,messaging_window_minutes"),
    supabase.from("rules").select("id,position"),
    supabase.from("rule_versions").select(
      "rule_id,effective_from,name,kind,active_days,window_start,window_end,session_tag,session_min_minutes,archived",
    ),
    supabase
      .from("programs")
      .select("id,length_days,start_day,status,ends_after_day,finished_day")
      .order("started_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase.from("slips").select("day,debriefed_at"),
  ]);
  for (const r of [settings, sv, rules, rv, program, slips]) if (r.error) throw new Error(r.error.message);

  const openSlips = (slips.data ?? []).filter((x) => !x.debriefed_at).length;
  if (gate && openSlips > 0) redirect("/debrief");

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
    program: program.data as Program | null,
    slipDays: new Set((slips.data ?? []).map((x) => x.day as DateStr)),
    openSlips,
    gateRuleId: settings.data!.gate_rule_id,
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
  slipped: boolean;
}

export async function loadDay(base: Base, day: DateStr): Promise<DayView> {
  const supabase = await createClient();
  const [{ data, error }, sessions, review] = await Promise.all([
    supabase.from("checkins").select("rule_id,day,checked_at,source").eq("day", day),
    loadSessions(addDays(day, -6), day),
    supabase.from("evening_reviews").select("day").eq("day", day),
  ]);
  if (error) throw new Error(error.message);
  if (review.error) throw new Error(review.error.message);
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

  const target = focusTargetOn(base, day);
  const focusMinutes = focusMinutesOn(sessions, day);
  const clean = !base.slipDays.has(day);
  const score = dailyScore({
    rulesActive: rows.length,
    rulesDone: rows.filter((r) => r.status === "done").length,
    focusMinutes,
    focusTarget: target,
    clean,
    reviewDone: review.data!.length > 0,
  });

  return {
    day, isToday: day === base.today, rows, score, focusMinutes, focusTarget: target,
    focusSpan: focusSpan(sessions, day),
    slipped: !clean,
  };
}

function focusTargetOn(base: Base, day: DateStr): number {
  return versionOn(base.settingsVersions, day)?.focus_target_minutes ?? 90;
}

/** Daily scores between two days, from the first day of the account up to today. */
export async function loadScores(base: Base, from: DateStr, to: DateStr): Promise<DayScore[]> {
  const first = from < base.startDay ? base.startDay : from;
  const last = to > base.today ? base.today : to;
  if (first > last) return [];
  const supabase = await createClient();
  const [checkins, sessions, reviews] = await Promise.all([
    supabase.from("checkins").select("rule_id,day").gte("day", first).lte("day", last),
    loadSessions(first, last),
    supabase.from("evening_reviews").select("day").gte("day", first).lte("day", last),
  ]);
  for (const r of [checkins, reviews]) if (r.error) throw new Error(r.error.message);
  const done = new Set(checkins.data!.map((c) => `${c.day} ${c.rule_id}`));
  const reviewed = new Set(reviews.data!.map((r) => r.day as DateStr));
  const out: DayScore[] = [];
  for (let day = first; day <= last; day = addDays(day, 1)) {
    const active = rulesForDay(base.versions, day);
    const { total } = dailyScore({
      rulesActive: active.length,
      rulesDone: active.filter((v) => done.has(`${day} ${v.rule_id}`)).length,
      focusMinutes: focusMinutesOn(sessions, day),
      focusTarget: focusTargetOn(base, day),
      clean: !base.slipDays.has(day),
      reviewDone: reviewed.has(day),
    });
    out.push({ day, total });
  }
  return out;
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

/** Every clean session since the baseline, only what the Focus Span needs. */
export async function loadCleanSessions(): Promise<Counted[]> {
  const supabase = await createClient();
  const out: Counted[] = [];
  const page = 1000; // the API returns at most this many rows at a time
  for (let from = 0; ; from += page) {
    const { data, error } = await supabase
      .from("focus_sessions")
      .select("status,day,minutes")
      .eq("status", "clean")
      .order("started_at")
      .range(from, from + page - 1);
    if (error) throw new Error(error.message);
    out.push(...(data as Counted[]));
    if (data.length < page) return out;
  }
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

// ---------------------------------------------------------------- program and slips

/** null: no program. Otherwise what the Today screen should offer. */
export type Messaging =
  | null
  | { state: "locked"; rule: string }
  | { state: "ready"; minutes: number }
  | { state: "open"; endsAt: string }
  | { state: "used" };

export async function loadMessaging(base: Base, today: DayView): Promise<Messaging> {
  if (!isLocked(base)) return null;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("messaging_windows")
    .select("day,ends_at")
    .order("ends_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  // A window started just before midnight runs its full length.
  if (data && Date.parse(data.ends_at) > Date.now()) return { state: "open", endsAt: data.ends_at };
  if (data?.day === base.today) return { state: "used" };
  const gate = today.rows.find((r) => r.ruleId === base.gateRuleId);
  if (gate && gate.status !== "done") return { state: "locked", rule: gate.name };
  return { state: "ready", minutes: versionOn(base.settingsVersions, base.today)?.messaging_window_minutes ?? 30 };
}

export type SlipWithHost = Slip & { host: string | null; trigger: string | null };

/** Newest first. */
export async function loadSlips(limit: number): Promise<SlipWithHost[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("slips")
    .select("id,day,created_at,kind,debriefed_at,plan_if,plan_then,trigger,urges(host,trigger)")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(error.message);
  return (data as unknown as (SlipWithHost & { urges: { host: string | null; trigger: string | null } | null })[]).map(
    ({ urges, ...s }) => ({ ...s, host: urges?.host ?? null, trigger: s.trigger ?? urges?.trigger ?? null }),
  );
}

// ---------------------------------------------------------------- reviews

export interface EveningReview {
  day: DateStr;
  line: string;
  block_tag: SessionTag;
  block_time: string;
}

export interface Reviews {
  eveningOpen: boolean; // 18:00 or later
  tonight: EveningReview | null;
  lastNight: EveningReview | null; // holds today's first block
  week: DateStr | null; // Monday of the week that can be reviewed; null before the first one opens
  weekChange: string | null; // the change written for that week
  previousChange: string | null; // the one before it
}

export async function loadReviews(base: Base): Promise<Reviews> {
  const supabase = await createClient();
  const week = reviewableWeek(base.today, base.nowMinutes);
  const [evening, weekly] = await Promise.all([
    supabase.from("evening_reviews").select("day,line,block_tag,block_time").gte("day", addDays(base.today, -1)),
    supabase.from("weekly_reviews").select("week_start,change").gte("week_start", addDays(week, -7)),
  ]);
  for (const r of [evening, weekly]) if (r.error) throw new Error(r.error.message);
  const on = (day: DateStr) => (evening.data as EveningReview[]).find((r) => r.day === day) ?? null;
  const change = (monday: DateStr) => (weekly.data!.find((r) => r.week_start === monday)?.change as string) ?? null;
  return {
    eveningOpen: base.nowMinutes >= REVIEW_OPENS,
    tonight: on(base.today),
    lastNight: on(addDays(base.today, -1)),
    week: addDays(week, 6) >= base.startDay ? week : null,
    weekChange: change(week),
    previousChange: change(addDays(week, -7)),
  };
}
