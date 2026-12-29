import { type SessionTag, tagLabel } from "./rules";
import { type DateStr, addDays, formatLocalTime } from "./time";

export interface FocusSession {
  id: string;
  kind: "baseline" | "ladder";
  tag: SessionTag;
  origin: "desktop" | "phone";
  rung_minutes: number | null;
  planned_minutes: number | null;
  started_at: string;
  planned_end: string | null;
  block_until: string | null;
  ended_at: string | null;
  status: "running" | "clean" | "failed";
  fail_reason: "stopped_early" | "blocked_3" | "blocker_off" | null;
  blocked_hits: number;
  day: DateStr;
  minutes: number | null; // counts only when clean
}

/** The part of a session that counting needs. */
export type Counted = Pick<FocusSession, "status" | "day" | "minutes">;

/** Clean minutes on a day (the baseline counts). */
export function focusMinutesOn(sessions: Counted[], day: DateStr): number {
  return sessions.reduce((sum, s) => (s.day === day && s.status === "clean" ? sum + (s.minutes ?? 0) : sum), 0);
}

/** Focus Span: longest clean session in the 7 days ending on `day`. */
export function focusSpan(sessions: Counted[], day: DateStr): number {
  const from = addDays(day, -6);
  return sessions.reduce(
    (max, s) => (s.status === "clean" && s.day >= from && s.day <= day ? Math.max(max, s.minutes ?? 0) : max),
    0,
  );
}

/** Focus Span for every day from the baseline to `today`. Empty before the baseline. */
export function spanSeries(sessions: Counted[], today: DateStr): { day: DateStr; minutes: number }[] {
  const first = sessions.filter((s) => s.status === "clean").map((s) => s.day).sort()[0];
  if (!first) return [];
  const out = [];
  for (let d = first; d <= today; d = addDays(d, 1)) out.push({ day: d, minutes: focusSpan(sessions, d) });
  return out;
}

const NUMBER_WORDS = ["Zero", "One", "Two", "Three"];

/** Result copy, in the app's voice. */
export function resultLines(s: FocusSession, tz: string, hosts: string[] = []): string[] {
  const at = s.ended_at ? formatLocalTime(new Date(s.ended_at), tz) : "";
  if (s.kind === "baseline") return [`Baseline: ${s.minutes ?? 0} min.`, "The ladder starts from here."];
  if (s.status === "clean") {
    const hits = s.blocked_hits === 0 ? "No blocked sites opened." : `Blocked sites opened: ${s.blocked_hits}.`;
    return [`Session clean. ${s.minutes} min ${tagLabel(s.tag)}.`, hits];
  }
  switch (s.fail_reason) {
    case "blocked_3": {
      const n = NUMBER_WORDS[s.blocked_hits] ?? String(s.blocked_hits);
      const where = [...new Set(hosts.map(siteName))];
      return [
        `Session failed at ${at}.`,
        where.length === 1 ? `${n} tries at ${where[0]}.` : `${n} tries: ${where.join(", ") || "blocked sites"}.`,
        "Run it back.",
      ];
    }
    case "blocker_off":
      return [`Session failed at ${at}.`, "The blocker was off.", "Turn it on. Run it back."];
    default: {
      const done = Math.max(0, Math.floor((Date.parse(s.ended_at!) - Date.parse(s.started_at)) / 60_000));
      return [`Session failed at ${at}.`, `Stopped after ${done} of ${s.planned_minutes} min.`, "Run it back."];
    }
  }
}

const SITE_NAMES: Record<string, string> = {
  "instagram.com": "Instagram",
  "tiktok.com": "TikTok",
  "youtube.com": "YouTube",
  "youtu.be": "YouTube",
  "discord.com": "Discord",
  "whatsapp.com": "WhatsApp",
  "snapchat.com": "Snapchat",
};

export function siteName(host: string): string {
  const hit = Object.keys(SITE_NAMES).find((h) => host === h || host.endsWith(`.${h}`));
  return hit ? SITE_NAMES[hit] : host;
}
