"use client";

import { useState } from "react";
import { RuleForm } from "./rule-form";

export function NewRule() {
  const [open, setOpen] = useState(false);
  return (
    <div className="py-4">
      <button type="button" onClick={() => setOpen((o) => !o)} className="text-sm underline underline-offset-4">
        {open ? "Close" : "Add a rule"}
      </button>
      {open && <RuleForm onDone={() => setOpen(false)} />}
    </div>
  );
}
