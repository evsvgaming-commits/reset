import "server-only";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import {
  type Checkin, type RuleStatus, type RuleVersion, canCheck, canUncheck, describeRule,
  ruleStatus, rulesForDay, versionOn, windowOf,
} from "@/lib/domain/rules";
import { dailyScore, type Score } from "@/lib/domain/score";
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
}

export async function loadDay(base: Base, day: DateStr): Promise<DayView> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("checkins")
    .select("rule_id,day,checked_at,source")
    .eq("day", day);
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
  const focusMinutes = 0; // Phase 2: clean focus minutes for the day.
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

  return { day, isToday: day === base.today, rows, score, focusMinutes, focusTarget: target };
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
