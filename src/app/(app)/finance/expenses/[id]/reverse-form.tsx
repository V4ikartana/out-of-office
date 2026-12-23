"use client";

import { useActionState, useState } from "react";
import { reverseExpense, type ReverseState } from "../actions";

/** Destructive financial action: two explicit steps and a reason (BR-UX-03). */
export function ReverseForm({ expenseId }: { expenseId: string }) {
  const [state, action, pending] = useActionState<ReverseState, FormData>(reverseExpense, { status: "idle" });
  const [open, setOpen] = useState(false);

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="h-12 rounded-xl border border-line-strong font-medium"
      >
        Reverse this expense…
      </button>
    );
  }

  return (
    <form action={action} className="flex flex-col gap-3 rounded-3xl border border-line-strong p-5">
      <h2 className="font-semibold">Reverse this expense?</h2>
      <p className="text-sm text-muted">
        The expense stays on record, and a matching reversal cancels its effect on everyone&apos;s balance. This can&apos;t be
        undone; if it was right after all, add it again.
      </p>
      <input type="hidden" name="expenseId" value={expenseId} />
      <label className="flex flex-col gap-2">
        <span className="text-sm font-medium">Why? (the others will see this)</span>
        <input
          name="reason"
          required
          maxLength={280}
          placeholder="Wrong amount, added twice…"
          className="h-12 rounded-xl border border-line-strong bg-surface-sunken px-4 text-base"
        />
      </label>
      {state.status === "error" ? (
        <p role="alert" className="text-sm text-negative">
          {state.message}
        </p>
      ) : null}
      <div className="flex gap-3">
        <button
          type="submit"
          disabled={pending}
          className="h-12 flex-1 rounded-xl bg-danger font-semibold text-bg disabled:opacity-60"
        >
          {pending ? "Reversing…" : "Yes, reverse it"}
        </button>
        <button type="button" onClick={() => setOpen(false)} className="h-12 flex-1 rounded-xl border border-line-strong">
          Keep it
        </button>
      </div>
    </form>
  );
}
