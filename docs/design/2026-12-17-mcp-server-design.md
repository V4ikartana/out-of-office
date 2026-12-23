# OOO MCP server: design

**Date:** 2026-12-17 · **Status:** approved in chat by the residents' maintainer · **Environment:** dev only until the next release

## Goal
Each resident can connect their own AI agent (Claude apps, ChatGPT, Claude Code, Cursor) to OOO over MCP. The agent can read what that resident can see and prepare changes, which the resident confirms in the chat. Out of scope: OOO calling other MCP servers.

## Decisions taken in the brainstorm
1. **Clients:** consumer apps through OAuth first. Personal access keys only if a tool the residents use can't do MCP OAuth.
2. **Writes:** confirmed in the chat through MCP **elicitation**. A form the client shows to the human, which the model cannot answer. Clients without elicitation get a link to a confirm screen in OOO. The agent can never confirm by itself, so "a human confirms" holds.
3. **Auth:** Supabase Auth's OAuth 2.1 server, with dynamic client registration. It is beta, and free on all plans during the beta. Its cost after the beta is unknown, so we check it before each release.

## What residents see
- **Profile → AI agents** (`/profile/agents`):
  - OOO's connector address (`<app>/api/mcp`)
  - consent text and a switch
  - connected apps (client name, date connected), each with **Disconnect**
- **Consent is per resident** (as the Intern's is since D-054). The text says the agent will see shared records, including other residents' names, and that the agent's provider handles that data under the resident's own account. A new consent kind is `mcp_agent`, with document version `mcp-agent-v1`. Withdrawing consent disconnects every app.
- **Connecting:** the resident adds a custom connector in their app with the address. The app discovers Supabase as the authorisation server and registers itself. The resident lands on OOO's consent screen (`/oauth/consent`): "Allow <client> to use OOO as you?", with **Allow** and **Deny**. That screen works only for a signed-in active resident who has given `mcp_agent` consent. Otherwise it explains what to do first.

## Architecture
- **`/api/mcp`:** a route handler (Node runtime) using the official `@modelcontextprotocol/sdk`, Streamable HTTP, stateless (no server-held sessions).
  - Each request validates the bearer token against Supabase's published signing keys, checking issuer, expiry and audience.
  - It then builds a Supabase server client with that token, so every query runs as the resident under the existing RLS.
  - A missing or invalid token gets `401` with `WWW-Authenticate` pointing at the protected-resource metadata.
- **`/.well-known/oauth-protected-resource`:** names the resource and Supabase's authorisation server.
- **Membership and consent check** on every request: active member of a household, and an un-withdrawn `mcp_agent` consent for the current version. Otherwise the request gets a plain refusal.
- **One tool list.** Today the Intern gateway (`src/server/ai/gateway.ts`) both talks to the model and runs tools. Tool execution moves into `src/server/ai/tool-runner.ts`, which both the Intern and MCP call. MCP tool definitions come from `TOOLS` in `src/domain/ai/tools.ts`, so new Intern tools appear in MCP automatically. `TOOL_REGISTRY_VERSION` is exposed in the server info.

## Tools
- **Read tools** run and return their result. Text taken from receipts, documents or other residents' notes is wrapped and labelled as untrusted data, as for the Intern.
- **Draft tools** create the same `action_proposals` record the Intern creates, with the preview and the confirm token bound to user + household + payload hash.
  - **If the client supports elicitation,** the server sends an elicitation form with the preview text and Confirm / Cancel.
    - On Confirm, the server runs the same confirm path the Intern uses (`confirmOne`, moved into the shared runner), which is idempotent and transactional. The tool result says what happened.
    - On Cancel or decline, the draft is cancelled. If the elicitation is dismissed, the draft stays open in the Intern screen.
  - **If the client doesn't support elicitation,** the tool returns the preview plus a link to `/intern?draft=<id>`, where the draft card has Confirm and Cancel.
- **Shared-rule changes** (rent, splits, rules, budgets, membership) are proposals as before. The resident's confirm creates the proposal, and the others still approve it in OOO.

## Safety
- Access tokens last about an hour and refresh automatically. **Disconnect** revokes the grant through Supabase's admin API.
- There's a per-resident rate limit on MCP calls, using the existing usage counters: 60 calls an hour and 300 a day, both adjustable in `src/server/ai/config.ts`.
- An audit event is written for every confirmed change, with the source `mcp` and the client's name. Reads aren't audited (no activity tracking).
- Gemini is never called. MCP makes no calls to the household's AI provider, so the household's AI budget isn't touched.
- Redirect URIs are validated by Supabase. The consent screen always shows the client name and its redirect host.

## Testing (dev only)
- **Unit:** tool-definition mapping from `TOOLS`, untrusted-text wrapping, rate-limit maths, the elicitation-versus-link choice.
- **DB (PGlite):** the `mcp_agent` consent kind; the consent and membership check; withdrawing consent.
- **Integration:** the MCP SDK client against the local server with a dev resident's token. Covers listing tools, a read, a draft confirmed through elicitation, a draft through the link fallback, and refusals without a token or consent.
- **Playwright:** `/profile/agents` (consent on and off, disconnect) and `/oauth/consent` (allow and deny), as Demo Residents B/C.
- **Manual:** the real Claude app against a Vercel **preview** deployment wired to the dev database. Never production.

## Build order
1. Turn on the dev OAuth server with dynamic registration; migration for `mcp_agent`; consent screen.
2. Shared tool runner, `/api/mcp`, metadata, auth check, read tools.
3. Draft tools with elicitation confirm and the link fallback.
4. `/profile/agents` with disconnect.
5. Personal access keys, only if needed.

Each step ends with its tests passing and a commit. Docs updated: DECISIONS (new entry), AI_TOOL_REGISTRY, SECURITY_MODEL, TRACEABILITY.

## Release notes for later
Production needs the same Supabase OAuth settings, the migration, and a check of the OAuth server's post-beta pricing. None of this happens until the residents call the next release.
