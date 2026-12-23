/** Inbox wording for housemate notices (D-082). */
import { describe, expect, it } from "vitest";
import { renderInbox } from "@/domain/notifications";

const say = (eventType: string, payload: Record<string, unknown>) =>
  renderInbox({ eventType, actorName: "Demo Resident A", payload, title: "t", body: "b", viewerId: "me", nameOf: (id) => (id === "c" ? "Demo Resident C" : "A resident") }).text;

describe("housemate notices", () => {
  it("money, with the reader's own share", () => {
    const x = { title: "Demo dinner", total_paise: 90000, shares: { me: 30000, c: 60000 } };
    expect(say("expense.added", x)).toBe("Demo Resident A added “Demo dinner” (₹900.00, your share ₹300.00).");
    expect(say("expense.added", { ...x, shares: { c: 90000 } })).toBe("Demo Resident A added “Demo dinner” (₹900.00).");
    expect(say("expense.corrected", x)).toBe("Demo Resident A corrected “Demo dinner” (₹900.00, your share ₹300.00). Balances are updated.");
    expect(say("expense.reversed", x)).toBe("Demo Resident A reversed “Demo dinner” (₹900.00). Balances are updated.");
    expect(say("rent.paid", { month: "2026-12-01", shares: { me: 100000 } })).toBe("Demo Resident A paid the rent for December 2026, your share ₹1,000.00.");
    expect(say("deposit.recorded", { kind: "refund", member_id: "c", amount_paise: 5000 })).toBe("Demo Resident A recorded a deposit refund of ₹50.00 for Demo Resident C.");
    expect(say("deposit.recorded", { kind: "refund", member_id: "me", amount_paise: 5000 })).toContain("for you.");
    expect(say("budget.changed", { category: "eating_out", amount_paise: 500000 })).toBe("Demo Resident A set the eating out budget to ₹5,000.00 a month.");
    expect(say("budget.changed", { category: "eating_out", amount_paise: null })).toBe("Demo Resident A removed the eating out budget.");
    expect(say("bill.changed", { name: "Demo Wi-Fi", amount_paise: 120000, due_day: 5 })).toBe("Demo Resident A changed the recurring bill “Demo Wi-Fi”, usually ₹1,200.00, due on day 5.");
  });

  it("house and people", () => {
    const e = { title: "Demo pest control", starts_at: "2026-12-17T13:30:00.000Z", all_day: false };
    expect(say("calendar.added", e)).toBe("Demo Resident A added “Demo pest control” to the calendar, Thu, 17 Dec, 7:00 pm.");
    expect(say("calendar.updated", e)).toBe("Demo Resident A changed “Demo pest control”: now Thu, 17 Dec, 7:00 pm.");
    expect(say("meal.cancelled", { date: "2026-12-17", meal: "dinner" })).toMatch(/^Demo Resident A cancelled dinner on .*17 Dec.*\. Plan your own food\.$/);
    expect(say("service.status", { role: "cook", status: "paused" })).toBe("Cook: paused (Demo Resident A updated it).");
    expect(say("member.left", { member_id: "c" })).toBe("Demo Resident C has moved out.");
    expect(say("exit.settled", { member_id: "me" })).toBe("Your move-out is settled in full.");
  });
});
