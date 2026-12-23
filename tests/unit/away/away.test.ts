/** "I'm away" (D-089). Invented dates only. */
import { describe, expect, it } from "vitest";
import { awayWords, checkAway, covers, isOver, mealPoint, nextMeal, onHome, type Away, type MealPoint } from "@/domain/away";

const at = (date: string, meal: MealPoint["meal"]): MealPoint => ({ date, meal });
const trip: Away = { id: "x", userId: "a", first: at("2027-01-08", "dinner"), back: at("2027-01-11", "lunch") }; // Fri to Mon

describe("being away", () => {
  it("covers from the first meal missed up to, not including, the one they're back for", () => {
    expect(covers(trip, at("2027-01-08", "lunch"))).toBe(false);
    expect(covers(trip, at("2027-01-08", "dinner"))).toBe(true);
    expect(covers(trip, at("2027-01-11", "breakfast"))).toBe(true);
    expect(covers(trip, at("2027-01-11", "lunch"))).toBe(false);
    expect(isOver(trip, at("2027-01-11", "lunch"))).toBe(true);
  });
  it("is on Home from three days before until they're back", () => {
    expect(onHome(trip, at("2027-01-04", "dinner"))).toBe(false);
    expect(onHome(trip, at("2027-01-05", "breakfast"))).toBe(true);
    expect(onHome(trip, at("2027-01-11", "lunch"))).toBe(false);
  });
  it("says it in words", () => {
    expect(awayWords(trip, at("2027-01-06", "lunch"))).toBe("away from Friday dinner until Monday lunch");
    expect(awayWords(trip, at("2027-01-08", "dinner"))).toBe("away until Monday lunch");
    expect(awayWords(trip, at("2027-01-10", "dinner"))).toBe("away until tomorrow's lunch");
    expect(mealPoint(at("2027-01-08", "dinner"), "2027-01-01")).toBe("Friday, 8 Jan, dinner");
    expect(mealPoint(at("2027-01-08", "dinner"), "2027-01-08")).toBe("today's dinner");
  });
  it("knows the next meal in India", () => {
    expect(nextMeal(new Date("2027-01-08T10:29:00Z"))).toEqual(at("2027-01-08", "lunch")); // 15:59 IST
    expect(nextMeal(new Date("2027-01-08T10:30:00Z"))).toEqual(at("2027-01-08", "dinner"));
    expect(nextMeal(new Date("2027-01-08T17:30:00Z"))).toEqual(at("2027-01-09", "breakfast"));
  });
  it("checks the form", () => {
    const now = at("2027-01-08", "lunch");
    const check = (firstDate: string, firstMeal: string, backDate: string, backMeal: string) => checkAway({ firstDate, firstMeal, backDate, backMeal }, now);
    expect(check("2027-01-08", "dinner", "2027-01-11", "lunch").ok).toBe(true);
    expect(check("2027-01-08", "breakfast", "2027-01-11", "lunch")).toMatchObject({ error: expect.stringMatching(/already over/) });
    expect(check("2027-01-11", "lunch", "2027-01-11", "lunch")).toMatchObject({ error: expect.stringMatching(/come after/) });
    expect(check("2027-01-10", "lunch", "2027-04-11", "lunch")).toMatchObject({ error: expect.stringMatching(/90 days/) });
    expect(check("2028-02-01", "lunch", "2028-02-02", "lunch")).toMatchObject({ error: expect.stringMatching(/year/) });
    expect(check("", "lunch", "2027-02-30", "brunch").ok).toBe(false);
  });
});
