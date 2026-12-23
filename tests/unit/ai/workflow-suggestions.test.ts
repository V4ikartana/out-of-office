/** D-077: multi-step requests (BR-AI-04) and proactive suggestions (BR-AI-05). */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ANOMALY_MIN_PAISE,
  canConfirmTogether,
  confirmAllIds,
  mockComplete,
  monthSummary,
  parseToolCall,
  proactiveSuggestions,
  toolDefinitions,
  type ChatMessage,
  type SuggestionInput,
} from "@/domain/ai";

const quietPreview = { title: "t", lines: [], notifies: [] };

describe("Confirm all (FSD-AI-04-AC1)", () => {
  it("is only for drafts that touch no money and tell nobody", () => {
    expect(canConfirmTogether("draft_add_items", {}, quietPreview)).toBe(true);
    expect(canConfirmTogether("draft_meal_plan", {}, quietPreview)).toBe(true);
    expect(canConfirmTogether("draft_guest_notice", {}, { ...quietPreview, notifies: ["Demo Resident B"] })).toBe(false);
    expect(canConfirmTogether("draft_expense", {}, quietPreview)).toBe(false);
    expect(canConfirmTogether("draft_settlement", {}, quietPreview)).toBe(false);
    expect(canConfirmTogether("draft_purchase", { expense: null }, quietPreview)).toBe(true);
    expect(canConfirmTogether("draft_purchase", { expense: { id: "x" } }, quietPreview)).toBe(false);
    // A quiet tool that would notify someone is not quiet.
    expect(canConfirmTogether("draft_add_items", {}, { ...quietPreview, notifies: ["Demo Resident C"] })).toBe(false);
  });
  it("needs two or more waiting cards, all quiet; one loud card hides it", () => {
    const c = (id: string, quiet = true, status = "pending") => ({ id, status, quiet });
    expect(confirmAllIds([c("a"), c("b")])).toEqual(["a", "b"]);
    expect(confirmAllIds([c("a")])).toEqual([]);
    expect(confirmAllIds([c("a"), c("b", false)])).toEqual([]);
    expect(confirmAllIds([c("a"), c("b", true, "executed")])).toEqual([]);
    // A cancelled loud card no longer blocks the quiet ones still waiting.
    expect(confirmAllIds([c("g", false, "cancelled"), c("a"), c("b")])).toEqual(["a", "b"]);
  });
});

describe("the BRD's multi-step example, scripted (FSD-AI-04-AC2: IST dates, fixed clock)", () => {
  const tools = toolDefinitions();
  const today = "2026-12-15"; // a Tuesday in India
  const ask = "Four friends are coming Saturday 7 pm; suggest dinner for seven under INR 1,500 and prepare groceries.";
  it("looks things up and drafts the guest notice first, then the meal plan and groceries as separate cards", () => {
    const messages: ChatMessage[] = [{ role: "user", content: ask }];
    const one = mockComplete({ messages, tools, today });
    expect(one.toolCalls.map((c) => c.name)).toEqual(["suggest_menu", "draft_guest_notice"]);
    expect(JSON.parse(one.toolCalls[0].argumentsJson)).toEqual({ date: "2026-12-19", meal: "dinner", servings: 7, budgetPaise: 150000 });
    expect(JSON.parse(one.toolCalls[1].argumentsJson)).toEqual({ arrivalDate: "2026-12-19", arrivalTime: "19:00", guestCount: 4 });
    for (const c of one.toolCalls) expect(parseToolCall(c.name, c.argumentsJson).ok).toBe(true);

    messages.push({ role: "assistant", content: "", toolCalls: one.toolCalls });
    for (const c of one.toolCalls) messages.push({ role: "tool", toolCallId: c.id, content: "{}" });
    const two = mockComplete({ messages, tools, today });
    expect(two.toolCalls.map((c) => c.name)).toEqual(["draft_meal_plan", "draft_add_items"]);
    for (const c of two.toolCalls) expect(parseToolCall(c.name, c.argumentsJson).ok).toBe(true);

    messages.push({ role: "assistant", content: "", toolCalls: two.toolCalls });
    for (const c of two.toolCalls) messages.push({ role: "tool", toolCallId: c.id, content: "{}" });
    const three = mockComplete({ messages, tools, today });
    expect(three.toolCalls).toEqual([]);
    expect(three.message.content).toMatch(/one by one/);
    expect(three.message.content).toMatch(/estimate/);
    expect(three.message.content).toMatch(/7 servings as 4 guests/);
  });
  it("without a time, it asks for one instead of guessing the guest notice", () => {
    const one = mockComplete({ messages: [{ role: "user", content: ask.replace(" 7 pm", "") }], tools, today });
    expect(one.toolCalls.map((c) => c.name)).toEqual(["suggest_menu"]);
  });
});

const base: SuggestionInput = {
  today: "2026-12-05",
  unplannedMeals: 0,
  list: [],
  spending: [],
  compareLabel: "usual",
  leftovers: [],
  useSoon: [],
  internOn: true,
};

describe("proactive suggestions (BR-AI-05)", () => {
  it("offers a menu plan, last month's summary and recipe ideas only when the Intern is on", () => {
    const on = proactiveSuggestions({ ...base, unplannedMeals: 6, leftovers: [{ dish: "Dal" }], useSoon: ["Paneer"] }).map((s) => s.id);
    expect(on).toEqual(["menu", "money", "recipes"]);
    expect(proactiveSuggestions({ ...base, unplannedMeals: 6, leftovers: [{ dish: "Dal" }], internOn: false })).toEqual([]);
    expect(proactiveSuggestions({ ...base, today: "2026-12-20" }).map((s) => s.id)).toEqual([]);
  });
  it("finds the same grocery twice and spending well above usual, without AI", () => {
    const s = proactiveSuggestions({
      ...base,
      internOn: false,
      list: [
        { name: "Milk", unit: "l", status: "needed", private: false },
        { name: "milk", unit: "pcs", status: "in_cart", private: false },
        { name: "Eggs", unit: "pcs", status: "bought", private: false },
      ],
      spending: [
        { category: "electricity", monthPaise: 450000, comparePaise: 250000 },
        { category: "groceries", monthPaise: 160000, comparePaise: 100000 }, // 1.6x but only ₹600 more
      ],
    });
    expect(s.map((x) => x.id)).toEqual(["groceries", "anomaly"]);
    expect(s[0].body).toBe("On the list more than once: Milk.");
    expect(s[1].body).toBe("₹4,500.00 so far this month, against ₹2,500.00 in a usual month.");
    expect(ANOMALY_MIN_PAISE).toBe(100000);
    // Cards never carry a question when the Intern is off.
    expect(s.every((x) => !x.prompt)).toBe(true);
  });
  it("month summary quotes ledger figures only", () => {
    const m = monthSummary("2026-11", [{ category: "groceries", spentPaise: 300000 }, { category: "wifi", spentPaise: 90000 }], [{ category: "groceries", spentPaise: 250000 }]);
    expect(m.totalPaise).toBe(390000);
    expect(m.categories[0]).toMatchObject({ spentPaise: 300000, changePaise: 50000 });
    expect(m.summary).toMatch(/₹3,900.00 shared spending, against ₹2,500.00/);
  });
  it("the scripted Intern answers each suggestion's question", () => {
    const ask = (t: string) => mockComplete({ messages: [{ role: "user", content: t }], tools: toolDefinitions(), today: "2026-12-05" });
    const cards = proactiveSuggestions({ ...base, unplannedMeals: 6, leftovers: [{ dish: "Dal" }] });
    expect(ask(cards.find((c) => c.id === "menu")!.prompt!).toolCalls[0]?.name).toBe("get_menu");
    expect(JSON.parse(ask(cards.find((c) => c.id === "money")!.prompt!).toolCalls[0].argumentsJson)).toEqual({ month: "2026-11" });
    expect(ask(cards.find((c) => c.id === "recipes")!.prompt!).message.content).toMatch(/Dal/);
  });
});

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : [p];
  });
}

describe("static guarantees (FSD-AI-05-AC1, AC2)", () => {
  it("the scheduled sweep has no path to the AI provider", () => {
    const seen = new Set<string>();
    const queue = ["src/app/api/push/sweep/route.ts"];
    while (queue.length) {
      const f = queue.pop()!;
      if (seen.has(f)) continue;
      seen.add(f);
      const src = readFileSync(f, "utf8");
      expect(src, f).not.toMatch(/@\/server\/ai|providers|GEMINI|generativelanguage/);
      for (const m of src.matchAll(/from "@\/(server\/[^"]+)"/g)) {
        for (const cand of [`src/${m[1]}.ts`, `src/${m[1]}/index.ts`])
          try {
            statSync(cand);
            queue.push(cand);
          } catch {
            /* not this one */
          }
      }
    }
    expect(seen.size).toBeGreaterThan(1);
  });
  it("suggestions only read: no writes, RPCs or notifications", () => {
    for (const f of ["src/server/ai/suggestions.ts", "src/domain/ai/suggestions.ts"]) {
      const src = readFileSync(f, "utf8");
      expect(src, f).not.toMatch(/\.rpc\(|\.insert\(|\.update\(|\.delete\(|enqueue|notify\(|providerFor|complete\(/);
    }
    // Its loaders are the same read-only ones the screens use.
    expect(files("src/server/ai").filter((f) => f.endsWith("suggestions.ts"))).toHaveLength(1);
  });
});
