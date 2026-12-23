import "server-only";
import { proactiveSuggestions, type Suggestion } from "@/domain/ai";
import { pantryForIntern } from "@/domain/pantry";
import { addDays, addMonths, istToday } from "@/lib/dates";
import { flags } from "@/lib/flags";
import type { Member } from "@/server/auth";
import { budgetVsActual, usualComparison } from "@/server/finance/budgets";
import { householdLeftovers, mealDays } from "@/server/household/meals";
import { pantryItems } from "@/server/household/pantry";
import { groceryItems } from "@/server/household/queries";

/**
 * Proactive suggestion cards (BR-AI-05, D-077). Plain reads with the resident's own session: no AI call,
 * no writes, no notifications. If any read fails the cards are simply left out.
 */
export async function suggestionsFor(me: Member, internOn: boolean): Promise<Suggestion[]> {
  try {
    const today = istToday(new Date());
    const month = today.slice(0, 7);
    const [meals, list, usual, leftovers, pantry] = await Promise.all([
      mealDays(me.householdId, me.userId, today, addDays(today, 6)),
      groceryItems(me.householdId),
      usualComparison(me.householdId, `${month}-01`),
      householdLeftovers(me.householdId),
      flags.pantry() ? pantryItems(me.householdId) : Promise.resolve([]),
    ]);
    let spending: { category: string; monthPaise: number; comparePaise: number | null }[];
    let compareLabel: "usual" | "last month" = "usual";
    if (usual.usualMonths.length) {
      spending = usual.rows.map((r) => ({ category: r.category, monthPaise: r.monthPaise, comparePaise: r.usualPaise }));
    } else {
      compareLabel = "last month";
      const [now, before] = await Promise.all([
        budgetVsActual(me.householdId, `${month}-01`),
        budgetVsActual(me.householdId, `${addMonths(month, -1)}-01`),
      ]);
      spending = now.map((r) => ({
        category: r.category,
        monthPaise: r.spentPaise,
        comparePaise: before.find((b) => b.category === r.category)?.spentPaise ?? null,
      }));
    }
    const stock = pantryForIntern(pantry, today, flags.pantry()).pantry ?? [];
    return proactiveSuggestions({
      today,
      unplannedMeals: meals.filter((m) => !m.dish && !m.cancelled).length,
      list: list.map((g) => ({ name: g.name, unit: g.unit, status: g.status, private: g.private })),
      spending,
      compareLabel,
      leftovers: leftovers.filter((l) => l.useBy >= today),
      useSoon: stock.filter((p) => p.expiresSoon).map((p) => p.name),
      internOn,
    });
  } catch {
    return [];
  }
}
