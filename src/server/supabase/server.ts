import "server-only";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { requirePublicEnv } from "@/lib/env";
import { mcpConfig } from "@/server/mcp/config";
import { agentToken } from "./agent-context";

/**
 * Per-request Supabase client acting AS the signed-in user (publishable key + session cookie).
 * All queries are subject to RLS. Use this for everything except narrowly-scoped admin tasks.
 */
type CookieStore = Awaited<ReturnType<typeof cookies>>;
const cookieClient = (url: string, key: string, cookieStore: CookieStore) =>
  createServerClient(url, key, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (toSet) => {
        try {
          for (const { name, value, options } of toSet) cookieStore.set(name, value, options);
        } catch {
          // Called from a Server Component: cookies are read-only there. proxy.ts refreshes sessions.
        }
      },
    },
  });
type ServerClient = ReturnType<typeof cookieClient>;

export async function createSupabaseServerClient(): Promise<ServerClient> {
  const env = requirePublicEnv();
  // Inside an MCP request (D-081): act as the agent's resident with its own token. The gateway header lets the
  // database accept the writes this server makes after the resident confirms; agents never get the key.
  const agent = agentToken();
  if (agent)
    return createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
      global: { headers: { Authorization: `Bearer ${agent}`, "x-ooo-gateway": mcpConfig().gatewayKey } },
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    }) as unknown as ServerClient;
  return cookieClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, await cookies());
}
