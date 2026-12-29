// Hides Shorts shelves and links while Shorts are blocked. Regular YouTube stays.
const style = document.createElement("style");
style.textContent = `
  ytd-reel-shelf-renderer,
  ytd-rich-shelf-renderer[is-shorts],
  ytd-rich-section-renderer:has([is-shorts]),
  grid-shelf-view-model:has(a[href^="/shorts"]),
  ytd-video-renderer:has(a[href^="/shorts"]),
  ytd-rich-item-renderer:has(a[href^="/shorts"]),
  ytd-guide-entry-renderer:has(a[title="Shorts"]),
  ytd-mini-guide-entry-renderer[aria-label="Shorts"],
  yt-tab-shape[tab-title="Shorts"],
  ytm-reel-shelf-renderer,
  ytm-pivot-bar-item-renderer:has(.pivot-shorts) { display: none !important; }
`;
const set = (on) => (on ? document.documentElement.append(style) : style.remove());
chrome.storage.local.get("hideShorts").then((r) => set(r.hideShorts));
chrome.storage.onChanged.addListener((c) => c.hideShorts && set(c.hideShorts.newValue));
