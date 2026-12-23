"use client";
import { useState } from "react";
import { EMERGENCY_BANNER, ISSUE_CATEGORIES, SEVERITIES, needsEmergencyBanner } from "@/domain/repairs";
import { chipClass, inputClass, primaryButton } from "@/app/(app)/finance/rent/ui";
import { reportIssue } from "./actions";

export function IssueForm({ contacts }: { contacts: { id: string; name: string }[] }) {
  const [category, setCategory] = useState("plumbing");
  const [severity, setSeverity] = useState("medium");
  const danger = needsEmergencyBanner(category, severity);
  return (
    <form action={reportIssue} className="flex flex-col gap-4">
      <label className="flex flex-col gap-1 text-sm">
        What&apos;s wrong?
        <input name="title" required minLength={3} maxLength={120} className={inputClass} placeholder="Kitchen tap leaking" />
      </label>
      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm">Kind of problem</legend>
        <div className="flex flex-wrap gap-2">
          {ISSUE_CATEGORIES.map((c) => (
            <label key={c.category} className={chipClass}>
              <input
                type="radio"
                name="category"
                value={c.category}
                checked={category === c.category}
                onChange={() => setCategory(c.category)}
                className="sr-only"
              />
              {c.label}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm">How soon?</legend>
        <div className="flex flex-col gap-2">
          {SEVERITIES.map((s) => (
            <label key={s.severity} className={`${chipClass} justify-between rounded-2xl`}>
              <input
                type="radio"
                name="severity"
                value={s.severity}
                checked={severity === s.severity}
                onChange={() => setSeverity(s.severity)}
                className="sr-only"
              />
              <span>{s.label}</span>
              <span className="text-xs font-normal opacity-80">{s.hint}</span>
            </label>
          ))}
        </div>
      </fieldset>
      {danger ? (
        <p role="alert" className="rounded-2xl bg-danger p-4 font-semibold text-inverse-ink">
          {EMERGENCY_BANNER}{" "}
          <a href="tel:112" className="underline">
            Call 112
          </a>
        </p>
      ) : null}
      <label className="flex flex-col gap-1 text-sm">
        Details (optional)
        <textarea name="details" maxLength={1000} rows={3} className={`${inputClass} h-auto py-3`} />
      </label>
      {contacts.length ? (
        <label className="flex flex-col gap-1 text-sm">
          Who to call (optional)
          <select name="contactId" className={inputClass} defaultValue="">
            <option value="">Nobody yet</option>
            {contacts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <button className={primaryButton}>Report it</button>
    </form>
  );
}
