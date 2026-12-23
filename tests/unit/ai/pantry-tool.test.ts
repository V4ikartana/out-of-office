import { describe, expect, it } from "vitest";
import { pantryForIntern } from "@/domain/pantry";
import { TOOLS, parseToolCall } from "@/domain/ai/tools";

const row = (name: string, quantity: string, extra: Partial<{ lowThreshold: string | null; expiryDate: string | null; archived: boolean; unit: string; location: string }> = {}) => ({
  name, quantity, unit: "kg", lowThreshold: null, expiryDate: null, location: "kitchen", archived: false, ...extra,
});

describe("Intern pantry read (AI_TOOL_REGISTRY §6.13, P8)", () => {
  it("is a read-only query with no arguments", () => {
    expect(TOOLS.get_pantry.kind).toBe("query");
    expect(parseToolCall("get_pantry", "{}")).toMatchObject({ ok: true, kind: "query" });
    expect(parseToolCall("get_pantry", '{"add":"rice"}')).toMatchObject({ ok: false });
  });

  it("says it doesn't know what's in stock when the pantry isn't tracked, instead of guessing", () => {
    for (const r of [pantryForIntern([], "2026-12-16", true), pantryForIntern([row("Rice", "2")], "2026-12-16", false)]) {
      expect(r.pantry).toBeNull();
      expect(r.summary).toMatch(/don't know what's in stock/);
    }
  });

  it("reports only recorded stock: low, out and expiring first, archived left out", () => {
    const r = pantryForIntern(
      [
        row("Rice", "5", { lowThreshold: "1" }),
        row("Milk", "0.5", { unit: "l", lowThreshold: "1", location: "fridge" }),
        row("Atta", "0"),
        row("Paneer", "0.2", { expiryDate: "2026-12-17", location: "fridge" }),
        row("Old jam", "1", { archived: true }),
      ],
      "2026-12-16",
      true,
    );
    expect(r.pantry?.map((i) => [i.name, i.status])).toEqual([
      ["Atta", "out"],
      ["Milk", "low"],
      ["Paneer", "in_stock"],
      ["Rice", "in_stock"],
    ]);
    expect(r.pantry?.find((i) => i.name === "Paneer")?.expiresSoon).toBe(true);
    expect(r.summary).toContain("Out: Atta");
    expect(r.summary).toContain("Running low: Milk (0.5 l)");
    expect(r.summary).toContain("Use soon: Paneer");
    expect(r.summary).toMatch(/only what residents recorded/);
    expect(JSON.stringify(r)).not.toContain("Old jam");
  });
});

describe("Intern pantry read: offline mock", () => {
  it("routes stock questions in English and Hinglish to the pantry read", async () => {
    const { mockComplete, toolDefinitions } = await import("@/domain/ai");
    const ask = (content: string) => mockComplete({ messages: [{ role: "user", content }], tools: toolDefinitions(), today: "2026-12-16" });
    expect(ask("Do we have rice?").toolCalls[0].name).toBe("get_pantry");
    expect(ask("Ghar mein atta khatam hai kya?").toolCalls[0].name).toBe("get_pantry");
    expect(ask("Show the grocery list").toolCalls[0].name).toBe("list_groceries");
  });
});
