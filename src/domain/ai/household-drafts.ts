/**
 * Slice 10 part 2: the Intern's money, meals and staff drafts. Each one runs the same pure builder
 * the manual form uses, so a draft can never hold anything the form would refuse.
 *
 * Money drafts also pass `statedByUser`: the amount and who shares it must appear in the resident's
 * own words (FSD-AI-02-AC2). Models fill gaps with plausible guesses ("everyone", a round number);
 * the server refuses those and the Intern asks instead.
 */
import {
  buildExpenseDraft,
  buildSettlement,
  categoryLabel,
  expenseRpcPayload,
  formatPaise,
  paymentMethodLabel,
  suggestedAmount,
  type Transfer,
} from "@/domain/finance";
import { isPastCutoff, mealLabel, type Meal } from "@/domain/meals";
import { buildAbsence, roleLabel, STAFF_ROLES, type StaffRole } from "@/domain/staff";
import { addDays } from "@/lib/dates";
import type { DraftResult, ToolArgs } from "./tools";

export interface Resident {
  userId: string;
  displayName: string;
}

const words = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter(Boolean);

const ME = new Set(["me", "myself", "i", "you", "mujhe", "main"]);
const EVERYONE = new Set(["everyone", "everybody", "all", "sab", "sabhi", "teeno", "teenon", "tino"]);

/** "me", "everyone" or a resident's name (whole name, or words that pick out one resident). */
export function resolvePeople(
  names: readonly string[],
  roster: readonly Resident[],
  meId: string,
): { ok: true; ids: string[] } | { ok: false; message: string } {
  const ids: string[] = [];
  const add = (id: string) => {
    if (!ids.includes(id)) ids.push(id);
  };
  for (const raw of names) {
    const q = words(raw);
    if (q.length === 1 && ME.has(q[0])) {
      add(meId);
      continue;
    }
    if (q.length >= 1 && q.every((w) => EVERYONE.has(w) || w === "of" || w === "us" || w === "three")) {
      roster.forEach((r) => add(r.userId));
      continue;
    }
    const exact = roster.filter((r) => r.displayName.trim().toLowerCase() === raw.trim().toLowerCase());
    const matches = exact.length
      ? exact
      : roster.filter((r) => {
          const name = words(r.displayName);
          return q.length > 0 && q.every((w) => name.includes(w));
        });
    if (matches.length === 0) return { ok: false, message: `${raw.slice(0, 40)} isn't a resident here.` };
    if (matches.length > 1) return { ok: false, message: `"${raw.slice(0, 40)}" matches more than one resident. Use their full name.` };
    add(matches[0].userId);
  }
  return { ok: true, ids };
}

/** Rupee amounts written in the text, in paise: "1,200", "₹1200.50", "1.2k". */
function statedAmounts(text: string): number[] {
  const out: number[] = [];
  const cleaned = text.toLowerCase().replace(/(\d),(?=\d)/g, "$1");
  for (const m of cleaned.matchAll(/(\d+(?:\.\d{1,2})?)\s*(k\b)?/g)) {
    const [whole, frac = ""] = m[1].split(".");
    let p = Number(whole) * 100 + Number(frac.padEnd(2, "0") || 0);
    if (m[2]) p *= 1000;
    out.push(p);
  }
  return out;
}

const ME_STATED = new Set(["me", "myself", "us", "we", "both", "mujhe", "hum", "humne", "hamara", "hamare", "mera", "mere"]);
const EVERYONE_STATED = /\b(everyone|everybody|all (three|of us)|sab(hi|ko| mein| me)?|teeno[n]?|tino|three ways|3 ways|whole (flat|house))\b/;

/**
 * Did the resident say this themselves? The amount must be a number in their messages, and each
 * person ("everyone" included) must be named or clearly referred to. Returns what to ask about.
 */
export function statedByUser(
  userTexts: readonly string[],
  claim: { amountPaise: number; people: readonly string[]; roster: readonly Resident[]; meId?: string },
): { ok: true } | { ok: false; missing: "amount" | "people"; message: string } {
  const text = userTexts.join("\n");
  if (!statedAmounts(text).includes(claim.amountPaise))
    return { ok: false, missing: "amount", message: "Ask the resident for the exact amount; don't use one they didn't say." };
  const lower = text.toLowerCase();
  const said = new Set(words(text));
  for (const person of claim.people) {
    const q = words(person);
    if (q.length === 1 && ME.has(q[0])) {
      if (![...ME_STATED].some((w) => said.has(w)) && !EVERYONE_STATED.test(lower))
        return { ok: false, missing: "people", message: "Ask who shares it; they didn't say they're included." };
      continue;
    }
    if (q.every((w) => EVERYONE.has(w) || w === "of" || w === "us" || w === "three")) {
      if (!EVERYONE_STATED.test(lower))
        return { ok: false, missing: "people", message: "Ask who shares it; they didn't say everyone does." };
      continue;
    }
    // A named resident: the message must contain a word of their name that no other resident has.
    const match = claim.roster.find((r) => r.displayName.trim().toLowerCase() === person.trim().toLowerCase())
      ?? claim.roster.find((r) => q.every((w) => words(r.displayName).includes(w)));
    if (!match) return { ok: false, missing: "people", message: `Ask who ${person.slice(0, 40)} is.` };
    // "teeno" / "everyone" covers each resident by name; the requester's own name counts as "me".
    if (EVERYONE_STATED.test(lower)) continue;
    if (match.userId === claim.meId && [...ME_STATED].some((w) => said.has(w))) continue;
    const others = claim.roster.filter((r) => r.userId !== match.userId).flatMap((r) => words(r.displayName));
    const distinctive = words(match.displayName).filter((w) => !others.includes(w));
    const named = distinctive.length
      ? distinctive.some((w) => said.has(w))
      : lower.includes(match.displayName.toLowerCase());
    if (!named) return { ok: false, missing: "people", message: `Ask who shares it; they didn't mention ${match.displayName}.` };
  }
  return { ok: true };
}

const rupeeString = (p: number) => `${Math.trunc(p / 100)}.${String(p % 100).padStart(2, "0")}`;

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "Tue 15 Dec". */
export function shortDay(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return `${DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${d} ${MONTHS[m - 1]}`;
}

const SPLIT_WORDS = { equal: "equally", fixed: "by exact amounts", percent: "by percentage", weight: "by shares", item: "by item" } as const;

export interface ExpensePayload {
  expense: ReturnType<typeof expenseRpcPayload>;
}

export function draftExpense(
  args: ToolArgs<"draft_expense">,
  ctx: { meId: string; roster: readonly Resident[]; today: string; expenseId: string },
): DraftResult<ExpensePayload> {
  const { method, values } = args.split;
  const nameOf = (id: string) =>
    id === ctx.meId ? "you" : (ctx.roster.find((r) => r.userId === id)?.displayName ?? "someone");

  // Who paid: one person (paidBy, default the requester) or several with amounts (D-071).
  let payerId: string;
  const payerAmounts: Record<string, string> = {};
  if (args.payers) {
    if (args.paidBy) return { ok: false, message: "Use either paidBy or payers, not both." };
    for (const p of args.payers) {
      const r = resolvePeople([p.who], ctx.roster, ctx.meId);
      if (!r.ok) return r;
      if (r.ids.length !== 1) return { ok: false, message: "Name each payer separately." };
      if (payerAmounts[r.ids[0]]) return { ok: false, message: "Each payer once, with what they paid." };
      payerAmounts[r.ids[0]] = rupeeString(p.amountPaise);
    }
    payerId = Object.keys(payerAmounts)[0];
  } else {
    const payer = resolvePeople([args.paidBy ?? "me"], ctx.roster, ctx.meId);
    if (!payer.ok) return payer;
    if (payer.ids.length !== 1) return { ok: false, message: "Say which one person paid." };
    payerId = payer.ids[0];
  }

  let participants: string[] = [];
  const byValue: Record<string, string> = {};
  const items: { label: string; amount: string; participants: string[] }[] = [];
  if (method === "item") {
    if (!args.split.items?.length) return { ok: false, message: "List each item with its amount and who shares it." };
    for (const it of args.split.items) {
      const r = resolvePeople(it.people, ctx.roster, ctx.meId);
      if (!r.ok) return r;
      items.push({ label: it.name, amount: rupeeString(it.amountPaise), participants: r.ids });
    }
    participants = ctx.roster.map((m) => m.userId).filter((id) => items.some((i) => i.participants.includes(id)));
  } else {
    const people = args.split.people;
    if (!people?.length) return { ok: false, message: "Ask who shares it." };
    const resolved = resolvePeople(people, ctx.roster, ctx.meId);
    if (!resolved.ok) return resolved;
    participants = resolved.ids;
    if (method !== "equal") {
      if (people.some((p) => words(p).some((w) => EVERYONE.has(w))))
        return { ok: false, message: "With amounts, percentages or shares, list each person by name instead of everyone." };
      if (!values || values.length !== people.length || resolved.ids.length !== people.length)
        return { ok: false, message: "Give one value for each person, in the same order." };
      resolved.ids.forEach((id, i) => {
        byValue[id] = method === "fixed" ? rupeeString(values[i]) : String(values[i]);
      });
    }
  }

  const r = buildExpenseDraft(
    {
      id: ctx.expenseId,
      title: args.description,
      category: args.category,
      expenseDate: args.date,
      amount: rupeeString(args.totalPaise),
      payerId,
      multiPayer: !!args.payers,
      payerAmounts,
      method,
      participants,
      values: byValue,
      items,
      notes: args.notes ?? "",
    },
    { memberIds: ctx.roster.map((m) => m.userId), today: ctx.today },
  );
  if (!r.ok) return { ok: false, message: r.errors[0].message };

  const shares = [...r.shares].map(([id, p]) => `${nameOf(id)} ${formatPaise(p)}`);
  const paidLine = args.payers
    ? `Paid by ${r.draft.payers.map((p) => `${nameOf(p.memberId)} ${formatPaise(p.amount)}`).join(", ")}${r.draft.payers.some((p) => p.memberId !== ctx.meId) ? " (recorded by you)" : ""}`
    : payerId === ctx.meId
      ? "Paid by you"
      : `Paid by ${nameOf(payerId)} (recorded by you)`;
  return {
    ok: true,
    payload: { expense: expenseRpcPayload({ ...r.draft, via: "ai_confirmed" }) },
    preview: {
      title: `${r.draft.title} · ${formatPaise(r.total)}`,
      lines: [
        paidLine,
        ...(method === "item" ? items.map((i) => `${i.label} ₹${i.amount}: ${i.participants.map(nameOf).join(", ")}`) : []),
        `Split ${SPLIT_WORDS[method]}: ${shares.join(", ")}`,
        `${categoryLabel(args.category)} · ${shortDay(args.date)}. The Intern picked the category and date: check them.`,
      ],
      notifies: [],
    },
  };
}

export interface CashbackPayload {
  expense_id: string;
  expected: number;
  program: string | null;
}

/** Expected cashback only (D-071): booking it as credited stays on the Cashback screen, by the recipient. */
export function draftCashback(
  args: ToolArgs<"draft_cashback">,
  ctx: { meId: string; expense: { id: string; title: string; totalPaise: number; status: string; payerIds: string[] } | null },
): DraftResult<CashbackPayload> {
  const x = ctx.expense;
  if (!x || x.status !== "posted") return { ok: false, message: "Couldn't find that shared expense. Ask which one it was." };
  if (!x.payerIds.includes(ctx.meId)) return { ok: false, message: "Only someone who paid this expense can note cashback on it." };
  if (args.expectedPaise > x.totalPaise) return { ok: false, message: "Cashback can't be more than the expense." };
  const program = args.program?.trim() || null;
  return {
    ok: true,
    payload: { expense_id: x.id, expected: args.expectedPaise, program },
    preview: {
      title: `Expected cashback · ${formatPaise(args.expectedPaise)}`,
      lines: [
        `On "${x.title}" (${formatPaise(x.totalPaise)})${program ? ` · ${program}` : ""}`,
        "Only expected: balances don't change until you mark it credited on the Cashback screen.",
      ],
      notifies: [],
    },
  };
}

export interface SettlementPayload {
  id: string;
  to: string;
  amount: number;
  method: string;
  reference: string | null;
}

export function draftSettlement(
  args: ToolArgs<"draft_settlement">,
  ctx: { meId: string; roster: readonly Resident[]; plan: readonly Transfer[]; settlementId: string },
): DraftResult<SettlementPayload> {
  const to = resolvePeople([args.to], ctx.roster, ctx.meId);
  if (!to.ok) return to;
  if (to.ids.length !== 1) return { ok: false, message: "Say which one resident you paid." };
  const r = buildSettlement(
    {
      id: ctx.settlementId,
      toId: to.ids[0],
      amount: rupeeString(args.amountPaise),
      method: args.method,
      reference: args.reference ?? "",
    },
    { meId: ctx.meId, memberIds: ctx.roster.map((m) => m.userId), plan: ctx.plan },
  );
  if (!r.ok) return { ok: false, message: r.errors[0].message };
  const s = r.settlement;
  const name = ctx.roster.find((m) => m.userId === s.toId)?.displayName ?? "them";
  const owed = suggestedAmount(ctx.plan, ctx.meId, s.toId);
  return {
    ok: true,
    payload: { id: s.id, to: s.toId, amount: s.amount, method: s.method, reference: s.reference },
    preview: {
      title: `You paid ${name} ${formatPaise(s.amount)}`,
      lines: [
        `By ${paymentMethodLabel(s.method)}${s.reference ? ` · ${s.reference}` : ""}`,
        `Nothing is transferred by the app: this records a payment you already made. Balances change once ${name} confirms it.`,
        ...(owed > 0 && s.amount > owed
          ? [`That's more than the suggested settle-up (${formatPaise(owed)}). You can still record it.`]
          : owed === 0
            ? ["The suggested settle-up doesn't have you paying them. You can still record it."]
            : []),
      ],
      notifies: [name],
    },
  };
}

export interface MealPayload {
  date: string;
  meal: Meal;
  state: "in" | "out";
}

export function draftMealChoice(
  args: ToolArgs<"draft_meal_choice">,
  ctx: { now: Date; today: string },
): DraftResult<MealPayload> {
  const meal = args.meal as Meal;
  if (args.date < ctx.today) return { ok: false, message: "Meals can be changed from today onwards." };
  if (args.date > addDays(ctx.today, 60)) return { ok: false, message: "Choose a date in the next two months." };
  const late = isPastCutoff(args.date, meal, ctx.now);
  return {
    ok: true,
    payload: { date: args.date, meal, state: args.state },
    preview: {
      title: `You're ${args.state} for ${mealLabel(meal).toLowerCase()}, ${shortDay(args.date)}`,
      lines: late
        ? ["It's past the cut-off, so this counts as a late change: the cook may already have planned for you, and the others get a note that a meal changed (not who)."]
        : ["Only the total is shared. Nobody sees who is in or out."],
      notifies: [],
    },
  };
}

export interface AbsencePayload {
  provider_id: string;
  from: string;
  to: string;
  reason: null;
}

export interface ProviderSummary {
  id: string;
  displayName: string;
  role: StaffRole;
  status: "active" | "paused" | "ended";
}

export function draftServiceAbsence(
  args: ToolArgs<"draft_service_absence">,
  ctx: { today: string; providers: readonly ProviderSummary[]; otherNames: string[] },
): DraftResult<AbsencePayload> {
  const who = args.who.trim().toLowerCase();
  const active = ctx.providers.filter((p) => p.status === "active");
  const role = STAFF_ROLES.find((r) => r.role === who || r.label.toLowerCase() === who)?.role;
  const matches = active.filter((p) => (role ? p.role === role : p.displayName.toLowerCase().includes(who)));
  if (matches.length === 0) return { ok: false, message: `There's no current ${args.who.slice(0, 40)} on the staff list.` };
  if (matches.length > 1) return { ok: false, message: `More than one person matches ${args.who.slice(0, 40)}. Use their name.` };
  const p = matches[0];
  const r = buildAbsence({ from: args.from, to: args.to ?? "", reason: "", note: "" }, { today: ctx.today });
  if (!r.ok) return { ok: false, message: r.message };
  const a = r.absence;
  return {
    ok: true,
    payload: { provider_id: p.id, from: a.dateFrom, to: a.dateTo, reason: null },
    preview: {
      title: `${p.displayName} (${roleLabel(p.role)}) is away ${a.dateFrom === a.dateTo ? shortDay(a.dateFrom) : `${shortDay(a.dateFrom)} to ${shortDay(a.dateTo)}`}`,
      lines: ["No reason is recorded."],
      notifies: ctx.otherNames,
    },
  };
}

export interface MealPlanPayload {
  entries: { date: string; meal: Meal; dish: string; notes: string | null; basis: string | null }[];
}

/**
 * Menu ideas into the shared plan (AI_TOOL_REGISTRY §6.9, D-071). `basis` is the dish planned when the draft was
 * made, read on the server; the database refuses the draft if a slot changed since.
 */
export function draftMealPlan(
  args: ToolArgs<"draft_meal_plan">,
  ctx: { today: string; current: readonly { date: string; meal: string; dish: string | null; cancelled: boolean }[] },
): DraftResult<MealPlanPayload> {
  const seen = new Set<string>();
  const entries: MealPlanPayload["entries"] = [];
  const lines: string[] = [];
  for (const e of [...args.entries].sort((a, b) => (a.date === b.date ? MEAL_ORDER[a.meal] - MEAL_ORDER[b.meal] : a.date < b.date ? -1 : 1))) {
    if (e.date < ctx.today) return { ok: false, message: "Meals can be planned from today onwards." };
    if (e.date > addDays(ctx.today, 60)) return { ok: false, message: "Choose dates in the next two months." };
    const k = `${e.date}:${e.meal}`;
    if (seen.has(k)) return { ok: false, message: "One dish per meal: combine them, like 'Dal and rice'." };
    seen.add(k);
    const now = ctx.current.find((c) => c.date === e.date && c.meal === e.meal);
    if (now?.cancelled) return { ok: false, message: `${shortDay(e.date)} ${mealLabel(e.meal as Meal).toLowerCase()} was cancelled. Plan it on the Meals screen.` };
    const basis = now?.dish ?? null;
    if (basis && basis.toLowerCase() === e.dish.toLowerCase()) continue; // already planned: nothing to change
    entries.push({ date: e.date, meal: e.meal as Meal, dish: e.dish, notes: e.notesForCook ?? null, basis });
    lines.push(`${shortDay(e.date)} ${mealLabel(e.meal as Meal).toLowerCase()}: ${e.dish}${basis ? ` (replaces ${basis})` : ""}`);
  }
  if (!entries.length) return { ok: false, message: "Those dishes are already in the plan. Nothing to change." };
  return {
    ok: true,
    payload: { entries },
    preview: {
      title: `Plan ${entries.length} meal${entries.length === 1 ? "" : "s"}`,
      lines: [...lines, "Everyone sees the plan. Who's in or out doesn't change."],
      notifies: [],
    },
  };
}
const MEAL_ORDER: Record<string, number> = { breakfast: 0, lunch: 1, dinner: 2 };

export interface FoodPrefsPayload {
  diet: string | null;
  allergies: string[];
  dislikes: string[];
  share_household: boolean;
  share_cook: boolean;
}

/** The requester's own food preferences (AI_TOOL_REGISTRY §6.8, D-071). Owner-only; allergies shared only if they say so. */
export function draftMealPreference(
  args: ToolArgs<"draft_meal_preference">,
  ctx: { current: { diet: string | null; allergies: string[]; dislikes: string[]; shareWithHousehold: boolean; shareWithCookSheet: boolean } },
): DraftResult<FoodPrefsPayload> {
  if (!args.dislikes && !args.allergies && args.shareAllergiesWithHousehold === undefined)
    return { ok: false, message: "Ask what to change: dislikes, allergies, or whether allergies are shared." };
  const clean = (xs: string[]) => [...new Set(xs.map((x) => x.trim().toLowerCase()).filter(Boolean))];
  const payload: FoodPrefsPayload = {
    diet: ctx.current.diet,
    allergies: args.allergies ? clean(args.allergies) : ctx.current.allergies,
    dislikes: args.dislikes ? clean(args.dislikes) : ctx.current.dislikes,
    share_household: args.shareAllergiesWithHousehold ?? ctx.current.shareWithHousehold,
    share_cook: ctx.current.shareWithCookSheet,
  };
  const list = (xs: string[]) => (xs.length ? xs.join(", ") : "none");
  return {
    ok: true,
    payload,
    preview: {
      title: "Update your food preferences",
      lines: [
        ...(args.dislikes ? [`Dislikes: ${list(payload.dislikes)}`] : []),
        ...(args.allergies ? [`Allergies: ${list(payload.allergies)}`] : []),
        payload.share_household
          ? "Allergies and diet are shared with the household (never whose)."
          : "Private: only you see these.",
      ],
      notifies: [],
    },
  };
}
