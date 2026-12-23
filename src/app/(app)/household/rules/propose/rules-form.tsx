"use client";

import { useActionState, useState } from "react";
import { inputClass, primaryButton } from "@/app/(app)/finance/rent/ui";
import { rulesDiff } from "@/domain/governance";
import { proposeRules, type RulesFormState } from "../../decisions/actions";

/** Edit the rules and see exactly what changes before proposing. */
export function RulesForm({
  current,
  start,
  today,
}: {
  current: string | null;
  start: string;
  today: string;
}) {
  const [state, action, pending] = useActionState<RulesFormState, FormData>(
    proposeRules,
    { status: "idle" },
  );
  const [body, setBody] = useState(start);
  const changes = current
    ? rulesDiff(current, body.trim()).filter((l) => l.kind !== "same")
    : [];

  return (
    <form action={action} className="flex flex-col gap-4">
      <label className="flex flex-col gap-1">
        <span className="text-sm">The rules</span>
        <textarea
          name="body"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          rows={18}
          maxLength={20_000}
          className={`${inputClass} h-auto py-3 font-mono text-sm`}
        />
        <span className="text-xs text-muted">
          &quot;# &quot; and &quot;## &quot; start headings, &quot;- &quot;
          starts a list item.
        </span>
      </label>
      {current ? (
        <section
          aria-label="What changes"
          className="rounded-2xl bg-surface-sunken p-3"
        >
          <p className="text-sm font-medium">What changes</p>
          {changes.length === 0 ? (
            <p className="text-sm text-muted">Nothing yet.</p>
          ) : (
            <ul className="mt-1 font-mono text-xs">
              {changes.map((l, i) => (
                <li
                  key={i}
                  className={
                    l.kind === "added"
                      ? "bg-accent-soft"
                      : "bg-warning-soft line-through"
                  }
                >
                  {l.kind === "added" ? "+ " : "− "}
                  {l.text || " "}
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1">
          <span className="text-sm">In effect from</span>
          <input
            type="date"
            name="effectiveFrom"
            defaultValue={today}
            min={today}
            className={inputClass}
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-sm">Answers needed within</span>
          <select name="days" defaultValue="7" className={inputClass}>
            {[2, 3, 7, 14].map((d) => (
              <option key={d} value={d}>
                {d} days
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="flex flex-col gap-1">
        <span className="text-sm">Why (optional)</span>
        <input name="note" maxLength={1000} className={inputClass} />
      </label>
      <p className="text-xs text-muted">
        Everyone has to agree before the deadline. Silence isn&apos;t a yes, and
        one &quot;no&quot; closes it.
      </p>
      {state.message ? (
        <p role="alert" className="text-sm text-negative">
          {state.message}
        </p>
      ) : null}
      <button type="submit" disabled={pending} className={primaryButton}>
        {pending ? "Proposing…" : "Propose to everyone"}
      </button>
    </form>
  );
}
