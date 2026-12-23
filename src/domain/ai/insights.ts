/**
 * D-076: what the Intern's five new read tools return. Pure shaping of data the resident can already see,
 * so the rules (no attribution, no invented figures, unknowns labelled) are unit-tested here.
 */
import { categoryLabel, formatPaise } from "@/domain/finance";
import { mealLabel } from "@/domain/meals";
import { shortDay } from "./household-drafts";

// ── Menu ideas ───────────────────────────────────────────────────────────────

export function menuGrounding(
  args: { date: string; meal: string; servings?: number; budgetPaise?: number; cuisineHint?: string },
  ctx: {
    slot: { dish: string | null; inCount: number; cancelled: boolean } | null;
    recentDishes: readonly string[];
    diets: readonly string[];
    allergies: readonly string[];
    leftovers: readonly { dish: string; portions: number; useBy: string }[];
  },
) {
  const servings = args.servings ?? ctx.slot?.inCount ?? null;
  const recent = [...new Set(ctx.recentDishes.map((d) => d.trim()).filter(Boolean))].slice(0, 30);
  const when = `${shortDay(args.date)} ${mealLabel(args.meal).toLowerCase()}`;
  return {
    summary: [
      `${when}: ${servings === null ? "how many are in isn't known" : `${servings} serving${servings === 1 ? "" : "s"}`}`,
      ctx.slot?.cancelled ? "this meal is cancelled" : ctx.slot?.dish ? `already planned: ${ctx.slot.dish}` : "nothing planned yet",
      args.budgetPaise ? `budget ${formatPaise(args.budgetPaise)} (prices aren't known; costs are estimates)` : null,
    ]
      .filter(Boolean)
      .join("; ") + ".",
    servings,
    budgetPaise: args.budgetPaise ?? null,
    cuisineHint: args.cuisineHint ?? null,
    alreadyPlanned: ctx.slot?.dish ?? null,
    cancelled: ctx.slot?.cancelled ?? false,
    recentDishes: recent,
    leftoversToUse: ctx.leftovers.map((l) => ({ dish: l.dish, portions: l.portions, useBy: l.useBy })),
    sharedFoodNotes: {
      diets: [...ctx.diets],
      allergies: [...ctx.allergies],
      note: "Shared by residents themselves, unverified and incomplete. Avoid these; residents check allergens.",
    },
    notes: ["Prices are not known: label any cost as an estimate.", "Nothing is saved until they confirm a draft_meal_plan card."],
    screen: "/household/meals/plan",
  };
}

// ── Budgets and savings ──────────────────────────────────────────────────────

export function budgetSummary(
  rows: readonly { category: string; budgetPaise: number | null; committed: boolean; spentPaise: number }[],
  args: { month: string; category?: string },
) {
  const pick = args.category ? rows.filter((r) => r.category === args.category) : rows;
  const shown = args.category && pick.length === 0 ? [{ category: args.category, budgetPaise: null, committed: false, spentPaise: 0 }] : pick;
  const out = shown.map((r) => ({
    category: categoryLabel(r.category),
    budgetPaise: r.budgetPaise,
    actualPaise: r.spentPaise,
    remainingPaise: r.budgetPaise === null ? null : r.budgetPaise - r.spentPaise,
    agreed: r.committed,
  }));
  const unknowns = out.filter((r) => r.budgetPaise === null).map((r) => `No budget agreed for ${r.category.toLowerCase()}.`);
  return {
    month: args.month.slice(0, 7),
    summary: out.length
      ? out
          .map((r) =>
            r.budgetPaise === null
              ? `${r.category}: ${formatPaise(r.actualPaise)} spent, no budget agreed`
              : `${r.category}: ${formatPaise(r.actualPaise)} of ${formatPaise(r.budgetPaise)}${r.remainingPaise! < 0 ? ` (over by ${formatPaise(-r.remainingPaise!)})` : ` (${formatPaise(r.remainingPaise!)} left)`}`,
          )
          .join("; ") + "."
      : "No shared spending or budgets for that month.",
    rows: out,
    unknowns,
    note: "Actual is shared spending from the ledger, net of credited cashback.",
    screen: "/finance/budgets",
  };
}

export interface CashbackFact {
  expenseDate: string;
  expenseStatus: "posted" | "reversed";
  expectedPaise: number | null;
  creditedPaise: number;
  status: string;
  confirmedAt: string | null;
}

/** Confirmed = credited. Expected-but-not-credited is provisional. There is no savings baseline, so none is claimed. */
export function savingsSummary(rows: readonly CashbackFact[], args: { month?: string }) {
  const inMonth = (r: CashbackFact) => !args.month || r.expenseDate.slice(0, 7) === args.month;
  const live = rows.filter((r) => r.expenseStatus === "posted" && inMonth(r));
  const credited = live.filter((r) => r.status !== "reversed" && r.status !== "rejected").reduce((s, r) => s + r.creditedPaise, 0);
  const pending = live
    .filter((r) => r.status === "expected" || r.status === "partially_credited")
    .reduce((s, r) => s + Math.max(0, (r.expectedPaise ?? 0) - r.creditedPaise), 0);
  const period = args.month ? `in ${args.month}` : "so far";
  return {
    summary: `Cashback credited ${period}: ${formatPaise(credited)}. Still only expected (provisional): ${formatPaise(pending)}.`,
    creditedCashbackPaise: credited,
    pendingCashbackPaise: pending,
    savingsVsBaseline: null,
    unknowns: ["Residents haven't agreed a savings baseline, so no other savings can be claimed."],
    screen: "/finance/cashback",
  };
}

// ── Films ────────────────────────────────────────────────────────────────────

export function movieIdeas(
  films: readonly {
    id: string;
    title: string;
    year: number | null;
    genres: readonly string[];
    status: "suggested" | "watched" | "removed";
    whereToWatch: string | null;
    average: string | null;
    watchedOn: string | null;
  }[],
  args: { genres?: readonly string[]; count?: number },
) {
  const wanted = args.genres?.length ? new Set(args.genres) : null;
  const fits = (g: readonly string[]) => !wanted || g.some((x) => wanted.has(x));
  const watchlist = films
    .filter((f) => f.status === "suggested" && fits(f.genres))
    .slice(0, args.count ?? 10)
    .map((f) => ({ id: f.id, title: f.title, year: f.year, genres: [...f.genres], whereToWatch: f.whereToWatch }));
  const watched = films
    .filter((f) => f.status === "watched")
    .sort((a, b) => (b.watchedOn ?? "").localeCompare(a.watchedOn ?? ""))
    .slice(0, 20)
    .map((f) => ({ title: f.title, year: f.year, averageStars: f.average }));
  return {
    summary: watchlist.length
      ? `On the watchlist${wanted ? ` (${[...wanted].join(", ")})` : ""}: ${watchlist.map((f) => f.title).join(", ")}.`
      : `Nothing on the watchlist${wanted ? ` for ${[...wanted].join(", ")}` : ""}.`,
    watchlist,
    watched,
    metadataProvider: null,
    note: "Titles not on the watchlist are only ideas. Never give links or say where to download.",
    screen: "/household/movies",
  };
}
