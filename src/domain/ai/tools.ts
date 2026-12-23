/**
 * The Intern's allowlisted tools (AI_TOOL_REGISTRY §5–6), slice 10 parts 1 and 2. Queries read what the
 * resident can already see; drafts only produce a payload and a preview for the resident to confirm.
 * The database executes a confirmed draft through the same functions the manual forms use.
 */
import { z } from "zod";
import {
  GROCERY_CATEGORIES,
  GROCERY_UNITS,
  buildGroceryItem,
  findDuplicate,
  quantityLabel,
  type ListedGrocery,
} from "@/domain/groceries";
import { buildGuestNotice, formatWhen } from "@/domain/guests";
import { EXPENSE_CATEGORIES, PAYMENT_METHODS } from "@/domain/finance";
import { MEALS } from "@/domain/meals";
import { isIsoDate } from "@/lib/dates";
import { ISSUE_CATEGORIES, SEVERITIES } from "@/domain/repairs";
import { POLL_TYPES } from "@/domain/polls";
import { GENRES } from "@/domain/movies";
import type { ToolDefinition } from "./types";

export const TOOL_REGISTRY_VERSION = "2026.12.17-3";

const IsoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(isIsoDate, "not a real date");
const IstTime = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "HH:mm, 24-hour, India time");
/** Models sometimes send "4" for 4 (seen with Gemini, 2026-12-16). Plain digit strings only; nothing else is coerced. */
const numberish = (schema: z.ZodNumber) =>
  z.preprocess(
    (v) =>
      typeof v === "string" && /^\d{1,6}(\.\d{1,3})?$/.test(v) ? Number(v) : v,
    schema,
  );
const units = GROCERY_UNITS.map((u) => u.unit) as [string, ...string[]];
const sections = GROCERY_CATEGORIES.map((c) => c.category) as [
  string,
  ...string[],
];

const GroceryArgs = z
  .object({
    items: z
      .array(
        z
          .object({
            name: z.string().trim().min(1).max(80),
            quantity: numberish(z.number().positive().max(9999)).optional(),
            unit: z.enum(units).optional(),
            category: z.enum(sections).optional(),
            private: z.boolean().optional(),
          })
          .strict(),
      )
      .min(1)
      .max(20),
  })
  .strict();

const GuestArgs = z
  .object({
    arrivalDate: IsoDate,
    arrivalTime: IstTime,
    departureDate: IsoDate.optional(),
    departureTime: IstTime.optional(),
    guestCount: numberish(z.number().int().min(1).max(20)),
    description: z.string().max(280).optional(),
  })
  .strict();

const Who = z.string().trim().min(1).max(80);
const paise = numberish(z.number().int().positive().max(1_00_00_000_00));

const ExpenseArgs = z
  .object({
    description: z.string().trim().min(1).max(120),
    category: z.enum(
      EXPENSE_CATEGORIES.map((c) => c.slug) as [string, ...string[]],
    ),
    date: IsoDate,
    totalPaise: paise,
    paidBy: Who.optional(),
    /** Several payers (D-071): each with the amount they paid; together they make the total. */
    payers: z.array(z.object({ who: Who, amountPaise: paise }).strict()).min(2).max(10).optional(),
    split: z
      .object({
        method: z.enum(["equal", "fixed", "percent", "weight", "item"]),
        people: z.array(Who).min(1).max(10).optional(),
        values: z
          .array(numberish(z.number().nonnegative().max(1_00_00_000_00)))
          .max(10)
          .optional(),
        /** method "item" (D-071): each line with its amount and who shares it. */
        items: z
          .array(z.object({ name: z.string().trim().min(1).max(80), amountPaise: paise, people: z.array(Who).min(1).max(10) }).strict())
          .min(1)
          .max(20)
          .optional(),
      })
      .strict(),
    notes: z.string().max(280).optional(),
  })
  .strict();

const SettlementArgs = z
  .object({
    to: Who,
    amountPaise: paise,
    method: z.enum(PAYMENT_METHODS.map((m) => m.method) as [string, ...string[]]),
    reference: z.string().max(60).optional(),
  })
  .strict();

const MealArgs = z
  .object({
    date: IsoDate,
    meal: z.enum(MEALS.map((m) => m.meal) as [string, ...string[]]),
    state: z.enum(["in", "out"]),
  })
  .strict();

const Month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "YYYY-MM");
const Meal = z.enum(MEALS.map((m) => m.meal) as [string, ...string[]]);
const genreList = GENRES.map((g) => g.genre) as [string, ...string[]];

/** Only the fields to change on a guest notice; the rest stay as they are. */
const GuestChanges = z
  .object({
    arrivalDate: IsoDate.optional(),
    arrivalTime: IstTime.optional(),
    departureDate: IsoDate.optional(),
    departureTime: IstTime.optional(),
    guestCount: numberish(z.number().int().min(1).max(20)).optional(),
    description: z.string().max(280).optional(),
  })
  .strict()
  .refine((c) => Object.keys(c).length > 0, "say what to change");

const AbsenceArgs = z
  .object({ who: Who, from: IsoDate, to: IsoDate.optional() })
  .strict();

export const TOOLS = {
  get_my_balance: {
    kind: "query",
    description:
      "The requesting resident's balance with the household and the suggested payments to settle up. Amounts in paise.",
    args: z.object({}).strict(),
  },
  list_groceries: {
    kind: "query",
    description:
      "Items still needed or in the cart on the shared grocery list, plus the requester's own private items.",
    args: z.object({}).strict(),
  },
  get_pantry: {
    kind: "query",
    description:
      "What residents recorded in the pantry: out, running low, use soon, then the rest. If it returns pantry: null, say you don't know what's in stock. Never guess stock or quantities.",
    args: z.object({}).strict(),
  },
  get_house_rules: {
    kind: "query",
    description:
      "The house rules every resident agreed, newest version. Quote them; never add to them.",
    args: z.object({}).strict(),
  },
  draft_add_items: {
    kind: "draft",
    description:
      "Prepare grocery items for the requester to confirm. Quantity defaults to 1 and unit to pcs. Nothing is added until they tap Confirm.",
    args: GroceryArgs,
  },
  draft_guest_notice: {
    kind: "draft",
    description:
      "Prepare a guest notice with the requester as host, for them to confirm. Dates YYYY-MM-DD and times HH:mm in India time. Never ask who the guests are. Ask for the day, time or number if missing.",
    args: GuestArgs,
  },
  get_shared_expenses: {
    kind: "query",
    description:
      "Shared household expenses from the last few days (default 30, at most 92): what, when, total and who paid. Amounts in paise.",
    args: z
      .object({ days: numberish(z.number().int().min(1).max(92)).optional() })
      .strict(),
  },
  get_menu: {
    kind: "query",
    description:
      "The planned meals from a date (default today) for up to 14 days, with how many are in, and the diets and allergies residents chose to share (never whose). Use it before suggesting a menu. Never says who is in or out.",
    args: z
      .object({
        from: IsoDate.optional(),
        days: numberish(z.number().int().min(1).max(14)).optional(),
      })
      .strict(),
  },
  get_service_schedule: {
    kind: "query",
    description:
      "The household staff's weekly visit times and reported absences. Names and roles only.",
    args: z.object({}).strict(),
  },
  draft_expense: {
    kind: "draft",
    description:
      "Prepare a shared expense for the requester to confirm. people and paidBy are 'me', 'everyone' or a resident's display name. Use only amounts and people the requester stated: if any is missing, ask instead. values (fixed: paise, percent: percent, weight: whole numbers) match people one-to-one; leave them out for equal. If several people paid, use payers (each with the amount they paid) instead of paidBy. For a bill split line by line, use method item with items (name, amountPaise, people) and leave people out.",
    args: ExpenseArgs,
  },
  draft_cashback: {
    kind: "draft",
    description:
      "Note cashback the requester expects on a shared expense they paid (use the id from get_shared_expenses). It's only expected: nothing changes in balances until they mark it credited on the Cashback screen. Use only an amount they stated.",
    args: z.object({ expenseId: z.uuid(), expectedPaise: paise, program: z.string().trim().max(40).optional() }).strict(),
  },
  list_shared_events: {
    kind: "query",
    description:
      "What's on the shared household calendar between two dates (default the next 14 days, at most 62): events, guests, rent due dates, staff absences, open votes and planned meals. Titles, dates and times only.",
    args: z.object({ from: IsoDate.optional(), to: IsoDate.optional() }).strict(),
  },
  draft_settlement: {
    kind: "draft",
    description:
      "Record a payment the requester already made to another resident (UPI, cash, bank transfer or other). The app moves no money; the recipient confirms it.",
    args: SettlementArgs,
  },
  draft_meal_choice: {
    kind: "draft",
    description:
      "Mark the requester in or out for one meal on a date. Never ask why.",
    args: MealArgs,
  },
  draft_meal_plan: {
    kind: "draft",
    description:
      "Write dishes into the shared meal plan, one entry per meal, for the requester to confirm. Use it after suggesting a menu the requester agreed to. A dish already planned is shown as replaced. Today onwards, at most 21 entries.",
    args: z
      .object({
        entries: z
          .array(
            z
              .object({
                date: IsoDate,
                meal: z.enum(MEALS.map((m) => m.meal) as [string, ...string[]]),
                dish: z.string().trim().min(1).max(80),
                notesForCook: z.string().trim().max(280).optional(),
              })
              .strict(),
          )
          .min(1)
          .max(21),
      })
      .strict(),
  },
  draft_meal_preference: {
    kind: "draft",
    description:
      "Update the requester's own food preferences: dislikes and allergies (each list replaces the old one; leave out to keep it) and whether allergies are shared with the household. Private unless shared. Never for anyone else.",
    args: z
      .object({
        dislikes: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
        allergies: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
        shareAllergiesWithHousehold: z.boolean().optional(),
      })
      .strict(),
  },
  draft_service_absence: {
    kind: "draft",
    description:
      "Report that a staff member (by role, like 'cook', or name) won't come from one date to another. Never ask or record why.",
    args: AbsenceArgs,
  },
  suggest_menu: {
    kind: "query",
    description:
      "Grounding for menu ideas for one meal: how many are in (or the servings asked for), any budget, the diets and allergies residents chose to share (never whose), dishes from the last 14 days to avoid repeating, and leftovers to use up. Suggest 2 or 3 options in your reply; any cost is an estimate (prices aren't known). Nothing is saved: use draft_meal_plan only if they pick one.",
    args: z
      .object({
        date: IsoDate,
        meal: Meal,
        servings: numberish(z.number().int().min(1).max(30)).optional(),
        budgetPaise: paise.optional(),
        cuisineHint: z.string().trim().max(60).optional(),
      })
      .strict(),
  },
  suggest_shopping_list: {
    kind: "query",
    description:
      "Grounding for a shopping list: dishes planned from today for some days (default 7, at most 14) with their recipe ingredients where residents saved them, what's already on the grocery list, and the pantry (null means unknown: never guess stock). Write the list in your reply; call draft_add_items only if they want it added.",
    args: z
      .object({
        days: numberish(z.number().int().min(1).max(14)).optional(),
        dishes: z.array(z.string().trim().min(1).max(80)).max(10).optional(),
      })
      .strict(),
  },
  draft_purchase: {
    kind: "draft",
    description:
      "Mark grocery items as bought by the requester (ids from list_groceries), and optionally add them as one shared expense they paid. The app buys nothing; this records a purchase they made. For the expense, use only the total and the people they stated; ask if either is missing.",
    args: z
      .object({
        itemIds: z.array(z.uuid()).min(1).max(50),
        expense: z
          .object({ totalPaise: paise, people: z.array(Who).min(1).max(10) })
          .strict()
          .optional(),
      })
      .strict(),
  },
  draft_guest_update: {
    kind: "draft",
    description:
      "Change the requester's own guest notice, found by its arrival date. Give only the fields that change. Only the host can change a notice; never for someone else's guests.",
    args: z.object({ noticeDate: IsoDate, changes: GuestChanges }).strict(),
  },
  draft_guest_cancel: {
    kind: "draft",
    description:
      "Cancel the requester's own guest notice, found by its arrival date. Host only. Never ask why.",
    args: z.object({ noticeDate: IsoDate }).strict(),
  },
  draft_issue: {
    kind: "draft",
    description:
      "Report a household repair for the requester to confirm. Severity: low, medium, high or urgent (urgent tells everyone at once). For danger (gas, fire, smoke, sparks, flooding, injury), first tell them to call 112 and the emergency contacts now, with no jokes; the draft comes second. volunteer true only if the requester says they'll handle it themself; never assign anyone else.",
    args: z
      .object({
        title: z.string().trim().min(3).max(120),
        category: z.enum(ISSUE_CATEGORIES.map((c) => c.category) as [string, ...string[]]),
        severity: z.enum(SEVERITIES.map((s) => s.severity) as [string, ...string[]]),
        details: z.string().trim().max(1000).optional(),
        volunteer: z.boolean().optional(),
      })
      .strict(),
  },
  draft_poll: {
    kind: "draft",
    description:
      "Start a household poll for the requester to confirm. type yes_no_abstain (default), single_choice or multi_choice with 2 to 8 options. Closes on deadlineDate at deadlineTime (default 21:00 India time), 1 hour to 30 days away. A poll is advice only: it never approves spending or rule changes, which still need everyone affected to approve. commitmentPaise is only the amount being discussed, if they stated one.",
    args: z
      .object({
        question: z.string().trim().min(3).max(140),
        type: z.enum(POLL_TYPES.map((t) => t.type) as [string, ...string[]]).optional(),
        options: z.array(z.string().trim().min(1).max(60)).min(2).max(8).optional(),
        deadlineDate: IsoDate,
        deadlineTime: IstTime.optional(),
        commitmentPaise: paise.optional(),
      })
      .strict(),
  },
  suggest_movies: {
    kind: "query",
    description:
      "The household's film watchlist (with ids, genres and ratings) and what was already watched. Suggest from the watchlist first; titles from your own knowledge are labelled as ideas. Never give links or where to download.",
    args: z
      .object({
        genres: z.array(z.enum(genreList)).max(5).optional(),
        count: numberish(z.number().int().min(1).max(10)).optional(),
      })
      .strict(),
  },
  draft_watchlist_item: {
    kind: "draft",
    description:
      "Add a film to the shared watchlist for the requester to confirm. Title, and year, genres and where to watch (a service name, never a link) if known.",
    args: z
      .object({
        title: z.string().trim().min(1).max(120),
        year: numberish(z.number().int().min(1888).max(2100)).optional(),
        genres: z.array(z.enum(genreList)).max(5).optional(),
        whereToWatch: z.string().trim().max(80).optional(),
      })
      .strict(),
  },
  draft_movie_poll: {
    kind: "draft",
    description:
      "Start a movie-night vote between 2 to 6 films from the watchlist (ids from suggest_movies) for a night in the next 90 days. Voting closes 24 hours from now or at the start of the night, whichever is first, unless they give a closing date and time. Coming is never mandatory.",
    args: z
      .object({
        filmIds: z.array(z.uuid()).min(2).max(6),
        nightDate: IsoDate,
        nightTime: IstTime,
        closeDate: IsoDate.optional(),
        closeTime: IstTime.optional(),
      })
      .strict(),
  },
  get_budget_summary: {
    kind: "query",
    description:
      "Budgets against actual shared spending for a month (default this month), optionally one category. Quote the figures; where no budget is agreed, say so. Amounts in paise.",
    args: z
      .object({
        month: Month.optional(),
        category: z.enum(EXPENSE_CATEGORIES.map((c) => c.slug) as [string, ...string[]]).optional(),
      })
      .strict(),
  },
  get_month_summary: {
    kind: "query",
    description:
      "One month's shared spending by category (default last month) against the month before, from the ledger. Use it for a monthly money summary; quote the figures and never invent reasons. Amounts in paise.",
    args: z.object({ month: Month.optional() }).strict(),
  },
  get_confirmed_savings: {
    kind: "query",
    description:
      "Cashback actually credited (confirmed savings) and cashback still only expected (provisional), for a month or all time. There's no agreed savings baseline, so never claim other savings. Amounts in paise.",
    args: z.object({ month: Month.optional() }).strict(),
  },
} as const;

export type ToolName = keyof typeof TOOLS;
export type ToolArgs<N extends ToolName> = z.infer<(typeof TOOLS)[N]["args"]>;

export function isToolName(name: string): name is ToolName {
  return Object.hasOwn(TOOLS, name);
}

/** The tools array sent to the provider. */
export function toolDefinitions(): ToolDefinition[] {
  return (Object.keys(TOOLS) as ToolName[]).map((name) => {
    const schema = z.toJSONSchema(TOOLS[name].args) as Record<string, unknown>;
    delete schema.$schema;
    return { name, description: TOOLS[name].description, parameters: schema };
  });
}

export type ParsedCall =
  | { ok: true; name: ToolName; kind: "query" | "draft"; args: unknown }
  | { ok: false; code: "unknown_tool" | "invalid_args"; message: string };

export function parseToolCall(name: string, argumentsJson: string): ParsedCall {
  if (!isToolName(name))
    return {
      ok: false,
      code: "unknown_tool",
      message: `There is no tool called ${name.slice(0, 40)}.`,
    };
  let raw: unknown;
  try {
    raw = argumentsJson.trim() ? JSON.parse(argumentsJson) : {};
  } catch {
    return {
      ok: false,
      code: "invalid_args",
      message: "The arguments weren't valid JSON.",
    };
  }
  const parsed = TOOLS[name].args.safeParse(raw);
  if (!parsed.success)
    return {
      ok: false,
      code: "invalid_args",
      message: parsed.error.issues
        .slice(0, 3)
        .map((i) => `${i.path.join(".") || "arguments"}: ${i.message}`)
        .join("; "),
    };
  return { ok: true, name, kind: TOOLS[name].kind, args: parsed.data };
}

export interface DraftPreview {
  title: string;
  lines: string[];
  /** Display names of the residents the confirmed action notifies. */
  notifies: string[];
}

export type DraftResult<P> =
  | { ok: true; payload: P; preview: DraftPreview }
  | { ok: false; message: string };

export interface GroceryPayload {
  items: {
    name: string;
    quantity: string;
    unit: string;
    category: string;
    private: boolean;
    merge_into: string | null;
  }[];
}

export function draftAddItems(
  args: ToolArgs<"draft_add_items">,
  ctx: { list: readonly ListedGrocery[] },
): DraftResult<GroceryPayload> {
  const items: GroceryPayload["items"] = [];
  const lines: string[] = [];
  const seen = new Set<string>();
  for (const a of args.items) {
    const r = buildGroceryItem({
      name: a.name,
      quantity: a.quantity === undefined ? "1" : String(a.quantity),
      unit: a.unit ?? "pcs",
      category: a.category ?? "other",
      note: "",
      private: a.private ?? false,
    });
    if (!r.ok)
      return {
        ok: false,
        message: `${a.name.slice(0, 40)}: ${r.errors[0].message}`,
      };
    const dedupe = `${r.item.key}|${r.item.unit}|${r.item.private}`;
    if (seen.has(dedupe))
      return {
        ok: false,
        message: `${r.item.name} is listed twice. Combine them into one line.`,
      };
    seen.add(dedupe);
    const dup = findDuplicate(r.item, ctx.list);
    items.push({
      name: r.item.name,
      quantity: r.item.quantity,
      unit: r.item.unit,
      category: r.item.category,
      private: r.item.private,
      merge_into: dup?.id ?? null,
    });
    const what = `${r.item.name} · ${quantityLabel(r.item.quantity, r.item.unit)}`;
    lines.push(
      (dup
        ? `${what}, added to the ${quantityLabel(dup.quantity, dup.unit)} already on the list`
        : what) + (r.item.private ? " · only you see it" : ""),
    );
  }
  return {
    ok: true,
    payload: { items },
    preview: {
      title:
        items.length === 1
          ? "Add 1 item to the grocery list"
          : `Add ${items.length} items to the grocery list`,
      lines,
      notifies: [],
    },
  };
}

export interface GuestPayload {
  arrival: string;
  departure: string | null;
  count: number;
  description: string | null;
}

export function draftGuestNotice(
  args: ToolArgs<"draft_guest_notice">,
  ctx: { now: Date; otherNames: string[] },
): DraftResult<GuestPayload> {
  const r = buildGuestNotice(
    {
      date: args.arrivalDate,
      time: args.arrivalTime,
      departureDate: args.departureDate ?? "",
      departureTime: args.departureTime ?? "",
      count: String(args.guestCount),
      type: "",
      description: args.description ?? "",
    },
    ctx,
  );
  if (!r.ok) return { ok: false, message: r.errors[0].message };
  const n = r.notice;
  return {
    ok: true,
    payload: {
      arrival: n.arrivalAt,
      departure: n.departureAt,
      count: n.guestCount,
      description: n.description,
    },
    preview: {
      title: "Guest notice (you're the host)",
      lines: [
        `${n.guestCount === 1 ? "1 guest" : `${n.guestCount} guests`} · ${formatWhen(n.arrivalAt)}${n.departureAt ? ` until ${formatWhen(n.departureAt)}` : ""}`,
        ...(n.overnight ? ["Staying overnight"] : []),
        ...(n.description ? [`Note: ${n.description}`] : []),
      ],
      notifies: ctx.otherNames,
    },
  };
}
