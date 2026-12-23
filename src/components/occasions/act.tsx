"use client";

import { useActionState, type ReactNode } from "react";
import { formKey } from "@/lib/form-key";

export type OccasionAction = (prev: string | null, form: FormData) => Promise<string | null>;

/** A form that saves in place and says what went wrong next to the button. */
export function Act({ action, children, className, fields }: { action: OccasionAction; children: ReactNode; className?: string; fields?: Record<string, string> }) {
  const [state, run, pending] = useActionState(async (_: { said: string | null }, form: FormData) => ({ said: await action(null, form) }), { said: null });
  return (
    <form key={formKey(state)} action={run} className={className} aria-busy={pending}>
      {Object.entries(fields ?? {}).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <fieldset disabled={pending} className="contents">
        {children}
      </fieldset>
      {state.said ? (
        <p role="alert" className="text-sm text-negative">
          {state.said}
        </p>
      ) : null}
    </form>
  );
}
