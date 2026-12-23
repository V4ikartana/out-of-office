"use client";

import { useState } from "react";
import { Act } from "@/components/occasions/act";
import type { HolidayDraft } from "@/domain/occasions";
import { removeHoliday, updateHoliday } from "@/server/occasion-actions";
import { DayFields } from "../add-days";

export function EditDay({ id, day }: { id: string; day: HolidayDraft }) {
  const [value, setValue] = useState(day);
  const [sure, setSure] = useState(false);
  return (
    <details className="card rounded-3xl p-4">
      <summary className="min-h-11 cursor-pointer content-center font-semibold">Change or remove this day</summary>
      <Act action={updateHoliday} fields={{ id }} className="mt-3 flex flex-col gap-3">
        <DayFields value={value} onChange={(over) => setValue((v) => ({ ...v, ...over }))} />
        <button className="press h-12 rounded-xl bg-accent font-semibold text-accent-ink disabled:opacity-60">Save changes</button>
      </Act>
      {sure ? (
        <Act action={removeHoliday} fields={{ id }} className="mt-3 flex flex-col gap-2">
          <p className="text-sm">This also removes its answers and ideas.</p>
          <button className="press h-12 rounded-xl border border-line-strong font-semibold text-negative">Yes, remove {day.name}</button>
        </Act>
      ) : (
        <button type="button" onClick={() => setSure(true)} className="mt-2 min-h-11 text-sm text-muted underline">
          Remove this day
        </button>
      )}
    </details>
  );
}
