// Pure blocking logic. No chrome.* here, so it runs under `node --test`.
//
// state = { offset, lists: [{ list, host, path }],
//           session: { kind, status, started_at, ends_at, block_until } | null,
//           program: { day, length, banked, window_ends_at } | null }
// offset = server clock minus this computer's clock, in ms. Changing the
// computer's clock after a sync does not matter for longer than one sync.

const BASELINE_MAX_MS = 3 * 3600_000;

/** When the current session stops blocking (server ms), or null if it does not block. */
export function blockEnd(session, serverNow) {
  if (!session) return null;
  let end;
  if (session.kind === "baseline") {
    if (session.status !== "running") return null;
    end = Date.parse(session.started_at) + BASELINE_MAX_MS;
  } else {
    // Holds until the planned end even after a fail.
    end = Date.parse(session.block_until ?? session.ends_at);
  }
  return end > serverNow ? end : null;
}

/** When the messaging window closes (server ms), or null if it is not open. */
export function windowEnd(state, serverNow) {
  const end = Date.parse(state?.program?.window_ends_at ?? "");
  return end > serverNow ? end : null;
}

/** Which lists are blocked right now. A session blocks everything, window or not. */
export function activeLists(state, serverNow) {
  if (!state) return new Set();
  if (blockEnd(state.session, serverNow) !== null) return new Set(["scroll", "messaging", "focus"]);
  if (!state.program) return new Set();
  return windowEnd(state, serverNow) ? new Set(["scroll"]) : new Set(["scroll", "messaging"]);
}

/** Next moment the answer above can change by itself, or null. */
export function nextEdge(state, serverNow) {
  const ends = [blockEnd(state?.session, serverNow), windowEnd(state, serverNow)].filter((t) => t !== null);
  return ends.length ? Math.min(...ends) : null;
}

/** "Program day 6. 5 clean days banked. 9 to go." */
export function programLine(p) {
  return `Program day ${p.day}. ${p.banked} clean day${p.banked === 1 ? "" : "s"} banked. ${p.length - p.banked} to go.`;
}

/** Least specific first: longer host wins, then longer path. */
export function bySpecificity(entries) {
  return [...entries].sort((a, b) => a.host.length - b.host.length || a.path.length - b.path.length);
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

/** Matches the host and its subdomains, and the path as a whole segment. */
export function entryRegex({ host, path }) {
  return `^https?://(?:[^/?#]*\\.)?${escapeRe(host)}\\.?(?::[0-9]+)?${escapeRe(path)}(?:[/?#].*)?$`;
}

/** The entry that governs a URL: the most specific match, or null. */
export function matchEntry(entries, url) {
  let hit = null;
  for (const e of bySpecificity(entries)) if (new RegExp(entryRegex(e), "i").test(url)) hit = e;
  return hit;
}

export function isBlocked(state, url, serverNow) {
  const on = activeLists(state, serverNow);
  if (on.size === 0) return false;
  const e = matchEntry(state.lists, url);
  return e !== null && on.has(e.list);
}

/**
 * declarativeNetRequest rules for the active lists. More specific entries get
 * higher priority; one on an inactive list becomes an allow rule, so
 * instagram.com/direct can be open while the rest of instagram.com is not.
 */
export function toRules(entries, on, blockPage) {
  if (on.size === 0) return [];
  return bySpecificity(entries).map((e, i) => ({
    id: i + 1,
    priority: i + 1,
    action: on.has(e.list)
      ? { type: "redirect", redirect: { regexSubstitution: `${blockPage}#\\0` } }
      : { type: "allow" },
    condition: { regexFilter: entryRegex(e), isUrlFilterCaseSensitive: false, resourceTypes: ["main_frame"] },
  }));
}

/** 754000 -> "12:34" */
export function clock(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}
