import "server-only";
import { cache } from "react";
import type { Paise, RentMethod, RentPaymentMode } from "@/domain/finance";
import { createSupabaseServerClient } from "@/server/supabase/server";

/**
 * Rent reads (FSD §5.1). Everything runs as the signed-in resident, so RLS decides what comes back.
 * `refreshRent` is the one write: it expires overdue proposals and creates missing monthly charges.
 * Both are idempotent rules in the database, so running them on page load is safe (D-010 notes the
 * scheduled job that can take over later).
 */

export async function refreshRent(householdId: string): Promise<void> {
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("refresh_rent", {
    p_household: householdId,
  });
  if (error) throw new Error(`Could not refresh rent: ${error.message}`);
}

export interface Room {
  id: string;
  name: string;
  features: string[];
  featureNote: string | null;
  areaSqFt: number | null;
  notes: string | null;
  archived: boolean;
}

export const householdRooms = cache(
  async (householdId: string): Promise<Room[]> => {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase
      .from("rooms")
      .select(
        "id, name, features, feature_note, area_sq_ft, notes, archived_at",
      )
      .eq("household_id", householdId)
      .order("name");
    if (error) throw new Error(`Could not load rooms: ${error.message}`);
    return (data ?? []).map((r) => ({
      id: r.id as string,
      name: r.name as string,
      features: (r.features as string[]) ?? [],
      featureNote: (r.feature_note as string | null) ?? null,
      areaSqFt: (r.area_sq_ft as number | null) ?? null,
      notes: (r.notes as string | null) ?? null,
      archived: r.archived_at != null,
    }));
  },
);

export interface Vote {
  userId: string;
  response: "approve" | "reject" | "abstain";
  comment: string | null;
  respondedAt: string;
}

export interface RentAllocation {
  id: string;
  proposalId: string;
  title: string;
  description: string | null;
  totalPaise: Paise;
  method: RentMethod;
  effectiveFrom: string;
  effectiveTo: string | null;
  dueDay: number;
  paymentMode: RentPaymentMode;
  landlordPayerId: string | null;
  note: string | null;
  status: "proposed" | "active" | "superseded" | "rejected";
  createdBy: string;
  createdAt: string;
  lines: {
    userId: string;
    roomId: string | null;
    amountPaise: Paise;
    bp: number | null;
  }[];
  proposal: {
    status: string;
    payloadHash: string;
    required: string[];
    expiresAt: string;
    decidedAt: string | null;
    votes: Vote[];
  };
}

export const rentAllocations = cache(
  async (householdId: string): Promise<RentAllocation[]> => {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase
      .from("rent_allocations")
      .select(
        "id, proposal_id, total_paise, method, effective_from, effective_to, due_day, payment_mode, landlord_payer_id, note, status, created_by, created_at, rent_allocation_lines(user_id, room_id, amount_paise, bp)",
      )
      .eq("household_id", householdId)
      .order("created_at", { ascending: false })
      .limit(200);
    if (error) throw new Error(`Could not load rent plans: ${error.message}`);
    const proposalIds = (data ?? []).map((a) => a.proposal_id as string);
    const proposals = new Map<string, Record<string, unknown>>();
    const votes = new Map<string, Vote[]>();
    if (proposalIds.length) {
      const [p, v] = await Promise.all([
        supabase
          .from("proposals")
          .select(
            "id, title, description, status, payload_hash, required_approvers, expires_at, decided_at",
          )
          .in("id", proposalIds),
        supabase
          .from("proposal_votes")
          .select("proposal_id, user_id, response, comment, responded_at")
          .in("proposal_id", proposalIds),
      ]);
      if (p.error)
        throw new Error(`Could not load proposals: ${p.error.message}`);
      if (v.error) throw new Error(`Could not load votes: ${v.error.message}`);
      for (const row of p.data ?? []) proposals.set(row.id as string, row);
      for (const row of v.data ?? []) {
        const list = votes.get(row.proposal_id as string) ?? [];
        list.push({
          userId: row.user_id as string,
          response: row.response as Vote["response"],
          comment: (row.comment as string | null) ?? null,
          respondedAt: row.responded_at as string,
        });
        votes.set(row.proposal_id as string, list);
      }
    }
    return (data ?? []).map((a) => {
      const p = proposals.get(a.proposal_id as string) ?? {};
      return {
        id: a.id as string,
        proposalId: a.proposal_id as string,
        title: (p.title as string) ?? "Rent plan",
        description: (p.description as string | null) ?? null,
        totalPaise: Number(a.total_paise),
        method: a.method as RentMethod,
        effectiveFrom: a.effective_from as string,
        effectiveTo: (a.effective_to as string | null) ?? null,
        dueDay: a.due_day as number,
        paymentMode: a.payment_mode as RentPaymentMode,
        landlordPayerId: (a.landlord_payer_id as string | null) ?? null,
        note: (a.note as string | null) ?? null,
        status: a.status as RentAllocation["status"],
        createdBy: a.created_by as string,
        createdAt: a.created_at as string,
        lines: ((a.rent_allocation_lines as Record<string, unknown>[]) ?? [])
          .map((l) => ({
            userId: l.user_id as string,
            roomId: (l.room_id as string | null) ?? null,
            amountPaise: Number(l.amount_paise),
            bp: (l.bp as number | null) ?? null,
          }))
          .sort((x, y) => (x.userId < y.userId ? -1 : 1)),
        proposal: {
          status: (p.status as string) ?? "open",
          payloadHash: (p.payload_hash as string) ?? "",
          required: (p.required_approvers as string[]) ?? [],
          expiresAt: (p.expires_at as string) ?? a.created_at,
          decidedAt: (p.decided_at as string | null) ?? null,
          votes: votes.get(a.proposal_id as string) ?? [],
        },
      };
    });
  },
);

export interface RentPayment {
  id: string;
  payerId: string;
  amountPaise: Paise;
  paidOn: string;
  method: string;
  reference: string | null;
  reversedAt: string | null;
  reversalReason: string | null;
  createdAt: string;
  /** Proof of payment that finished uploading (D-069). */
  receipts: { id: string; mime: string }[];
}

export interface RentCharge {
  id: string;
  allocationId: string;
  /** YYYY-MM-01 */
  month: string;
  dueDate: string;
  totalPaise: Paise;
  paymentMode: RentPaymentMode;
  landlordPayerId: string | null;
  shares: { userId: string; amountPaise: Paise }[];
  payments: RentPayment[];
  /** Sum of payments that weren't reversed. */
  paidPaise: Paise;
}

export const rentCharges = cache(
  async (householdId: string): Promise<RentCharge[]> => {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase
      .from("rent_charges")
      .select(
        "id, allocation_id, month, due_date, total_paise, payment_mode, landlord_payer_id, rent_charge_shares(user_id, amount_paise), rent_payments(id, payer_id, amount_paise, paid_on, method, reference, reversed_at, reversal_reason, created_at, rent_payment_attachments(id, mime, status, created_at))",
      )
      .eq("household_id", householdId)
      .order("month", { ascending: false })
      .limit(120);
    if (error) throw new Error(`Could not load rent charges: ${error.message}`);
    return (data ?? []).map((c) => {
      const payments = ((c.rent_payments as Record<string, unknown>[]) ?? [])
        .map((p) => ({
          id: p.id as string,
          payerId: p.payer_id as string,
          amountPaise: Number(p.amount_paise),
          paidOn: p.paid_on as string,
          method: p.method as string,
          reference: (p.reference as string | null) ?? null,
          reversedAt: (p.reversed_at as string | null) ?? null,
          reversalReason: (p.reversal_reason as string | null) ?? null,
          createdAt: p.created_at as string,
          receipts: ((p.rent_payment_attachments as Record<string, unknown>[] | null) ?? [])
            .filter((r) => r.status === "available")
            .sort((x, y) => ((x.created_at as string) < (y.created_at as string) ? -1 : 1))
            .map((r) => ({ id: r.id as string, mime: r.mime as string })),
        }))
        .sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
      return {
        id: c.id as string,
        allocationId: c.allocation_id as string,
        month: c.month as string,
        dueDate: c.due_date as string,
        totalPaise: Number(c.total_paise),
        paymentMode: c.payment_mode as RentPaymentMode,
        landlordPayerId: (c.landlord_payer_id as string | null) ?? null,
        shares: ((c.rent_charge_shares as Record<string, unknown>[]) ?? [])
          .map((s) => ({
            userId: s.user_id as string,
            amountPaise: Number(s.amount_paise),
          }))
          .sort((a, b) => (a.userId < b.userId ? -1 : 1)),
        payments,
        paidPaise: payments
          .filter((p) => !p.reversedAt)
          .reduce((s, p) => s + p.amountPaise, 0),
      };
    });
  },
);

/**
 * First month ("YYYY-MM") a new plan may start: after the latest month that already has a charge,
 * and after the active plan's first month (the database checks both again).
 */
export function earliestRentMonth(
  charges: RentCharge[],
  currentMonth: string,
  activeFrom: string | null,
): string {
  const after = (yyyyMm01: string) => {
    const [y, mo] = yyyyMm01.split("-").map(Number);
    return new Date(Date.UTC(y, mo, 1)).toISOString().slice(0, 7);
  };
  let earliest = currentMonth;
  for (const c of charges)
    if (after(c.month) > earliest) earliest = after(c.month);
  if (activeFrom && after(activeFrom) > earliest) earliest = after(activeFrom);
  return earliest;
}

/** What one resident has paid on a charge (direct mode). */
export function paidBy(charge: RentCharge, userId: string): Paise {
  return charge.payments
    .filter((p) => p.payerId === userId && !p.reversedAt)
    .reduce((s, p) => s + p.amountPaise, 0);
}
