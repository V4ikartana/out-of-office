"use client";

import { useActionState } from "react";
import { MOVE_IN_CATEGORIES } from "@/domain/move-in";
import { addTask, type TaskFormState } from "./actions";

const input =
  "h-12 w-full rounded-xl border border-line-strong bg-surface-sunken px-4 text-base outline-none focus-visible:ring-2 focus-visible:ring-focus";

export function AddTaskForm({ today }: { today: string }) {
  const [state, action, pending] = useActionState<TaskFormState, FormData>(
    addTask,
    { status: "idle" },
  );
  const errors = state.status === "error" ? (state.errors ?? []) : [];
  return (
    <details className="card rounded-3xl p-4">
      <summary className="min-h-11 cursor-pointer content-center font-semibold">
        Add a task
      </summary>
      <form action={action} className="mt-3 flex flex-col gap-3">
        <label className="flex flex-col gap-1">
          <span className="text-sm">What needs doing</span>
          <input
            name="title"
            required
            minLength={3}
            maxLength={120}
            className={input}
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-sm">Area</span>
          <select name="category" defaultValue="other" className={input}>
            {MOVE_IN_CATEGORIES.map((c) => (
              <option key={c.category} value={c.category}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-sm">Due date (optional)</span>
          <input type="date" name="dueDate" min={today} className={input} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-sm">Notes (optional)</span>
          <textarea
            name="notes"
            maxLength={2000}
            rows={3}
            className="w-full rounded-xl border border-line-strong bg-surface-sunken p-4 text-base"
          />
        </label>
        {errors.map((e) => (
          <p
            key={e.field + e.message}
            role="alert"
            className="text-sm text-negative"
          >
            {e.message}
          </p>
        ))}
        <button
          type="submit"
          disabled={pending}
          className="h-12 rounded-xl bg-accent font-semibold text-accent-ink disabled:opacity-60"
        >
          {pending ? "Adding…" : "Add task"}
        </button>
      </form>
    </details>
  );
}
