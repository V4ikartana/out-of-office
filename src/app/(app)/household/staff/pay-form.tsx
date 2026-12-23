"use client";

import { useActionState } from "react";
import { inputClass, primaryButton } from "@/app/(app)/finance/rent/ui";
import { payStaff, type PayState } from "./actions";

/**
 * Pay them: one shared expense split equally among current residents, paid by you (FSD-STAFF-01-AC2).
 * The expense id is fixed when the page opens, so a double tap or a retry records one payment.
 */
export function PayForm({
  providerId,
  expenseId,
  periods,
  defaultAmount,
  shareText,
}: {
  providerId: string;
  expenseId: string;
  periods: { value: string; label: string; paid: boolean }[];
  defaultAmount: string;
  shareText: string;
}) {
  const [state, action, pending] = useActionState<PayState, FormData>(
    payStaff,
    { status: "idle" },
  );
  const repeat = state.status === "repeat";
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="providerId" value={providerId} />
      <input type="hidden" name="expenseId" value={expenseId} />
      <input type="hidden" name="repeat" value={repeat ? "1" : "0"} />
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1">
          <span className="text-sm">For</span>
          <select
            name="period"
            defaultValue={
              periods.find((p) => !p.paid)?.value ?? periods[0]?.value
            }
            className={inputClass}
          >
            {periods.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
                {p.paid ? " (paid)" : ""}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-sm">Amount (₹)</span>
          <input
            name="amount"
            defaultValue={defaultAmount}
            inputMode="decimal"
            className={inputClass}
          />
        </label>
      </div>
      <p className="text-xs text-muted">{shareText}</p>
      {state.message ? (
        <p
          role="alert"
          className={`rounded-2xl p-3 text-sm ${repeat ? "bg-warning-soft" : "text-negative"}`}
        >
          {state.message}
        </p>
      ) : null}
      <button type="submit" disabled={pending} className={primaryButton}>
        {pending ? "Recording…" : repeat ? "Yes, pay again" : "Record payment"}
      </button>
    </form>
  );
}
