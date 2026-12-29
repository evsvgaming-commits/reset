import { SUPABASE_KEY, SUPABASE_URL } from "./config.js";
import { activeLists, isBlocked, nextEdge, toRules } from "./lib/blocking.js";

// The service worker sleeps after ~30 s. Everything it needs is in
// chrome.storage.local, the redirect rules persist on their own, and alarms
// and navigation events wake it up.

const BLOCK_PAGE = chrome.runtime.getURL("block/block.html");
const store = chrome.storage.local;

async function rpc(fn, args) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { apikey: SUPABASE_KEY, "Content-Type": "application/json" },
    body: JSON.stringify(args),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw Object.assign(new Error(body?.message ?? "No connection."), { code: body?.code });
  return body;
}

const serverNow = (state) => Date.now() + (state?.offset ?? 0);

// ------------------------------------------------------------ sync

let syncing = null;

/** Check in and refresh the state. Offline: keep blocking on the last state. */
function sync() {
  syncing ??= doSync().finally(() => (syncing = null));
  return syncing;
}

async function doSync() {
  const { token } = await store.get("token");
  if (token) {
    try {
      const incognito = await chrome.extension.isAllowedIncognitoAccess();
      const s = await rpc("ext_state", {
        p_token: token,
        p_incognito: incognito,
        p_version: chrome.runtime.getManifest().version,
      });
      const state = {
        offset: Date.parse(s.now) - Date.now(),
        lists: s.lists, session: s.session, program: s.program ?? null, replacements: s.replacements,
      };
      await store.set({ state, syncedAt: Date.now() });
    } catch (e) {
      // Removed in Settings: this browser is no longer paired.
      if (e.code === "28000") await store.remove(["token", "deviceId", "uninstallKey", "state", "syncedAt"]);
    }
  }
  await apply();
}

/** Make the rules match the state, and close anything already open. */
async function apply() {
  const { state } = await store.get("state");
  const on = activeLists(state, serverNow(state));
  const old = await chrome.declarativeNetRequest.getDynamicRules();
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: old.map((r) => r.id),
    addRules: toRules(state?.lists ?? [], on, BLOCK_PAGE),
  });
  await store.set({ hideShorts: on.has("scroll") });
  await chrome.action.setBadgeBackgroundColor({ color: "#ffb000" });
  await chrome.action.setBadgeText({ text: on.size ? "ON" : "" });

  const edge = nextEdge(state, serverNow(state));
  if (edge) chrome.alarms.create("edge", { when: edge - state.offset + 500 });
  if (on.size) {
    // Tabs that were open before blocking started. Not counted as attempts.
    for (const tab of await chrome.tabs.query({})) {
      if (tab.url && isBlocked(state, tab.url, serverNow(state))) {
        chrome.tabs.update(tab.id, { url: `${BLOCK_PAGE}?sweep=1#${tab.url}` }).catch(() => {});
      }
    }
  }
}

// ------------------------------------------------------------ navigation

// Shorts and Reels change the URL without a page load, and sites with their
// own service worker can load without a network request. Neither reaches the
// redirect rules, so check every navigation here too.
async function onNavigate({ tabId, frameId, url }) {
  if (frameId !== 0 || !/^https?:/.test(url)) return;
  const { state } = await store.get("state");
  if (isBlocked(state, url, serverNow(state))) {
    chrome.tabs.update(tabId, { url: `${BLOCK_PAGE}#${url}` }).catch(() => {});
  }
}
chrome.webNavigation.onCommitted.addListener(onNavigate);
chrome.webNavigation.onHistoryStateUpdated.addListener(onNavigate);

// ------------------------------------------------------------ pairing and messages

async function setUninstallUrl() {
  const { appOrigin, deviceId, uninstallKey } = await store.get(["appOrigin", "deviceId", "uninstallKey"]);
  if (appOrigin && deviceId && uninstallKey) {
    await chrome.runtime.setUninstallURL(`${appOrigin}/ext/uninstalled?d=${deviceId}&k=${uninstallKey}`);
  }
}

async function pair(code) {
  const name = /Edg\//.test(navigator.userAgent) ? "Edge" : "Chrome";
  const r = await rpc("ext_pair", { p_code: code, p_name: name });
  await store.set({ token: r.token, deviceId: r.device_id, uninstallKey: r.uninstall_key });
  await setUninstallUrl();
  await sync();
}

const handlers = {
  // The web app asking "are you there". The answer proves the worker runs.
  async ping({ sync: wantSync }, sender) {
    const origin = sender.origin ?? new URL(sender.url).origin;
    const { appOrigin } = await store.get("appOrigin");
    if (origin !== appOrigin) {
      await store.set({ appOrigin: origin });
      await setUninstallUrl();
    }
    if (wantSync) await sync();
    const { deviceId } = await store.get("deviceId");
    return { deviceId: deviceId ?? null, version: chrome.runtime.getManifest().version };
  },

  async pair({ code }) {
    await pair(code);
    return { ok: true };
  },

  async status() {
    await sync();
    const { token, state, syncedAt } = await store.get(["token", "state", "syncedAt"]);
    return {
      paired: !!token,
      state: state ?? null,
      syncedAt: syncedAt ?? null,
      incognito: await chrome.extension.isAllowedIncognitoAccess(),
    };
  },

  // The block page opened.
  async blocked({ url, report }) {
    const { token } = await store.get("token");
    let result = null;
    let logged = !report;
    if (report && token) {
      try {
        result = await rpc("ext_report_block", { p_token: token, p_url: url });
        logged = true;
      } catch {
        logged = false;
      }
    }
    await sync();
    const { state } = await store.get("state");
    return { result, logged, state, stillBlocked: isBlocked(state, url, serverNow(state)) };
  },

  async finishUrge({ urgeId, trigger, replacement, result }) {
    const { token } = await store.get("token");
    await rpc("ext_finish_urge", {
      p_token: token, p_urge_id: urgeId, p_trigger: trigger, p_replacement: replacement, p_result: result,
    });
    return { ok: true };
  },
};

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  const h = handlers[msg?.type];
  // Web pages only reach this through our content script, and only for ping.
  if (!h || (sender.tab && !sender.url?.startsWith(chrome.runtime.getURL("")) && msg.type !== "ping")) return;
  h(msg, sender).then(reply, (e) => reply({ error: e.message }));
  return true;
});

// ------------------------------------------------------------ wake-ups

chrome.alarms.onAlarm.addListener(() => void sync());

async function start() {
  if (!(await chrome.alarms.get("sync"))) await chrome.alarms.create("sync", { periodInMinutes: 0.5 });
  await sync();
}
chrome.runtime.onStartup.addListener(start);
chrome.runtime.onInstalled.addListener(async () => {
  await start();
  // App tabs opened before an install or reload have no live bridge yet.
  for (const tab of await chrome.tabs.query({ url: ["https://*.vercel.app/*", "http://localhost/*"] })) {
    chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["content/app-bridge.js"] }).catch(() => {});
  }
});
