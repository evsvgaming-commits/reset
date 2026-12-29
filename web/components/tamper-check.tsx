"use client";

import { useEffect, useState } from "react";
import { reportBlockerMissing } from "@/app/(app)/actions";
import { pingBlocker } from "@/lib/blocker";

const KEY = "reset-device";
const TRIES = 3;

function read(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

/**
 * Asks the extension if it is there on every load. Only a browser where it has
 * answered before is held to it, so a school or borrowed computer is not a slip.
 */
export function TamperCheck() {
  const [off, setOff] = useState(false);

  useEffect(() => {
    let live = true;
    let checking = false;
    const check = async () => {
      if (checking || document.visibilityState !== "visible") return;
      checking = true;
      try {
        for (let i = 0; i < TRIES; i++) {
          const a = await pingBlocker();
          if (!live || document.visibilityState !== "visible") return;
          if (a?.deviceId) {
            try {
              localStorage.setItem(KEY, a.deviceId);
            } catch {}
            setOff(false);
            return;
          }
        }
        const known = read();
        if (!known) return;
        const inProgram = await reportBlockerMissing(known);
        if (live) setOff(inProgram);
      } finally {
        checking = false;
      }
    };
    check();
    document.addEventListener("visibilitychange", check);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", check);
    };
  }, []);

  if (!off) return null;
  return (
    <p role="alert" className="mb-6 bg-accent px-4 py-3 font-bold text-on-accent">
      Blocker is off. Slip logged. Turn it back on: every day it stays off is another slip.
    </p>
  );
}
