"use server";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { MAX_DAYS, daysBetween } from "@/domain/occasions";
import { safeLook } from "@/domain/occasions/looks";
import { isIsoDate } from "@/lib/dates";
import { requireMember } from "@/server/auth";
import { createSupabaseServerClient } from "@/server/supabase/server";

/** What went wrong, in words, or null. The database checks everything again (migrations 0056 and 0057). */
type Said = string | null;

const Day = z.string().refine(isIsoDate);
const Entry = z
  .object({ name: z.string().trim().min(1).max(60), firstDay: Day, lastDay: Day, look: z.string().max(20), officeClosed: z.boolean() })
  .transform((e) => ({ ...e, look: safeLook(e.look, e.officeClosed) }));

function why(message: string): string {
  if (/overlaps/.test(message)) return "One of those days is already on the list. Nothing was saved.";
  if (/out of range/.test(message)) return "Use dates from today up to two years ahead. Nothing was saved.";
  if (/over$/.test(message)) return "That day is over.";
  if (/plenty/.test(message)) return "That's plenty of ideas. Remove one first.";
  if (/planning is not open/.test(message)) return "Planning isn't open for this birthday.";
  return "That didn't work. Nothing changed; please try again.";
}
async function run(fn: string, args: Record<string, unknown>): Promise<Said> {
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc(fn, args);
  return error ? why(error.message) : null;
}
/** For buttons that stay on the page: the screen refreshes in place. */
async function stay(fn: string, args: Record<string, unknown>): Promise<Said> {
  await requireMember();
  const said = await run(fn, args);
  if (!said) refresh();
  return said;
}
const id = (form: FormData, key = "id") => z.uuid().safeParse(form.get(key)).data ?? "00000000-0000-4000-8000-000000000000";
const text = (form: FormData, key: string) => String(form.get(key) ?? "").trim();

export async function addHolidays(_: Said, form: FormData): Promise<Said> {
  const me = await requireMember();
  let raw: unknown;
  try {
    raw = JSON.parse(text(form, "items"));
  } catch {
    return "This form couldn't be read. Reload and try again.";
  }
  const items = z.array(Entry).min(1).max(60).safeParse(raw);
  if (!items.success) return "Check the names and dates, then try again.";
  if (items.data.some((i) => i.lastDay < i.firstDay || daysBetween(i.firstDay, i.lastDay) >= MAX_DAYS)) return "A day off can last 1 to 7 days.";
  const said = await run("add_holidays", {
    p_household: me.householdId,
    p_items: items.data.map((i) => ({ name: i.name, first_day: i.firstDay, last_day: i.lastDay, look: i.look, office_closed: i.officeClosed })),
  });
  if (said) return said;
  refresh();
  redirect(`/household/days-off?saved=${items.data.length === 1 ? "added" : items.data.length}`);
}

export async function updateHoliday(_: Said, form: FormData): Promise<Said> {
  await requireMember();
  const e = Entry.safeParse({
    name: text(form, "name"),
    firstDay: text(form, "firstDay"),
    lastDay: text(form, "lastDay") || text(form, "firstDay"),
    look: text(form, "look"),
    officeClosed: form.get("officeClosed") === "on",
  });
  if (!e.success) return "Check the name and dates, then try again.";
  if (e.data.lastDay < e.data.firstDay || daysBetween(e.data.firstDay, e.data.lastDay) >= MAX_DAYS) return "A day off can last 1 to 7 days.";
  return stay("update_holiday", { p_id: id(form), p_name: e.data.name, p_first: e.data.firstDay, p_last: e.data.lastDay, p_look: e.data.look, p_closed: e.data.officeClosed });
}

export async function removeHoliday(_: Said, form: FormData): Promise<Said> {
  await requireMember();
  const said = await run("remove_holiday", { p_id: id(form) });
  if (said) return said;
  refresh();
  redirect("/household/days-off?saved=removed");
}

export async function answerHoliday(_: Said, form: FormData): Promise<Said> {
  const answer = z.enum(["in", "maybe", "out"]).nullable().catch(null).parse(text(form, "answer") || null);
  return stay("set_holiday_answer", { p_holiday: id(form), p_answer: answer });
}
export async function wishFlatmates(_: Said, form: FormData): Promise<Said> {
  return stay("send_holiday_wish", { p_holiday: id(form) });
}

/** Ideas work the same for a day off and for someone's birthday; `person` says which. */
export async function addIdea(_: Said, form: FormData): Promise<Said> {
  const me = await requireMember();
  const body = text(form, "body");
  if (!body || body.length > 140) return "Write an idea of up to 140 letters.";
  const common = { p_id: id(form, "key"), p_body: body };
  return form.get("person")
    ? stay("add_birthday_idea", { p_household: me.householdId, p_person: id(form, "person"), ...common })
    : stay("add_holiday_idea", { p_holiday: id(form, "holiday"), ...common });
}
export async function voteIdea(_: Said, form: FormData): Promise<Said> {
  return stay(form.get("person") ? "set_birthday_idea_vote" : "set_holiday_idea_vote", { p_idea: id(form), p_in: form.get("in") === "1" });
}
export async function removeIdea(_: Said, form: FormData): Promise<Said> {
  return stay(form.get("person") ? "remove_birthday_idea" : "remove_holiday_idea", { p_id: id(form) });
}

export async function saveBirthdayPlan(_: Said, form: FormData): Promise<Said> {
  const me = await requireMember();
  const [what, time, place] = ["what", "time", "place"].map((k) => text(form, k));
  if (what.length > 140 || time.length > 60 || place.length > 80) return "That's a little long. Shorten it and try again.";
  return stay("set_birthday_plan", { p_household: me.householdId, p_person: id(form, "person"), p_what: what, p_time: time, p_place: place });
}
export async function saveBirthdayNote(_: Said, form: FormData): Promise<Said> {
  const me = await requireMember();
  const body = text(form, "body");
  if (body.length > 280) return "Notes can be up to 280 letters.";
  return stay("set_birthday_note", { p_household: me.householdId, p_person: id(form, "person"), p_body: body });
}

export async function saveMyBirthday(_: Said, form: FormData): Promise<Said> {
  const me = await requireMember();
  const clear = form.get("clear") === "1";
  const [month, day] = [Number(text(form, "month")), Number(text(form, "day"))];
  // Checked in a leap year, so 29 February is fine.
  if (!clear && !isIsoDate(`2028-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`)) return "That date doesn't exist.";
  const said = await run("set_my_birthday", { p_household: me.householdId, p_month: clear ? null : month, p_day: clear ? null : day });
  if (said) return said;
  refresh();
  redirect(`/profile/birthday?saved=${clear ? "removed" : "1"}`);
}
