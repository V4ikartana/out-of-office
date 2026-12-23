"use client";

import { useActionState, useState } from "react";
import { PAY_CYCLES, STAFF_ROLES } from "@/domain/staff";
import { inputClass, primaryButton } from "@/app/(app)/finance/rent/ui";
import { saveProvider, type ProviderFormState } from "./actions";

export interface ProviderDefaults {
  id: string;
  name: string;
  role: string;
  phone: string;
  payCycle: string;
  notes: string;
  payAgreed: boolean;
}

/** Minimum details only (FSD §6.5). Pay is agreed separately, by everyone. */
export function ProviderForm({ defaults }: { defaults: ProviderDefaults }) {
  const [state, action, pending] = useActionState<ProviderFormState, FormData>(
    saveProvider,
    { status: "idle" },
  );
  const [phone, setPhone] = useState(defaults.phone);
  const err = (f: string) =>
    state.status === "error"
      ? state.errors?.find((e) => e.field === f)?.message
      : undefined;
  const msg = (f: string) =>
    err(f) ? (
      <span role="alert" className="text-sm text-negative">
        {err(f)}
      </span>
    ) : null;

  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <input type="hidden" name="id" value={defaults.id} />
      <label className="flex flex-col gap-1">
        <span className="text-sm">First name or what you call them</span>
        <input
          name="name"
          defaultValue={defaults.name}
          maxLength={60}
          required
          className={inputClass}
        />
        {msg("name")}
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1">
          <span className="text-sm">What they do</span>
          <select
            name="role"
            defaultValue={defaults.role}
            className={inputClass}
          >
            {STAFF_ROLES.map((r) => (
              <option key={r.role} value={r.role}>
                {r.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-sm">Paid</span>
          <select
            name="payCycle"
            defaultValue={defaults.payCycle}
            disabled={defaults.payAgreed}
            className={inputClass}
          >
            {PAY_CYCLES.map((c) => (
              <option key={c.cycle} value={c.cycle}>
                {c.label}
              </option>
            ))}
          </select>
          {defaults.payAgreed ? (
            <input type="hidden" name="payCycle" value={defaults.payCycle} />
          ) : null}
        </label>
      </div>
      {defaults.payAgreed ? (
        <p className="-mt-2 text-xs text-muted">
          Pay is agreed, so the pay cycle changes with a new pay proposal.
        </p>
      ) : null}
      <label className="flex flex-col gap-1">
        <span className="text-sm">Phone (optional)</span>
        <input
          name="phone"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          inputMode="tel"
          autoComplete="off"
          className={inputClass}
        />
        {msg("phone")}
      </label>
      {phone.trim() ? (
        <label className="flex items-start gap-3 text-sm">
          <input
            type="checkbox"
            name="phoneConsent"
            defaultChecked={!!defaults.phone}
            className="mt-1 size-5"
          />
          <span>They agreed we can store this.</span>
        </label>
      ) : null}
      {msg("phoneConsent")}
      <label className="flex flex-col gap-1">
        <span className="text-sm">Notes (optional)</span>
        <textarea
          name="notes"
          defaultValue={defaults.notes}
          maxLength={500}
          rows={2}
          className={`${inputClass} h-auto py-3`}
        />
        <span className="text-xs text-muted">
          Timings, what they cook, how to reach the replacement. No ID numbers.
        </span>
        {msg("notes")}
      </label>
      {msg("form")}
      {msg("role")}
      {msg("payCycle")}
      <button type="submit" disabled={pending} className={primaryButton}>
        {pending ? "Saving…" : defaults.id ? "Save changes" : "Add"}
      </button>
    </form>
  );
}
