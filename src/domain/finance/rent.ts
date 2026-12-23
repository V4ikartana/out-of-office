/**
 * Rooms and rent (FSD §5.1, BR-FIN-01). Pure: the builder screen uses these for live previews
 * and the server actions re-run them before calling the database, which re-checks every rule.
 *
 * No defaults (FSD §5.1): nothing here knows a rent amount, an allocation or who lives where.
 * Rent changes only through a proposal every resident approves (BR-GOV-02, FSD-GOV-02-AC5).
 */
import { CARD_NUMBER_MESSAGE, containsCardNumber } from "@/lib/sensitive";
import { addMonths, isIsoDate, isMonth } from "@/lib/dates";
import { allocate } from "./allocate";
import { parsePercent } from "./expense-form";
import { MAX_EXPENSE_PAISE } from "./expense-form";
import { formatPaise, parseRupees, type Paise } from "./money";
import { PAYMENT_METHODS, type PaymentMethod } from "./settlement-form";

export const MAX_RENT_PAISE: Paise = MAX_EXPENSE_PAISE;
export const MAX_SCENARIOS = 3;
export const MAX_ROOM_NAME = 60;
export const MAX_ALLOCATION_NOTE = 500;
export const MAX_RENT_REFERENCE = 60;

export const RENT_METHODS = [
  { method: "fixed", label: "By room", hint: "A set amount for each room." },
  {
    method: "percentage",
    label: "By percentage",
    hint: "Each person's share as a percentage of the rent.",
  },
  {
    method: "custom",
    label: "Custom amounts",
    hint: "An amount per person, not tied to a room.",
  },
] as const;
export type RentMethod = (typeof RENT_METHODS)[number]["method"];

export function rentMethodLabel(method: string): string {
  return RENT_METHODS.find((m) => m.method === method)?.label ?? method;
}

export const PAYMENT_MODES = [
  {
    mode: "single_payer",
    label: "One of us pays the landlord",
    hint: "The others pay them back through the ledger.",
  },
  {
    mode: "direct",
    label: "Each of us pays the landlord",
    hint: "Everyone pays their own share. The ledger doesn't change.",
  },
] as const;
export type RentPaymentMode = (typeof PAYMENT_MODES)[number]["mode"];

export function paymentModeLabel(mode: string): string {
  return PAYMENT_MODES.find((m) => m.mode === mode)?.label ?? mode;
}

export const ROOM_FEATURES = [
  { feature: "attached_washroom", label: "Attached washroom" },
  {
    feature: "external_washroom_exclusive",
    label: "Own washroom outside the room",
  },
  { feature: "private_balcony", label: "Private balcony" },
  { feature: "common_balcony_access", label: "Opens onto the shared balcony" },
  { feature: "large_window", label: "Large window" },
  { feature: "wardrobe", label: "Built-in wardrobe" },
  { feature: "air_conditioner", label: "Air conditioner" },
] as const;
export type RoomFeature = (typeof ROOM_FEATURES)[number]["feature"];

export function roomFeatureLabel(feature: string): string {
  return ROOM_FEATURES.find((f) => f.feature === feature)?.label ?? feature;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function rupees(paise: Paise): string {
  return formatPaise(paise);
}

// ── Rooms ────────────────────────────────────────────────────────────────────
export interface RoomInput {
  name: string;
  features: string[];
  featureNote: string;
  area: string;
  notes: string;
}
export type RoomField = "name" | "features" | "featureNote" | "area" | "notes";
export type RoomResult =
  | {
      ok: true;
      room: {
        name: string;
        features: RoomFeature[];
        featureNote: string | null;
        areaSqFt: number | null;
        notes: string | null;
      };
    }
  | { ok: false; errors: { field: RoomField; message: string }[] };

/** Room edits are informational, not governed, unless part of an allocation (FSD §5.1). */
export function buildRoom(
  input: RoomInput,
  ctx: { otherNames: readonly string[] },
): RoomResult {
  const errors: { field: RoomField; message: string }[] = [];
  const name = input.name.trim().replace(/\s+/g, " ");
  if (!name)
    errors.push({
      field: "name",
      message: 'Give the room a name, like "Room by the stairs".',
    });
  else if (name.length > MAX_ROOM_NAME)
    errors.push({
      field: "name",
      message: `Keep the name under ${MAX_ROOM_NAME} characters.`,
    });
  else if (
    ctx.otherNames.some(
      (n) => n.toLocaleLowerCase("en-IN") === name.toLocaleLowerCase("en-IN"),
    )
  ) {
    errors.push({
      field: "name",
      message: "Another room already has that name.",
    });
  }

  const known = new Set<string>(ROOM_FEATURES.map((f) => f.feature));
  const features = [...new Set(input.features)];
  if (features.some((f) => !known.has(f)))
    errors.push({ field: "features", message: "Pick features from the list." });

  const featureNote = input.featureNote.trim();
  if (featureNote.length > 500)
    errors.push({
      field: "featureNote",
      message: "Keep the feature note under 500 characters.",
    });

  let areaSqFt: number | null = null;
  const areaText = input.area.trim();
  if (areaText) {
    if (
      !/^\d{1,4}$/.test(areaText) ||
      Number(areaText) < 1 ||
      Number(areaText) > 5000
    ) {
      errors.push({
        field: "area",
        message: "Area is a whole number of square feet, 1 to 5,000.",
      });
    } else areaSqFt = Number(areaText);
  }

  const notes = input.notes.trim();
  if (notes.length > 1000)
    errors.push({
      field: "notes",
      message: "Keep notes under 1,000 characters.",
    });
  for (const [field, text] of [
    ["featureNote", featureNote],
    ["notes", notes],
    ["name", name],
  ] as const) {
    if (containsCardNumber(text))
      errors.push({ field, message: CARD_NUMBER_MESSAGE });
  }

  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    room: {
      name,
      features: features as RoomFeature[],
      featureNote: featureNote || null,
      areaSqFt,
      notes: notes || null,
    },
  };
}

// ── Allocation scenarios ─────────────────────────────────────────────────────
export interface RentLineInput {
  memberId: string;
  roomId: string;
  amount: string;
  percent: string;
}
export interface RentScenarioInput {
  total: string;
  method: string;
  lines: RentLineInput[];
}
export interface RentLine {
  memberId: string;
  roomId: string | null;
  amountPaise: Paise;
  /** Basis points, percentage method only. */
  bp: number | null;
}
export type ScenarioField = "total" | "method" | "lines" | `line:${string}`;
export interface ScenarioError {
  field: ScenarioField;
  message: string;
}
export type ScenarioResult =
  | {
      ok: true;
      total: Paise;
      method: RentMethod;
      lines: RentLine[];
      difference: 0;
      bpDifference: 0 | null;
    }
  | {
      ok: false;
      errors: ScenarioError[];
      /** Σ lines − total in paise, when both are readable (fixed/custom). */
      difference: Paise | null;
      /** Σ bp − 10,000 when every percentage is readable. */
      bpDifference: number | null;
      /** Best-effort per-line amounts for the preview (null where unreadable). */
      preview: { memberId: string; amountPaise: Paise | null }[];
    };

export interface ScenarioContext {
  memberIds: readonly string[];
  roomIds: readonly string[];
  /** The allocation id: rounding seed for percentages (D-003), so the preview equals what's stored. */
  seed: string;
}

function readMoney(raw: string): Paise | null | "bad" {
  const t = raw.trim();
  if (!t) return null;
  try {
    return parseRupees(t);
  } catch {
    return "bad";
  }
}

/**
 * Turn one scenario into exact per-resident shares. Fixed and custom amounts must add up to the
 * total to the paisa; percentages must total 100% and are converted with the largest-remainder
 * split, seeded by the allocation id (FSD-FIN-01-AC1/AC2).
 */
export function computeScenario(
  input: RentScenarioInput,
  ctx: ScenarioContext,
): ScenarioResult {
  const errors: ScenarioError[] = [];
  let total: Paise | null = null;
  const t = readMoney(input.total);
  if (t === null)
    errors.push({ field: "total", message: "Enter the monthly rent." });
  else if (t === "bad")
    errors.push({
      field: "total",
      message: "The rent isn't a valid amount (two decimals at most).",
    });
  else if (t <= 0)
    errors.push({
      field: "total",
      message: "The rent must be more than zero.",
    });
  else if (t > MAX_RENT_PAISE)
    errors.push({
      field: "total",
      message: "That's more than ₹1 crore. Check for an extra zero.",
    });
  else total = t;

  const method =
    RENT_METHODS.find((m) => m.method === input.method)?.method ?? null;
  if (!method)
    errors.push({ field: "method", message: "Choose how to split the rent." });

  const lineIds = input.lines.map((l) => l.memberId);
  if (
    lineIds.length !== ctx.memberIds.length ||
    new Set(lineIds).size !== lineIds.length ||
    !ctx.memberIds.every((m) => lineIds.includes(m))
  ) {
    errors.push({
      field: "lines",
      message:
        "Every resident needs exactly one line. Reload if someone joined or left.",
    });
  }

  const preview: { memberId: string; amountPaise: Paise | null }[] = [];
  const lines: RentLine[] = [];
  let sum = 0;
  let sumReadable = true;
  let bpSum = 0;
  let bpReadable = true;

  for (const l of input.lines) {
    const roomId = l.roomId.trim() || null;
    if (roomId && !ctx.roomIds.includes(roomId)) {
      errors.push({
        field: `line:${l.memberId}`,
        message: "That room isn't in the household's room list.",
      });
    }
    if (method === "fixed" && !roomId) {
      errors.push({
        field: `line:${l.memberId}`,
        message: "By room: choose a room for each person.",
      });
    }
    if (method === "percentage") {
      let bp: number | null = null;
      if (!l.percent.trim()) {
        errors.push({
          field: `line:${l.memberId}`,
          message: "Enter a percentage (0 is fine).",
        });
        bpReadable = false;
      } else {
        try {
          bp = parsePercent(l.percent);
          if (bp > 10_000) {
            errors.push({
              field: `line:${l.memberId}`,
              message: "A share can't be more than 100%.",
            });
            bp = null;
          }
        } catch {
          errors.push({
            field: `line:${l.memberId}`,
            message: "Use a percentage with up to two decimals.",
          });
        }
        if (bp === null) bpReadable = false;
        else bpSum += bp;
      }
      lines.push({ memberId: l.memberId, roomId, amountPaise: 0, bp });
      preview.push({ memberId: l.memberId, amountPaise: null });
    } else {
      const a = readMoney(l.amount);
      let amount: Paise | null = null;
      if (a === null)
        errors.push({
          field: `line:${l.memberId}`,
          message: "Enter an amount (0 is fine).",
        });
      else if (a === "bad")
        errors.push({
          field: `line:${l.memberId}`,
          message: "Use an amount with up to two decimals.",
        });
      else if (a < 0)
        errors.push({
          field: `line:${l.memberId}`,
          message: "Amounts can't be negative.",
        });
      else amount = a;
      if (amount === null) sumReadable = false;
      else sum += amount;
      lines.push({
        memberId: l.memberId,
        roomId,
        amountPaise: amount ?? 0,
        bp: null,
      });
      preview.push({ memberId: l.memberId, amountPaise: amount });
    }
  }

  let difference: Paise | null = null;
  let bpDifference: number | null = null;

  if (method === "percentage") {
    if (bpReadable) {
      bpDifference = bpSum - 10_000;
      if (bpDifference !== 0) {
        errors.push({
          field: "lines",
          message: `Percentages add up to ${formatBp(bpSum)}. They need to add up to 100%.`,
        });
      } else if (total !== null && lines.length > 0) {
        const shares = allocate(
          total,
          lines.map((l) => ({ id: l.memberId, weight: l.bp! })),
          ctx.seed,
        );
        for (const l of lines) l.amountPaise = shares.get(l.memberId)!;
        for (const p of preview) p.amountPaise = shares.get(p.memberId)!;
        difference = 0;
      }
    }
  } else if (method && total !== null && sumReadable) {
    difference = sum - total;
    if (difference !== 0) {
      errors.push({
        field: "lines",
        message:
          difference < 0
            ? `The shares are short by ${rupees(-difference)}.`
            : `The shares are over by ${rupees(difference)}.`,
      });
    }
  }

  if (errors.length || total === null || !method) {
    return { ok: false, errors, difference, bpDifference, preview };
  }
  return {
    ok: true,
    total,
    method,
    lines,
    difference: 0,
    bpDifference: method === "percentage" ? 0 : null,
  };
}

/** 3333 → "33.33%", 10000 → "100%". Integer maths only. */
export function formatBp(bp: number): string {
  const whole = Math.trunc(bp / 100);
  const frac = Math.abs(bp % 100);
  return frac === 0
    ? `${whole}%`
    : `${whole}.${String(frac).padStart(2, "0").replace(/0$/, "")}%`;
}

/** 3333 → "33.33", 5000 → "50": basis points back into the percentage input. */
export function formatPercentInput(bp: number): string {
  const whole = Math.trunc(bp / 100);
  const frac = bp % 100;
  return frac === 0
    ? String(whole)
    : `${whole}.${String(frac).padStart(2, "0")}`;
}

// ── Proposal ─────────────────────────────────────────────────────────────────
export interface RentProposalInput {
  /** Allocation id, generated when the builder opened (idempotency + rounding seed). */
  id: string;
  scenario: RentScenarioInput;
  /** First month the rent applies, "YYYY-MM". */
  effectiveMonth: string;
  dueDay: string;
  paymentMode: string;
  landlordPayerId: string;
  deadlineDays: string;
  note: string;
}

export type RentProposalField =
  | "form"
  | "effectiveMonth"
  | "dueDay"
  | "paymentMode"
  | "landlordPayerId"
  | "deadlineDays"
  | "note"
  | ScenarioField;

/** Exactly what the database stores and hashes; the approval applies this, not a re-read form. */
export interface RentAllocationPayload {
  allocation_id: string;
  total_paise: Paise;
  method: RentMethod;
  effective_from: string;
  due_day: number;
  payment_mode: RentPaymentMode;
  landlord_payer_id: string | null;
  note: string | null;
  lines: {
    user_id: string;
    room_id: string | null;
    amount_paise: Paise;
    bp: number | null;
  }[];
}

export type RentProposalResult =
  | { ok: true; payload: RentAllocationPayload; deadlineDays: number }
  | { ok: false; errors: { field: RentProposalField; message: string }[] };

export interface RentProposalContext {
  meId: string;
  memberIds: readonly string[];
  roomIds: readonly string[];
  /** Current IST month, "YYYY-MM". */
  currentMonth: string;
  /** Earliest month a new allocation may start: after any month that already has a rent charge. */
  earliestMonth: string;
}

export function buildRentProposal(
  input: RentProposalInput,
  ctx: RentProposalContext,
): RentProposalResult {
  const errors: { field: RentProposalField; message: string }[] = [];
  if (!UUID.test(input.id))
    errors.push({
      field: "form",
      message: "This form expired. Reload and try again.",
    });

  const sc = computeScenario(input.scenario, {
    memberIds: ctx.memberIds,
    roomIds: ctx.roomIds,
    seed: input.id,
  });
  if (!sc.ok) errors.push(...sc.errors);

  const earliest =
    ctx.earliestMonth > ctx.currentMonth ? ctx.earliestMonth : ctx.currentMonth;
  if (!isMonth(input.effectiveMonth))
    errors.push({
      field: "effectiveMonth",
      message: "Choose the first month this rent applies.",
    });
  else if (input.effectiveMonth < earliest) {
    errors.push({
      field: "effectiveMonth",
      message:
        earliest === ctx.currentMonth
          ? "Rent can't start in a past month."
          : "Rent for that month is already set. Start from a later month.",
    });
  } else if (input.effectiveMonth > addMonths(ctx.currentMonth, 24)) {
    errors.push({
      field: "effectiveMonth",
      message: "Start within the next two years.",
    });
  }

  let dueDay = 0;
  if (
    !/^\d{1,2}$/.test(input.dueDay.trim()) ||
    Number(input.dueDay) < 1 ||
    Number(input.dueDay) > 28
  ) {
    errors.push({
      field: "dueDay",
      message: "Rent is due on a day from 1 to 28.",
    });
  } else dueDay = Number(input.dueDay);

  const mode =
    PAYMENT_MODES.find((m) => m.mode === input.paymentMode)?.mode ?? null;
  if (!mode)
    errors.push({
      field: "paymentMode",
      message: "Choose who pays the landlord.",
    });
  let payer: string | null = null;
  if (mode === "single_payer") {
    if (!ctx.memberIds.includes(input.landlordPayerId))
      errors.push({
        field: "landlordPayerId",
        message: "Choose who pays the landlord.",
      });
    else payer = input.landlordPayerId;
  }

  let deadlineDays = 0;
  if (
    !/^\d{1,2}$/.test(input.deadlineDays.trim()) ||
    Number(input.deadlineDays) < 1 ||
    Number(input.deadlineDays) > 30
  ) {
    errors.push({
      field: "deadlineDays",
      message: "Give everyone 1 to 30 days to answer.",
    });
  } else deadlineDays = Number(input.deadlineDays);

  const note = input.note.trim();
  if (note.length > MAX_ALLOCATION_NOTE)
    errors.push({
      field: "note",
      message: `Keep the note under ${MAX_ALLOCATION_NOTE} characters.`,
    });
  else if (containsCardNumber(note))
    errors.push({ field: "note", message: CARD_NUMBER_MESSAGE });

  if (errors.length || !sc.ok || !mode) return { ok: false, errors };
  return {
    ok: true,
    deadlineDays,
    payload: {
      allocation_id: input.id,
      total_paise: sc.total,
      method: sc.method,
      effective_from: `${input.effectiveMonth}-01`,
      due_day: dueDay,
      payment_mode: mode,
      landlord_payer_id: payer,
      note: note || null,
      lines: [...sc.lines]
        .sort((a, b) =>
          a.memberId < b.memberId ? -1 : a.memberId > b.memberId ? 1 : 0,
        )
        .map((l) => ({
          user_id: l.memberId,
          room_id: l.roomId,
          amount_paise: l.amountPaise,
          bp: l.bp,
        })),
    },
  };
}

// ── Proposal tally ───────────────────────────────────────────────────────────
export type ProposalState =
  "open" | "approved" | "rejected" | "expired" | "withdrawn";

export interface ProposalTally {
  state: ProposalState;
  approvals: number;
  required: number;
  waitingFor: string[];
  rejectedBy: string[];
}

/**
 * How a proposal stands right now. An open proposal past its deadline reads as expired even if no
 * one has swept it yet: silence is never approval (BR-GOV-02, FSD-GOV-02-AC3).
 */
export function proposalTally(args: {
  status: string;
  required: readonly string[];
  votes: readonly { userId: string; response: string }[];
  expiresAt: string;
  now: Date;
}): ProposalTally {
  const byUser = new Map(args.votes.map((v) => [v.userId, v.response]));
  const approvals = args.required.filter(
    (u) => byUser.get(u) === "approve",
  ).length;
  const rejectedBy = args.required.filter((u) => byUser.get(u) === "reject");
  const waitingFor = args.required.filter(
    (u) => byUser.get(u) !== "approve" && byUser.get(u) !== "reject",
  );
  let state: ProposalState =
    (["open", "approved", "rejected", "expired", "withdrawn"] as const).find(
      (s) => s === args.status,
    ) ?? "open";
  if (state === "open") {
    if (rejectedBy.length) state = "rejected";
    else if (new Date(args.expiresAt).getTime() <= args.now.getTime())
      state = "expired";
  }
  return {
    state,
    approvals,
    required: args.required.length,
    waitingFor,
    rejectedBy,
  };
}

export const PROPOSAL_STATE_LABELS: Record<ProposalState, string> = {
  open: "Waiting for answers",
  approved: "Approved by everyone",
  rejected: "Not agreed",
  expired: "Expired without everyone agreeing",
  withdrawn: "Withdrawn",
};

// ── Charges and payments ─────────────────────────────────────────────────────
export type RentChargeStatus = "due" | "partially_paid" | "paid";

export const RENT_CHARGE_STATUS_LABELS: Record<RentChargeStatus, string> = {
  due: "Due",
  partially_paid: "Partly paid",
  paid: "Paid",
};

/** Charge status is derived from its payments; overdue is a flag, not a state (FSD §5.1). */
export function rentChargeStatus(args: {
  totalPaise: Paise;
  paidPaise: Paise;
  dueDate: string;
  today: string;
}): {
  status: RentChargeStatus;
  overdue: boolean;
} {
  const status: RentChargeStatus =
    args.paidPaise >= args.totalPaise
      ? "paid"
      : args.paidPaise > 0
        ? "partially_paid"
        : "due";
  return { status, overdue: status !== "paid" && args.dueDate < args.today };
}

/**
 * Single payer: when the landlord payment is recorded the payer is owed everyone else's share
 * (their own share nets out). Zero entries are left out, like every journal (D-004).
 */
export function rentJournalEntries(
  payerId: string,
  shares: readonly { userId: string; amountPaise: Paise }[],
): { userId: string; amountPaise: Paise }[] {
  const others = shares.filter(
    (s) => s.userId !== payerId && s.amountPaise > 0,
  );
  const owed = others.reduce((s, x) => s + x.amountPaise, 0);
  const entries = [
    ...(owed > 0 ? [{ userId: payerId, amountPaise: owed }] : []),
    ...others.map((s) => ({ userId: s.userId, amountPaise: -s.amountPaise })),
  ];
  return entries.sort((a, b) =>
    a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0,
  );
}

export interface RentPaymentInput {
  id: string;
  amount: string;
  paidOn: string;
  method: string;
  reference: string;
}
export type RentPaymentField =
  "form" | "amount" | "paidOn" | "method" | "reference";
export type RentPaymentResult =
  | {
      ok: true;
      payment: {
        id: string;
        amount: Paise;
        paidOn: string;
        method: PaymentMethod;
        reference: string | null;
      };
    }
  | { ok: false; errors: { field: RentPaymentField; message: string }[] };

export interface RentPaymentContext {
  meId: string;
  mode: RentPaymentMode;
  landlordPayerId: string | null;
  totalPaise: Paise;
  /** Paid so far on this charge (not counting reversed payments). */
  paidPaise: Paise;
  myShare: Paise;
  myPaid: Paise;
  /** Today in IST, YYYY-MM-DD. */
  today: string;
}

/** What I can still pay on this charge, or null when I'm not the one who pays. */
export function rentPayable(
  ctx: Omit<RentPaymentContext, "today">,
): Paise | null {
  if (ctx.mode === "single_payer") {
    if (ctx.meId !== ctx.landlordPayerId) return null;
    return ctx.paidPaise > 0 ? 0 : ctx.totalPaise;
  }
  return Math.max(0, ctx.myShare - ctx.myPaid);
}

export function buildRentPayment(
  input: RentPaymentInput,
  ctx: RentPaymentContext,
): RentPaymentResult {
  const errors: { field: RentPaymentField; message: string }[] = [];
  if (!UUID.test(input.id))
    errors.push({
      field: "form",
      message: "This form expired. Reload and try again.",
    });

  const payable = rentPayable(ctx);
  if (payable === null) {
    errors.push({
      field: "form",
      message:
        "In this rent plan, only the landlord payer records the payment.",
    });
  } else if (payable === 0) {
    errors.push({
      field: "form",
      message: "Nothing is left to pay on this month's rent.",
    });
  }

  let amount: Paise | null = null;
  const a = readMoney(input.amount);
  if (a === null)
    errors.push({ field: "amount", message: "Enter the amount paid." });
  else if (a === "bad")
    errors.push({
      field: "amount",
      message: "Use an amount with up to two decimals.",
    });
  else if (a <= 0)
    errors.push({
      field: "amount",
      message: "The amount must be more than zero.",
    });
  else if (payable !== null && payable > 0) {
    if (ctx.mode === "single_payer" && a !== payable) {
      errors.push({
        field: "amount",
        message: `Record the full rent, ${rupees(payable)}. Part payments aren't supported when one person pays.`,
      });
    } else if (a > payable) {
      errors.push({
        field: "amount",
        message: `That's more than what's left of your share, ${rupees(payable)}.`,
      });
    } else amount = a;
  }

  const paidOn = input.paidOn.trim();
  if (!isIsoDate(paidOn))
    errors.push({ field: "paidOn", message: "Enter the date you paid." });
  else if (paidOn > ctx.today)
    errors.push({
      field: "paidOn",
      message: "The payment date can't be in the future.",
    });
  else if (
    paidOn < `${Number(ctx.today.slice(0, 4)) - 1}${ctx.today.slice(4)}`
  ) {
    errors.push({
      field: "paidOn",
      message: "That's more than a year ago. Check the date.",
    });
  }

  const method =
    PAYMENT_METHODS.find((m) => m.method === input.method)?.method ?? null;
  if (!method)
    errors.push({ field: "method", message: "Choose how you paid." });

  const reference = input.reference.trim();
  if (reference.length > MAX_RENT_REFERENCE)
    errors.push({
      field: "reference",
      message: `Keep the reference under ${MAX_RENT_REFERENCE} characters.`,
    });
  else if (containsCardNumber(reference))
    errors.push({ field: "reference", message: CARD_NUMBER_MESSAGE });

  if (errors.length || amount === null || !method) return { ok: false, errors };
  return {
    ok: true,
    payment: {
      id: input.id,
      amount,
      paidOn,
      method,
      reference: reference || null,
    },
  };
}
