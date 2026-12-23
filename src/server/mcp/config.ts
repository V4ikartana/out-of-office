import "server-only";

/**
 * MCP settings (D-081). Without a gateway key the MCP server is off: an agent's token can't write without it,
 * so drafts couldn't be confirmed.
 */
export interface McpConfig {
  enabled: boolean;
  gatewayKey: string;
  perHour: number;
  perDay: number;
  /** Consent text version shown on Profile → AI agents. */
  consentVersion: string;
}

export const MCP_CONSENT_VERSION = "mcp-agent-v1";

export function mcpConfig(): McpConfig {
  const key = process.env.MCP_GATEWAY_KEY ?? "";
  // Confirming a draft signs an action token, so the action secret must be set too.
  const actionSecret = process.env.AI_ACTION_SECRET ?? "";
  return {
    enabled: key.length >= 32 && actionSecret.length >= 32,
    gatewayKey: key,
    perHour: 60,
    perDay: 300,
    consentVersion: MCP_CONSENT_VERSION,
  };
}
