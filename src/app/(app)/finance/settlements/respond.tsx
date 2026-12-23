"use client";

import { useActionState, useState } from "react";
import { respondToSettlement, withdrawSettlement, type RespondState } from "./actions";

/** Recipient: confirm receipt (books the ledger) or flag a problem with a reason. */
export function RespondForm({ settlementId, disputed }: { settlementId: string; disputed: boolean }) {
  const [state, action, pending] = useActionState<RespondState, FormData>(respondToSettlement, { status: "idle" });
  const [disputing, setDisputing] = useState(false);

  return (
    <form action={action} className="mt-3 flex flex-col gap-3">
      <input type="hidden" name="settlementId" value={settlementId} />
      {disputing ? (
        <>
          <input type="hidden" name="decision" value="dispute" />
          <label className="flex flex-col gap-2">
            <span className="text-sm font-medium">What&apos;s off? (they&apos;ll see this)</span>
            <input
              name="reason"
              required
              maxLength={280}
              placeholder="Haven't received it yet, amount differs…"
              className="h-12 rounded-xl border border-line-strong bg-surface-sunken px-4 text-base"
            />
          </label>
          <div className="flex gap-3">
            <button type="submit" disabled={pending} className="h-11 flex-1 rounded-xl bg-inverse font-medium text-inverse-ink disabled:opacity-60">
              {pending ? "Saving…" : "Flag it"}
            </button>
            <button type="button" onClick={() => setDisputing(false)} className="h-11 flex-1 rounded-xl border border-line-strong">
              Back
            </button>
          </div>
        </>
      ) : (
        <div className="flex gap-3">
          <input type="hidden" name="decision" value="confirm" />
          <button
            type="submit"
            disabled={pending}
            className="h-11 flex-1 rounded-xl bg-accent font-semibold text-accent-ink disabled:opacity-60"
          >
            {pending ? "Saving…" : "Yes, I got it"}
          </button>
          {!disputed ? (
            <button type="button" onClick={() => setDisputing(true)} className="h-11 flex-1 rounded-xl border border-line-strong">
              Something&apos;s off
            </button>
          ) : null}
        </div>
      )}
      {state.status === "error" ? (
        <p role="alert" className="text-sm text-negative">
          {state.message}
        </p>
      ) : null}
    </form>
  );
}

/** Payer: withdraw a payment before it's confirmed (wrong amount or person). Two steps. */
export function WithdrawForm({ settlementId }: { settlementId: string }) {
  const [state, action, pending] = useActionState<RespondState, FormData>(withdrawSettlement, { status: "idle" });
  const [sure, setSure] = useState(false);
  if (!sure) {
    return (
      <button type="button" onClick={() => setSure(true)} className="mt-2 min-h-11 text-sm text-muted underline">
        Withdraw…
      </button>
    );
  }
  return (
    <form action={action} className="mt-3 flex flex-col gap-2">
      <input type="hidden" name="settlementId" value={settlementId} />
      <p className="text-sm">Withdraw this payment record? Nothing on the ledger changes; record it again if you need to.</p>
      <div className="flex gap-3">
        <button type="submit" disabled={pending} className="h-11 flex-1 rounded-xl bg-danger font-semibold text-bg disabled:opacity-60">
          {pending ? "Withdrawing…" : "Withdraw"}
        </button>
        <button type="button" onClick={() => setSure(false)} className="h-11 flex-1 rounded-xl border border-line-strong">
          Keep it
        </button>
      </div>
      {state.status === "error" ? (
        <p role="alert" className="text-sm text-negative">
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
