"use client";
import { useActionState } from "react";
import { ExpenseForm, type FormResident } from "../new/expense-form";
import { readReceiptAction, type ReadState } from "./actions";

const FAILURES: Record<string, string> = {
  off: "Receipt reading isn't switched on here. Add the expense by hand.",
  consent: "Receipt reading uses the Intern, which you haven't switched on for yourself. Nothing was sent.",
  type: "Use a JPEG or PNG photo of the receipt. PDFs and HEIC aren't read yet.",
  size: "Photos can be up to 5 MB.",
  quota: "You've reached today's Intern limit. Add the expense by hand.",
  budget: "The household's monthly Intern allowance is used up. Add the expense by hand.",
  unreadable: "Couldn't make sense of that receipt. Nothing was filled in; add it by hand.",
  unavailable: "The AI service didn't answer. Try again later, or add the expense by hand.",
  failed: "That didn't work. Try again, or add the expense by hand.",
};

export function ReceiptReader(props: { formId: string; residents: FormResident[]; meId: string; today: string }) {
  const [state, action, pending] = useActionState<ReadState, FormData>(readReceiptAction, { status: "idle" });
  const everyone = props.residents.map((r) => r.userId);
  if (state.status === "done" && state.ok) {
    return (
      <div className="flex flex-col gap-4">
        <section className="rounded-3xl bg-accent-soft p-4 text-sm">
          <p className="font-semibold">Read from the receipt. Check everything before you save.</p>
          {state.warnings.length ? (
            <ul className="mt-2 list-disc pl-5">
              {state.warnings.map((w) => (
                <li key={w.code}>{w.message}</li>
              ))}
            </ul>
          ) : null}
        </section>
        <ExpenseForm
          key={state.at}
          formId={props.formId}
          residents={props.residents}
          meId={props.meId}
          today={props.today}
          preset={{
            groceryItemIds: [],
            title: state.preset.title,
            category: "other",
            payerId: props.meId,
            amount: state.preset.amount,
            expenseDate: state.preset.expenseDate,
            items: state.preset.items.map((i) => ({ ...i, participants: everyone })),
          }}
        />
      </div>
    );
  }
  return (
    <form action={action} className="flex flex-col gap-4">
      {state.status === "done" && !state.ok ? (
        <p role="alert" className="rounded-3xl bg-warning-soft p-4 text-sm">
          {FAILURES[state.code] ?? FAILURES.failed}
        </p>
      ) : null}
      <label className="flex flex-col gap-2 text-sm">
        Photo of the receipt (JPEG or PNG, up to 5 MB)
        <input name="receipt" type="file" accept="image/jpeg,image/png" required className="text-base" />
      </label>
      <p className="text-xs text-muted">
        Camera and location details are removed first. The photo goes to the AI service once to read the figures and
        isn&apos;t kept by the app. Don&apos;t send receipts showing full card numbers or ID documents.
      </p>
      <button disabled={pending} className="h-12 rounded-xl bg-accent font-semibold text-accent-ink disabled:opacity-60">
        {pending ? "Reading…" : "Read the receipt"}
      </button>
    </form>
  );
}
