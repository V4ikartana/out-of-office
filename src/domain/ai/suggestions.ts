/**
 * BR-AI-05 proactive suggestions (FSD §8.5, D-077). Worked out here, without any AI call: plain rules over
 * what the resident can already see. A card either links to a screen or offers a question the resident
 * can send to the Intern with one tap. Nothing is written, nobody else is told, nothing is bought or paid.
 */
import { categoryLabel, formatPaise } from "@/domain/finance";
import { groceryKey } from "@/domain/groceries";
import { addMonths, formatMonth } from "@/lib/dates";

export interface Suggestion {
  id: "menu" | "money" | "groceries" | "anomaly" | "recipes";
  title: string;
  body: string;
  /** A question to send to the Intern when tapped (needs the Intern switched on). */
  prompt?: string;
  /** Or a screen to open. */
  href?: string;
}

export interface SuggestionInput {
  today: string;
  /** Meals in the next 7 days with no dish yet (not cancelled). */
  unplannedMeals: number;
  /** Shared list items still needed or in the cart. */
  list: readonly { name: string; unit: string; status: string; private: boolean }[];
  /** This month's shared spending by category, and the comparison: usual months if marked, else last month. */
  spending: readonly { category: string; monthPaise: number; comparePaise: number | null }[];
  compareLabel: "usual" | "last month";
  leftovers: readonly { dish: string }[];
  useSoon: readonly string[];
  /** The Intern is on for this resident, so question cards can be offered. */
  internOn: boolean;
}

/** Anomaly: at least 1.5 times the comparison and at least ₹1,000 more. Facts only, no guessing why. */
export const ANOMALY_RATIO = 1.5;
export const ANOMALY_MIN_PAISE = 1_00_000;

export function proactiveSuggestions(x: SuggestionInput): Suggestion[] {
  const out: Suggestion[] = [];
  if (x.internOn && x.unplannedMeals >= 3)
    out.push({
      id: "menu",
      title: "Plan the week's meals",
      body: `${x.unplannedMeals} meals in the next 7 days have nothing planned.`,
      prompt: "Suggest dishes for the meals with nothing planned in the next 7 days, avoiding what we had recently.",
    });

  const lastMonth = addMonths(x.today.slice(0, 7), -1);
  if (x.internOn && Number(x.today.slice(8, 10)) <= 10)
    out.push({
      id: "money",
      title: `${formatMonth(`${lastMonth}-01`)} in money`,
      body: "A short summary of last month's shared spending, from the ledger.",
      prompt: `Summarise our shared spending for ${lastMonth} compared with the month before.`,
    });

  // Same item twice on the list (different units, or once shared and once private-to-you).
  const groups = new Map<string, string[]>();
  for (const i of x.list.filter((l) => l.status === "needed" || l.status === "in_cart")) {
    const k = groceryKey(i.name);
    groups.set(k, [...(groups.get(k) ?? []), i.name]);
  }
  const dupes = [...groups.values()].filter((g) => g.length > 1).map((g) => g[0]);
  if (dupes.length)
    out.push({
      id: "groceries",
      title: "Tidy the grocery list",
      body: `On the list more than once: ${dupes.slice(0, 5).join(", ")}${dupes.length > 5 ? " and more" : ""}.`,
      href: "/household/groceries",
    });

  const high = x.spending
    .filter((s) => s.comparePaise !== null && s.comparePaise > 0 && s.monthPaise >= s.comparePaise * ANOMALY_RATIO && s.monthPaise - s.comparePaise >= ANOMALY_MIN_PAISE)
    .sort((a, b) => b.monthPaise - b.comparePaise! - (a.monthPaise - a.comparePaise!));
  if (high.length) {
    const h = high[0];
    out.push({
      id: "anomaly",
      title: `${categoryLabel(h.category)} is higher than ${x.compareLabel === "usual" ? "usual" : "last month"}`,
      body: `${formatPaise(h.monthPaise)} so far this month, against ${formatPaise(h.comparePaise!)} ${x.compareLabel === "usual" ? "in a usual month" : "last month"}.${high.length > 1 ? ` ${high.length - 1} more categor${high.length === 2 ? "y is" : "ies are"} up too.` : ""}`,
      href: "/finance/budgets",
    });
  }

  const useUp = [...new Set([...x.leftovers.map((l) => l.dish), ...x.useSoon])].slice(0, 5);
  if (x.internOn && useUp.length)
    out.push({
      id: "recipes",
      title: "Use it up",
      body: `Leftovers or food to use soon: ${useUp.join(", ")}.`,
      prompt: `Suggest a couple of simple recipe ideas that use up: ${useUp.join(", ")}.`,
    });
  return out;
}

/** Grounding for "summarise last month" (get_month_summary): ledger figures only. */
export function monthSummary(
  month: string,
  rows: readonly { category: string; spentPaise: number }[],
  previous: readonly { category: string; spentPaise: number }[],
) {
  const total = rows.reduce((s, r) => s + r.spentPaise, 0);
  const before = previous.reduce((s, r) => s + r.spentPaise, 0);
  const byCat = rows
    .filter((r) => r.spentPaise > 0)
    .sort((a, b) => b.spentPaise - a.spentPaise)
    .map((r) => {
      const p = previous.find((x) => x.category === r.category)?.spentPaise ?? 0;
      return { category: categoryLabel(r.category), spentPaise: r.spentPaise, previousPaise: p, changePaise: r.spentPaise - p };
    });
  return {
    month,
    summary: total
      ? `${formatMonth(`${month}-01`)}: ${formatPaise(total)} shared spending${before ? `, against ${formatPaise(before)} the month before` : ""}. Biggest: ${byCat
          .slice(0, 3)
          .map((c) => `${c.category} ${formatPaise(c.spentPaise)}`)
          .join(", ")}.`
      : `No shared spending recorded for ${formatMonth(`${month}-01`)}.`,
    totalPaise: total,
    previousTotalPaise: before,
    categories: byCat,
    note: "From the ledger, net of credited cashback. Quote these figures; don't add reasons you don't know.",
    screen: "/finance/summary",
  };
}
