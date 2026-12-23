import { area, field, primary, quietButton } from "./styles";
import Link from "next/link";
import { ANSWERS, bestBridge, breakAround, type Answer, type Holiday } from "@/domain/occasions";
import { lookOf } from "@/domain/occasions/looks";
import { addDays, formatWeekday } from "@/lib/dates";
import { addIdea, answerHoliday, removeIdea, voteIdea, wishFlatmates } from "@/server/occasion-actions";
import type { HolidayPeople } from "@/server/occasions";
import { Act } from "./act";
import { IdeaKey } from "./idea-key";

export { area, field, primary, quietButton };

const list = new Intl.ListFormat("en-IN", { type: "conjunction" });
/** "You, Demo B and Demo C" with the reader first. */
export function people(ids: string[], me: string, nameOf: (id: string) => string): string {
  return list.format([...(ids.includes(me) ? ["You"] : []), ...ids.filter((i) => i !== me).map(nameOf)]);
}

export const dates = (h: Pick<Holiday, "firstDay" | "lastDay">) =>
  h.firstDay === h.lastDay ? formatWeekday(h.firstDay) : `${formatWeekday(h.firstDay)} to ${formatWeekday(h.lastDay)}`;

/** The long weekend a holiday makes, and the leave that would make it longer. */
export function BreakLines({ h, all, today }: { h: Holiday; all: Holiday[]; today: string }) {
  const run = breakAround(h, all);
  const bridge = h.firstDay > today ? bestBridge(h, all) : null;
  if (!run || (run.days < 2 && !bridge)) return null;
  return (
    <div className="text-sm">
      {run.days > 1 ? (
        <p>
          {run.days} days off in a row: {formatWeekday(run.from)} to {formatWeekday(run.to)}.
        </p>
      ) : null}
      {bridge && bridge.leave[0] > today ? (
        <p>
          Take {bridge.leave.length === 1 ? "1 day" : `${bridge.leave.length} days`} off ({list.format(bridge.leave.map((d) => formatWeekday(d)))}) and get {bridge.days} in a row, back on{" "}
          {formatWeekday(addDays(bridge.to, 1))}.
        </p>
      ) : null}
    </div>
  );
}
/** Three buttons, each a save. Tapping your answer again clears it. */
export function AnswerButtons({ holidayId, mine }: { holidayId: string; mine: Answer | null }) {
  return (
    <Act action={answerHoliday} fields={{ id: holidayId }} className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Are you up for plans?">
        {(Object.keys(ANSWERS) as Answer[]).map((a) => (
          <button
            key={a}
            name="answer"
            value={mine === a ? "" : a}
            aria-pressed={mine === a}
            data-sfx="punch"
            className={`press min-h-11 rounded-full border px-4 text-sm font-semibold ${mine === a ? "border-accent bg-accent text-accent-ink" : "border-line-strong"}`}
          >
            {ANSWERS[a]}
          </button>
        ))}
      </div>
    </Act>
  );
}

/** Who has said what. People who haven't answered are not mentioned at all. */
export function AnswerList({ answers, me, nameOf }: { answers: HolidayPeople["answers"]; me: string; nameOf: (id: string) => string }) {
  const said = (Object.keys(ANSWERS) as Answer[]).map((a) => [a, answers.filter((x) => x.answer === a).map((x) => x.userId)] as const).filter(([, ids]) => ids.length);
  if (!said.length) return null;
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
      {said.map(([a, ids]) => (
        <div key={a} className="contents">
          <dt className="text-muted">{ANSWERS[a]}</dt>
          <dd className="font-medium">{people(ids, me, nameOf)}</dd>
        </div>
      ))}
    </dl>
  );
}

/** One tap, once. Shown only on the day. */
export function Wish({ h, wishes, me, nameOf }: { h: Holiday; wishes: string[]; me: string; nameOf: (id: string) => string }) {
  const look = lookOf(h.look);
  return (
    <div className="flex flex-col gap-2">
      {wishes.length ? <p className="text-sm">{wishes.length === 1 && wishes[0] === me ? "You sent" : `${people(wishes, me, nameOf)} sent`} good wishes.</p> : null}
      {wishes.includes(me) ? null : (
        <Act action={wishFlatmates} fields={{ id: h.id }} className="flex flex-col gap-2">
          <button className={`${primary} press self-start`} data-sfx="stamp">
            {look.greet && look.match?.test(h.name) ? `Say “${look.greet}” to your flatmates` : "Send your flatmates good wishes"}
          </button>
        </Act>
      )}
    </div>
  );
}

/** Ideas with "I'm in". `scope` says whether they belong to a day off or to someone's birthday. */
export function Ideas({
  scope,
  ideas,
  me,
  nameOf,
  open,
  calendar,
}: {
  scope: { holiday: string } | { person: string };
  ideas: HolidayPeople["ideas"];
  me: string;
  nameOf: (id: string) => string;
  open: boolean;
  /** The day to put an idea on the shared calendar. Birthday ideas never offer it: everyone can read the calendar. */
  calendar?: string;
}) {
  const fields = scope as Record<string, string>;
  return (
    <section aria-labelledby="ideas" className="card flex flex-col gap-3 rounded-3xl p-5">
      <h2 id="ideas" className="text-lg font-semibold">
        Ideas
      </h2>
      {ideas.length ? (
        <ul className="flex flex-col divide-y divide-line">
          {ideas.map((i) => {
            const mine = i.in.includes(me);
            return (
              <li key={i.id} className="flex flex-col gap-1 py-3 first:pt-0">
                <span className="font-medium break-words">{i.body}</span>
                <span className="text-sm text-muted">
                  From {i.createdBy === me ? "you" : nameOf(i.createdBy)}
                  {i.in.length ? ` · ${people(i.in, me, nameOf)} ${i.in.length === 1 && !mine ? "is" : "are"} in` : ""}
                </span>
                {open ? (
                  <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
                    <Act action={voteIdea} fields={{ ...fields, id: i.id, in: mine ? "0" : "1" }}>
                      <button aria-pressed={mine} data-sfx="punch" className={`press min-h-11 rounded-full border px-4 text-sm font-semibold ${mine ? "border-accent bg-accent text-accent-ink" : "border-line-strong"}`}>
                        I&apos;m in
                      </button>
                    </Act>
                    {calendar ? (
                      <Link href={`/household/calendar?new=${calendar}&title=${encodeURIComponent(i.body.slice(0, 80))}`} className="min-h-11 content-center text-sm underline">
                        Put it on the calendar
                      </Link>
                    ) : null}
                    {i.createdBy === me ? (
                      <Act action={removeIdea} fields={{ ...fields, id: i.id }}>
                        <button className="min-h-11 text-sm text-muted underline" aria-label={`Remove your idea: ${i.body}`}>
                          Remove
                        </button>
                      </Act>
                    ) : null}
                  </span>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-sm text-muted">{open ? "Nothing yet. Yours can be the first." : "There were none."}</p>
      )}
      {open ? (
        <Act action={addIdea} fields={fields} className="flex flex-col gap-2">
          <IdeaKey />
          <label className="flex flex-col gap-1">
            <span className="text-sm">Your idea</span>
            <input name="body" required maxLength={140} className={field} placeholder="e.g. Lunch at home, then a film" />
          </label>
          <button className={`${quietButton} press self-start`}>Add idea</button>
        </Act>
      ) : null}
    </section>
  );
}
