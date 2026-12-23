/**
 * Money primitives. All amounts are integer paise (D-002).
 * Pure module: safe to import from client and server.
 */

export type Paise = number;

export class MoneyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MoneyError";
  }
}

export function assertPaise(
  value: unknown,
  label = "amount",
): asserts value is Paise {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) {
    throw new MoneyError(
      `${label} must be an integer number of paise, got ${String(value)}`,
    );
  }
}

export function assertPositivePaise(
  value: unknown,
  label = "amount",
): asserts value is Paise {
  assertPaise(value, label);
  if (value <= 0) throw new MoneyError(`${label} must be greater than zero`);
}

/**
 * Parse a user-typed rupee string ("1,000", "333.5", "₹ 12.05") into paise.
 * Rejects more than two decimal places instead of rounding silently.
 */
export function parseRupees(input: string): Paise {
  const cleaned = input.replace(/[₹,\s]/g, "").replace(/^INR/i, "");
  if (!/^-?\d+(\.\d{1,2})?$/.test(cleaned)) {
    throw new MoneyError(
      `"${input}" is not a valid rupee amount (max two decimals)`,
    );
  }
  const negative = cleaned.startsWith("-");
  const [whole, frac = ""] = cleaned.replace("-", "").split(".");
  const paise = Number(whole) * 100 + Number(frac.padEnd(2, "0"));
  const result = negative ? -paise : paise;
  assertPaise(result);
  return result;
}

const inr = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** ₹1,000.00 — Indian digit grouping. Uses integer maths, never float division for the fraction. */
export function formatPaise(
  paise: Paise,
  opts: { compact?: boolean } = {},
): string {
  assertPaise(paise);
  const negative = paise < 0;
  const abs = Math.abs(paise);
  const rupees = Math.trunc(abs / 100);
  const frac = abs % 100;
  if (opts.compact && frac === 0) {
    const s = inr.format(rupees).replace(/\.00$/, "");
    return negative ? `-${s}` : s;
  }
  // Format whole rupees with grouping, then append exact paise.
  const grouped = inr.format(rupees).replace(/\.00$/, "");
  const s = `${grouped}.${String(frac).padStart(2, "0")}`;
  return negative ? `-${s}` : s;
}

export function sumPaise(values: readonly Paise[]): Paise {
  let total = 0;
  for (const v of values) {
    assertPaise(v);
    total += v;
  }
  assertPaise(total, "sum");
  return total;
}

/** Paise → plain rupee text ("333.33", "-0.50") for input fields and CSV. Integer maths only. */
export function paiseToInput(paise: Paise): string {
  assertPaise(paise);
  const abs = Math.abs(paise);
  return `${paise < 0 ? "-" : ""}${Math.trunc(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}
