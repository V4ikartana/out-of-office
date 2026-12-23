import "server-only";
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";
import { requirePublicEnv } from "@/lib/env";
import type { Member } from "@/server/auth";
import { createSupabaseServerClient } from "@/server/supabase/server";

/**
 * Checks the bearer token an AI agent sends to `/api/mcp` (D-081). Supabase's OAuth server issues it: a normal
 * Supabase user JWT plus a `client_id` claim naming the agent app. A resident's own session token (no
 * `client_id`) is refused here, so the MCP server only ever acts for a connected agent.
 */
export type AgentAuth =
  | { ok: true; userId: string; clientId: string; token: string }
  | { ok: false; reason: "missing" | "invalid" | "not_agent" };

let remote: JWTVerifyGetKey | null = null;
const defaults = () => {
  const url = requirePublicEnv().NEXT_PUBLIC_SUPABASE_URL;
  remote ??= createRemoteJWKSet(new URL(`${url}/auth/v1/.well-known/jwks.json`));
  return { issuer: `${url}/auth/v1`, keys: remote };
};

export async function verifyAgentToken(
  header: string | null,
  opts: { issuer: string; keys: JWTVerifyGetKey } = defaults(),
): Promise<AgentAuth> {
  const m = header?.match(/^Bearer ([A-Za-z0-9._~+/=-]{20,4096})$/);
  if (!m) return { ok: false, reason: "missing" };
  try {
    const { payload } = await jwtVerify(m[1], opts.keys, { issuer: opts.issuer, audience: "authenticated", clockTolerance: 30 });
    if (payload.role !== "authenticated" || typeof payload.sub !== "string") return { ok: false, reason: "invalid" };
    const clientId = typeof payload.client_id === "string" ? payload.client_id : "";
    if (!clientId) return { ok: false, reason: "not_agent" };
    return { ok: true, userId: payload.sub, clientId, token: m[1] };
  } catch {
    return { ok: false, reason: "invalid" };
  }
}

/**
 * Whether the resident still has this app connected. An access token stays validly signed for up to an hour after
 * Disconnect, but Supabase ends its session at once, and its userinfo endpoint answers for live sessions only.
 * "unknown" (Supabase unreachable) is not a yes: the caller refuses.
 */
export async function agentConnection(
  token: string,
  fetcher: typeof fetch = fetch,
  server: { url: string; key: string } = {
    url: requirePublicEnv().NEXT_PUBLIC_SUPABASE_URL,
    key: requirePublicEnv().NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  },
): Promise<"live" | "ended" | "unknown"> {
  try {
    const res = await fetcher(`${server.url.replace(/\/$/, "")}/auth/v1/oauth/userinfo`, {
      headers: { apikey: server.key, authorization: `Bearer ${token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    return res.ok ? "live" : res.status === 401 || res.status === 403 ? "ended" : "unknown";
  } catch {
    return "unknown";
  }
}

/** The agent's resident, read as that resident (run inside `withAgent`). Null without an active membership. */
export async function agentMember(userId: string): Promise<Member | null> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from("memberships")
    .select("household_id, households(name), status")
    .eq("user_id", userId)
    .in("status", ["active", "departing"])
    .limit(1)
    .maybeSingle();
  if (!data) return null;
  const { data: profile } = await supabase.from("profiles").select("display_name").eq("id", userId).maybeSingle();
  const hh = data.households as unknown as { name: string } | null;
  return {
    userId,
    email: null,
    householdId: data.household_id as string,
    householdName: hh?.name ?? "Household",
    displayName: (profile?.display_name as string | undefined) ?? "Resident",
  };
}
