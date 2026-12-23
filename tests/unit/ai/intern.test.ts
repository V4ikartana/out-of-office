/**
 * Slice 10 part 1: the Intern's pure logic (BR-AI-01/02/06). Demo fixtures only (D-015).
 */
import { describe, expect, it } from "vitest";
import {
  AiUnavailableError,
  TOOLS,
  cleanReply,
  draftAddItems,
  draftGuestNotice,
  mockComplete,
  parseToolCall,
  redactForProvider,
  resolveDay,
  signActionToken,
  systemPrompt,
  toolDefinitions,
  verifyActionToken,
} from "@/domain/ai";

const SECRET = "test-secret-that-is-at-least-32-characters-long";
const claims = {
  userId: "00000000-0000-4000-8000-00000000000a",
  householdId: "00000000-0000-4000-8000-0000000000aa",
  proposalId: "00000000-0000-4000-8000-000000000001",
  payloadHash: "a".repeat(64),
};
const now = new Date("2026-12-15T06:30:00Z"); // Tue 15 Dec, 12:00 IST

describe("confirm tokens (FSD-AI-02-AC4)", () => {
  const exp = Math.floor(now.getTime() / 1000) + 300;
  const token = signActionToken({ ...claims, exp }, SECRET);

  it("accepts the token for the same user, household, proposal and payload", () => {
    expect(verifyActionToken(token, claims, SECRET, now)).toEqual({ ok: true });
    expect(token).not.toContain(claims.userId); // nothing readable in it but the expiry
  });

  it("refuses another user, another proposal, a changed payload or another secret", () => {
    expect(
      verifyActionToken(
        token,
        { ...claims, userId: claims.householdId },
        SECRET,
        now,
      ).ok,
    ).toBe(false);
    expect(
      verifyActionToken(
        token,
        { ...claims, proposalId: claims.userId },
        SECRET,
        now,
      ).ok,
    ).toBe(false);
    expect(
      verifyActionToken(
        token,
        { ...claims, payloadHash: "b".repeat(64) },
        SECRET,
        now,
      ).ok,
    ).toBe(false);
    expect(verifyActionToken(token, claims, `${SECRET}x`, now).ok).toBe(false);
  });

  it("refuses expired, tampered and malformed tokens", () => {
    expect(
      verifyActionToken(
        token,
        claims,
        SECRET,
        new Date(now.getTime() + 301_000),
      ),
    ).toEqual({ ok: false, reason: "expired" });
    const [e, sig] = token.split(".");
    const later = Buffer.from(String(exp + 3600)).toString("base64url");
    expect(verifyActionToken(`${later}.${sig}`, claims, SECRET, now)).toEqual({
      ok: false,
      reason: "invalid",
    });
    expect(verifyActionToken(e, claims, SECRET, now)).toEqual({
      ok: false,
      reason: "malformed",
    });
    expect(verifyActionToken("", claims, SECRET, now)).toEqual({
      ok: false,
      reason: "malformed",
    });
  });

  it("needs a long secret", () => {
    expect(() => signActionToken({ ...claims, exp }, "short")).toThrow();
  });
});

describe("tool registry (BR-AI-02)", () => {
  it("lists only the allowlisted tools, as JSON schema", () => {
    const defs = toolDefinitions();
    expect(defs.map((d) => d.name).sort()).toEqual(Object.keys(TOOLS).sort());
    for (const d of defs) {
      expect(d.parameters).toMatchObject({ type: "object" });
      expect(d.parameters).not.toHaveProperty("$schema");
    }
  });

  it("rejects unknown tools, bad JSON and unexpected keys", () => {
    expect(parseToolCall("run_sql", "{}")).toMatchObject({
      ok: false,
      code: "unknown_tool",
    });
    expect(parseToolCall("toString", "{}")).toMatchObject({
      ok: false,
      code: "unknown_tool",
    });
    expect(parseToolCall("get_my_balance", "{not json")).toMatchObject({
      ok: false,
      code: "invalid_args",
    });
    expect(
      parseToolCall("get_my_balance", '{"userId":"someone"}'),
    ).toMatchObject({ ok: false, code: "invalid_args" });
    expect(parseToolCall("get_my_balance", "")).toMatchObject({
      ok: true,
      name: "get_my_balance",
    });
    expect(parseToolCall("draft_add_items", '{"items":[]}')).toMatchObject({
      ok: false,
      code: "invalid_args",
    });
  });
});

describe("drafts", () => {
  it("drafts grocery items through the same rules as the form, merging into what's already listed", () => {
    const r = draftAddItems(
      {
        items: [
          { name: "Onions", quantity: 2, unit: "kg" },
          { name: "milk", quantity: 1, unit: "l", category: "dairy" },
        ],
      },
      {
        list: [
          {
            id: "g1",
            name: "onion",
            quantity: "1",
            unit: "kg",
            status: "needed",
            private: false,
          },
        ],
      },
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.payload.items).toEqual([
      {
        name: "Onions",
        quantity: "2",
        unit: "kg",
        category: "other",
        private: false,
        merge_into: "g1",
      },
      {
        name: "milk",
        quantity: "1",
        unit: "l",
        category: "dairy",
        private: false,
        merge_into: null,
      },
    ]);
    expect(r.preview.title).toBe("Add 2 items to the grocery list");
    expect(r.preview.lines[0]).toMatch(/already on the list/);
    expect(r.preview.notifies).toEqual([]);
  });

  it("refuses card numbers and items listed twice", () => {
    expect(
      draftAddItems({ items: [{ name: "4111 1111 1111 1111" }] }, { list: [] }),
    ).toMatchObject({ ok: false });
    expect(
      draftAddItems(
        { items: [{ name: "Milk" }, { name: "milk " }] },
        { list: [] },
      ),
    ).toMatchObject({ ok: false, message: /twice/ });
  });

  it("drafts a guest notice with the requester as host and says who is told", () => {
    const r = draftGuestNotice(
      { arrivalDate: "2026-12-19", arrivalTime: "19:00", guestCount: 4 },
      { now, otherNames: ["Demo Resident B", "Demo Resident C"] },
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.payload).toEqual({
      arrival: "2026-12-19T13:30:00.000Z",
      departure: null,
      count: 4,
      description: null,
    });
    expect(r.preview.notifies).toEqual(["Demo Resident B", "Demo Resident C"]);
    expect(r.preview.lines.join(" ")).toMatch(/4 guests/);
    expect(
      draftGuestNotice(
        { arrivalDate: "2026-12-01", arrivalTime: "19:00", guestCount: 1 },
        { now, otherNames: [] },
      ),
    ).toMatchObject({ ok: false });
  });
});

describe("policy", () => {
  it("masks card and ID numbers before anything goes to the provider", () => {
    const r = redactForProvider(
      "paid with 4111 1111 1111 1111, PAN ABCDE1234F, aadhaar 1234 5678 9012, 2 kg onions",
    );
    expect(r.redacted).toBe(true);
    expect(r.text).not.toMatch(/4111|ABCDE1234F|9012/);
    expect(r.text).toMatch(/2 kg onions/);
    expect(redactForProvider("₹1,200 wifi").redacted).toBe(false);
  });

  it("strips web links from replies but keeps app paths", () => {
    expect(
      cleanReply(
        "See https://evil.example/x and www.example.test now, or /household/groceries",
      ),
    ).toBe(
      "See [link removed] and [link removed] now, or /household/groceries",
    );
  });

  it("resolves relative days in IST (FSD-AI-04-AC2)", () => {
    expect(resolveDay("today", "2026-12-15")).toBe("2026-12-15");
    expect(resolveDay("kal", "2026-12-15")).toBe("2026-12-16");
    expect(resolveDay("Saturday", "2026-12-15")).toBe("2026-12-19");
    expect(resolveDay("shanivaar", "2026-12-15")).toBe("2026-12-19");
    expect(resolveDay("tuesday", "2026-12-15")).toBe("2026-12-15");
    expect(resolveDay("someday", "2026-12-15")).toBeNull();
  });

  it("builds a system prompt with only the requester's name and no hierarchy", () => {
    const p = systemPrompt({
      today: "2026-12-15",
      nowIst: "12:00",
      name: "Demo Resident A",
      plain: false,
    });
    expect(p).toMatch(/Demo Resident A/);
    expect(p).toMatch(/Tuesday, 2026-12-15/);
    expect(p).toMatch(/untrusted/i);
    expect(p).not.toMatch(/admin|owner|boss|manager/i);
  });

  it("keeps menu ideas as suggestions that respect shared allergies (FSD-MEAL-02-AC1)", () => {
    const p = systemPrompt({ today: "2026-12-15", nowIst: "12:00", name: "Demo Resident A", plain: true });
    expect(p).toMatch(/call get_menu first/);
    expect(p).toMatch(/Only when the resident says to use them, call draft_meal_plan/);
    expect(p).toMatch(/never draft a plan they didn't agree to/);
    expect(p).toMatch(/never say a dish is allergen-free/);
    expect(p).toMatch(/no calorie counts/);
  });
});

describe("mock provider", () => {
  const ask = (text: string) =>
    mockComplete({
      messages: [{ role: "user", content: text }],
      tools: toolDefinitions(),
      today: "2026-12-15",
    });

  it("maps English and Hinglish to tool calls", () => {
    expect(ask("What's my balance?").toolCalls[0].name).toBe("get_my_balance");
    expect(ask("Mera hisaab kya hai?").toolCalls[0].name).toBe(
      "get_my_balance",
    );
    const g = ask("List mein 2 kg onions aur 1 l milk daal do").toolCalls[0];
    expect(g.name).toBe("draft_add_items");
    expect(JSON.parse(g.argumentsJson)).toEqual({
      items: [
        { name: "onions", quantity: 2, unit: "kg" },
        { name: "milk", quantity: 1, unit: "l" },
      ],
    });
    const v = ask("Saturday ko 4 dost aa rahe hain 7 pm").toolCalls[0];
    expect(JSON.parse(v.argumentsJson)).toEqual({
      arrivalDate: "2026-12-19",
      arrivalTime: "19:00",
      guestCount: 4,
    });
  });

  it("asks instead of guessing when something is missing", () => {
    const r = ask("some friends are coming over");
    expect(r.toolCalls).toEqual([]);
    expect(r.message.content).toMatch(/\?/);
  });

  it("summarises a tool result and reports usage", () => {
    const r = mockComplete({
      messages: [
        { role: "user", content: "balance?" },
        {
          role: "assistant",
          content: "",
          toolCalls: [
            { id: "c1", name: "get_my_balance", argumentsJson: "{}" },
          ],
        },
        {
          role: "tool",
          toolCallId: "c1",
          content: JSON.stringify({ summary: "You're settled up." }),
        },
      ],
      tools: toolDefinitions(),
      today: "2026-12-15",
    });
    expect(r.message.content).toBe("You're settled up.");
    expect(r.usage.inputTokens).toBeGreaterThan(0);
  });

  it("can simulate outages and misbehaving models", () => {
    expect(() => ask("[[mock:timeout]]")).toThrow(AiUnavailableError);
    expect(ask("[[mock:unknown_tool]]").toolCalls[0].name).toBe("run_sql");
  });
});

describe("forms never depend on the AI path (FSD-AI-06-AC2)", () => {
  it("no screen outside /intern and receipt reading imports the AI server code", async () => {
    const { readdirSync, readFileSync, statSync } = await import("node:fs");
    const { join } = await import("node:path");
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const f of readdirSync(dir)) {
        const p = join(dir, f);
        if (statSync(p).isDirectory()) {
          // The Intern's own screens, receipt reading (an AI screen the manual form only links to), and the
          // screens for residents' own AI agents (D-081), which confirm agent drafts with the shared confirm step.
          if (
            !p.endsWith(join("(app)", "intern")) &&
            !p.endsWith(join("expenses", "receipt")) &&
            !p.endsWith(join("profile", "agents"))
          )
            walk(p);
        } else if (
          // Home reads only the Intern's on/off status, guarded so a failure can't break the page.
          p !== join(process.cwd(), "src", "app", "(app)", "page.tsx") &&
          /\.(ts|tsx)$/.test(f) &&
          /from ["']@\/server\/ai/.test(readFileSync(p, "utf8"))
        )
          offenders.push(p);
      }
    };
    walk(join(process.cwd(), "src", "app"));
    expect(offenders).toEqual([]);
  });
});

describe("tolerating real model output", () => {
  it("accepts digit strings for numbers, and nothing looser", () => {
    const ok = parseToolCall(
      "draft_guest_notice",
      '{"arrivalDate":"2026-12-19","arrivalTime":"19:00","guestCount":"4"}',
    );
    expect(ok).toMatchObject({ ok: true, args: { guestCount: 4 } });
    for (const bad of ['"four"', "true", '"4 people"', '""'])
      expect(
        parseToolCall(
          "draft_guest_notice",
          `{"arrivalDate":"2026-12-19","arrivalTime":"19:00","guestCount":${bad}}`,
        ).ok,
        bad,
      ).toBe(false);
    const g = parseToolCall(
      "draft_add_items",
      '{"items":[{"name":"milk","quantity":"1.5","unit":"l"}]}',
    );
    expect(g).toMatchObject({ ok: true, args: { items: [{ quantity: 1.5 }] } });
    const def = toolDefinitions().find((d) => d.name === "draft_guest_notice")!;
    expect(JSON.stringify(def.parameters)).toMatch(
      /"guestCount":\{"type":"(integer|number)"/,
    );
  });
});
