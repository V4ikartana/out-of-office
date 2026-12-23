import { generateKeyPair, SignJWT, exportJWK, createLocalJWKSet, type JWK } from "jose";
import { beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { agentConnection, verifyAgentToken } from "@/server/mcp/auth";

const ISS = "https://demo-project.example.test/auth/v1";
let keys: ReturnType<typeof createLocalJWKSet>;
let sign: (claims: Record<string, unknown>, exp?: string) => Promise<string>;

beforeAll(async () => {
  const { privateKey, publicKey } = await generateKeyPair("ES256");
  const jwk: JWK = { ...(await exportJWK(publicKey)), alg: "ES256", kid: "demo" };
  keys = createLocalJWKSet({ keys: [jwk] });
  sign = (claims, exp = "1h") =>
    new SignJWT(claims).setProtectedHeader({ alg: "ES256", kid: "demo" }).setIssuer(ISS).setAudience("authenticated")
      .setIssuedAt().setExpirationTime(exp).sign(privateKey);
});

const opts = () => ({ issuer: ISS, keys });
const sub = "00000000-0000-4000-8000-000000000001";

describe("agent token verification (D-081)", () => {
  it("accepts an agent token and returns who it is for", async () => {
    const t = await sign({ sub, role: "authenticated", client_id: "demo-client" });
    expect(await verifyAgentToken(`Bearer ${t}`, opts())).toEqual({ ok: true, userId: sub, clientId: "demo-client", token: t });
  });

  it("refuses a missing or malformed header", async () => {
    expect((await verifyAgentToken(null, opts())).ok).toBe(false);
    expect((await verifyAgentToken("Basic abc", opts())).ok).toBe(false);
  });

  it("refuses a resident's own session token (no client_id): it isn't an agent", async () => {
    const t = await sign({ sub, role: "authenticated" });
    expect(await verifyAgentToken(`Bearer ${t}`, opts())).toMatchObject({ ok: false, reason: "not_agent" });
  });

  it("refuses an expired token or one from another issuer", async () => {
    const old = await sign({ sub, client_id: "c" }, "-1m");
    expect((await verifyAgentToken(`Bearer ${old}`, opts())).ok).toBe(false);
    const t = await sign({ sub, client_id: "c" });
    expect((await verifyAgentToken(`Bearer ${t}`, { issuer: "https://other.example.test/auth/v1", keys })).ok).toBe(false);
  });

  it("refuses an anonymous-role token", async () => {
    const t = await sign({ sub, role: "anon", client_id: "c" });
    expect((await verifyAgentToken(`Bearer ${t}`, opts())).ok).toBe(false);
  });
});

describe("whether the app is still connected (D-081)", () => {
  const answering = (status: number) => vi.fn<typeof fetch>(async () => new Response("{}", { status }));
  const server = { url: "https://demo-project.example.test", key: "demo-publishable-key-for-tests" };

  it("asks Supabase about this token's own session", async () => {
    const f = answering(200);
    expect(await agentConnection("agent-token", f, server)).toBe("live");
    const [url, init] = f.mock.calls[0];
    expect(url).toBe("https://demo-project.example.test/auth/v1/oauth/userinfo");
    expect(init?.headers).toEqual({ apikey: server.key, authorization: "Bearer agent-token" });
  });

  it("says ended when Supabase no longer knows the session (disconnected)", async () => {
    expect(await agentConnection("t", answering(403), server)).toBe("ended");
    expect(await agentConnection("t", answering(401), server)).toBe("ended");
  });

  it("never guesses when Supabase can't answer", async () => {
    expect(await agentConnection("t", answering(500), server)).toBe("unknown");
    expect(await agentConnection("t", answering(429), server)).toBe("unknown");
    expect(await agentConnection("t", vi.fn<typeof fetch>(async () => Promise.reject(new Error("offline"))), server)).toBe("unknown");
  });
});
