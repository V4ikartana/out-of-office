"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { expenseRpcPayload, type ExpenseDraft } from "@/domain/finance";
import { parseRupees, MoneyError } from "@/domain/finance/money";
import {
  buildAbsence,
  buildProvider,
  buildScheduleSlot,
  buildStaffTerms,
  isPeriod,
  periodLabel,
  roleLabel,
  type ProviderField,
} from "@/domain/staff";
import { istToday } from "@/lib/dates";
import { containsCardNumber, containsIdNumber } from "@/lib/sensitive";
import { requireMember } from "@/server/auth";
import { activeResidents, householdResidents } from "@/server/finance/queries";
import { staffData } from "@/server/household/staff";
import { createSupabaseServerClient } from "@/server/supabase/server";

const id = z.uuid();
const back = (providerId: string, q: string): never =>
  redirect(`/household/staff/${providerId}?${q}`);

// ── Provider details ─────────────────────────────────────────────────────────
export interface ProviderFormState {
  status: "idle" | "error";
  errors?: { field: ProviderField; message: string }[];
}

export async function saveProvider(
  _prev: ProviderFormState,
  form: FormData,
): Promise<ProviderFormState> {
  const me = await requireMember();
  const providerId = String(form.get("id") ?? "");
  if (providerId && !id.safeParse(providerId).success)
    return {
      status: "error",
      errors: [
        {
          field: "form",
          message: "This form couldn't be read. Reload and try again.",
        },
      ],
    };
  const result = buildProvider({
    name: String(form.get("name") ?? "").slice(0, 200),
    role: String(form.get("role") ?? ""),
    phone: String(form.get("phone") ?? "").slice(0, 30),
    phoneConsent: form.get("phoneConsent") === "on",
    payCycle: String(form.get("payCycle") ?? ""),
    notes: String(form.get("notes") ?? "").slice(0, 2000),
  });
  if (!result.ok) return { status: "error", errors: result.errors };
  const p = result.provider;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("save_service_provider", {
    p_household: me.householdId,
    p_id: providerId || null,
    p_name: p.displayName,
    p_role: p.role,
    p_phone: p.phone,
    p_phone_consent: !!p.phone,
    p_pay_cycle: p.payCycle,
    p_notes: p.notes,
  });
  if (error) {
    const message = /salary proposal/.test(error.message)
      ? "Their pay is agreed, so change the pay cycle with a new pay proposal."
      : /has ended/.test(error.message)
        ? "This person no longer works for the household."
        : "We couldn't save that. Nothing changed; please try again.";
    return { status: "error", errors: [{ field: "form", message }] };
  }
  redirect(
    `/household/staff/${data as string}?${providerId ? "updated" : "added"}=1`,
  );
}

export async function setStatus(form: FormData): Promise<void> {
  await requireMember();
  const p = id.safeParse(form.get("id"));
  const status = z
    .enum(["active", "paused", "ended"])
    .safeParse(form.get("status"));
  if (!p.success || !status.success) redirect("/household/staff");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("set_provider_status", {
    p_id: p.data,
    p_status: status.data,
  });
  back(p.data, error ? "error=failed" : `status=${status.data}`);
}

// ── Schedule ─────────────────────────────────────────────────────────────────
export async function addSlot(form: FormData): Promise<void> {
  await requireMember();
  const p = id.safeParse(form.get("providerId"));
  if (!p.success) redirect("/household/staff");
  const r = buildScheduleSlot({
    weekday: String(form.get("weekday") ?? ""),
    start: String(form.get("start") ?? ""),
    end: String(form.get("end") ?? ""),
    tasks: String(form.get("tasks") ?? "").slice(0, 1000),
  });
  if (!r.ok) back(p.data, "error=slot");
  const slot = (r as Extract<typeof r, { ok: true }>).slot;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("save_service_slot", {
    p_provider: p.data,
    p_id: null,
    p_weekday: slot.weekday,
    p_start: slot.startTime,
    p_end: slot.endTime,
    p_tasks: slot.tasks,
  });
  back(p.data, error ? "error=slot" : "slot=1#schedule");
}

export async function deleteSlot(form: FormData): Promise<void> {
  await requireMember();
  const p = id.safeParse(form.get("providerId"));
  const s = id.safeParse(form.get("slotId"));
  if (!p.success || !s.success) redirect("/household/staff");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("delete_service_slot", { p_id: s.data });
  back(p.data, error ? "error=failed" : "slot=removed#schedule");
}

// ── Absences and "done today" ────────────────────────────────────────────────
export async function reportAbsence(form: FormData): Promise<void> {
  await requireMember();
  const p = id.safeParse(form.get("providerId"));
  if (!p.success) redirect("/household/staff");
  const r = buildAbsence(
    {
      from: String(form.get("from") ?? ""),
      to: String(form.get("to") ?? ""),
      reason: String(form.get("reason") ?? ""),
      note: String(form.get("note") ?? "").slice(0, 1000),
    },
    { today: istToday(new Date()) },
  );
  if (!r.ok) back(p.data, "error=absence");
  const a = (r as Extract<typeof r, { ok: true }>).absence;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("report_absence", {
    p_provider: p.data,
    p_from: a.dateFrom,
    p_to: a.dateTo,
    p_reason: a.reason,
    p_note: a.replacementNote,
  });
  back(p.data, error ? "error=absence" : "absence=1");
}

export async function cancelAbsence(form: FormData): Promise<void> {
  await requireMember();
  const p = id.safeParse(form.get("providerId"));
  const a = id.safeParse(form.get("absenceId"));
  if (!p.success || !a.success) redirect("/household/staff");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("cancel_absence", { p_id: a.data });
  back(p.data, error ? "error=failed" : "absence=cancelled");
}

export async function toggleDone(form: FormData): Promise<void> {
  await requireMember();
  const p = id.safeParse(form.get("providerId"));
  if (!p.success) redirect("/household/staff");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("set_service_done", {
    p_provider: p.data,
    p_date: istToday(new Date()),
    p_done: form.get("done") === "1",
  });
  if (error) back(p.data, "error=failed");
  redirect(
    String(form.get("from") ?? "") === "list"
      ? "/household/staff"
      : `/household/staff/${p.data}`,
  );
}

// ── Paying them (FSD-STAFF-01-AC2) ───────────────────────────────────────────
export interface PayState {
  status: "idle" | "error" | "repeat";
  message?: string;
}

export async function payStaff(
  _prev: PayState,
  form: FormData,
): Promise<PayState> {
  const me = await requireMember();
  const parsed = z
    .object({
      providerId: z.uuid(),
      expenseId: z.uuid(),
      period: z.string().max(10),
      amount: z.string().max(20),
      repeat: z.enum(["0", "1"]),
    })
    .safeParse({
      providerId: form.get("providerId"),
      expenseId: form.get("expenseId"),
      period: form.get("period"),
      amount: form.get("amount"),
      repeat: form.get("repeat") ?? "0",
    });
  if (!parsed.success)
    return {
      status: "error",
      message: "This form couldn't be read. Reload and try again.",
    };
  const { providerId, expenseId, period, amount, repeat } = parsed.data;
  if (!isPeriod(period))
    return { status: "error", message: "Choose the period this pays for." };
  let total: number;
  try {
    total = parseRupees(amount);
  } catch (e) {
    if (e instanceof MoneyError)
      return {
        status: "error",
        message: "Enter the amount in rupees, like 12,000.",
      };
    throw e;
  }
  if (total <= 0 || total > 10_000_000)
    return {
      status: "error",
      message: "Enter an amount between ₹1 and ₹1,00,000.",
    };
  const [{ providers }, residents] = await Promise.all([
    staffData(me.householdId),
    householdResidents(me.householdId),
  ]);
  const provider = providers.find((p) => p.id === providerId);
  if (!provider)
    return { status: "error", message: "That person isn't on the staff list." };
  // Shared equally among current residents, paid by you (BR-FIN-02: staff is generally split equally).
  const members = activeResidents(residents).map((r) => r.userId);
  const draft: ExpenseDraft = {
    id: expenseId,
    title: `${roleLabel(provider.role)} pay, ${periodLabel(period)}`,
    category: "staff",
    expenseDate: istToday(new Date()),
    total,
    payers: [{ memberId: me.userId, amount: total }],
    split: { method: "equal", participants: members },
  };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("post_staff_payment", {
    p_household: me.householdId,
    p_provider: providerId,
    p_period: period,
    p_payload: expenseRpcPayload(draft),
    p_idempotency_key: `staff:${expenseId}`,
    p_repeat: repeat === "1",
  });
  if (error) {
    if (/already paid/.test(error.message))
      return {
        status: "repeat",
        message: `${periodLabel(period)} is already paid. Pay again anyway (an advance or a bonus)?`,
      };
    return {
      status: "error",
      message: "We couldn't record that. Nothing changed; please try again.",
    };
  }
  redirect(`/finance/expenses/${expenseId}?added=1`);
}

// ── Agreed pay: a proposal everyone approves (FSD-STAFF-01-AC3) ──────────────
export async function proposeTerms(form: FormData): Promise<void> {
  const me = await requireMember();
  const p = id.safeParse(form.get("providerId"));
  if (!p.success) redirect("/household/staff");
  const r = buildStaffTerms({
    providerId: p.data,
    salary: String(form.get("salary") ?? "").slice(0, 20),
    payCycle: String(form.get("payCycle") ?? ""),
  });
  if (!r.ok) back(p.data, "error=terms#pay");
  const note = String(form.get("note") ?? "")
    .trim()
    .slice(0, 500);
  if (note && (containsIdNumber(note) || containsCardNumber(note)))
    back(p.data, "error=sensitive#pay");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("propose_staff_terms", {
    p_household: me.householdId,
    p_payload: (r as Extract<typeof r, { ok: true }>).payload,
    p_note: note || null,
    p_expires_at: new Date(Date.now() + 7 * 86_400_000).toISOString(),
  });
  if (error)
    back(
      p.data,
      /already an open/.test(error.message)
        ? "error=open#pay"
        : /already the agreed/.test(error.message)
          ? "error=same#pay"
          : "error=failed#pay",
    );
  back(p.data, "proposed=1#pay");
}

export async function voteTerms(form: FormData): Promise<void> {
  const me = await requireMember();
  const p = id.safeParse(form.get("providerId"));
  const proposal = id.safeParse(form.get("proposalId"));
  const response = z
    .enum(["approve", "reject"])
    .safeParse(form.get("response"));
  const hash = z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .safeParse(form.get("payloadHash"));
  if (!p.success || !proposal.success || !response.success || !hash.success)
    redirect("/household/staff");
  const comment = String(form.get("comment") ?? "")
    .trim()
    .slice(0, 500);
  if (response.data === "reject" && comment.length < 3)
    back(p.data, "error=comment#pay");
  if (comment && (containsIdNumber(comment) || containsCardNumber(comment)))
    back(p.data, "error=sensitive#pay");
  const { proposals } = await staffData(me.householdId);
  const t = proposals.find((x) => x.id === proposal.data);
  if (!t || !t.required.includes(me.userId)) back(p.data, "error=failed#pay");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("respond_to_proposal", {
    p_id: proposal.data,
    p_response: response.data,
    p_payload_hash: hash.data,
    p_comment: comment || null,
  });
  if (error)
    back(
      p.data,
      /changed/.test(error.message)
        ? "error=stale#pay"
        : /pay changed|no longer/.test(error.message)
          ? "error=apply#pay"
          : "error=failed#pay",
    );
  back(p.data, "voted=1#pay");
}
