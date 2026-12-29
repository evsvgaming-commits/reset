import { createClient } from "@/lib/supabase/server";

const UUID = /^[0-9a-f-]{36}$/;

// The browser opens this when the extension is removed. Public: the key in the URL is the proof.
export default async function UninstalledPage({ searchParams }: PageProps<"/ext/uninstalled">) {
  const { d, k } = await searchParams;
  if (typeof d === "string" && UUID.test(d) && typeof k === "string") {
    const supabase = await createClient();
    await supabase.rpc("ext_uninstalled", { p_device_id: d, p_key: k });
  }
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-4">
      <p className="mb-8 font-bold tracking-[0.2em]">RESET</p>
      <h1 className="text-3xl font-bold">Blocker removed. Logged.</h1>
      <p className="mt-3 text-muted">Sessions on this computer cannot start until it is installed and paired again.</p>
    </main>
  );
}
