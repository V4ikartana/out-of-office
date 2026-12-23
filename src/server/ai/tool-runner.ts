import "server-only";
import {
  draftAddItems,
  draftCashback,
  draftExpense,
  draftGuestNotice,
  draftMealChoice,
  draftMealPlan,
  draftMealPreference,
  draftServiceAbsence,
  draftSettlement,
  draftPurchase,
  draftGuestUpdate,
  draftGuestCancel,
  draftIssue,
  draftPoll,
  draftWatchlistItem,
  draftMoviePoll,
  menuGrounding,
  budgetSummary,
  savingsSummary,
  movieIdeas,
  monthSummary,
  shortDay,
  statedByUser,
  parseToolCall,
  type DraftPreview,
  type ToolArgs,
} from "@/domain/ai";
import { randomUUID } from "node:crypto";
import { categoryLabel, formatPaise } from "@/domain/finance";
import { ingredientLines, mealLabel } from "@/domain/meals";
import { WEEKDAYS, roleLabel } from "@/domain/staff";
import { addDays, addMonths, formatBusinessDate, isIsoDate, istToday } from "@/lib/dates";
import { agenda, eventDate } from "@/domain/calendar";
import { flags } from "@/lib/flags";
import type { Member } from "@/server/auth";
import {
  activeResidents,
  expenseDetail,
  householdBalances,
  householdCashback,
  householdResidents,
  recentExpenses,
} from "@/server/finance/queries";
import { budgetVsActual } from "@/server/finance/budgets";
import { guestNotices } from "@/server/household/guests";
import { householdMovies } from "@/server/household/polls";
import { houseRules } from "@/server/governance";
import { calendarEvents, householdLeftovers, mealDays, myFoodPrefs, sharedFoodNotes } from "@/server/household/meals";
import { groceryItems } from "@/server/household/queries";
import { pantryItems } from "@/server/household/pantry";
import { pantryForIntern } from "@/domain/pantry";
import { staffData } from "@/server/household/staff";

export type ToolResult = Record<string, unknown> & ({ rejected: true } | object);

/** Saves a draft and says what happened. The Intern and MCP each pass their own (D-081). */
export type Proposer = (tool: string, payload: object, preview: DraftPreview) => Promise<ToolResult>;

export interface ToolTurn {
  roster: { userId: string; displayName: string }[];
  /**
   * What the resident typed this turn, so the Intern drafts only amounts and people they actually said.
   * Null for an AI agent over MCP: its tool calls carry no words of the resident's, and the resident confirms
   * the exact preview in their own app instead (D-081).
   */
  userTexts: string[] | null;
}

/**
 * Runs one tool call for a resident: reads straight away, drafts through `propose`. Shared by the Intern and
 * the MCP server, so both offer exactly the same tools with the same checks.
 */
export async function runTool(
  me: Member,
  name: string,
  argsJson: string,
  propose: Proposer,
  turn: ToolTurn,
): Promise<ToolResult> {
  const said = (claim: Parameters<typeof statedByUser>[1]): ReturnType<typeof statedByUser> =>
    turn.userTexts === null ? { ok: true } : statedByUser(turn.userTexts, claim);
  const parsed = parseToolCall(name, argsJson);
  if (!parsed.ok) return { rejected: true, error: parsed.message };
  try {
    switch (parsed.name) {
      case "get_my_balance":
        return await myBalance(me);
      case "list_groceries":
        return await groceries(me);
      case "get_house_rules":
        return await rules(me);
      case "get_pantry":
        return {
          ...pantryForIntern(flags.pantry() ? await pantryItems(me.householdId) : [], istToday(new Date()), flags.pantry()),
          screen: "/household/pantry",
        };
      case "draft_add_items": {
        const list = (await groceryItems(me.householdId)).map((g) => ({
          id: g.id,
          name: g.name,
          quantity: g.quantity,
          unit: g.unit,
          status: g.status,
          private: g.private,
        }));
        const d = draftAddItems(parsed.args as ToolArgs<"draft_add_items">, {
          list,
        });
        return d.ok
          ? await propose(parsed.name, d.payload, d.preview)
          : { error: d.message };
      }
      case "draft_guest_notice": {
        const others = activeResidents(await householdResidents(me.householdId))
          .filter((r) => r.userId !== me.userId)
          .map((r) => r.displayName);
        const d = draftGuestNotice(
          parsed.args as ToolArgs<"draft_guest_notice">,
          { now: new Date(), otherNames: others },
        );
        return d.ok
          ? await propose(parsed.name, d.payload, d.preview)
          : { error: d.message };
      }
      case "get_shared_expenses":
        return await sharedExpenses(me, (parsed.args as ToolArgs<"get_shared_expenses">).days ?? 30, turn.roster);
      case "get_menu": {
        const a = parsed.args as ToolArgs<"get_menu">;
        return await menu(me, a.from ?? istToday(new Date()), a.days ?? 7);
      }
      case "get_service_schedule":
        return await schedule(me);
      case "draft_expense": {
        const a = parsed.args as ToolArgs<"draft_expense">;
        const stated = said({
          amountPaise: a.totalPaise,
          people: [
            ...(a.split.people ?? []),
            ...(a.split.items ?? []).flatMap((i) => i.people),
            ...(a.paidBy && a.paidBy !== "me" ? [a.paidBy] : []),
            ...(a.payers ?? []).map((p) => p.who).filter((w) => w !== "me"),
          ],
          roster: turn.roster,
          meId: me.userId,
        });
        if (!stated.ok) return { error: `Not drafted. ${stated.message}` };
        // Each payer's and each item's amount must also be the resident's own figure (D-030, D-071).
        for (const amountPaise of [...(a.payers ?? []).map((p) => p.amountPaise), ...(a.split.items ?? []).map((i) => i.amountPaise)]) {
          const each = said({ amountPaise, people: [], roster: turn.roster, meId: me.userId });
          if (!each.ok) return { error: `Not drafted. ${each.message}` };
        }
        const d = draftExpense(a, {
          meId: me.userId,
          roster: turn.roster,
          today: istToday(new Date()),
          expenseId: randomUUID(),
        });
        return d.ok ? await propose(parsed.name, d.payload, d.preview) : { error: d.message };
      }
      case "draft_cashback": {
        const a = parsed.args as ToolArgs<"draft_cashback">;
        const stated = said({ amountPaise: a.expectedPaise, people: [], roster: turn.roster, meId: me.userId });
        if (!stated.ok) return { error: `Not drafted. ${stated.message}` };
        const x = await expenseDetail(me.householdId, a.expenseId);
        const d = draftCashback(a, {
          meId: me.userId,
          expense: x ? { id: x.id, title: x.title, totalPaise: x.totalPaise, status: x.status, payerIds: x.payers.map((p) => p.userId) } : null,
        });
        return d.ok ? await propose(parsed.name, d.payload, d.preview) : { error: d.message };
      }
      case "list_shared_events": {
        const a = parsed.args as ToolArgs<"list_shared_events">;
        return await sharedEvents(me, a.from, a.to);
      }
      case "draft_settlement": {
        const a = parsed.args as ToolArgs<"draft_settlement">;
        const stated = said({ amountPaise: a.amountPaise, people: [a.to], roster: turn.roster, meId: me.userId });
        if (!stated.ok) return { error: `Not drafted. ${stated.message}` };
        const { plan } = await householdBalances(me.householdId);
        const d = draftSettlement(a, { meId: me.userId, roster: turn.roster, plan, settlementId: randomUUID() });
        return d.ok ? await propose(parsed.name, d.payload, d.preview) : { error: d.message };
      }
      case "draft_meal_choice": {
        const now = new Date();
        const d = draftMealChoice(parsed.args as ToolArgs<"draft_meal_choice">, { now, today: istToday(now) });
        return d.ok ? await propose(parsed.name, d.payload, d.preview) : { error: d.message };
      }
      case "draft_meal_plan": {
        const a = parsed.args as ToolArgs<"draft_meal_plan">;
        const today = istToday(new Date());
        const dates = a.entries.map((e) => e.date).sort();
        const current = dates[0] >= today ? await mealDays(me.householdId, me.userId, dates[0], dates[dates.length - 1]) : [];
        const d = draftMealPlan(a, { today, current });
        return d.ok ? await propose(parsed.name, d.payload, d.preview) : { error: d.message };
      }
      case "draft_meal_preference": {
        const d = draftMealPreference(parsed.args as ToolArgs<"draft_meal_preference">, {
          current: await myFoodPrefs(me.householdId, me.userId),
        });
        return d.ok ? await propose(parsed.name, d.payload, d.preview) : { error: d.message };
      }
      case "draft_service_absence": {
        const { providers } = await staffData(me.householdId);
        const d = draftServiceAbsence(parsed.args as ToolArgs<"draft_service_absence">, {
          today: istToday(new Date()),
          providers: providers.map((p) => ({ id: p.id, displayName: p.displayName, role: p.role, status: p.status })),
          otherNames: turn.roster.filter((r) => r.userId !== me.userId).map((r) => r.displayName),
        });
        return d.ok ? await propose(parsed.name, d.payload, d.preview) : { error: d.message };
      }
      case "suggest_menu": {
        const a = parsed.args as ToolArgs<"suggest_menu">;
        const today = istToday(new Date());
        const [slots, recent, notes, leftovers] = await Promise.all([
          mealDays(me.householdId, me.userId, a.date, a.date),
          mealDays(me.householdId, me.userId, addDays(today, -14), addDays(today, -1)),
          sharedFoodNotes(me.householdId),
          householdLeftovers(me.householdId),
        ]);
        const slot = slots.find((x) => x.meal === a.meal) ?? null;
        return menuGrounding(a, {
          slot,
          recentDishes: recent.map((x) => x.dish).filter((d): d is string => !!d),
          diets: [...new Set(notes.map((n) => n.diet).filter((d): d is string => !!d))],
          allergies: [...new Set(notes.flatMap((n) => n.allergies))],
          leftovers: leftovers.filter((l) => l.useBy >= today),
        });
      }
      case "suggest_shopping_list": {
        const a = parsed.args as ToolArgs<"suggest_shopping_list">;
        const today = istToday(new Date());
        const [slots, list, pantry] = await Promise.all([
          mealDays(me.householdId, me.userId, today, addDays(today, (a.days ?? 7) - 1)),
          groceryItems(me.householdId),
          flags.pantry() ? pantryItems(me.householdId) : Promise.resolve([]),
        ]);
        const planned = slots
          .filter((x) => x.dish && !x.cancelled)
          .map((x) => ({
            date: x.date,
            meal: x.meal,
            dish: x.dish!,
            servings: x.inCount + x.extraServings,
            ingredients: x.recipeText ? ingredientLines(x.recipeText) : null,
          }));
        const stock = pantryForIntern(pantry, today, flags.pantry());
        return {
          summary: `${planned.length ? `Planned: ${planned.map((d) => d.dish).join(", ")}.` : "Nothing planned in those days."} ${
            a.dishes?.length ? `Also asked about: ${a.dishes.join(", ")}.` : ""
          }`.trim(),
          plannedDishes: planned,
          askedDishes: a.dishes ?? [],
          alreadyOnList: list
            .filter((g) => g.status === "needed" || g.status === "in_cart")
            .slice(0, 60)
            .map((g) => ({ name: g.name, quantity: g.quantity, unit: g.unit })),
          pantry: stock.pantry,
          note: "Ingredients come only from recipes residents saved; if null, suggest from the dish name. No prices. If pantry is null, say you don't know what's in stock.",
          screen: "/household/groceries",
        };
      }
      case "draft_purchase": {
        const a = parsed.args as ToolArgs<"draft_purchase">;
        if (a.expense) {
          const stated = said({ amountPaise: a.expense.totalPaise, people: a.expense.people, roster: turn.roster, meId: me.userId });
          if (!stated.ok) return { error: `Not drafted. ${stated.message}` };
        }
        const list = (await groceryItems(me.householdId)).map((g) => ({
          id: g.id,
          name: g.name,
          quantity: g.quantity,
          unit: g.unit,
          status: g.status,
          private: g.private,
        }));
        const d = draftPurchase(a, { list, meId: me.userId, roster: turn.roster, today: istToday(new Date()), expenseId: randomUUID() });
        return d.ok ? await propose(parsed.name, d.payload, d.preview) : { error: d.message };
      }
      case "draft_guest_update":
      case "draft_guest_cancel": {
        const ctx = {
          meId: me.userId,
          now: new Date(),
          notices: await guestNotices(me.householdId),
          otherNames: turn.roster.filter((r) => r.userId !== me.userId).map((r) => r.displayName),
        };
        const d =
          parsed.name === "draft_guest_update"
            ? draftGuestUpdate(parsed.args as ToolArgs<"draft_guest_update">, ctx)
            : draftGuestCancel(parsed.args as ToolArgs<"draft_guest_cancel">, ctx);
        return d.ok ? await propose(parsed.name, d.payload, d.preview) : { error: d.message };
      }
      case "draft_issue": {
        const d = draftIssue(parsed.args as ToolArgs<"draft_issue">, {
          otherNames: turn.roster.filter((r) => r.userId !== me.userId).map((r) => r.displayName),
        });
        return d.ok ? await propose(parsed.name, d.payload, d.preview) : { error: d.message };
      }
      case "draft_poll": {
        const a = parsed.args as ToolArgs<"draft_poll">;
        if (a.commitmentPaise) {
          const stated = said({ amountPaise: a.commitmentPaise, people: [], roster: turn.roster, meId: me.userId });
          if (!stated.ok) return { error: `Not drafted. ${stated.message}` };
        }
        const d = draftPoll(a, { now: new Date(), otherNames: turn.roster.filter((r) => r.userId !== me.userId).map((r) => r.displayName) });
        return d.ok ? await propose(parsed.name, d.payload, d.preview) : { error: d.message };
      }
      case "suggest_movies": {
        const a = parsed.args as ToolArgs<"suggest_movies">;
        return movieIdeas(await householdMovies(me.householdId, me.userId), a);
      }
      case "draft_watchlist_item": {
        const d = draftWatchlistItem(parsed.args as ToolArgs<"draft_watchlist_item">, {
          thisYear: Number(istToday(new Date()).slice(0, 4)),
          films: await householdMovies(me.householdId, me.userId),
        });
        return d.ok ? await propose(parsed.name, d.payload, d.preview) : { error: d.message };
      }
      case "draft_movie_poll": {
        const d = draftMoviePoll(parsed.args as ToolArgs<"draft_movie_poll">, {
          now: new Date(),
          films: await householdMovies(me.householdId, me.userId),
          otherNames: turn.roster.filter((r) => r.userId !== me.userId).map((r) => r.displayName),
        });
        return d.ok ? await propose(parsed.name, d.payload, d.preview) : { error: d.message };
      }
      case "get_budget_summary": {
        const a = parsed.args as ToolArgs<"get_budget_summary">;
        const month = `${a.month ?? istToday(new Date()).slice(0, 7)}-01`;
        return budgetSummary(await budgetVsActual(me.householdId, month), { month, category: a.category });
      }
      case "get_month_summary": {
        const a = parsed.args as ToolArgs<"get_month_summary">;
        const thisMonth = istToday(new Date()).slice(0, 7);
        const month = a.month ?? addMonths(thisMonth, -1);
        const [rows, prev] = await Promise.all([
          budgetVsActual(me.householdId, `${month}-01`),
          budgetVsActual(me.householdId, `${addMonths(month, -1)}-01`),
        ]);
        return monthSummary(month, rows, prev);
      }
      case "get_confirmed_savings": {
        const a = parsed.args as ToolArgs<"get_confirmed_savings">;
        return savingsSummary(await householdCashback(me.householdId), a);
      }
    }
  } catch {
    return { error: "That lookup failed. Nothing was saved." };
  }
}



async function myBalance(me: Member) {
  const [{ balances, plan }, residents] = await Promise.all([
    householdBalances(me.householdId),
    householdResidents(me.householdId),
  ]);
  const name = (id: string) =>
    id === me.userId
      ? "you"
      : (residents.find((r) => r.userId === id)?.displayName ??
        "a former resident");
  const net = balances.get(me.userId) ?? 0;
  const mine = plan.filter((t) => t.from === me.userId || t.to === me.userId);
  const summary =
    (net > 0
      ? `The household owes you ${formatPaise(net)}.`
      : net < 0
        ? `You owe the household ${formatPaise(-net)}.`
        : "You're settled up.") +
    (mine.length
      ? ` Suggested: ${mine.map((t) => (t.from === me.userId ? `pay ${name(t.to)} ${formatPaise(t.amount)}` : `${name(t.from)} pays you ${formatPaise(t.amount)}`)).join("; ")}.`
      : "");
  return {
    summary,
    netPaise: net,
    suggestedTransfers: mine.map((t) => ({
      from: name(t.from),
      to: name(t.to),
      amountPaise: t.amount,
    })),
    screen: "/finance",
  };
}

async function groceries(me: Member) {
  const items = (await groceryItems(me.householdId))
    .filter((g) => g.status === "needed" || g.status === "in_cart")
    .slice(0, 60);
  const summary = items.length
    ? `On the list: ${items.map((g) => `${g.name} (${Number(g.quantity)} ${g.unit})${g.status === "in_cart" ? " in the cart" : ""}`).join(", ")}.`
    : "The grocery list is empty.";
  return {
    summary,
    items: items.map((g) => ({
      id: g.id,
      name: g.name,
      quantity: g.quantity,
      unit: g.unit,
      status: g.status,
      onlyYou: g.private,
    })),
    screen: "/household/groceries",
  };
}

async function rules(me: Member) {
  const current = (await houseRules(me.householdId)).current;
  if (!current)
    return {
      summary:
        "There are no agreed house rules yet. Anyone can propose some at /household/rules.",
      rules: null,
    };
  return {
    summary: `House rules version ${current.version}, agreed by everyone, in effect from ${formatBusinessDate(current.effectiveFrom)}. They're at /household/rules.`,
    rules: {
      version: current.version,
      effectiveFrom: current.effectiveFrom,
      text: current.body.slice(0, 6000),
    },
  };
}

async function sharedExpenses(
  me: Member,
  days: number,
  roster: { userId: string; displayName: string }[],
) {
  const since = addDays(istToday(new Date()), -days);
  const name = (id: string) =>
    id === me.userId ? "you" : (roster.find((r) => r.userId === id)?.displayName ?? "a former resident");
  const rows = (await recentExpenses(me.householdId, 100))
    .filter((e) => e.status === "posted" && e.expenseDate >= since)
    .slice(0, 40);
  const total = rows.reduce((n, e) => n + e.totalPaise, 0);
  return {
    summary: rows.length
      ? `${rows.length} shared expense${rows.length === 1 ? "" : "s"} in the last ${days} days, ${formatPaise(total)} in all: ${rows
          .slice(0, 12)
          .map((e) => `${e.title} ${formatPaise(e.totalPaise)} on ${shortDay(e.expenseDate)}, paid by ${e.payers.map((p) => name(p.userId)).join(" and ")}`)
          .join("; ")}.`
      : `No shared expenses in the last ${days} days.`,
    expenses: rows.map((e) => ({
      id: e.id,
      title: e.title,
      category: categoryLabel(e.category),
      date: e.expenseDate,
      totalPaise: e.totalPaise,
      paidBy: e.payers.map((p) => name(p.userId)),
    })),
    screen: "/finance/expenses",
  };
}

/** The shared calendar for a range (AI_TOOL_REGISTRY §6.21): titles, dates and times only. */
async function sharedEvents(me: Member, from?: string, to?: string) {
  const today = istToday(new Date());
  const start = from && isIsoDate(from) ? from : today;
  let end = to && isIsoDate(to) && to >= start ? to : addDays(start, 13);
  if (end > addDays(start, 61)) end = addDays(start, 61);
  const range = { from: start, to: end };
  const { events } = await calendarEvents(me.householdId, range, { meals: true });
  const time = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" });
  const list = agenda(events, range)
    .slice(0, 60)
    .map((e) => ({
      type: e.source,
      title: e.title,
      date: eventDate(e),
      time: e.allDay ? null : time.format(new Date(e.start)),
      cancelled: !!e.cancelled,
    }));
  return {
    from: start,
    to: end,
    events: list,
    summary: list.length
      ? `${list.length} item${list.length === 1 ? "" : "s"} from ${shortDay(start)} to ${shortDay(end)}.`
      : `Nothing on the calendar from ${shortDay(start)} to ${shortDay(end)}.`,
    screen: "/household/calendar",
  };
}

/** Dishes and totals only: who is in or out is never shared (D-025). */
async function menu(me: Member, from: string, days: number) {
  const [all, notes, leftovers] = await Promise.all([
    mealDays(me.householdId, me.userId, from, addDays(from, days - 1)),
    sharedFoodNotes(me.householdId),
    householdLeftovers(me.householdId),
  ]);
  const today = istToday(new Date());
  const slots = all.filter((s) => s.dish || s.cancelled);
  // Shared notes only, never whose (D-063): the same anonymous view as the cook sheet.
  const diets = [...new Set(notes.map((n) => n.diet).filter((d): d is string => !!d))];
  const allergies = [...new Set(notes.flatMap((n) => n.allergies))];
  return {
    summary: slots.length
      ? slots
          .map((s) =>
            s.cancelled
              ? `${shortDay(s.date)} ${mealLabel(s.meal).toLowerCase()}: cancelled`
              : `${shortDay(s.date)} ${mealLabel(s.meal).toLowerCase()}: ${s.dish} (${s.inCount} in)`,
          )
          .join("; ")
      : "Nothing is planned on the menu for those days yet.",
    meals: slots.map((s) => ({ date: s.date, meal: s.meal, dish: s.dish, cancelled: s.cancelled, inCount: s.inCount })),
    leftovers: leftovers
      .filter((l) => l.useBy >= today)
      .map((l) => ({ dish: l.dish, portions: l.portions, useBy: l.useBy })),
    sharedFoodNotes: {
      diets,
      allergies,
      note: "Shared by residents themselves, unverified and incomplete. Suggestions must avoid these; residents check allergens.",
    },
    screen: "/household/meals",
  };
}

/** Names, roles, visit times and absences. Never pay, phone numbers or reasons. */
async function schedule(me: Member) {
  const today = istToday(new Date());
  const { providers, slots, absences } = await staffData(me.householdId);
  const active = providers.filter((p) => p.status === "active");
  const lines = active.map((p) => {
    const times = slots
      .filter((s) => s.providerId === p.id)
      .map((s) => `${WEEKDAYS[s.weekday - 1]} ${s.startTime}–${s.endTime}`);
    const away = absences
      .filter((a) => a.providerId === p.id && a.status === "reported" && a.dateTo >= today)
      .map((a) => (a.dateFrom === a.dateTo ? shortDay(a.dateFrom) : `${shortDay(a.dateFrom)} to ${shortDay(a.dateTo)}`));
    return `${p.displayName} (${roleLabel(p.role)}): ${times.length ? times.join(", ") : "no set times"}${away.length ? `; away ${away.join(", ")}` : ""}`;
  });
  return {
    summary: lines.length ? lines.join(". ") + "." : "No household staff are listed.",
    screen: "/household/staff",
  };
}
