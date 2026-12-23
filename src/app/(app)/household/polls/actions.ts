"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { buildPoll, istInstant } from "@/domain/polls";
import { requireMember } from "@/server/auth";
import { createSupabaseServerClient } from "@/server/supabase/server";

const id = z.uuid();
const text = (form: FormData, key: string, max: number) => String(form.get(key) ?? "").slice(0, max);

export async function createPoll(form: FormData): Promise<void> {
  const me = await requireMember();
  const deadline = istInstant(text(form, "deadlineDate", 10), text(form, "deadlineTime", 5));
  const built = buildPoll(
    {
      question: text(form, "question", 300),
      type: text(form, "type", 20),
      options: text(form, "options", 1000).split("\n"),
      deadline: deadline ?? "",
      showResults: text(form, "showResults", 20),
    },
    { now: new Date() },
  );
  if (!built.ok) redirect(`/household/polls/new?error=${built.field}`);
  const p = (built as Extract<typeof built, { ok: true }>).poll;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("create_poll", {
    p_household: me.householdId,
    p_question: p.question,
    p_type: p.type,
    p_options: p.options,
    p_deadline: p.deadline,
    p_show_results: p.showResults,
    p_movie_ids: null,
    p_night_at: null,
  });
  if (error) redirect("/household/polls/new?error=failed");
  redirect(`/household/polls/${data as string}`);
}

export async function votePoll(form: FormData): Promise<void> {
  await requireMember();
  const p = id.safeParse(form.get("pollId"));
  if (!p.success) redirect("/household/polls");
  const choices = form.getAll("choice").map((c) => Number(c)).filter((n) => Number.isInteger(n));
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("vote_poll", {
    p_poll: p.data,
    p_choices: choices,
    p_comment: text(form, "comment", 280) || null,
  });
  redirect(`/household/polls/${p.data}?${error ? (/closed/.test(error.message) ? "error=closed" : "error=vote") : "voted=1"}`);
}

export async function endPoll(form: FormData): Promise<void> {
  await requireMember();
  const p = id.safeParse(form.get("pollId"));
  if (!p.success) redirect("/household/polls");
  const status = form.get("status") === "cancelled" ? "cancelled" : "closed";
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("end_poll", { p_poll: p.data, p_status: status });
  redirect(`/household/polls/${p.data}?${error ? "error=failed" : `${status}=1`}`);
}

export async function confirmMovieNight(form: FormData): Promise<void> {
  await requireMember();
  const p = id.safeParse(form.get("pollId"));
  if (!p.success) redirect("/household/polls");
  const startsAt = istInstant(text(form, "date", 10), text(form, "time", 5));
  if (!startsAt) redirect(`/household/polls/${p.data}?error=when`);
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("confirm_movie_night", {
    p_poll: p.data,
    p_option: Number(form.get("option")),
    p_starts_at: startsAt,
    p_snacks: text(form, "snacks", 400) || null,
  });
  if (error) redirect(`/household/polls/${p.data}?error=${/already/.test(error.message) ? "booked" : /snack/.test(error.message) ? "snacks" : /yesterday|year ahead/.test(error.message) ? "when" : "failed"}`);
  redirect(`/household/polls/${p.data}?booked=1`);
}

/** Put the chosen dish on the meal plan once a meal poll has closed (FSD-MEAL-02-AC2: never automatic). */
export async function applyMealPoll(form: FormData): Promise<void> {
  await requireMember();
  const p = id.safeParse(form.get("pollId"));
  if (!p.success) redirect("/household/polls");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("apply_meal_poll", { p_poll: p.data, p_option: Number(form.get("option")) });
  if (error) redirect(`/household/polls/${p.data}?error=${/from today/.test(error.message) ? "mealpast" : "failed"}`);
  redirect(`/household/polls/${p.data}?applied=1`);
}
