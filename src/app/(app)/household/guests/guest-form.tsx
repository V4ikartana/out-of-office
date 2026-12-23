"use client";

import { useActionState, useState } from "react";
import { GUEST_TYPES, buildGuestNotice, formatWhen } from "@/domain/guests";
import { saveGuestNotice, type GuestFormState } from "./actions";

const field =
  "h-12 w-full rounded-xl border border-line-strong bg-surface-sunken px-4 text-base outline-none focus-visible:ring-2 focus-visible:ring-focus";

export interface GuestDefaults {
  id: string;
  date: string;
  time: string;
  departureDate: string;
  departureTime: string;
  count: string;
  type: string;
  description: string;
}

/** Create or edit a notice, with a preview of who gets told and what (FSD §6.4). */
export function GuestForm({
  defaults,
  recipients,
  nowIso,
}: {
  defaults: GuestDefaults;
  recipients: string[];
  nowIso: string;
}) {
  const [state, action, pending] = useActionState<GuestFormState, FormData>(
    saveGuestNotice,
    { status: "idle" },
  );
  const [v, setV] = useState(defaults);
  const set =
    (k: keyof GuestDefaults) =>
    (
      e: React.ChangeEvent<
        HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
      >,
    ) =>
      setV({ ...v, [k]: e.target.value });
  const preview = buildGuestNotice(v, { now: new Date(nowIso) });
  const errors = state.status === "error" ? (state.errors ?? []) : [];
  const editing = !!defaults.id;

  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <input type="hidden" name="id" value={v.id} />
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1">
          <span className="text-sm">Arriving</span>
          <input
            type="date"
            name="date"
            value={v.date}
            onChange={set("date")}
            required
            className={field}
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-sm">Around</span>
          <input
            type="time"
            name="time"
            value={v.time}
            onChange={set("time")}
            required
            className={field}
          />
        </label>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1">
          <span className="text-sm">Leaving (optional)</span>
          <input
            type="date"
            name="departureDate"
            value={v.departureDate}
            onChange={set("departureDate")}
            className={field}
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-sm">Around</span>
          <input
            type="time"
            name="departureTime"
            value={v.departureTime}
            onChange={set("departureTime")}
            className={field}
          />
        </label>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1">
          <span className="text-sm">How many</span>
          <input
            name="count"
            value={v.count}
            onChange={set("count")}
            inputMode="numeric"
            className={field}
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-sm">Who (optional)</span>
          <select
            name="type"
            value={v.type}
            onChange={set("type")}
            className={field}
          >
            <option value="">Prefer not to say</option>
            {GUEST_TYPES.map((g) => (
              <option key={g.type} value={g.type}>
                {g.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="flex flex-col gap-1">
        <span className="text-sm">Anything to know (optional)</span>
        <textarea
          name="description"
          value={v.description}
          onChange={set("description")}
          maxLength={280}
          rows={2}
          className="w-full rounded-xl border border-line-strong bg-surface-sunken p-4 text-base"
        />
        <span className="text-xs text-muted">
          No names needed. This isn&apos;t a request; nobody has to approve it.
        </span>
      </label>

      <section
        aria-label="Preview"
        className="rounded-2xl bg-surface-sunken p-4 text-sm"
      >
        <p className="font-medium">Who gets told</p>
        <p className="text-muted">
          {recipients.length
            ? recipients.join(" and ")
            : "Nobody else lives here yet."}{" "}
          (in their OOO inbox)
        </p>
        <p className="mt-2 font-medium">What they see</p>
        <p className="text-muted">
          {preview.ok
            ? `${preview.notice.guestCount === 1 ? "1 guest" : `${preview.notice.guestCount} guests`}, arriving ${formatWhen(preview.notice.arrivalAt)}${
                preview.notice.overnight ? " (overnight)" : ""
              }.`
            : "Fill in the arrival to see the preview."}
        </p>
      </section>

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
        {pending ? "Saving…" : editing ? "Save changes" : "Post notice"}
      </button>
    </form>
  );
}
