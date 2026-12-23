"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { buildSocialEvent, type SocialField } from "@/domain/calendar";
import { istToday } from "@/lib/dates";
import { requireMember } from "@/server/auth";
import { createSupabaseServerClient } from "@/server/supabase/server";

export interface EventFormState {
  status: "idle" | "error";
  errors?: { field: SocialField; message: string }[];
}

const EventForm = z.object({
  id: z.union([z.uuid(), z.literal("")]),
  title: z.string().max(400),
  date: z.string().max(10),
  allDay: z.boolean(),
  startTime: z.string().max(5),
  endTime: z.string().max(5),
  location: z.string().max(400),
  description: z.string().max(2000),
});

/** Any member adds or edits a social event (equal rights); every edit keeps the previous version. */
export async function saveEvent(
  _prev: EventFormState,
  form: FormData,
): Promise<EventFormState> {
  const me = await requireMember();
  const parsed = EventForm.safeParse({
    id: form.get("id") ?? "",
    title: form.get("title") ?? "",
    date: form.get("date") ?? "",
    allDay: form.get("allDay") === "on",
    startTime: form.get("startTime") ?? "",
    endTime: form.get("endTime") ?? "",
    location: form.get("location") ?? "",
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
  const result = buildSocialEvent(parsed.data, { today: istToday(new Date()) });
  if (!result.ok) return { status: "error", errors: result.errors };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("save_calendar_event", {
    p_household: me.householdId,
    p_id: parsed.data.id || null,
    p_title: result.event.title,
    p_all_day: result.event.allDay,
    p_starts_at: result.event.startsAt,
    p_ends_at: result.event.endsAt,
    p_location: result.event.location,
    p_description: result.event.description,
  });
  if (error) {
    const message = /cancelled/.test(error.message)
      ? "That event was cancelled meanwhile."
      : /yesterday/.test(error.message)
        ? "Events can be added from yesterday up to a year ahead."
        : "We couldn't save that event. Nothing changed; please try again.";
    return { status: "error", errors: [{ field: "form", message }] };
  }
  redirect(`/household/calendar?saved=${parsed.data.id ? "edited" : "added"}`);
}

export async function cancelEvent(form: FormData): Promise<void> {
  await requireMember();
  const id = z.uuid().safeParse(form.get("id"));
  if (!id.success) redirect("/household/calendar?error=form");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("cancel_calendar_event", {
    p_id: id.data,
  });
  if (error) redirect("/household/calendar?error=failed");
  redirect("/household/calendar?saved=cancelled");
}
