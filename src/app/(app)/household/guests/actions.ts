"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { buildGuestNotice, type GuestField } from "@/domain/guests";
import { requireMember } from "@/server/auth";
import { createSupabaseServerClient } from "@/server/supabase/server";

export interface GuestFormState {
  status: "idle" | "error";
  errors?: { field: GuestField; message: string }[];
}

const GuestForm = z.object({
  id: z.union([z.uuid(), z.literal("")]),
  date: z.string().max(10),
  time: z.string().max(5),
  departureDate: z.string().max(10),
  departureTime: z.string().max(5),
  count: z.string().max(4),
  type: z.string().max(20),
  description: z.string().max(1000),
});

/** Post or change a courtesy notice. No approval; the other residents get it in their inbox. */
export async function saveGuestNotice(
  _prev: GuestFormState,
  form: FormData,
): Promise<GuestFormState> {
  const me = await requireMember();
  const parsed = GuestForm.safeParse({
    id: form.get("id") ?? "",
    date: form.get("date") ?? "",
    time: form.get("time") ?? "",
    departureDate: form.get("departureDate") ?? "",
    departureTime: form.get("departureTime") ?? "",
    count: form.get("count") ?? "",
    type: form.get("type") ?? "",
    description: form.get("description") ?? "",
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
  const result = buildGuestNotice(parsed.data, { now: new Date() });
  if (!result.ok) return { status: "error", errors: result.errors };
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("save_guest_notice", {
    p_household: me.householdId,
    p_id: parsed.data.id || null,
    p_arrival: result.notice.arrivalAt,
    p_departure: result.notice.departureAt,
    p_count: result.notice.guestCount,
    p_type: result.notice.guestType,
    p_description: result.notice.description,
  });
  if (error) {
    const message = /only the host/.test(error.message)
      ? "Only the person who posted this notice can change it."
      : /cancelled|already over/.test(error.message)
        ? "This notice can't be changed any more."
        : /an hour ago/.test(error.message)
          ? "Arrival can be at most an hour ago and up to a year ahead."
          : "We couldn't save that. Nothing changed; please try again.";
    return { status: "error", errors: [{ field: "form", message }] };
  }
  redirect(
    `/household/guests/${data as string}?${parsed.data.id ? "updated" : "posted"}=1`,
  );
}

export async function cancelGuestNotice(form: FormData): Promise<void> {
  await requireMember();
  const id = z.uuid().safeParse(form.get("id"));
  if (!id.success) redirect("/household/guests");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("cancel_guest_notice", {
    p_id: id.data,
  });
  if (error)
    redirect(
      `/household/guests/${id.data}?error=${/only the host/.test(error.message) ? "host" : "failed"}`,
    );
  redirect(`/household/guests/${id.data}?cancelled=1`);
}
