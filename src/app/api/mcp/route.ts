import { createMcpHandler } from "@modelcontextprotocol/server";
import { requirePublicEnv } from "@/lib/env";
import { agentConnection, agentMember, verifyAgentToken } from "@/server/mcp/auth";
import { mcpConfig } from "@/server/mcp/config";
import { buildServer } from "@/server/mcp/server";
import { withAgent } from "@/server/supabase/agent-context";
import { createSupabaseServerClient } from "@/server/supabase/server";

/**
 * MCP endpoint for residents' own AI agents (D-081). Each request carries an agent token from Supabase's OAuth
 * server; everything below runs as that resident, under RLS.
 */

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store", ...headers },
  });

/** A JSON-RPC error the agent's app can show; `id` is echoed when the request had one. */
async function rpcError(req: Request, status: number, message: string) {
  const id = await req
    .clone()
    .json()
    .then((b: { id?: unknown }) => (typeof b?.id === "string" || typeof b?.id === "number" ? b.id : null))
    .catch(() => null);
  return json(status, { jsonrpc: "2.0", id, error: { code: -32001, message } });
}

/** 401 naming where to sign in. `invalid_token` tells the app that the token it sent no longer works. */
const signInNeeded = (message: string, invalidToken = false) => {
  const meta = `${requirePublicEnv().NEXT_PUBLIC_APP_URL.replace(/\/$/, "")}/.well-known/oauth-protected-resource`;
  return json(401, { error: message }, {
    "www-authenticate": `Bearer ${invalidToken ? 'error="invalid_token", ' : ""}resource_metadata="${meta}"`,
  });
};

async function serve(req: Request): Promise<Response> {
  const cfg = mcpConfig();
  if (!cfg.enabled) return json(503, { error: "AI agents aren't set up on this OOO yet." });

  const auth = await verifyAgentToken(req.headers.get("authorization"));
  if (!auth.ok)
    return signInNeeded(
      auth.reason === "not_agent" ? "Connect through your AI app; a browser session can't be used here." : "Sign in needed.",
    );

  // The signature alone would let a disconnected app in until its token expires.
  const connection = await agentConnection(auth.token);
  if (connection === "ended") return signInNeeded("This app was disconnected from OOO. Connect it again to use it.", true);
  if (connection === "unknown") return rpcError(req, 503, "OOO couldn't check this connection just now. Try again in a minute.");

  return withAgent({ token: auth.token }, async () => {
    const me = await agentMember(auth.userId);
    if (!me) return rpcError(req, 403, "This account isn't a resident of an OOO household.");
    const supabase = await createSupabaseServerClient();
    const { data: on } = await supabase.rpc("mcp_enabled_for", { p_household: me.householdId, p_version: cfg.consentVersion });
    if (on !== true) return rpcError(req, 403, "AI agents are switched off for you. Switch them on in OOO: Profile, AI agents.");
    const { error: limited } = await supabase.rpc("use_agent_call", {
      p_household: me.householdId,
      p_per_hour: cfg.perHour,
      p_per_day: cfg.perDay,
    });
    if (limited)
      return rpcError(
        req,
        429,
        /today/.test(limited.message) ? "Too many agent requests today. Try again tomorrow." : "Too many agent requests this hour. Try again later.",
      );

    const handler = createMcpHandler(() => buildServer(me, auth.clientId), { responseMode: "json" });
    try {
      return await handler.fetch(req, {
        authInfo: { token: auth.token, clientId: auth.clientId, scopes: [], extra: { userId: auth.userId } },
      });
    } finally {
      await handler.close();
    }
  });
}

export const POST = serve;
export const GET = serve;
export const DELETE = serve;
