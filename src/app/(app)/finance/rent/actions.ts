"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import {
  buildRentPayment,
  buildRentProposal,
  buildRoom,
  type RentPaymentField,
  type RentProposalField,
  type RoomField,
} from "@/domain/finance";
import { istToday } from "@/lib/dates";
import { CARD_NUMBER_MESSAGE, containsCardNumber } from "@/lib/sensitive";
import { requireMember } from "@/server/auth";
import { activeResidents, householdResidents } from "@/server/finance/queries";
import {
  earliestRentMonth,
  householdRooms,
  paidBy,
  rentAllocations,
  rentCharges,
} from "@/server/finance/rent";
import { createSupabaseServerClient } from "@/server/supabase/server";

/** Database messages → plain sentences. Anything unexpected becomes "nothing was saved". */
function friendly(message: string, fallback: string): string {
  const known: [RegExp, string][] = [
    [/already has that name/, "Another room already has that name."],
    [
      /part of the current or a proposed/,
      "This room is in the current or a proposed rent plan, so it can't be archived.",
    ],
    [
      /already set/,
      "Rent for that month is already set. Start from a later month.",
    ],
    [
      /must start after the current one/,
      "The new rent has to start after the current plan's first month.",
    ],
    [
      /residents changed/,
      "Someone joined or left since this was proposed. Withdraw it and propose again.",
    ],
    [
      /every resident needs exactly one line/,
      "Someone joined or left. Reload and try again.",
    ],
    [/proposal is (\w+)/, "This proposal is already closed."],
    [
      /changed since you viewed/,
      "This proposal changed since you opened it. Reload and look again.",
    ],
    [
      /only the person who proposed/,
      "Only the person who proposed this can withdraw it.",
    ],
    [/only the landlord payer/, "Only the landlord payer records this rent."],
    [/already paid/, "This rent is already paid."],
    [/full rent/, "Record the full rent when one person pays."],
    [/more than what is left/, "That's more than what's left of your share."],
    [
      /only the person who recorded/,
      "Only the person who recorded this payment can reverse it.",
    ],
    [/not in the future/, "The payment date can't be in the future."],
    [
      /could not find the function|schema cache/i,
      "Rent isn't set up in this database yet (migration 0007 hasn't been applied).",
    ],
  ];
  return known.find(([re]) => re.test(message))?.[1] ?? fallback;
}

// ── Rooms ────────────────────────────────────────────────────────────────────
export interface RoomState {
  status: "idle" | "error";
  errors?: { field: RoomField | "form"; message: string }[];
}

const RoomInput = z.object({
  roomId: z.union([z.uuid(), z.literal("")]),
  name: z.string().max(200),
  features: z.array(z.string().max(40)).max(20),
  featureNote: z.string().max(1000),
  area: z.string().max(10),
  notes: z.string().max(2000),
});

export async function saveRoom(
  _prev: RoomState,
  form: FormData,
): Promise<RoomState> {
  const me = await requireMember();
  const parsed = RoomInput.safeParse({
    roomId: form.get("roomId") ?? "",
    name: form.get("name") ?? "",
    features: form.getAll("features"),
    featureNote: form.get("featureNote") ?? "",
    area: form.get("area") ?? "",
    notes: form.get("notes") ?? "",
  });
  if (!parsed.success)
    return {
      status: "error",
      errors: [
        {
          field: "form",
          message: "This form couldn't be read. Reload and try again.",
        },
      ],
    };
  const rooms = await householdRooms(me.householdId);
  const roomId = parsed.data.roomId || null;
  if (roomId && !rooms.some((r) => r.id === roomId && !r.archived)) {
    return {
      status: "error",
      errors: [{ field: "form", message: "That room no longer exists." }],
    };
  }
  const result = buildRoom(parsed.data, {
    otherNames: rooms
      .filter((r) => !r.archived && r.id !== roomId)
      .map((r) => r.name),
  });
  if (!result.ok) return { status: "error", errors: result.errors };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("save_room", {
    p_household: me.householdId,
    p_id: roomId,
    p_name: result.room.name,
    p_features: result.room.features,
    p_feature_note: result.room.featureNote,
    p_area: result.room.areaSqFt,
    p_notes: result.room.notes,
  });
  if (error)
    return {
      status: "error",
      errors: [
        {
          field: "form",
          message: friendly(
            error.message,
            "We couldn't save the room. Nothing changed; please try again.",
          ),
        },
      ],
    };
  redirect(`/finance/rent/rooms?saved=1`);
}

export interface SimpleState {
  status: "idle" | "error";
  message?: string;
}

export async function archiveRoom(
  _prev: SimpleState,
  form: FormData,
): Promise<SimpleState> {
  const me = await requireMember();
  const parsed = z
    .object({ roomId: z.uuid() })
    .safeParse({ roomId: form.get("roomId") });
  if (!parsed.success) return { status: "error", message: "Check the form." };
  const rooms = await householdRooms(me.householdId);
  if (!rooms.some((r) => r.id === parsed.data.roomId))
    return { status: "error", message: "That room no longer exists." };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("archive_room", {
    p_room: parsed.data.roomId,
  });
  if (error)
    return {
      status: "error",
      message: friendly(
        error.message,
        "We couldn't archive the room. Nothing changed.",
      ),
    };
  redirect(`/finance/rent/rooms?archived=1`);
}

// ── Propose ──────────────────────────────────────────────────────────────────
export interface ProposeState {
  status: "idle" | "error";
  errors?: { field: RentProposalField; message: string }[];
}

const ProposeInput = z.object({
  id: z.string().max(64),
  title: z.string().max(200),
  scenario: z.object({
    total: z.string().max(32),
    method: z.string().max(20),
    lines: z
      .array(
        z.object({
          memberId: z.string().max(64),
          roomId: z.string().max(64),
          amount: z.string().max(32),
          percent: z.string().max(16),
        }),
      )
      .max(20),
  }),
  effectiveMonth: z.string().max(10),
  dueDay: z.string().max(4),
  paymentMode: z.string().max(20),
  landlordPayerId: z.string().max(64),
  deadlineDays: z.string().max(4),
  note: z.string().max(2000),
});

/** Propose the chosen scenario. Nothing changes until every resident approves (FSD-FIN-01-AC3). */
export async function proposeRent(
  _prev: ProposeState,
  form: FormData,
): Promise<ProposeState> {
  const me = await requireMember();
  let scenario: unknown;
  try {
    scenario = JSON.parse(String(form.get("scenario") ?? ""));
  } catch {
    scenario = null;
  }
  const parsed = ProposeInput.safeParse({
    id: form.get("id"),
    title: form.get("title") ?? "",
    scenario,
    effectiveMonth: form.get("effectiveMonth") ?? "",
    dueDay: form.get("dueDay") ?? "",
    paymentMode: form.get("paymentMode") ?? "",
    landlordPayerId: form.get("landlordPayerId") ?? "",
    deadlineDays: form.get("deadlineDays") ?? "",
    note: form.get("note") ?? "",
  });
  if (!parsed.success)
    return {
      status: "error",
      errors: [
        {
          field: "form",
          message: "This form couldn't be read. Reload and try again.",
        },
      ],
    };

  const [residents, rooms, charges, allocations] = await Promise.all([
    householdResidents(me.householdId),
    householdRooms(me.householdId),
    rentCharges(me.householdId),
    rentAllocations(me.householdId),
  ]);
  const now = new Date();
  const currentMonth = istToday(now).slice(0, 7);
  const active = allocations.find((a) => a.status === "active") ?? null;
  const result = buildRentProposal(parsed.data, {
    meId: me.userId,
    memberIds: activeResidents(residents).map((r) => r.userId),
    roomIds: rooms.filter((r) => !r.archived).map((r) => r.id),
    currentMonth,
    earliestMonth: earliestRentMonth(
      charges,
      currentMonth,
      active?.effectiveFrom ?? null,
    ),
  });
  if (!result.ok) return { status: "error", errors: result.errors };
  const title = parsed.data.title.trim().slice(0, 120) || "Rent plan";
  if (containsCardNumber(title))
    return {
      status: "error",
      errors: [{ field: "form", message: CARD_NUMBER_MESSAGE }],
    };

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("propose_rent_allocation", {
    p_household: me.householdId,
    p_payload: result.payload,
    p_title: title,
    p_description: null,
    p_expires_at: new Date(
      now.getTime() + result.deadlineDays * 86_400_000,
    ).toISOString(),
  });
  if (error)
    return {
      status: "error",
      errors: [
        {
          field: "form",
          message: friendly(
            error.message,
            "We couldn't send the proposal. Nothing was saved; please try again.",
          ),
        },
      ],
    };
  void data;
  redirect(
    `/finance/rent/allocations/${result.payload.allocation_id}?proposed=1`,
  );
}

// ── Vote and withdraw ────────────────────────────────────────────────────────
const VoteInput = z.object({
  allocationId: z.uuid(),
  response: z.enum(["approve", "reject"]),
  payloadHash: z.string().regex(/^[0-9a-f]{64}$/),
  comment: z.string().trim().max(500, "Keep the comment under 500 characters."),
});

/** Approve or reject, bound to the exact payload the resident is looking at (payload hash). */
export async function voteOnRent(
  _prev: SimpleState,
  form: FormData,
): Promise<SimpleState> {
  const me = await requireMember();
  const parsed = VoteInput.safeParse({
    allocationId: form.get("allocationId"),
    response: form.get("response"),
    payloadHash: form.get("payloadHash"),
    comment: form.get("comment") ?? "",
  });
  if (!parsed.success)
    return {
      status: "error",
      message: parsed.error.issues[0]?.message ?? "Check the form.",
    };
  if (parsed.data.response === "reject" && parsed.data.comment.length < 3) {
    return {
      status: "error",
      message:
        "Say briefly what you'd change, so the others can propose something that works.",
    };
  }
  if (containsCardNumber(parsed.data.comment))
    return { status: "error", message: CARD_NUMBER_MESSAGE };
  const a = (await rentAllocations(me.householdId)).find(
    (x) => x.id === parsed.data.allocationId,
  );
  if (!a)
    return { status: "error", message: "That rent plan no longer exists." };
  if (!a.proposal.required.includes(me.userId))
    return {
      status: "error",
      message: "This proposal doesn't ask for your answer.",
    };

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("respond_to_proposal", {
    p_id: a.proposalId,
    p_response: parsed.data.response,
    p_payload_hash: parsed.data.payloadHash,
    p_comment: parsed.data.comment || null,
  });
  if (error)
    return {
      status: "error",
      message: friendly(
        error.message,
        "We couldn't save your answer. Nothing changed; please try again.",
      ),
    };
  redirect(
    `/finance/rent/allocations/${a.id}?voted=${encodeURIComponent(String(data ?? "open"))}`,
  );
}

export async function withdrawRent(
  _prev: SimpleState,
  form: FormData,
): Promise<SimpleState> {
  const me = await requireMember();
  const parsed = z
    .object({ allocationId: z.uuid() })
    .safeParse({ allocationId: form.get("allocationId") });
  if (!parsed.success) return { status: "error", message: "Check the form." };
  const a = (await rentAllocations(me.householdId)).find(
    (x) => x.id === parsed.data.allocationId,
  );
  if (!a || a.createdBy !== me.userId)
    return {
      status: "error",
      message: "Only the person who proposed this can withdraw it.",
    };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("withdraw_proposal", {
    p_id: a.proposalId,
  });
  if (error)
    return {
      status: "error",
      message: friendly(
        error.message,
        "We couldn't withdraw it. Nothing changed.",
      ),
    };
  redirect(`/finance/rent/allocations/${a.id}?withdrawn=1`);
}

// ── Payments ─────────────────────────────────────────────────────────────────
export interface PaymentState {
  status: "idle" | "error";
  errors?: { field: RentPaymentField; message: string }[];
}

const PaymentInput = z.object({
  chargeId: z.uuid(),
  id: z.string().max(64),
  amount: z.string().max(32),
  paidOn: z.string().max(12),
  method: z.string().max(20),
  reference: z.string().max(200),
});

export async function recordRentPayment(
  _prev: PaymentState,
  form: FormData,
): Promise<PaymentState> {
  const me = await requireMember();
  const parsed = PaymentInput.safeParse({
    chargeId: form.get("chargeId"),
    id: form.get("id"),
    amount: form.get("amount"),
    paidOn: form.get("paidOn"),
    method: form.get("method"),
    reference: form.get("reference") ?? "",
  });
  if (!parsed.success)
    return {
      status: "error",
      errors: [
        {
          field: "form",
          message: "This form couldn't be read. Reload and try again.",
        },
      ],
    };
  const charge = (await rentCharges(me.householdId)).find(
    (c) => c.id === parsed.data.chargeId,
  );
  if (!charge)
    return {
      status: "error",
      errors: [
        { field: "form", message: "That month's rent no longer exists." },
      ],
    };

  const result = buildRentPayment(parsed.data, {
    meId: me.userId,
    mode: charge.paymentMode,
    landlordPayerId: charge.landlordPayerId,
    totalPaise: charge.totalPaise,
    paidPaise: charge.paidPaise,
    myShare:
      charge.shares.find((s) => s.userId === me.userId)?.amountPaise ?? 0,
    myPaid: paidBy(charge, me.userId),
    today: istToday(new Date()),
  });
  if (!result.ok) return { status: "error", errors: result.errors };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("record_rent_payment", {
    p_charge: charge.id,
    p_amount: result.payment.amount,
    p_paid_on: result.payment.paidOn,
    p_method: result.payment.method,
    p_reference: result.payment.reference,
    p_idempotency_key: `rentpay:${result.payment.id}`,
  });
  if (error)
    return {
      status: "error",
      errors: [
        {
          field: "form",
          message: friendly(
            error.message,
            "We couldn't record the payment. Nothing was saved; please try again.",
          ),
        },
      ],
    };
  redirect(`/finance/rent/charges/${charge.month.slice(0, 7)}?paid=1`);
}

const ReverseInput = z.object({
  paymentId: z.uuid(),
  formId: z.uuid(),
  reason: z
    .string()
    .trim()
    .min(3, 'Give a short reason, like "bank transfer bounced".')
    .max(200, "Keep it under 200 characters."),
});

export async function reverseRentPayment(
  _prev: SimpleState,
  form: FormData,
): Promise<SimpleState> {
  const me = await requireMember();
  const parsed = ReverseInput.safeParse({
    paymentId: form.get("paymentId"),
    formId: form.get("formId"),
    reason: form.get("reason") ?? "",
  });
  if (!parsed.success)
    return {
      status: "error",
      message: parsed.error.issues[0]?.message ?? "Check the form.",
    };
  if (containsCardNumber(parsed.data.reason))
    return { status: "error", message: CARD_NUMBER_MESSAGE };
  const charge = (await rentCharges(me.householdId)).find((c) =>
    c.payments.some((p) => p.id === parsed.data.paymentId),
  );
  const payment = charge?.payments.find((p) => p.id === parsed.data.paymentId);
  if (!charge || !payment || payment.payerId !== me.userId) {
    return {
      status: "error",
      message: "Only the person who recorded this payment can reverse it.",
    };
  }
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("reverse_rent_payment", {
    p_payment: payment.id,
    p_reason: parsed.data.reason,
    p_idempotency_key: `rentrev:${parsed.data.formId}`,
  });
  if (error)
    return {
      status: "error",
      message: friendly(
        error.message,
        "We couldn't reverse it. Nothing changed.",
      ),
    };
  redirect(`/finance/rent/charges/${charge.month.slice(0, 7)}?reversed=1`);
}
