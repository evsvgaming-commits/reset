// Asks the browser extension if it is there. See extension/content/app-bridge.js.

export interface BlockerAnswer {
  deviceId: string | null; // null: installed but not paired
  version: string;
}

/** Resolves to null when nothing answers. `sync` also makes it fetch the latest state first. */
export function pingBlocker({ sync = false }: { sync?: boolean } = {}): Promise<BlockerAnswer | null> {
  return new Promise((resolve) => {
    const nonce = crypto.randomUUID();
    const done = (a: BlockerAnswer | null) => {
      clearTimeout(timer);
      window.removeEventListener("message", onMessage);
      resolve(a);
    };
    const onMessage = (e: MessageEvent) => {
      if (e.source !== window || e.data?.resetExt !== "pong" || e.data.nonce !== nonce) return;
      done({ deviceId: e.data.deviceId, version: e.data.version });
    };
    const timer = setTimeout(() => done(null), sync ? 8000 : 3000);
    window.addEventListener("message", onMessage);
    window.postMessage({ resetApp: "ping", nonce, sync }, window.location.origin);
  });
}
