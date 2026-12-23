import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { agentToken, withAgent } from "@/server/supabase/agent-context";

describe("agent request context (D-081)", () => {
  it("holds the token only inside the request", async () => {
    expect(agentToken()).toBeNull();
    await withAgent({ token: "t1" }, async () => {
      expect(agentToken()).toBe("t1");
    });
    expect(agentToken()).toBeNull();
  });

  it("keeps parallel requests apart", async () => {
    const seen = await Promise.all(
      ["a", "b", "c"].map((t) =>
        withAgent({ token: t }, async () => {
          await new Promise((r) => setTimeout(r, Math.random() * 20));
          return agentToken();
        }),
      ),
    );
    expect(seen).toEqual(["a", "b", "c"]);
  });
});
