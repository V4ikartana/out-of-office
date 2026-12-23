/**
 * Intern usage in plain numbers (AI_TOOL_REGISTRY §12, D-071). Pure. Money is integer paise: prices are held as
 * micro-USD per million tokens and the rate as paise per USD, so no float touches the result.
 */
export interface AiPrices {
  inMicroUsdPerMtok: number;
  outMicroUsdPerMtok: number;
  paisePerUsd: number;
}

/** "0.075" (USD per million tokens) → 75000 micro-USD; "85.20" (₹ per USD) → 8520 paise. null if malformed. */
export function parseDecimal(value: string | undefined, scale: number): number | null {
  if (!value || !/^\d{1,6}(\.\d{1,6})?$/.test(value.trim())) return null;
  const [whole, frac = ""] = value.trim().split(".");
  const digits = Math.log10(scale);
  if (frac.length > digits) return null;
  return Number(whole) * scale + Number(frac.padEnd(digits, "0") || "0");
}

/** cost = ceil((in × price_in + out × price_out) / 1e6 tokens × rate), in paise. */
export function aiCostPaise(inputTokens: number, outputTokens: number, p: AiPrices): number {
  const microUsdTimesMtok = BigInt(inputTokens) * BigInt(p.inMicroUsdPerMtok) + BigInt(outputTokens) * BigInt(p.outMicroUsdPerMtok);
  const num = microUsdTimesMtok * BigInt(p.paisePerUsd);
  const den = 1_000_000n * 1_000_000n;
  return Number((num + den - 1n) / den);
}

/** Whole percent of the monthly ceiling used (floored), and whether the 80% notice applies. */
export function budgetUse(usedTokens: number, ceilingTokens: number): { percent: number; notice: boolean } {
  const percent = ceilingTokens > 0 ? Math.min(100, Math.floor((usedTokens * 100) / ceilingTokens)) : 100;
  return { percent, notice: percent >= 80 };
}
