import Link from "next/link";
import { TamperCheck } from "@/components/tamper-check";
import { requestOrigin } from "@/lib/origin";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))]">
      <header className="mb-6 flex items-center justify-between text-base">
        <Link href="/" className="font-bold tracking-[0.2em]">
          RESET
        </Link>
        <nav className="flex gap-4 text-sm text-muted">
          <Link href="/" className="hover:text-fg">Today</Link>
          <Link href="/program" className="hover:text-fg">Program</Link>
          <Link href="/stats" className="hover:text-fg">Stats</Link>
          <Link href="/settings" className="hover:text-fg">Settings</Link>
        </nav>
      </header>
      {(await requestOrigin()) === "desktop" && <TamperCheck />}
      <main className="flex flex-1 flex-col">{children}</main>
    </div>
  );
}
