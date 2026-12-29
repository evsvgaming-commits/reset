"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { requestOrigin } from "@/lib/origin";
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

// ---------------------------------------------------------------- focus

/** First session ever is the baseline; `minutes` is ignored then. */
export async function startSession(tag: string, minutes: number | null, deviceId: string | null): Promise<ActionResult> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("start_session", {
    p_tag: tag,
    p_minutes: minutes,
    p_origin: await requestOrigin(),
    p_device_id: deviceId,
  });
  if (error) return { error: message(error) };
  redirect(`/focus?s=${data}`);
}

export async function finishSession(id: string): Promise<ActionResult> {
  return rpc("finish_session", { p_id: id });
}

export async function stopSession(id: string): Promise<ActionResult> {
  return rpc("stop_session", { p_id: id });
}

export async function reportBlockerOff(id: string): Promise<ActionResult> {
  return rpc("report_blocker_off", { p_id: id });
}

// ---------------------------------------------------------------- urges

export async function startUrge(trigger: string): Promise<{ id?: string; error?: string }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("start_urge", { p_trigger: trigger });
  return error ? { error: message(error) } : { id: data as string };
}

export async function finishUrge(id: string, replacement: string, result: string): Promise<ActionResult> {
  return rpc("finish_urge", { p_id: id, p_replacement: replacement, p_result: result });
}

// ---------------------------------------------------------------- lists and browsers

export async function addReplacement(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  return rpc("add_replacement", { p_label: String(form.get("label") ?? "") });
}

export async function removeReplacement(id: string): Promise<ActionResult> {
  return rpc("remove_replacement", { p_id: id });
}

export async function addBlockEntry(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  return rpc("add_block_entry", { p_list: String(form.get("list")), p_site: String(form.get("site") ?? "") });
}

export async function removeBlockEntry(id: string): Promise<ActionResult> {
  return rpc("remove_block_entry", { p_id: id });
}

export async function createPairingCode(): Promise<{ code?: string; error?: string }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_pairing_code");
  return error ? { error: message(error) } : { code: data as string };
}

export async function removeDevice(id: string): Promise<ActionResult> {
  return rpc("remove_device", { p_id: id });
}

export async function signOut(): Promise<void> {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}
