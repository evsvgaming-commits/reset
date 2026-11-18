"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export type LoginState = { error?: string; notice?: string; email?: string };

function creds(form: FormData) {
  return { email: String(form.get("email") ?? "").trim(), password: String(form.get("password") ?? "") };
}

export async function signIn(_prev: LoginState, form: FormData): Promise<LoginState> {
  const c = creds(form);
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(c);
  if (error) {
    return {
      email: c.email,
      error: error.code === "email_not_confirmed" ? "Email not confirmed. Use the link sent to you." : "Wrong email or password.",
    };
  }
  redirect("/");
}

export async function signUp(_prev: LoginState, form: FormData): Promise<LoginState> {
  const { email, password } = creds(form);
  if (password.length < 10) return { email, error: "Password: 10 characters minimum." };
  const supabase = await createClient();
  const h = await headers();
  const origin = h.get("origin") ?? `https://${h.get("host")}`;
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { emailRedirectTo: `${origin}/auth/callback` },
  });
  if (error) {
    return { email, error: /closed|not allowed|disabled/i.test(error.message) ? "Sign-ups are closed." : error.message };
  }
  if (data.session) redirect("/");
  return { email, notice: "Account created. Confirm the email link, then sign in." };
}
