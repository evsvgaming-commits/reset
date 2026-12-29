import { blockEnd, clock, programLine } from "../lib/blocking.js";

const $ = (id) => document.getElementById(id);
const DELAY_S = 90;
const TAGS = { homework: "Homework", sat: "SAT", business: "Business", reading: "Reading", other: "Focus" };
const TRIGGERS = [
  ["bored", "Bored"], ["stuck", "Stuck"], ["tired", "Tired"],
  ["avoiding", "Avoiding something"], ["notification", "Notification"], ["habit", "Habit"],
];

const url = location.hash.slice(1);
const swept = new URLSearchParams(location.search).has("sweep");
// Reloading or going back to this page is not a new attempt.
const fresh = performance.getEntriesByType("navigation")[0]?.type === "navigate";

const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return "This site"; } };

function status(state, stillBlocked) {
  const now = () => Date.now() + (state?.offset ?? 0);
  const s = state?.session;
  const end = blockEnd(s, now());
  if (!stillBlocked) {
    $("what").textContent = "Nothing is blocked now.";
    return;
  }
  if (state.program) {
    $("program").hidden = false;
    $("program").textContent = programLine(state.program);
  }
  if (!end) {
    $("what").textContent = "Blocked all day.";
    return;
  }
  if (s.status === "failed") {
    $("what").textContent = "Session failed. Blocking holds until the planned end.";
  } else {
    $("what").textContent = s.kind === "baseline" ? `${TAGS[s.tag]} baseline is running. Get back to it.` : `${TAGS[s.tag]} session. Get back to it.`;
  }
  $("time").hidden = false;
  const tick = () => {
    const left = end - now();
    if (left <= 0) {
      $("time").hidden = true;
      $("what").textContent = state.program ? "Session over. Still blocked by the program." : "Session over.";
      return clearInterval(timer);
    }
    $("time").textContent = s.kind === "baseline" ? clock(now() - Date.parse(s.started_at)) : clock(left);
  };
  const timer = setInterval(tick, 500);
  tick();
}

function attempts({ result, logged, state }) {
  if (!logged) return ($("attempts").textContent = "No connection. Attempt not logged.");
  if (!result || state?.session?.kind !== "ladder") return;
  if (result.failed) $("attempts").textContent = "Attempt 3 of 3. Session failed.";
  else if (state.session.status === "running" && result.hits)
    $("attempts").textContent = `Attempt ${result.hits} of 3. ${result.hits === 2 ? "One more fails the session." : "Three fails the session."}`;
}

// Trigger, 90-second delay, replacement, result. Same flow as /urge in the app.
function urgeFlow(urgeId, replacements) {
  const flow = $("flow");
  const picked = {};
  flow.hidden = false;
  const step = (title, ...kids) => {
    flow.replaceChildren(el("h2", { textContent: title }), ...kids);
  };
  const choices = (items, cls, onPick) =>
    el("div", { className: `grid ${cls}` }, ...items.map(([value, label]) =>
      el("button", { type: "button", textContent: label, onclick: () => onPick(value) })));

  const trigger = () => step("What set it off?", choices(TRIGGERS, "two", (v) => { picked.trigger = v; delay(); }));

  const delay = () => {
    const until = Date.now() + DELAY_S * 1000;
    const count = el("p", { className: "count mono" });
    step("Wait 90 seconds. Breathe with the circle.", el("div", { className: "pacer" }, el("div", { className: "ring" }), count));
    const t = setInterval(tick, 250);
    function tick() {
      const left = until - Date.now();
      count.textContent = Math.max(0, Math.ceil(left / 1000));
      if (left <= 0) { clearInterval(t); replace(); }
    }
    tick();
  };

  const replace = () => step("Do this instead.", choices(replacements.map((r) => [r, r]), "", (v) => { picked.replacement = v; result(); }));

  const result = () => step(`${picked.replacement}. Then log it.`,
    choices([["beat", "Beat it"], ["gave_in", "Gave in"]], "two", async (v) => {
      const r = await chrome.runtime.sendMessage({ type: "finishUrge", urgeId, ...picked, result: v });
      step(r?.error ? "Not saved. No connection." : v === "beat" ? "Logged. Beat it." : "Slip logged. Streak: 0.",
        el("p", { className: "muted", textContent: v === "beat" ? "Close this tab. Go back to work." : "Still blocked. Debrief in the Reset app." }));
    }));

  trigger();
}

$("site").textContent = `Blocked. ${hostOf(url)}`;
const r = await chrome.runtime.sendMessage({ type: "blocked", url, report: fresh && !swept });
status(r.state, r.stillBlocked);
attempts(r);
if (r.result?.urge_id) urgeFlow(r.result.urge_id, r.state?.replacements ?? ["Water"]);
