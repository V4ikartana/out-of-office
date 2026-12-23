import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Act } from "@/components/occasions/act";
import { Ideas, area, field, primary } from "@/components/occasions/parts";
import { PageHeader } from "@/components/shell/page";
import { formatWeekday, istToday } from "@/lib/dates";
import { requireMember } from "@/server/auth";
import { householdResidents } from "@/server/finance/queries";
import { saveBirthdayNote, saveBirthdayPlan } from "@/server/occasion-actions";
import { birthdayInView, birthdaySpace, birthdays, planningOpen } from "@/server/occasions";

export const metadata = { title: "Birthday" };

/**
 * Planning someone's birthday, or reading your own notes once it's here (D-087). Your own page says the same
 * thing before the day whether or not anything is planned; the database refuses you either way.
 */
export default function BirthdayPage({ params }: PageProps<"/household/birthdays/[person]">) {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader label={{ plain: "Birthday" }} />
          <div className="h-96 shimmer rounded-3xl bg-surface-sunken" aria-label="Loading" />
        </>
      }
    >
      <Birthday params={params} />
    </Suspense>
  );
}

async function Birthday({ params }: { params: PageProps<"/household/birthdays/[person]">["params"] }) {
  const [{ person }, me] = await Promise.all([params, requireMember()]);
  const b = (await birthdays(me.householdId)).find((x) => x.userId === person);
  if (!b) notFound();
  const { date, away } = birthdayInView(b, istToday(new Date()));
  const mine = person === me.userId;

  if (mine && away > 0)
    return (
      <>
        <PageHeader label={{ plain: "Your birthday" }}>
          <p>{formatWeekday(date)}. This page opens on the day.</p>
        </PageHeader>
        <Link href="/profile/birthday" className="min-h-11 content-center text-sm underline">
          Change or remove the date
        </Link>
      </>
    );
  if (!mine && !planningOpen(away))
    return (
      <PageHeader label={{ plain: `${b.name}'s birthday` }}>
        <p>{formatWeekday(date)}. Planning opens two weeks before.</p>
      </PageHeader>
    );

  const [space, residents] = await Promise.all([birthdaySpace(me.householdId, person, date), householdResidents(me.householdId)]);
  const nameOf = (id: string) => residents.find((r) => r.userId === id)?.displayName ?? "A former resident";
  const { plan, notes } = space;
  const planText = plan ? (
    <div>
      <p className="font-semibold break-words">{plan.what}</p>
      {plan.time || plan.place ? <p className="text-sm">{[plan.time, plan.place].filter(Boolean).join(", ")}</p> : null}
    </div>
  ) : null;

  if (mine)
    return (
      <>
        <PageHeader label={{ plain: away === 0 ? "Happy birthday" : "Your birthday" }}>
          <p className="text-muted">This stays here for a week.</p>
        </PageHeader>
        {plan ? <section className="card flex flex-col gap-1 rounded-3xl p-5">{planText}</section> : null}
        {notes.map((n) => (
          <blockquote key={n.authorId} className="paper p-5">
            <p className="break-words whitespace-pre-wrap">{n.body}</p>
            <footer className="mt-2 text-sm font-semibold">{nameOf(n.authorId)}</footer>
          </blockquote>
        ))}
        {plan || notes.length ? null : <p className="text-sm">Nothing here yet.</p>}
      </>
    );

  const open = away >= 0;
  const own = notes.find((n) => n.authorId === me.userId)?.body ?? "";
  return (
    <>
      <PageHeader label={{ plain: `${b.name}'s birthday` }}>
        <p>{away === 0 ? "Today." : `${formatWeekday(date)}.`}</p>
        <p className="text-sm text-muted">
          {away > 0
            ? `${b.name} can't see this page. On the day they see the plan and the notes, never the ideas. Shared expenses are visible to everyone, so add the gift after the day.`
            : `${b.name} can see the plan and the notes now, never the ideas.`}
        </p>
      </PageHeader>
      <section aria-labelledby="plan" className="card flex flex-col gap-3 rounded-3xl p-5">
        <h2 id="plan" className="text-lg font-semibold">
          The plan
        </h2>
        {planText}
        {plan ? <p className="text-sm text-muted">Last changed by {plan.by === me.userId ? "you" : nameOf(plan.by)}.</p> : null}
        {open ? (
          <details open={!plan}>
            <summary className="min-h-11 cursor-pointer content-center text-sm font-semibold">{plan ? "Change the plan" : "Agree on one"}</summary>
            <Act key={JSON.stringify(plan)} action={saveBirthdayPlan} fields={{ person }} className="mt-2 flex flex-col gap-3">
              <label className="flex flex-col gap-1">
                <span className="text-sm">What</span>
                <input name="what" defaultValue={plan?.what ?? ""} maxLength={140} className={field} placeholder="Leave empty to clear the plan" />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="flex min-w-0 flex-col gap-1">
                  <span className="text-sm">When (optional)</span>
                  <input name="time" defaultValue={plan?.time ?? ""} maxLength={60} className={field} placeholder="8 pm" />
                </label>
                <label className="flex min-w-0 flex-col gap-1">
                  <span className="text-sm">Where (optional)</span>
                  <input name="place" defaultValue={plan?.place ?? ""} maxLength={80} className={field} />
                </label>
              </div>
              <button className={`${primary} press`}>Save the plan</button>
            </Act>
          </details>
        ) : null}
      </section>
      <Ideas scope={{ person }} ideas={space.ideas} me={me.userId} nameOf={nameOf} open={open} />
      <section aria-labelledby="note" className="card flex flex-col gap-3 rounded-3xl p-5">
        <h2 id="note" className="text-lg font-semibold">
          Birthday notes
        </h2>
        {open ? (
          <Act key={own} action={saveBirthdayNote} fields={{ person }} className="flex flex-col gap-2">
            <label className="flex flex-col gap-1">
              <span className="text-sm">Your note. {away > 0 ? `${b.name} reads it on the day.` : `${b.name} can read it now.`}</span>
              <textarea name="body" defaultValue={own} maxLength={280} rows={4} className={area} />
            </label>
            <button className={`${primary} press self-start`}>{own ? "Save changes" : "Leave this note"}</button>
          </Act>
        ) : null}
        {notes
          .filter((n) => !open || n.authorId !== me.userId)
          .map((n) => (
            <blockquote key={n.authorId} className="text-sm">
              <p className="break-words whitespace-pre-wrap">{n.body}</p>
              <footer className="mt-1 text-muted">{n.authorId === me.userId ? "You" : nameOf(n.authorId)}</footer>
            </blockquote>
          ))}
      </section>
    </>
  );
}
