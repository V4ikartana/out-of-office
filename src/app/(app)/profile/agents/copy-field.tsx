"use client";
import { useState } from "react";

/** A read-only value with a Copy button, for the connector address. */
export function CopyField({ label, value }: { label: string; value: string }) {
  const [note, setNote] = useState("");
  return (
    <div className="flex flex-col gap-2">
      <label className="flex flex-col gap-1 text-sm">
        {label}
        <input readOnly value={value} className="h-12 rounded-xl border border-line-strong bg-surface-sunken px-4 font-mono text-sm" onFocus={(e) => e.currentTarget.select()} />
      </label>
      <button
        type="button"
        className="h-11 rounded-xl border border-line-strong font-medium"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            setNote("Copied.");
          } catch {
            setNote("Couldn't copy on this device. Select the address and copy it.");
          }
        }}
      >
        Copy address
      </button>
      <p role="status" className="text-sm text-muted">
        {note}
      </p>
    </div>
  );
}
