import "server-only";
import { headers } from "next/headers";

/** This site's own address as the visitor typed it, for links and QR codes. */
export async function siteOrigin(): Promise<string> {
  const list = await headers();
  const host = list.get("x-forwarded-host") ?? list.get("host") ?? "localhost:3000";
  const local = /^(localhost|127\.|192\.168\.|10\.)/.test(host);
  const proto = list.get("x-forwarded-proto")?.split(",")[0] ?? (local ? "http" : "https");
  return `${proto}://${host}`;
}
