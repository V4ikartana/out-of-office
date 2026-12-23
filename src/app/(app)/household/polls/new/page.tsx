import { notFound } from "next/navigation";
import { Suspense } from "react";
import { requireMember } from "@/server/auth";
import { PageHeader } from "@/components/shell/page";
import { POLL_TYPES } from "@/domain/polls";
import { addDays, istToday } from "@/lib/dates";
import { flags } from "@/lib/flags";
import { Banner, Loading, inputClass, primaryButton } from "@/app/(app)/finance/rent/ui";
import { createPoll } from "../actions";

export const metadata = { title: "New poll" };

const ERRORS: Record<string, string> = {
  question: "Ask it in 3 to 140 characters.",
  type: "Choose the kind of poll.",
  options: "Give 2 to 8 different options, one per line, each under 60 characters.",
  deadline: "Set a deadline between 1 hour and 30 days from now.",
  showResults: "Choose when results show.",
  failed: "That didn't save. Please try again.",
};

export default function NewPollPage(props: PageProps<"/household/polls/new">) {
  if (!flags.polls()) notFound();
  return (
    <>
      <PageHeader label={{ plain: "Ask the house" }}>
        <p className="text-muted">
          Votes show who chose what (with three of us, nothing stays anonymous anyway). Anything binding, like rent or
          house rules, needs a proposal instead.
        </p>
      </PageHeader>
      <Suspense fallback={<Loading tall />}>
        <NewPoll searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

async function NewPoll({ searchParams }: { searchParams: PageProps<"/household/polls/new">["searchParams"] }) {
  const [sp] = await Promise.all([searchParams, requireMember()]);
  const error = typeof sp.error === "string" ? ERRORS[sp.error] : undefined;
  const today = istToday(new Date());
  return (
    <form action={createPoll} className="flex flex-col gap-4">
      {error ? <Banner tone="warn">{error}</Banner> : null}
      <label className="flex flex-col gap-1 text-sm">
        Question
        <input name="question" required minLength={3} maxLength={140} className={inputClass} placeholder="Get a water purifier?" />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Kind
        <select name="type" defaultValue="yes_no_abstain" className={inputClass}>
          {POLL_TYPES.map((t) => (
            <option key={t.type} value={t.type}>
              {t.label}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Options, one per line (not needed for Yes / No / Abstain)
        <textarea name="options" rows={4} maxLength={600} className={inputClass} />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1 text-sm">
          Closes on
          <input type="date" name="deadlineDate" required min={today} max={addDays(today, 30)} defaultValue={addDays(today, 2)} className={inputClass} />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          at
          <input type="time" name="deadlineTime" required defaultValue="21:00" className={inputClass} />
        </label>
      </div>
      <label className="flex flex-col gap-1 text-sm">
        Show results
        <select name="showResults" defaultValue="after_vote" className={inputClass}>
          <option value="after_vote">Once you&apos;ve voted</option>
          <option value="after_close">Only when it closes</option>
        </select>
      </label>
      <button className={primaryButton}>Post the poll</button>
    </form>
  );
}
