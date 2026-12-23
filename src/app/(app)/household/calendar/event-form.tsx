"use client";
import { formKey } from "@/lib/form-key";

import { useActionState, useState } from "react";
import { saveEvent, type EventFormState } from "./actions";

const field =
  "h-12 w-full rounded-xl border border-line-strong bg-surface-sunken px-4 text-base outline-none focus-visible:ring-2 focus-visible:ring-focus";

export interface EventDefaults {
  id: string;
  title: string;
  date: string;
  allDay: boolean;
  startTime: string;
  endTime: string;
  location: string;
  description: string;
}

/** Add or edit a social event. Times are IST. */
export function EventForm({
  defaults,
  today,
  open,
}: {
  defaults: EventDefaults;
  today: string;
  open: boolean;
}) {
  const [state, action, pending] = useActionState<EventFormState, FormData>(
    saveEvent,
    { status: "idle" },
  );
  const [allDay, setAllDay] = useState(defaults.allDay);
  const errors = state.status === "error" ? (state.errors ?? []) : [];
  const editing = !!defaults.id;
  return (
    <details open={open} className="card rounded-3xl p-4">
      <summary className="min-h-11 cursor-pointer content-center font-semibold">
        {editing ? `Edit “${defaults.title}”` : "Add a social event"}
      </summary>
      <form key={formKey(state)} action={action} className="mt-3 flex flex-col gap-3">
        <input type="hidden" name="id" value={defaults.id} />
        <label className="flex flex-col gap-1">
          <span className="text-sm">What</span>
          <input
            name="title"
            defaultValue={defaults.title}
            required
            maxLength={80}
            className={field}
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-sm">Date</span>
          <input
            type="date"
            name="date"
            defaultValue={defaults.date}
            min={today}
            required
            className={field}
          />
        </label>
        <label className="flex min-h-11 items-center gap-3">
          <input
            type="checkbox"
            name="allDay"
            checked={allDay}
            onChange={(e) => setAllDay(e.target.checked)}
            className="size-5"
          />
          <span>All day</span>
        </label>
        {!allDay ? (
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1">
              <span className="text-sm">Starts</span>
              <input
                type="time"
                name="startTime"
                defaultValue={defaults.startTime}
                required
                className={field}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-sm">Ends (optional)</span>
              <input
                type="time"
                name="endTime"
                defaultValue={defaults.endTime}
                className={field}
              />
            </label>
          </div>
        ) : null}
        <label className="flex flex-col gap-1">
          <span className="text-sm">Where (optional)</span>
          <input
            name="location"
            defaultValue={defaults.location}
            maxLength={80}
            placeholder="e.g. Living room"
            className={field}
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-sm">Details (optional)</span>
          <textarea
            name="description"
            defaultValue={defaults.description}
            maxLength={500}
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
          {pending ? "Saving…" : editing ? "Save changes" : "Add event"}
        </button>
      </form>
    </details>
  );
}
