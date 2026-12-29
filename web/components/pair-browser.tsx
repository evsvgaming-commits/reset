"use client";

import { useState, useTransition } from "react";
import { createPairingCode } from "@/app/(app)/actions";

export function PairBrowser() {
  const [code, setCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function make() {
    setError(null);
    start(async () => {
      const r = await createPairingCode();
      if (r.code) setCode(r.code);
      else setError(r.error ?? "Could not save. Try again.");
    });
  }

  return (
    <div className="mt-3">
      {code && (
        <div className="mb-3">
          <p className="font-mono text-4xl font-bold tracking-widest">
            {code.slice(0, 4)}-{code.slice(4)}
          </p>
          <p className="mt-1 text-sm text-muted">Type it into the Reset extension. Valid 10 minutes, one use.</p>
        </div>
      )}
      <button type="button" onClick={make} disabled={pending} className="border border-fg px-4 py-3 font-semibold disabled:opacity-60">
        {code ? "New code" : "Pair a browser"}
      </button>
      {error && <p role="alert" className="mt-2 text-sm text-accent">{error}</p>}
    </div>
  );
}
