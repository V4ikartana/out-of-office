import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageHeader } from "@/components/shell/page";
import { POLL_TYPES, pollState, tallyPoll, winningOption } from "@/domain/polls";
import { formatIstDateTime, formatWeekday, istToday } from "@/lib/dates";
import { flags } from "@/lib/flags";
import { requireMember } from "@/server/auth";
import { householdResidents } from "@/server/finance/queries";
import { householdPolls } from "@/server/household/polls";
import { Banner, Loading, inputClass, primaryButton, secondaryButton } from "@/app/(app)/finance/rent/ui";
import { applyMealPoll, confirmMovieNight, endPoll, votePoll } from "../actions";

export const metadata = { title: "Poll" };

const ERRORS: Record<string, string> = {
  vote: "Choose from the options (one, unless it says pick any).",
  closed: "This poll has closed.",
  when: "Choose a date and time from today up to a year ahead.",
  snacks: "Keep the snack list under 400 characters, with no links.",
  booked: "This movie night is already on the calendar.",
  mealpast: "That meal day has passed, so the plan can't change now.",
  failed: "That didn't work. Please try again.",
};

const istTime = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));

export default function PollPage(props: PageProps<"/household/polls/[id]">) {
  if (!flags.polls()) notFound();
  return (
    <>
      <Link href="/household/polls" className="min-h-11 content-center text-sm text-muted">
        ← Polls
      </Link>
      <Suspense fallback={<Loading tall />}>
        <PollView params={props.params} searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

async function PollView({
  params,
  searchParams,
}: {
  params: PageProps<"/household/polls/[id]">["params"];
  searchParams: PageProps<"/household/polls/[id]">["searchParams"];
}) {
  const me = await requireMember();
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const [polls, residents] = await Promise.all([householdPolls(me.householdId), householdResidents(me.householdId)]);
  const p = polls.find((x) => x.id === id);
  if (!p) notFound();
  const now = new Date();
  const state = pollState(p, now);
  const mine = p.votes.find((v) => v.userId === me.userId);
  const showResults = state !== "open" || (p.showResults === "after_vote" && !!mine);
  const counts = tallyPoll(p.options.length, p.votes);
  const winner = winningOption(counts);
  const nameOf = (uid: string) => (uid === me.userId ? "You" : (residents.find((r) => r.userId === uid)?.displayName ?? "A former resident"));
  const canVote = state === "open" && p.eligible.includes(me.userId);
  const multi = p.type === "multi_choice";
  const error = typeof sp.error === "string" ? ERRORS[sp.error] : undefined;
  return (
    <>
      <PageHeader label={{ plain: p.question }}>
        <p className="text-muted">
          {POLL_TYPES.find((t) => t.type === p.type)?.label} · asked by {nameOf(p.createdBy).replace(/^You$/, "you")} ·{" "}
          {state === "open" ? `open until ${formatIstDateTime(p.deadline)}` : state === "cancelled" ? "cancelled" : "closed"}
        </p>
      </PageHeader>
      {sp.voted ? <Banner>Vote saved. You can change it until the poll closes.</Banner> : null}
      {sp.closed ? <Banner>Closed.</Banner> : null}
      {sp.cancelled ? <Banner>Cancelled.</Banner> : null}
      {sp.booked ? <Banner>Movie night is on the calendar.</Banner> : null}
      {sp.applied ? <Banner>The dish is on the meal plan.</Banner> : null}
      {error ? <Banner tone="warn">{error}</Banner> : null}
      {p.nightAt ? <p className="text-sm">Movie night planned for {formatIstDateTime(p.nightAt)}.</p> : null}

      {canVote ? (
        <form action={votePoll} className="flex flex-col gap-3 card rounded-3xl p-4">
          <input type="hidden" name="pollId" value={p.id} />
          <fieldset className="flex flex-col gap-1">
            <legend className="mb-1 font-semibold">{mine ? "Change your vote" : multi ? "Pick any" : "Pick one"}</legend>
            {p.options.map((o, i) => (
              <label key={i} className="ticket" data-sfx="punch:change">
                <input
                  type={multi ? "checkbox" : "radio"}
                  name="choice"
                  value={i}
                  required={!multi}
                  defaultChecked={mine?.choices.includes(i)}
                  className="size-5"
                />
                <span className="ticket-name">{o}</span>
                <span className="ticket-stub" aria-hidden="true" />
              </label>
            ))}
          </fieldset>
          <label className="flex flex-col gap-1 text-sm">
            Comment (optional)
            <input name="comment" maxLength={280} defaultValue={mine?.comment ?? ""} className={inputClass} />
          </label>
          <button className={primaryButton}>{mine ? "Update vote" : "Vote"}</button>
        </form>
      ) : null}

      <section className="flex flex-col gap-2 card rounded-3xl p-4">
        <h2 className="font-semibold">Results</h2>
        {showResults ? (
          <>
            <ul className="flex flex-col gap-2 text-sm">
              {p.options.map((o, i) => {
                const who = p.votes.filter((v) => v.choices.includes(i)).map((v) => nameOf(v.userId));
                return (
                  <li key={i} className="flex flex-col">
                    <span>
                      <span className="font-medium">{o}</span>: {counts[i]} {counts[i] === 1 ? "vote" : "votes"}
                      {winner === i && state !== "open" ? " (most chosen)" : ""}
                    </span>
                    {who.length ? <span className="text-xs text-muted">{who.join(", ")}</span> : null}
                  </li>
                );
              })}
            </ul>
            {p.votes.some((v) => v.comment) ? (
              <ul className="flex flex-col gap-1 border-t border-line pt-2 text-sm">
                {p.votes
                  .filter((v) => v.comment)
                  .map((v) => (
                    <li key={v.userId}>
                      <span className="text-muted">{nameOf(v.userId)}:</span> {v.comment}
                    </li>
                  ))}
              </ul>
            ) : null}
          </>
        ) : (
          <p className="text-sm text-muted">
            {p.showResults === "after_vote" ? "Results show once you vote." : "Results show when the poll closes."}
          </p>
        )}
        <p className="text-xs text-muted">
          A poll is advice. Money, rent, rules and shared services still need a proposal everyone affected approves.
        </p>
      </section>

      {p.movieIds && state === "closed" ? (
        p.eventId ? (
          <Link href="/household/calendar" className="block rounded-3xl bg-accent-soft p-5 font-semibold">
            Movie night is on the calendar →
          </Link>
        ) : (
          <form action={confirmMovieNight} className="flex flex-col gap-3 card rounded-3xl p-4">
            <h2 className="font-semibold">Put movie night on the calendar</h2>
            <input type="hidden" name="pollId" value={p.id} />
            <label className="flex flex-col gap-1 text-sm">
              Film
              <select name="option" defaultValue={winner ?? 0} className={inputClass}>
                {p.options.map((o, i) => (
                  <option key={i} value={i}>
                    {o} ({counts[i]})
                  </option>
                ))}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="flex flex-col gap-1 text-sm">
                Date
                <input type="date" name="date" required min={istToday(now)} defaultValue={p.nightAt ? istToday(new Date(p.nightAt)) : istToday(now)} className={inputClass} />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                Time
                <input type="time" name="time" required defaultValue={p.nightAt ? istTime(p.nightAt) : "20:30"} className={inputClass} />
              </label>
            </div>
            <label className="flex flex-col gap-1 text-sm">
              Snacks (optional)
              <input name="snacks" maxLength={400} className={inputClass} placeholder="Popcorn, nachos" />
            </label>
            <button className={primaryButton}>Add to the calendar</button>
          </form>
        )
      ) : null}

      {p.mealDate && p.meal ? (
        <section className="flex flex-col gap-3 card rounded-3xl p-4">
          <h2 className="font-semibold">
            About {p.meal} on {formatWeekday(p.mealDate)}
          </h2>
          {state !== "closed" ? (
            <p className="text-sm text-muted">The result is advice. When voting ends, anyone can put the chosen dish on the plan.</p>
          ) : p.mealAppliedAt ? (
            <Link href={`/household/meals?week=${p.mealDate}`} className="font-semibold underline">
              The chosen dish is on the meal plan →
            </Link>
          ) : (
            <form action={applyMealPoll} className="flex flex-col gap-2">
              <input type="hidden" name="pollId" value={p.id} />
              <label className="flex flex-col gap-1 text-sm">
                Dish
                <select name="option" defaultValue={winner ?? 0} className={inputClass}>
                  {p.options.map((o, i) => (
                    <option key={i} value={i}>
                      {o} ({counts[i]})
                    </option>
                  ))}
                </select>
              </label>
              <button className={primaryButton}>Put it on the meal plan</button>
            </form>
          )}
        </section>
      ) : null}

      {state === "open" && p.createdBy === me.userId ? (
        <div className="grid grid-cols-2 gap-2">
          <form action={endPoll}>
            <input type="hidden" name="pollId" value={p.id} />
            <input type="hidden" name="status" value="closed" />
            <button className={`${secondaryButton} w-full`}>Close now</button>
          </form>
          <form action={endPoll}>
            <input type="hidden" name="pollId" value={p.id} />
            <input type="hidden" name="status" value="cancelled" />
            <button className={`${secondaryButton} w-full`}>Cancel poll</button>
          </form>
        </div>
      ) : null}
    </>
  );
}
