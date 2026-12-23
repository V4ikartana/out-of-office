import { describe, expect, it } from "vitest";
import { ingredientLines } from "@/domain/meals";

describe("ingredientLines (D-063)", () => {
  it("cleans bullets and numbering and drops repeats", () => {
    expect(ingredientLines("- Onions\n* tomatoes, Tomato\n1. Jeera\n2) green  chillies\n\n•  Ghee")).toEqual([
      "Onions",
      "tomatoes",
      "Jeera",
      "green chillies",
      "Ghee",
    ]);
  });
  it("caps length and count", () => {
    expect(ingredientLines("x".repeat(80))[0]).toHaveLength(60);
    expect(ingredientLines(Array.from({ length: 40 }, (_, i) => `Item ${i}`).join("\n"))).toHaveLength(30);
  });
});
