import { describe, expect, it } from "vitest";
import {
  ESSENTIAL_EVENTS,
  backoffMinutes,
  classifyPushResponse,
  digestText,
  isEssential,
} from "@/domain/notifications/push";

describe("backoffMinutes", () => {
  it("waits 1, 5, 30, then 120 minutes and gives up after the fourth failure", () => {
    expect([1, 2, 3, 4].map(backoffMinutes)).toEqual([1, 5, 30, 120]);
    expect(backoffMinutes(5)).toBeNull();
  });
});

describe("classifyPushResponse", () => {
  it("maps push service answers to what happens next", () => {
    expect(classifyPushResponse(201)).toBe("sent");
    expect(classifyPushResponse(404)).toBe("gone");
    expect(classifyPushResponse(410)).toBe("gone");
    expect(classifyPushResponse(429)).toBe("retry");
    expect(classifyPushResponse(503)).toBe("retry");
    expect(classifyPushResponse(null)).toBe("retry"); // network error or timeout
    expect(classifyPushResponse(400)).toBe("drop");
    expect(classifyPushResponse(403)).toBe("drop");
    expect(classifyPushResponse(413)).toBe("drop");
  });
});

describe("essential events (household choice B)", () => {
  it("covers guest notices, staff absences, money to confirm, bills due, votes and urgent repairs", () => {
    for (const t of ["guest.created", "guest.cancelled", "service.absence", "settlement.recorded", "bill.due", "proposal.created", "poll.created", "repair.urgent",
      "expense.added", "service.paid", "calendar.cancelled", "meal.cancelled"]) {
      expect(isEssential(t)).toBe(true);
    }
    for (const t of ["pantry.expiring", "repair.resolved", "budget.changed", "digest.ready"]) expect(isEssential(t)).toBe(false);
    expect(ESSENTIAL_EVENTS.length).toBeGreaterThan(8);
  });
});

describe("digestText", () => {
  it("counts only, nothing private", () => {
    expect(digestText(1)).toEqual({ title: "OOO", body: "1 household update today. Open OOO to see it." });
    expect(digestText(4).body).toBe("4 household updates today. Open OOO to see them.");
  });
});

import { PUSH_CATEGORIES } from "@/domain/notifications/push";

describe("settings input", () => {
  it("offers a switch for each category that has essential events", () => {
    expect(PUSH_CATEGORIES.map((c) => c.id)).toEqual(["guests", "staff", "finance", "decisions", "calendar", "kitchen", "occasions"]);
  });
});
