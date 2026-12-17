import { timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { createClaySearch } from "../server/market/clay.ts";
import { runMarketCycle } from "../server/market/sync.ts";
import { createSupabaseMarketStore } from "../server/market/store.ts";

export const config = { maxDuration: 300 };
type Request = { method?: string; headers: Record<string, string | string[] | undefined> };
type Response = { setHeader(name: string, value: string): void; status(code: number): Response; json(body: unknown): void };
type Deps = { createClient: typeof createClient; fetch?: typeof fetch; now?: () => Date; runMarketCycle?: typeof runMarketCycle };

function sameSecret(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function createMarketCronHandler(deps: Deps = { createClient }) {
  return async function handler(req: Request, res: Response) {
    res.setHeader("Cache-Control", "no-store");
    // Vercel cron invokes with GET.
    if (req.method !== "GET") { res.setHeader("Allow", "GET"); return res.status(405).json({ error: "Use GET." }); }
    const secret = process.env.CRON_SECRET || "";
    const given = req.headers.authorization;
    if (!secret || typeof given !== "string" || !sameSecret(given, `Bearer ${secret}`)) return res.status(401).json({ error: "Unauthorized." });
    const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const apiKey = process.env.CLAY_PUBLIC_API_KEY;
    if (!url || !key || !apiKey) return res.status(503).json({ error: "The account map is not configured." });
    try {
      const { search } = createClaySearch({ apiKey, fetch: deps.fetch });
      const store = createSupabaseMarketStore(deps.createClient(url, key));
      return res.status(200).json(await (deps.runMarketCycle ?? runMarketCycle)({ store, search, now: deps.now ?? (() => new Date()) }));
    } catch (error) {
      console.error("Account map cron failed:", error);
      return res.status(502).json({ error: "The account map refresh failed." });
    }
  };
}
export default createMarketCronHandler();
