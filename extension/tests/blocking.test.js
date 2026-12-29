import { test } from "node:test";
import assert from "node:assert/strict";
import { activeLists, blockEnd, clock, isBlocked, matchEntry, nextEdge, programLine, toRules } from "../lib/blocking.js";

const lists = [
  { list: "scroll", host: "instagram.com", path: "" },
  { list: "messaging", host: "instagram.com", path: "/direct" },
  { list: "scroll", host: "tiktok.com", path: "" },
  { list: "scroll", host: "youtube.com", path: "/shorts" },
  { list: "focus", host: "youtube.com", path: "" },
  { list: "messaging", host: "web.whatsapp.com", path: "" },
];
const T0 = Date.parse("2026-12-01T15:00:00Z");
const min = (n) => T0 + n * 60_000;
const iso = (ms) => new Date(ms).toISOString();
const ladder = (status) => ({ kind: "ladder", status, started_at: iso(T0), ends_at: iso(min(25)), block_until: iso(min(25)) });

test("most specific entry governs", () => {
  const list = (u) => matchEntry(lists, u)?.list ?? null;
  assert.equal(list("https://www.instagram.com/"), "scroll");
  assert.equal(list("https://www.instagram.com/reels/abc"), "scroll");
  assert.equal(list("https://www.instagram.com/direct/inbox/"), "messaging");
  assert.equal(list("https://www.instagram.com/direct"), "messaging");
  assert.equal(list("https://www.instagram.com/directory"), "scroll");
  assert.equal(list("https://www.youtube.com/shorts/xyz"), "scroll");
  assert.equal(list("https://www.youtube.com/watch?v=1"), "focus");
  assert.equal(list("https://m.tiktok.com/@x"), "scroll");
});

test("look-alike hosts and URLs in query strings are not matched", () => {
  assert.equal(matchEntry(lists, "https://notinstagram.com/"), null);
  assert.equal(matchEntry(lists, "https://instagram.com.evil.io/"), null);
  assert.equal(matchEntry(lists, "https://www.google.com/search?q=https://instagram.com/"), null);
  assert.equal(matchEntry(lists, "https://faq.whatsapp.com/"), null);
});

test("a running session blocks everything until its planned end", () => {
  const state = { lists, session: ladder("running") };
  assert.equal(isBlocked(state, "https://www.youtube.com/watch?v=1", min(1)), true);
  assert.equal(isBlocked(state, "https://web.whatsapp.com/", min(24)), true);
  assert.equal(isBlocked(state, "https://web.whatsapp.com/", min(25)), false);
  assert.equal(isBlocked(state, "https://en.wikipedia.org/", min(1)), false);
});

test("a failed session keeps blocking until the planned end", () => {
  assert.equal(blockEnd(ladder("failed"), min(10)), min(25));
  assert.equal(blockEnd(ladder("failed"), min(26)), null);
});

test("a baseline blocks while running, for at most 3 hours", () => {
  const b = { kind: "baseline", status: "running", started_at: iso(T0), ends_at: null, block_until: null };
  assert.equal(activeLists({ lists, session: b }, min(100)).size, 3);
  assert.equal(activeLists({ lists, session: b }, min(181)).size, 0);
  assert.equal(activeLists({ lists, session: { ...b, status: "clean" } }, min(1)).size, 0);
});

test("nothing running, nothing blocked, no rules", () => {
  assert.equal(isBlocked({ lists, session: null }, "https://www.tiktok.com/", T0), false);
  assert.equal(isBlocked(null, "https://www.tiktok.com/", T0), false);
  assert.deepEqual(toRules(lists, new Set(), "x"), []);
});

test("rules: specific beats general, inactive lists become allow", () => {
  const rules = toRules(lists, new Set(["scroll"]), "chrome-extension://id/block/block.html");
  const find = (u) => rules.filter((r) => new RegExp(r.condition.regexFilter, "i").test(u)).sort((a, b) => b.priority - a.priority)[0];
  assert.equal(find("https://www.instagram.com/reels/").action.type, "redirect");
  assert.equal(find("https://www.instagram.com/direct/inbox").action.type, "allow");
  assert.equal(find("https://www.youtube.com/shorts/1").action.type, "redirect");
  assert.equal(find("https://www.youtube.com/watch?v=1").action.type, "allow");
  assert.equal(new Set(rules.map((r) => r.id)).size, rules.length);
});

test("a program blocks scroll and messaging all day, not regular YouTube", () => {
  const state = { lists, session: null, program: { day: 6, length: 14, banked: 5, window_ends_at: null } };
  const b = (u) => isBlocked(state, u, T0);
  assert.equal(b("https://www.instagram.com/"), true);
  assert.equal(b("https://www.youtube.com/shorts/x"), true);
  assert.equal(b("https://www.youtube.com/watch?v=1"), false);
  assert.equal(b("https://web.whatsapp.com/"), true);
  assert.equal(nextEdge(state, T0), null);
  assert.equal(programLine(state.program), "Program day 6. 5 clean days banked. 9 to go.");
});

test("the messaging window opens messaging only, and closes on time", () => {
  const state = { lists, session: null, program: { day: 1, length: 7, banked: 0, window_ends_at: iso(min(30)) } };
  assert.equal(isBlocked(state, "https://www.instagram.com/direct/inbox", min(29)), false);
  assert.equal(isBlocked(state, "https://www.instagram.com/", min(29)), true);
  assert.equal(isBlocked(state, "https://www.instagram.com/direct/inbox", min(30)), true);
  assert.equal(nextEdge(state, min(1)), min(30));
});

test("a session overrides an open messaging window", () => {
  const state = { lists, session: ladder("running"), program: { day: 1, length: 7, banked: 0, window_ends_at: iso(min(30)) } };
  assert.equal(isBlocked(state, "https://web.whatsapp.com/", min(24)), true);
  assert.equal(isBlocked(state, "https://web.whatsapp.com/", min(26)), false);
  assert.equal(isBlocked(state, "https://www.tiktok.com/", min(26)), true);
  assert.equal(nextEdge(state, min(1)), min(25));
});

test("clock", () => {
  assert.equal(clock(754_000), "12:34");
  assert.equal(clock(90 * 60_000), "90:00");
  assert.equal(clock(-5), "00:00");
});
