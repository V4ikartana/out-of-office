import { describe, expect, it } from "vitest";
import { nextThreeMeals } from "@/domain/meals";

const at = (ist: string) => nextThreeMeals(new Date(`${ist}:00+05:30`)).map((m) => `${m.label} ${m.day} ${m.date}`);

describe("nextThreeMeals", () => {
  it("is all of today until breakfast is over", () => {
    const all = ["Breakfast Today 2026-12-23", "Lunch Today 2026-12-23", "Dinner Today 2026-12-23"];
    expect(at("2026-12-23T00:01")).toEqual(all);
    expect(at("2026-12-23T10:59")).toEqual(all);
  });
  it("runs into tomorrow once a meal is over", () => {
    expect(at("2026-12-23T11:00")).toEqual(["Lunch Today 2026-12-23", "Dinner Today 2026-12-23", "Breakfast Tomorrow 2026-12-24"]);
    expect(at("2026-12-23T16:00")).toEqual(["Dinner Today 2026-12-23", "Breakfast Tomorrow 2026-12-24", "Lunch Tomorrow 2026-12-24"]);
  });
  it("is all of tomorrow late at night, across a month end", () => {
    expect(at("2026-12-31T23:00")).toEqual(["Breakfast Tomorrow 2027-01-01", "Lunch Tomorrow 2027-01-01", "Dinner Tomorrow 2027-01-01"]);
  });
});
