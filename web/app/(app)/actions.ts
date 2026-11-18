"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export type ActionResult = { error?: string; ok?: boolean };

// Errors raised by our SQL functions are written for the user. Anything else is not.
function message(err: { message: string; code?: string }): string {
  if (err.code === "P0001" || err.code === "28000") return err.message;
  if (err.code === "42501") return "Not allowed.";
  return "Could not save. Try again.";
}

async function rpc(fn: string, args: Record<string, unknown>): Promise<ActionResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc(fn, args);
  if (error) return { error: message(error) };
  refresh();
  return { ok: true };
}

export async function checkRule(ruleId: string, day: string): Promise<ActionResult> {
  return rpc("check_rule", { p_rule_id: ruleId, p_day: day });
}

export async function uncheckRule(ruleId: string, day: string): Promise<ActionResult> {
  return rpc("uncheck_rule", { p_rule_id: ruleId, p_day: day });
}

export async function saveRule(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const kind = String(form.get("kind") ?? "manual");
  const minutes = Number(form.get("session_min_minutes"));
  return rpc("save_rule", {
    p_rule_id: form.get("rule_id") || null,
    p_name: String(form.get("name") ?? ""),
    p_kind: kind,
    p_active_days: form.getAll("days").map(Number),
    p_window_start: kind === "time_locked" ? form.get("window_start") || null : null,
    p_window_end: kind === "time_locked" ? form.get("window_end") || null : null,
    p_session_tag: kind === "session" ? form.get("session_tag") || null : null,
    p_session_min_minutes: kind === "session" && Number.isFinite(minutes) ? minutes : null,
  });
}

export async function archiveRule(ruleId: string): Promise<ActionResult> {
  return rpc("archive_rule", { p_rule_id: ruleId });
}

export async function discardRuleChange(ruleId: string): Promise<ActionResult> {
  return rpc("discard_rule_change", { p_rule_id: ruleId });
}

export async function saveFocusTarget(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  return rpc("save_focus_target", { p_minutes: Number(form.get("minutes")) });
}

export async function signOut(): Promise<void> {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}
