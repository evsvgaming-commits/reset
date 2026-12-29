import { blockEnd, clock } from "../lib/blocking.js";

const $ = (id) => document.getElementById(id);
const TAGS = { homework: "Homework", sat: "SAT", business: "Business", reading: "Reading", other: "Other" };
const line = (text, cls = "") => Object.assign(document.createElement("p"), { textContent: text, className: cls });

async function show() {
  const s = await chrome.runtime.sendMessage({ type: "status" });
  $("pair").hidden = s.paired;
  $("status").hidden = !s.paired;
  $("incognito").hidden = !s.paired || s.incognito;
  if (!s.paired) return $("code").focus();

  const now = () => Date.now() + (s.state?.offset ?? 0);
  const draw = () => {
    const ses = s.state?.session;
    const end = blockEnd(ses, now());
    if (!end) return $("status").replaceChildren(line("Paired. Nothing blocked."));
    $("status").replaceChildren(
      line(ses.status === "failed" ? "Session failed. Still blocking." : `${TAGS[ses.tag]} session. Blocking.`),
      line(ses.kind === "baseline" ? "Baseline. Counting up." : `${clock(end - now())} left.`, "mono"),
      line(ses.status === "running" && ses.kind === "ladder" ? `Attempts: ${ses.blocked_hits} of 3.` : "", "muted"),
    );
  };
  draw();
  setInterval(draw, 1000);
  if (s.syncedAt && Date.now() - s.syncedAt > 120_000) $("error").textContent = "No connection. Blocking on the last known state.";
}

$("pair").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("error").textContent = "";
  const r = await chrome.runtime.sendMessage({ type: "pair", code: $("code").value });
  if (r.error) $("error").textContent = r.error;
  else show();
});

show();
