/**
 * D-081: residents' own AI agents over MCP, on the dev database as Demo Resident B.
 * The serial block walks the real chain an AI app uses: discovery, dynamic client registration, our consent
 * screen, the token exchange, then reads and drafts through /api/mcp. It also proves an agent's token can't
 * write to the database directly.
 */
import { createHash, randomBytes } from "node:crypto";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { act, healthy, tag } from "./helpers";

const SUPABASE = process.env.NEXT_PUBLIC_SUPABASE_URL!.replace(/\/$/, "");
const PUBLISHABLE = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
const CALLBACK = "http://localhost:3000/e2e-agent-callback";

async function setAgents(page: Page, on: boolean) {
  await page.goto("/profile/agents", { waitUntil: "networkidle" });
  await healthy(page);
  const isOn = (await page.getByRole("heading", { name: "On for you" }).count()) > 0;
  if (isOn !== on) {
    await act(page, page.getByRole("button", { name: on ? "Switch on for me" : "Switch off and disconnect all" }));
    await expect(page.getByRole("heading", { name: on ? "On for you" : "Off for you" })).toBeVisible();
  }
}

test("the consent screen explains a missing or stale request instead of crashing", async ({ page }) => {
  await page.goto("/oauth/consent", { waitUntil: "networkidle" });
  await expect(page.locator("main").getByRole("alert")).toContainText("missing the connection request");
  await page.goto("/oauth/consent?authorization_id=not-a-real-request-123", { waitUntil: "networkidle" });
  await expect(page.locator("main")).toContainText(/switched off for you|expired or was already answered/);
});

test("a draft id that isn't yours shows not found", async ({ page }) => {
  await page.goto("/profile/agents/drafts/00000000-0000-4000-8000-000000000000", { waitUntil: "networkidle" });
  await expect(page.getByText("That draft wasn't found")).toBeVisible();
  await page.goto("/profile/agents/drafts/nonsense", { waitUntil: "networkidle" });
  await expect(page.getByText("That draft wasn't found")).toBeVisible();
});

test("the endpoint asks agents to sign in and says where", async ({ request }) => {
  const res = await request.post("/api/mcp", { data: {} });
  expect(res.status()).toBe(401);
  expect(res.headers()["www-authenticate"]).toContain("/.well-known/oauth-protected-resource");
  const meta = await (await request.get("/.well-known/oauth-protected-resource")).json();
  expect(meta.authorization_servers).toEqual([`${SUPABASE}/auth/v1`]);
});

test.describe.serial("an AI app connects and works through OOO", () => {
  let token = "";
  let clientName = "";
  let n = 1;

  const mcp = (request: APIRequestContext, method: string, params: Record<string, unknown>, elicit: boolean) =>
    request.post("/api/mcp", {
      headers: {
        authorization: `Bearer ${token}`,
        accept: "application/json, text/event-stream",
        "mcp-protocol-version": "2026-07-28",
        "mcp-method": method,
        ...(method === "tools/call" ? { "mcp-name": String(params.name) } : {}),
      },
      data: {
        jsonrpc: "2.0",
        id: n++,
        method,
        params: {
          ...params,
          _meta: {
            "io.modelcontextprotocol/protocolVersion": "2026-07-28",
            "io.modelcontextprotocol/clientCapabilities": elicit ? { elicitation: {} } : {},
          },
        },
      },
    });

  test("switching on shows the connector address", async ({ page }) => {
    await setAgents(page, true);
    await expect(page.getByLabel("Connector address")).toHaveValue("http://localhost:3000/api/mcp");
  });

  test("discovery, registration, consent and token exchange", async ({ page, request }) => {
    const meta = await (await request.get("/.well-known/oauth-protected-resource")).json();
    const issuer = new URL(meta.authorization_servers[0]);
    const as = await (await request.get(`${issuer.origin}/.well-known/oauth-authorization-server${issuer.pathname}`)).json();

    clientName = tag("Agent test app");
    const reg = await request.post(as.registration_endpoint, {
      data: {
        client_name: clientName,
        redirect_uris: [CALLBACK],
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
      },
    });
    expect(reg.ok(), await reg.text()).toBe(true);
    const clientId = (await reg.json()).client_id as string;

    const verifier = randomBytes(32).toString("base64url");
    const challenge = createHash("sha256").update(verifier).digest("base64url");
    const authorize = new URL(as.authorization_endpoint);
    for (const [k, v] of Object.entries({
      response_type: "code",
      client_id: clientId,
      redirect_uri: CALLBACK,
      code_challenge: challenge,
      code_challenge_method: "S256",
      state: "e2e-state",
      scope: "email",
    }))
      authorize.searchParams.set(k, v);

    await page.goto(authorize.toString(), { waitUntil: "networkidle" });
    await expect(page).toHaveURL(/\/oauth\/consent\?authorization_id=/);
    await expect(page.getByText(clientName)).toBeVisible();
    await expect(page.getByText(/Sends you back to localhost:3000/)).toBeVisible();
    const back = page.waitForURL(/e2e-agent-callback/, { timeout: 30_000 });
    await page.getByRole("button", { name: "Allow", exact: true }).click();
    await back;
    const code = new URL(page.url()).searchParams.get("code");
    expect(new URL(page.url()).searchParams.get("state")).toBe("e2e-state");
    expect(code).toBeTruthy();

    const tok = await request.post(as.token_endpoint, {
      form: { grant_type: "authorization_code", code: code!, redirect_uri: CALLBACK, client_id: clientId, code_verifier: verifier },
    });
    expect(tok.ok(), await tok.text()).toBe(true);
    token = (await tok.json()).access_token;
    const claims = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString());
    expect(claims.client_id).toBe(clientId);
  });

  test("the agent lists every tool and reads", async ({ request }) => {
    const list = await (await mcp(request, "tools/list", {}, true)).json();
    expect(list.result.tools.length).toBeGreaterThan(20);
    const read = await (await mcp(request, "tools/call", { name: "list_groceries", arguments: {} }, true)).json();
    expect(read.result.content[0].text).toMatch(/^<untrusted-data>/);
  });

  test("a draft confirmed in the chat runs once", async ({ request }) => {
    const name = tag("Agent chat milk");
    const args = { items: [{ name }] };
    const first = await (await mcp(request, "tools/call", { name: "draft_add_items", arguments: args }, true)).json();
    expect(first.result.resultType).toBe("input_required");
    expect(first.result.inputRequests.confirm.params.message).toContain(name);
    const retry = await (
      await mcp(
        request,
        "tools/call",
        {
          name: "draft_add_items",
          arguments: args,
          inputResponses: { confirm: { action: "accept", content: { decision: "confirm" } } },
          requestState: first.result.requestState,
        },
        true,
      )
    ).json();
    expect(retry.result.content[0].text).toMatch(/^Done/);
    const read = await (await mcp(request, "tools/call", { name: "list_groceries", arguments: {} }, true)).json();
    expect(read.result.content[0].text).toContain(name);
  });

  test("without in-chat forms, the resident confirms on the drafts page", async ({ page, request }) => {
    const name = tag("Agent link bread");
    const res = await (await mcp(request, "tools/call", { name: "draft_add_items", arguments: { items: [{ name }] } }, false)).json();
    const out = JSON.parse(res.result.content[0].text);
    expect(out.confirmAt).toMatch(/\/profile\/agents\/drafts\//);
    await page.goto(new URL(out.confirmAt).pathname, { waitUntil: "networkidle" });
    await expect(page.getByRole("article", { name: /Draft:/ })).toContainText(name);
    await act(page, page.getByRole("button", { name: "Confirm" }));
    await expect(page.getByText("Done. OOO made the change.")).toBeVisible();
  });

  test("the agent's token can read the database but not write to it directly", async ({ request }) => {
    const headers = { apikey: PUBLISHABLE, authorization: `Bearer ${token}`, "content-type": "application/json" };
    const read = await request.get(`${SUPABASE}/rest/v1/grocery_items?select=id&limit=1`, { headers });
    expect(read.status()).toBe(200);
    const write = await request.post(`${SUPABASE}/rest/v1/rpc/set_mcp_consent`, {
      headers,
      data: { p_household: "00000000-0000-4000-8000-000000000000", p_on: false, p_version: "mcp-agent-v1" },
    });
    expect(write.status()).toBeGreaterThanOrEqual(400);
    expect(await write.text()).toContain("AI agents can make changes only through OOO");
    // Nor change the account itself (email, password): Supabase refuses OAuth client tokens here.
    const user = await request.put(`${SUPABASE}/auth/v1/user`, { headers, data: {} });
    expect(user.status()).toBe(403);
    expect(await user.text()).toContain("OAuth client access tokens are not allowed");
  });

  test("Don't allow sends the app back empty-handed, and it isn't listed", async ({ page, request }) => {
    const name = tag("Agent refused app");
    const reg = await request.post(`${SUPABASE}/auth/v1/oauth/clients/register`, {
      data: { client_name: name, redirect_uris: [CALLBACK], grant_types: ["authorization_code"], response_types: ["code"], token_endpoint_auth_method: "none" },
    });
    expect(reg.ok(), await reg.text()).toBe(true);
    const authorize = new URL(`${SUPABASE}/auth/v1/oauth/authorize`);
    authorize.search = new URLSearchParams({
      response_type: "code",
      client_id: (await reg.json()).client_id,
      redirect_uri: CALLBACK,
      code_challenge: createHash("sha256").update(randomBytes(32).toString("base64url")).digest("base64url"),
      code_challenge_method: "S256",
      state: "e2e-refused",
      scope: "email",
    }).toString();
    await page.goto(authorize.toString(), { waitUntil: "networkidle" });
    await expect(page.getByText(name)).toBeVisible();
    const back = page.waitForURL(/e2e-agent-callback/, { timeout: 30_000 });
    await page.getByRole("button", { name: "Don't allow" }).click();
    await back;
    const answer = new URL(page.url()).searchParams;
    expect(answer.get("error")).toBe("access_denied");
    expect(answer.get("code")).toBeNull();
    await page.goto("/profile/agents", { waitUntil: "networkidle" });
    await expect(page.getByRole("listitem").filter({ hasText: clientName })).toBeVisible();
    await expect(page.getByText(name)).toHaveCount(0);
  });

  test("the app shows as connected, and Disconnect stops its token at once", async ({ page, request }) => {
    await page.goto("/profile/agents", { waitUntil: "networkidle" });
    const app = page.getByRole("listitem").filter({ hasText: clientName });
    await expect(app).toBeVisible();
    await act(page, app.getByRole("button", { name: /Disconnect/ }));
    await expect(page.getByText("Disconnected.")).toBeVisible();
    // The token hasn't expired, but the connection is gone.
    const res = await mcp(request, "tools/list", {}, true);
    expect(res.status()).toBe(401);
    expect(res.headers()["www-authenticate"]).toContain('error="invalid_token"');
    await setAgents(page, false);
  });
});
