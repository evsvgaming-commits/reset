// Passes "are you there" from the Reset web app to the extension. Answers only
// on pages that carry the Reset marker. If the extension is off, the message
// throws and the page gets no answer.
(() => {
  window.addEventListener("message", async (e) => {
    if (e.source !== window || e.data?.resetApp !== "ping") return;
    if (!document.querySelector('meta[name="reset-app"]')) return;
    try {
      const r = await chrome.runtime.sendMessage({ type: "ping", sync: !!e.data.sync });
      if (r && !r.error) window.postMessage({ resetExt: "pong", nonce: e.data.nonce, ...r }, location.origin);
    } catch {
      // Extension disabled, removed or reloaded.
    }
  });
})();
