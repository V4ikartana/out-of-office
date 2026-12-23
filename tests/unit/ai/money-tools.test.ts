/**
 * Slice 10 part 2: the Intern's money, meals and staff tools. Demo fixtures only (D-015).
 */
import { describe, expect, it } from "vitest";
import {
  draftExpense,
  draftMealChoice,
  draftServiceAbsence,
  draftSettlement,
  mockComplete,
  parseToolCall,
  resolvePeople,
  statedByUser,
  systemPrompt,
  toolDefinitions,
} from "@/domain/ai";

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const C = "00000000-0000-4000-8000-00000000000c";
const roster = [
  { userId: A, displayName: "Demo Resident A" },
  { userId: B, displayName: "Demo Resident B" },
  { userId: C, displayName: "Demo Resident C" },
];
const X = "00000000-0000-4000-8000-0000000000e1";
const ctx = { meId: A, roster, today: "2026-12-15", expenseId: X };

describe("people", () => {
  it("resolves me, everyone and names, and refuses unknown or ambiguous ones", () => {
    expect(resolvePeople(["me", "Demo Resident B"], roster, A)).toEqual({ ok: true, ids: [A, B] });
    expect(resolvePeople(["everyone"], roster, A)).toEqual({ ok: true, ids: [A, B, C] });
    expect(resolvePeople(["resident c"], roster, A)).toEqual({ ok: true, ids: [C] }); // case-insensitive, partial words
    expect(resolvePeople(["Demo"], roster, A)).toMatchObject({ ok: false, message: /more than one/ });
    expect(resolvePeople(["Someone Else"], roster, A)).toMatchObject({ ok: false, message: /isn't a resident/ });
  });
});

describe("never guess people or money (FSD-AI-02-AC2, D-019 addendum)", () => {
  it("needs the amount and who shares it in the user's own words", () => {
    expect(statedByUser(["I paid 1,200 for wifi, split between all three"], { amountPaise: 120000, people: ["everyone"], roster })).toEqual({ ok: true });
    expect(statedByUser(["Maine aaj 1200 ka Wi-Fi bill bhara, teeno mein barabar"], { amountPaise: 120000, people: ["everyone"], roster })).toEqual({ ok: true });
    expect(statedByUser(["paid 500 for gas", "me and Resident B"], { amountPaise: 50000, people: ["me", "Demo Resident B"], roster })).toEqual({ ok: true });
    // The model's guesses: "kal 500 diye" says nothing about who shares it.
    expect(statedByUser(["kal 500 diye"], { amountPaise: 50000, people: ["everyone"], roster })).toMatchObject({ ok: false, missing: "people" });
    expect(statedByUser(["paid for wifi, split equally between everyone"], { amountPaise: 120000, people: ["everyone"], roster })).toMatchObject({ ok: false, missing: "amount" });
    expect(statedByUser(["paid 120 for wifi for everyone"], { amountPaise: 120000, people: ["everyone"], roster })).toMatchObject({ ok: false, missing: "amount" });
    // Real Gemini outputs (2026-12-16 smoke test, synthetic prompts): "teeno" expanded into names is fine…
    expect(statedByUser(["Maine aaj 1,200 ka Wi-Fi bill bhara, teeno mein barabar baant do"], { amountPaise: 120000, people: ["Demo Resident A", "Demo Resident B", "Demo Resident C"], roster, meId: A })).toEqual({ ok: true });
    // …but "everyone" invented for "paid 500 yesterday" is refused.
    expect(statedByUser(["paid 500 yesterday"], { amountPaise: 50000, people: ["everyone"], roster, meId: A })).toMatchObject({ ok: false, missing: "people" });
    expect(statedByUser(["paid 500 with Resident C"], { amountPaise: 50000, people: ["Demo Resident B"], roster })).toMatchObject({ ok: false, missing: "people" });
  });
});

describe("expense drafts", () => {
  it("builds an equal split through the expense form rules", () => {
    const r = draftExpense(
      { description: "Wi-Fi bill", category: "wifi", date: "2026-12-15", totalPaise: 100000, split: { method: "equal", people: ["everyone"] } },
      ctx,
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.payload.expense.total_paise).toBe(100000);
    expect(r.payload.expense.via).toBe("ai_confirmed");
    expect(r.payload.expense.shares.map((s: { share_paise: number }) => s.share_paise).sort()).toEqual([33333, 33333, 33334]);
    expect(r.payload.expense.payers).toEqual([{ user_id: A, amount_paise: 100000 }]);
    expect(r.preview.lines.join(" | ")).toMatch(/Paid by you/);
    expect(r.preview.notifies).toEqual([]);
  });

  it("handles exact amounts and percentages, and someone else paying", () => {
    const fixed = draftExpense(
      { description: "Gas", category: "gas", date: "2026-12-14", totalPaise: 90000, paidBy: "Demo Resident B", split: { method: "fixed", people: ["me", "Demo Resident B"], values: [30000, 60000] } },
      ctx,
    );
    expect(fixed.ok && fixed.payload.expense.payers).toEqual([{ user_id: B, amount_paise: 90000 }]);
    expect(fixed.ok && fixed.preview.lines.join(" ")).toMatch(/Paid by Demo Resident B \(recorded by you\)/);
    const pct = draftExpense(
      { description: "Groceries", category: "groceries", date: "2026-12-15", totalPaise: 90000, split: { method: "percent", people: ["me", "Demo Resident B", "Demo Resident C"], values: [50, 25, 25] } },
      ctx,
    );
    expect(pct.ok && pct.payload.expense.shares.map((s: { share_paise: number }) => s.share_paise)).toEqual([45000, 22500, 22500]);
  });

  it("refuses what the form refuses", () => {
    expect(draftExpense({ description: "Future", category: "wifi", date: "2026-12-20", totalPaise: 100, split: { method: "equal", people: ["me"] } }, ctx)).toMatchObject({ ok: false });
    expect(draftExpense({ description: "Bad", category: "wifi", date: "2026-12-15", totalPaise: 900, split: { method: "fixed", people: ["me"], values: [100] } }, ctx)).toMatchObject({ ok: false });
    expect(draftExpense({ description: "Bad", category: "wifi", date: "2026-12-15", totalPaise: 900, split: { method: "fixed", people: ["me", "everyone"], values: [100] } }, ctx)).toMatchObject({ ok: false });
  });
});

describe("payments, meals and staff drafts", () => {
  it("records only your own payment, and says nothing moves", () => {
    const r = draftSettlement({ to: "Demo Resident B", amountPaise: 50000, method: "upi" }, { ...ctx, plan: [{ from: A, to: B, amount: 40000 }], settlementId: X });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.payload).toEqual({ id: X, to: B, amount: 50000, method: "upi", reference: null });
    expect(r.preview.lines.join(" ")).toMatch(/Nothing is transferred by the app/);
    expect(r.preview.lines.join(" ")).toMatch(/more than the suggested/);
    expect(r.preview.notifies).toEqual(["Demo Resident B"]);
    expect(draftSettlement({ to: "me", amountPaise: 100, method: "cash" }, { ...ctx, plan: [], settlementId: X })).toMatchObject({ ok: false });
  });

  it("marks your own meal and warns after the cut-off", () => {
    const r = draftMealChoice({ date: "2026-12-15", meal: "dinner", state: "out" }, { now: new Date("2026-12-15T13:00:00Z"), today: "2026-12-15" });
    expect(r.ok && r.preview.title).toBe("You're out for dinner, Tue 15 Dec");
    expect(r.ok && r.preview.lines.join(" ")).toMatch(/cut-off/);
    expect(draftMealChoice({ date: "2026-12-14", meal: "dinner", state: "out" }, { now: new Date("2026-12-15T06:00:00Z"), today: "2026-12-15" })).toMatchObject({ ok: false });
  });

  it("reports a staff absence by role, with no reason required", () => {
    const providers = [
      { id: "p1", displayName: "Demo Cook", role: "cook" as const, status: "active" as const },
      { id: "p2", displayName: "Demo Helper", role: "cleaner" as const, status: "active" as const },
      { id: "p3", displayName: "Old Cook", role: "cook" as const, status: "ended" as const },
    ];
    const r = draftServiceAbsence({ who: "cook", from: "2026-12-16" }, { today: "2026-12-15", providers, otherNames: ["Demo Resident B"] });
    expect(r.ok && r.payload).toEqual({ provider_id: "p1", from: "2026-12-16", to: "2026-12-16", reason: null });
    expect(r.ok && r.preview.notifies).toEqual(["Demo Resident B"]);
    expect(draftServiceAbsence({ who: "driver", from: "2026-12-16" }, { today: "2026-12-15", providers, otherNames: [] })).toMatchObject({ ok: false });
  });
});

describe("registry and prompt", () => {
  it("keeps argument schemas flat (no oneOf) for Gemini", () => {
    for (const d of toolDefinitions()) expect(JSON.stringify(d.parameters), d.name).not.toMatch(/"(oneOf|anyOf)"/);
    expect(parseToolCall("draft_expense", JSON.stringify({ description: "x", category: "wifi", date: "2026-12-15", totalPaise: "1000", split: { method: "equal", people: ["me"] } })).ok).toBe(true);
    expect(parseToolCall("draft_settlement", JSON.stringify({ from: "Demo Resident B", to: "me", amountPaise: 100, method: "upi" })).ok).toBe(false);
  });

  it("lists residents by display name only", () => {
    const p = systemPrompt({ today: "2026-12-15", nowIst: "12:00", name: "Demo Resident A", plain: false, residents: ["Demo Resident A", "Demo Resident B"] });
    expect(p).toMatch(/Residents: Demo Resident A, Demo Resident B/);
    expect(p).not.toMatch(/@/);
  });
});

describe("mock provider, golden prompts (AI_TOOL_REGISTRY §9)", () => {
  const ask = (text: string) => mockComplete({ messages: [{ role: "user", content: text }], tools: toolDefinitions(), today: "2026-12-15" });
  const golden: [string, string | null][] = [
    ["Maine aaj 1,200 ka Wi-Fi bill bhara, teeno mein barabar baant do", "draft_expense"],
    ["paid 500 yesterday", null],
    ["Resident B ko 500 UPI kar diye", "draft_settlement"],
    ["Aaj raat ka dinner skip", "draft_meal_choice"],
    ["What's for dinner this week?", "get_menu"],
    ["Cook kal nahi aayegi", "draft_service_absence"],
    ["When does the maid come?", "get_service_schedule"],
    ["Show shared expenses this month", "get_shared_expenses"],
  ];
  for (const [prompt, tool] of golden)
    it(prompt, () => {
      const r = ask(prompt);
      if (tool) expect(r.toolCalls[0]?.name).toBe(tool);
      else {
        expect(r.toolCalls).toEqual([]);
        expect(r.message.content).toMatch(/\?/);
      }
    });
});
