"use client";

import { useState } from "react";

const COLOURS = ["#e0702a", "#a03a26", "#f4c832", "#d9502a", "#7a9a3a"];

/** The next three meals under lids (D-085). A toy: every dish is also written in the list below. */
export function Plates({ meals }: { meals: { date: string; meal: string; label: string; day: string; dish: string | null; cancelled: boolean }[] }) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const toggle = (d: string) =>
    setOpen((was) => {
      const next = new Set(was);
      if (!next.delete(d)) next.add(d);
      return next;
    });
  return (
    <section aria-labelledby="plates-title">
      <h2 id="plates-title" className="font-semibold">
        What&apos;s under there?
      </h2>
      <ul className="plates">
        {meals.map((d, i) => (
          <li key={d.date + d.meal}>
            <button type="button" aria-expanded={open.has(d.date + d.meal)} onClick={() => toggle(d.date + d.meal)} data-sfx="lid">
              <svg viewBox="0 0 132 118" aria-hidden="true">
                <ellipse cx="66" cy="96" rx="60" ry="13" fill="#b9bec6" />
                <ellipse cx="66" cy="93" rx="60" ry="12" fill="#f6f2e6" />
                <ellipse cx="66" cy="92" rx="42" ry="7" fill="#dcd5c1" />
                {d.dish ? (
                  <g className="plate-food">
                    <path d="M28 80q38 34 76 0z" fill="#2a2f38" />
                    <ellipse cx="66" cy="79" rx="38" ry="10" fill={COLOURS[i % COLOURS.length]} />
                    <circle cx="54" cy="77" r="5" fill="#fff" opacity=".75" />
                    <circle cx="74" cy="80" r="5" fill="#fff" opacity=".6" />
                    <circle cx="66" cy="74" r="3" fill="#7bbf3a" />
                  </g>
                ) : null}
                <g className="plate-lid">
                  <path d="M16 88a50 50 0 0 1 100 0z" fill="#aab3bf" />
                  <path d="M28 82a38 38 0 0 1 26-31" stroke="#fff" strokeWidth="5" fill="none" strokeLinecap="round" />
                  <path d="M92 48a50 50 0 0 1 24 40H96q4-22-4-40" fill="#7f8996" />
                  <rect x="59" y="28" width="14" height="11" rx="5" fill="#ffd67a" />
                </g>
              </svg>
              <span className="block font-semibold">{d.label}</span>
              <span className="block text-xs text-muted">{d.day}</span>
              {open.has(d.date + d.meal) ? <span className="mt-1 block text-sm break-words">{d.dish ?? (d.cancelled ? "Called off" : "Nothing planned. Bold.")}</span> : null}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
