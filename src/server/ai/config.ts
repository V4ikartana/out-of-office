import "server-only";
import { parseDecimal, type AiPrices, type ProviderId } from "@/domain/ai";

/**
 * Server-only AI settings (AI_TOOL_REGISTRY §2.1, §12). Anything missing or malformed means the
 * Intern is off, with an honest reason, never a crash.
 */
export interface AiConfig {
  provider: ProviderId;
  /** Why it's off, when it is. */
  offReason: string | null;
  baseUrl: string;
  apiKey: string;
  model: string;
  fallbackModel: string | null;
  timeoutMs: number;
  maxOutputTokens: number;
  userDailyRequests: number;
  userDailyTokens: number;
  householdMonthlyTokens: number;
  actionSecret: string;
  /** For "cost in rupees" (D-071): null unless prices and the rate are all set. Never fetched. */
  prices: AiPrices | null;
  /** When the rupee rate was last set by hand, shown next to the figure. */
  rateAsOf: string | null;
}

const int = (
  v: string | undefined,
  fallback: number,
  min: number,
  max: number,
) => {
  const n = Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : fallback;
};

export function aiConfig(): AiConfig {
  const requested = process.env.AI_PROVIDER ?? "disabled";
  const base = {
    baseUrl: (process.env.AI_BASE_URL ?? "").replace(/\/+$/, ""),
    apiKey: process.env.AI_API_KEY ?? "",
    model: process.env.AI_MODEL ?? "",
    fallbackModel: process.env.AI_FALLBACK_MODEL || null,
    timeoutMs: int(process.env.AI_TIMEOUT_MS, 20_000, 2_000, 60_000),
    maxOutputTokens: int(process.env.AI_MAX_OUTPUT_TOKENS, 1024, 64, 4096),
    userDailyRequests: int(process.env.AI_USER_DAILY_REQUESTS, 40, 1, 1000),
    userDailyTokens: int(
      process.env.AI_USER_DAILY_TOKENS,
      60_000,
      1000,
      5_000_000,
    ),
    householdMonthlyTokens: int(
      process.env.AI_HOUSEHOLD_MONTHLY_TOKENS,
      1_500_000,
      1000,
      100_000_000,
    ),
    actionSecret: process.env.AI_ACTION_SECRET ?? "",
    prices: prices(),
    rateAsOf: /^\d{4}-\d{2}-\d{2}$/.test(process.env.AI_USD_INR_AS_OF ?? "") ? (process.env.AI_USD_INR_AS_OF as string) : null,
  };
  const off = (offReason: string): AiConfig => ({
    ...base,
    provider: "disabled",
    offReason,
  });
  if (requested !== "mock" && requested !== "openai_compatible")
    return off("The Intern is switched off in this environment.");
  if (base.actionSecret.length < 32)
    return off("The Intern isn't set up here yet (no confirmation secret).");
  if (requested === "openai_compatible") {
    if (
      !/^https:\/\/[a-z0-9.-]+(\/[\w./-]*)?$/i.test(base.baseUrl) ||
      !base.apiKey ||
      !/^[\w.:/-]{1,80}$/.test(base.model)
    )
      return off("The Intern's AI provider isn't fully configured here.");
  }
  return { ...base, provider: requested, offReason: null };
}

function prices(): AiPrices | null {
  const inP = parseDecimal(process.env.AI_PRICE_IN_USD_PER_MTOK, 1_000_000);
  const outP = parseDecimal(process.env.AI_PRICE_OUT_USD_PER_MTOK, 1_000_000);
  const rate = parseDecimal(process.env.AI_USD_INR_RATE, 100);
  return inP === null || outP === null || rate === null || rate === 0
    ? null
    : { inMicroUsdPerMtok: inP, outMicroUsdPerMtok: outP, paisePerUsd: rate };
}
