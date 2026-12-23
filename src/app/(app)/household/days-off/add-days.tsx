"use client";

import { useState } from "react";
import { Act } from "@/components/occasions/act";
import { MAX_DAYS, parseHolidayList, type HolidayDraft } from "@/domain/occasions";
import { LOOKS, LOOK_KEYS, suggestLook } from "@/domain/occasions/looks";
import { addDays, formatWeekday } from "@/lib/dates";
import { addHolidays } from "@/server/occasion-actions";

const field = "h-12 w-full min-w-0 rounded-xl border border-line-strong bg-surface-sunken px-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-focus";

/** Paste a list, check what was understood, then save. Nothing is saved before the check. */
export function AddDays({ today, open }: { today: string; open: boolean }) {
  const [text, setText] = useState("");
  const [items, setItems] = useState<HolidayDraft[] | null>(null);
  const [bad, setBad] = useState<{ line: string; reason: string }[]>([]);
  const change = (i: number, over: Partial<HolidayDraft>) => setItems((all) => all!.map((x, n) => (n === i ? { ...x, ...over } : x)));

  function check() {
    const read = parseHolidayList(text, today);
    setItems(read.flatMap((r) => (r.ok ? [r.item] : [])));
    setBad(read.flatMap((r) => (r.ok ? [] : [r])));
  }
  return (
    <details open={open} className="card rounded-3xl p-4">
      <summary className="min-h-11 cursor-pointer content-center font-semibold">Add days</summary>
      {items === null ? (
        <div className="mt-3 flex flex-col gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-sm">One day on each line, date and name</span>
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={6}
              placeholder={"22 March 2027 Holi\n29-30 Oct 2027 Diwali\n25 Dec 2027 Christmas (festival)"}
              className="w-full rounded-xl border border-line-strong bg-surface-sunken p-4 text-base outline-none focus-visible:ring-2 focus-visible:ring-focus"
            />
          </label>
          <p className="text-sm text-muted">Write “(festival)” after a day the office stays open, or one that falls on a weekend.</p>
          <button type="button" onClick={check} disabled={!text.trim()} className="press h-12 rounded-xl bg-accent font-semibold text-accent-ink disabled:opacity-60">
            Check the list
          </button>
        </div>
      ) : (
        <div className="mt-3 flex flex-col gap-4">
          {bad.length ? (
            <div role="alert" className="rounded-2xl bg-warning-soft p-4 text-sm">
              <p className="font-semibold">{bad.length === 1 ? "One line couldn't be read" : `${bad.length} lines couldn't be read`}</p>
              <ul className="mt-1 flex flex-col gap-1">
                {bad.map((b, i) => (
                  <li key={i} className="break-words">
                    “{b.line}”: {b.reason}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {items.map((h, i) => (
            <fieldset key={i} className="flex flex-col gap-2 border-b border-line pb-4">
              <legend className="mb-1 font-semibold">
                {formatWeekday(h.firstDay)}
                {h.lastDay !== h.firstDay ? ` to ${formatWeekday(h.lastDay)}` : ""} {h.firstDay.slice(0, 4)}
              </legend>
              <DayFields value={h} onChange={(over) => change(i, over)} />
              <button type="button" onClick={() => setItems(items.filter((_, n) => n !== i))} className="min-h-11 self-start text-sm text-muted underline">
                Leave this out
              </button>
            </fieldset>
          ))}
          {items.length ? (
            <Act action={addHolidays} fields={{ items: JSON.stringify(items) }} className="flex flex-col gap-2">
              <button className="press h-12 rounded-xl bg-accent font-semibold text-accent-ink disabled:opacity-60">{items.length === 1 ? "Save this day" : `Save ${items.length} days`}</button>
            </Act>
          ) : null}
          <button type="button" onClick={() => setItems(null)} className="min-h-11 text-sm underline">
            Back to the text
          </button>
        </div>
      )}
    </details>
  );
}

/** Name, dates, look and whether the office is closed. Used for the check and for editing one day. */
export function DayFields({ value: h, onChange }: { value: HolidayDraft; onChange: (over: Partial<HolidayDraft>) => void }) {
  return (
    <>
      <label className="flex flex-col gap-1">
        <span className="text-sm">Name</span>
        <input
          name="name"
          value={h.name}
          maxLength={60}
          required
          onChange={(e) => onChange({ name: e.target.value, ...(h.look === suggestLook(h.name, h.officeClosed) ? { look: suggestLook(e.target.value, h.officeClosed) } : {}) })}
          className={field}
        />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="flex min-w-0 flex-col gap-1">
          <span className="text-sm">First day</span>
          <input type="date" name="firstDay" value={h.firstDay} required onChange={(e) => e.target.value && onChange({ firstDay: e.target.value, lastDay: e.target.value > h.lastDay ? e.target.value : h.lastDay })} className={field} />
        </label>
        <label className="flex min-w-0 flex-col gap-1">
          <span className="text-sm">Last day</span>
          <input type="date" name="lastDay" value={h.lastDay} min={h.firstDay} max={addDays(h.firstDay, MAX_DAYS - 1)} required onChange={(e) => e.target.value && onChange({ lastDay: e.target.value })} className={field} />
        </label>
      </div>
      <label className="flex flex-col gap-1">
        <span className="text-sm">Decorations</span>
        <select name="look" value={h.look} onChange={(e) => onChange({ look: e.target.value as HolidayDraft["look"] })} className={field}>
          {LOOK_KEYS.map((k) => (
            <option key={k} value={k}>
              {LOOKS[k].label}
            </option>
          ))}
        </select>
      </label>
      <label className="flex min-h-11 items-center gap-3">
        <input
          type="checkbox"
          name="officeClosed"
          checked={h.officeClosed}
          onChange={(e) => onChange({ officeClosed: e.target.checked, ...(h.look === suggestLook(h.name, h.officeClosed) ? { look: suggestLook(h.name, e.target.checked) } : {}) })}
          className="size-5"
        />
        The office is closed for it
      </label>
    </>
  );
}
