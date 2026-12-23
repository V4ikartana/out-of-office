import { mcpConfig } from "@/server/mcp/config";
import { requirePublicEnv } from "@/lib/env";

/**
 * OAuth protected-resource metadata (RFC 9728) for OOO's MCP endpoint (D-081): tells an agent's app to get a
 * token from the household's Supabase OAuth server. Served at the root and at the path-suffixed form.
 */
export function GET() {
  if (!mcpConfig().enabled) return new Response(null, { status: 404 });
  const env = requirePublicEnv();
  const app = env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
  return Response.json(
    {
      resource: `${app}/api/mcp`,
      authorization_servers: [`${env.NEXT_PUBLIC_SUPABASE_URL.replace(/\/$/, "")}/auth/v1`],
      scopes_supported: ["email"],
      bearer_methods_supported: ["header"],
      resource_name: "Out of Office",
    },
    { headers: { "cache-control": "public, max-age=3600" } },
  );
}
