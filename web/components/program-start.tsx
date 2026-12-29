"use client";

import { useState } from "react";
import { startProgram } from "@/app/(app)/actions";
import { PROGRAM_LENGTHS } from "@/lib/domain/program";
import { ConfirmButton } from "./confirm-button";

export function ProgramStart() {
  const [days, setDays] = useState<number>(14);
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-3 gap-2" role="group" aria-label="Clean days">
        {PROGRAM_LENGTHS.map((n) => (
          <button
            key={n}
            type="button"
            aria-pressed={days === n}
            onClick={() => setDays(n)}
            className={`border py-4 text-lg ${days === n ? "border-fg bg-fg font-bold text-bg" : "border-line"}`}
          >
            {n} days
          </button>
        ))}
      </div>
      <ConfirmButton
        label={`Start ${days} days`}
        warning={`Blocking starts now and holds all day, every day, until ${days} days are clean. Everything above locks. You can tighten it, not loosen it.`}
        confirm="Lock it in"
        action={() => startProgram(days)}
      />
    </div>
  );
}
