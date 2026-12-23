import { describe, expect, it } from "vitest";
import { aiCostPaise, budgetUse, parseDecimal } from "@/domain/ai";

describe("Intern usage (D-071)", () => {
  it("parses prices and rates without floats", () => {
    expect(parseDecimal("0.075", 1_000_000)).toBe(75_000);
    expect(parseDecimal("85.2", 100)).toBe(8520);
    expect(parseDecimal("85", 100)).toBe(8500);
    expect(parseDecimal("85.123", 100)).toBeNull();
    expect(parseDecimal("-1", 100)).toBeNull();
    expect(parseDecimal(undefined, 100)).toBeNull();
  });
  it("matches the registry's worked example and rounds up", () => {
    // 1M input at $0.075 + 1M output at $0.30 = $0.375; at ₹85 = ₹31.875 → 3188 paise.
    expect(aiCostPaise(1_000_000, 1_000_000, { inMicroUsdPerMtok: 75_000, outMicroUsdPerMtok: 300_000, paisePerUsd: 8500 })).toBe(3188);
    expect(aiCostPaise(0, 0, { inMicroUsdPerMtok: 75_000, outMicroUsdPerMtok: 300_000, paisePerUsd: 8500 })).toBe(0);
    expect(aiCostPaise(1, 0, { inMicroUsdPerMtok: 75_000, outMicroUsdPerMtok: 300_000, paisePerUsd: 8500 })).toBe(1);
  });
  it("gives the 80% notice from 80% up", () => {
    expect(budgetUse(799, 1000)).toEqual({ percent: 79, notice: false });
    expect(budgetUse(800, 1000)).toEqual({ percent: 80, notice: true });
    expect(budgetUse(5000, 1000)).toEqual({ percent: 100, notice: true });
  });
});
