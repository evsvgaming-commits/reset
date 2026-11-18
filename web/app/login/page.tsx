import { createClient } from "@/lib/supabase/server";
import { LoginForm } from "./login-form";

export default async function LoginPage() {
  const supabase = await createClient();
  const { data: open } = await supabase.rpc("signup_open");
  const mode = open === true ? "signup" : "signin";

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center px-4">
      <p className="mb-8 font-bold tracking-[0.2em]">RESET</p>
      <h1 className="mb-2 text-2xl font-bold">{mode === "signup" ? "Create the account" : "Sign in"}</h1>
      <p className="mb-6 text-sm text-muted">
        {mode === "signup"
          ? "One account. Sign-ups close as soon as it exists."
          : "Single user. Sign-ups are closed."}
      </p>
      <LoginForm mode={mode} />
    </main>
  );
}
