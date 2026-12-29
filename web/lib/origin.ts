import "server-only";
import { headers } from "next/headers";

/** Phones run sessions as a plain timer. Everything else needs the blocker. */
export async function requestOrigin(): Promise<"phone" | "desktop"> {
  const ua = (await headers()).get("user-agent") ?? "";
  return /Mobi|Android|iPhone|iPad|iPod/i.test(ua) ? "phone" : "desktop";
}
