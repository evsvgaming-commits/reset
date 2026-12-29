"use client";

import { useEffect } from "react";
import { pingBlocker } from "@/lib/blocker";

/** Tells the extension to fetch the latest state now instead of at its next check-in. */
export function SyncBlocker({ on }: { on: string }) {
  useEffect(() => {
    pingBlocker({ sync: true });
  }, [on]);
  return null;
}
