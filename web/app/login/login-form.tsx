"use client";

import { useActionState } from "react";
import { signIn, signUp, type LoginState } from "./actions";

const input = "w-full border border-line bg-bg px-3 py-3 text-fg focus:border-fg";

export function LoginForm({ mode }: { mode: "signin" | "signup" }) {
  const [state, action, pending] = useActionState<LoginState, FormData>(mode === "signup" ? signUp : signIn, {});
  return (
    <form action={action} className="flex flex-col gap-4">
      <label className="flex flex-col gap-1">
        <span className="text-sm text-muted">Email</span>
        <input name="email" type="email" autoComplete="email" required defaultValue={state.email} className={input} />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-sm text-muted">Password</span>
        <input
          name="password"
          type="password"
          autoComplete={mode === "signup" ? "new-password" : "current-password"}
          minLength={mode === "signup" ? 10 : undefined}
          required
          className={input}
        />
      </label>
      <button type="submit" disabled={pending} className="bg-accent py-3 font-bold text-on-accent disabled:opacity-60">
        {pending ? "..." : mode === "signup" ? "Create the account" : "Sign in"}
      </button>
      {state.error && <p role="alert" className="text-sm text-accent">{state.error}</p>}
      {state.notice && <p className="text-sm">{state.notice}</p>}
    </form>
  );
}
