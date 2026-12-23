-- Migration 0051 (D-081): consent for a resident's own AI agents connecting over MCP.
-- On its own because a new enum value can't be used in the transaction that adds it.
alter type public.consent_kind add value if not exists 'mcp_agent';
