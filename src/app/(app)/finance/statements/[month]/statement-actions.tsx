"use client";

import { useState } from "react";

/** Copy text and Print, so a statement can be read outside the app without AI or push (FSD-GOV-01-AC3). */
export function StatementActions({
  summary,
  csvHref,
}: {
  summary: string;
  csvHref: string;
}) {
  const [copied, setCopied] = useState<"idle" | "copied" | "failed">("idle");

  async function copy() {
    try {
      await navigator.clipboard.writeText(summary);
      setCopied("copied");
    } catch {
      setCopied("failed");
    }
  }

  const button =
    "flex h-11 flex-1 items-center justify-center rounded-xl border border-line-strong text-sm font-semibold";
  return (
    <div className="flex flex-col gap-2 print:hidden">
      <div className="flex gap-2">
        <button type="button" className={button} onClick={copy}>
          Copy text
        </button>
        <button type="button" className={button} onClick={() => window.print()}>
          Print or PDF
        </button>
        <a className={button} href={csvHref}>
          CSV
        </a>
      </div>
      <p className="text-xs text-muted" role="status">
        {copied === "copied"
          ? "Copied."
          : copied === "failed"
            ? "Couldn't copy here. Select the text below instead."
            : ""}
      </p>
      {copied === "failed" ? (
        <textarea
          readOnly
          value={summary}
          rows={8}
          className="rounded-xl border border-line-strong bg-surface-sunken p-3 text-sm"
        />
      ) : null}
    </div>
  );
}
