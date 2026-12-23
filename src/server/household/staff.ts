import "server-only";
import { cache } from "react";
import type {
  AbsenceReason,
  PayCycle,
  ProviderStatus,
  StaffRole,
} from "@/domain/staff";
import { createSupabaseServerClient } from "@/server/supabase/server";

export interface Provider {
  id: string;
  displayName: string;
  role: StaffRole;
  phone: string | null;
  agreedSalaryPaise: number | null;
  payCycle: PayCycle;
  status: ProviderStatus;
  notes: string | null;
}
export interface Slot {
  id: string;
  providerId: string;
  weekday: number;
  startTime: string;
  endTime: string;
  tasks: string | null;
}
export interface Absence {
  id: string;
  providerId: string;
  role: StaffRole;
  dateFrom: string;
  dateTo: string;
  reason: AbsenceReason | null;
  replacementNote: string | null;
  status: "reported" | "cancelled";
  reportedBy: string | null;
}
export interface StaffPayment {
  id: string;
  providerId: string;
  period: string;
  expenseId: string;
  amountPaise: number;
  paidBy: string | null;
  createdAt: string;
  reversed: boolean;
}
export interface TermsProposal {
  id: string;
  providerId: string;
  status: string;
  payloadHash: string;
  required: string[];
  expiresAt: string;
  createdBy: string;
  description: string | null;
  salaryPaise: number;
  payCycle: PayCycle;
  previousSalaryPaise: number | null;
  votes: {
    userId: string;
    response: "approve" | "reject";
    comment: string | null;
  }[];
  createdAt: string;
}

const hm = (t: unknown) => String(t).slice(0, 5);

/** Everything the staff screens show, read once per request. */
export const staffData = cache(async (householdId: string) => {
  const supabase = await createSupabaseServerClient();
  const [providers, slots, absences, payments, proposals, done] =
    await Promise.all([
      supabase
        .from("service_providers")
        .select(
          "id, display_name, role, phone, agreed_salary_paise, pay_cycle, status, notes",
        )
        .eq("household_id", householdId)
        .order("created_at"),
      supabase
        .from("service_schedule")
        .select("id, provider_id, weekday, start_time, end_time, tasks")
        .eq("household_id", householdId),
      supabase
        .from("service_absences")
        .select(
          "id, provider_id, date_from, date_to, reason, replacement_note, status, reported_by, service_providers(role)",
        )
        .eq("household_id", householdId)
        .order("date_from", { ascending: false })
        .limit(200),
      supabase
        .from("service_payments")
        .select(
          "id, provider_id, period, expense_id, amount_paise, paid_by, created_at, expenses(status)",
        )
        .eq("household_id", householdId)
        .order("created_at", { ascending: false })
        .limit(200),
      supabase
        .from("proposals")
        .select(
          "id, status, payload, payload_hash, required_approvers, expires_at, created_by, description, created_at",
        )
        .eq("household_id", householdId)
        .eq("kind", "staff_terms")
        .order("created_at", { ascending: false })
        .limit(100),
      supabase
        .from("service_completions")
        .select("provider_id, service_date")
        .eq("household_id", householdId)
        .limit(500),
    ]);
  for (const r of [providers, slots, absences, payments, proposals, done])
    if (r.error) throw new Error(`Could not load staff: ${r.error.message}`);

  const proposalIds = (proposals.data ?? []).map((p) => p.id as string);
  const votes = proposalIds.length
    ? await supabase
        .from("proposal_votes")
        .select("proposal_id, user_id, response, comment")
        .in("proposal_id", proposalIds)
    : { data: [], error: null };
  if (votes.error)
    throw new Error(`Could not load votes: ${votes.error.message}`);

  return {
    providers: (providers.data ?? []).map((p): Provider => ({
      id: p.id as string,
      displayName: p.display_name as string,
      role: p.role as StaffRole,
      phone: (p.phone as string | null) ?? null,
      agreedSalaryPaise:
        p.agreed_salary_paise === null ? null : Number(p.agreed_salary_paise),
      payCycle: p.pay_cycle as PayCycle,
      status: p.status as ProviderStatus,
      notes: (p.notes as string | null) ?? null,
    })),
    slots: (slots.data ?? [])
      .map((s): Slot => ({
        id: s.id as string,
        providerId: s.provider_id as string,
        weekday: s.weekday as number,
        startTime: hm(s.start_time),
        endTime: hm(s.end_time),
        tasks: (s.tasks as string | null) ?? null,
      }))
      .sort(
        (a, b) =>
          a.weekday - b.weekday || a.startTime.localeCompare(b.startTime),
      ),
    absences: (absences.data ?? []).map((a): Absence => ({
      id: a.id as string,
      providerId: a.provider_id as string,
      role: ((a.service_providers as unknown as { role: StaffRole } | null)
        ?.role ?? "other") as StaffRole,
      dateFrom: a.date_from as string,
      dateTo: a.date_to as string,
      reason: (a.reason as AbsenceReason | null) ?? null,
      replacementNote: (a.replacement_note as string | null) ?? null,
      status: a.status as Absence["status"],
      reportedBy: (a.reported_by as string | null) ?? null,
    })),
    payments: (payments.data ?? []).map((p): StaffPayment => ({
      id: p.id as string,
      providerId: p.provider_id as string,
      period: p.period as string,
      expenseId: p.expense_id as string,
      amountPaise: Number(p.amount_paise),
      paidBy: (p.paid_by as string | null) ?? null,
      createdAt: p.created_at as string,
      reversed:
        (p.expenses as unknown as { status: string } | null)?.status ===
        "reversed",
    })),
    proposals: (proposals.data ?? []).map((p): TermsProposal => {
      const payload = (p.payload ?? {}) as Record<string, unknown>;
      return {
        id: p.id as string,
        providerId: String(payload.provider_id ?? ""),
        status: p.status as string,
        payloadHash: p.payload_hash as string,
        required: (p.required_approvers as string[]) ?? [],
        expiresAt: p.expires_at as string,
        createdBy: p.created_by as string,
        description: (p.description as string | null) ?? null,
        salaryPaise: Number(payload.agreed_salary_paise ?? 0),
        payCycle: (payload.pay_cycle as PayCycle) ?? "monthly",
        previousSalaryPaise:
          payload.previous_salary_paise == null
            ? null
            : Number(payload.previous_salary_paise),
        votes: (votes.data ?? [])
          .filter((v) => v.proposal_id === p.id)
          .map((v) => ({
            userId: v.user_id as string,
            response: v.response as "approve" | "reject",
            comment: (v.comment as string | null) ?? null,
          })),
        createdAt: p.created_at as string,
      };
    }),
    done: new Set(
      (done.data ?? []).map(
        (d) => `${d.provider_id as string}:${d.service_date as string}`,
      ),
    ),
  };
});

/** Cook absences overlapping a date range, for the meals screens (FSD-STAFF-01-AC1). */
export async function cookAbsences(
  householdId: string,
  range: { from: string; to: string },
) {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("service_absences")
    .select("date_from, date_to, status, service_providers!inner(role)")
    .eq("household_id", householdId)
    .eq("status", "reported")
    .eq("service_providers.role", "cook")
    .lte("date_from", range.to)
    .gte("date_to", range.from);
  if (error) return []; // a missing marker must never break the meals screen
  return (data ?? []).map((a) => ({
    role: "cook",
    dateFrom: a.date_from as string,
    dateTo: a.date_to as string,
    status: a.status as string,
  }));
}
