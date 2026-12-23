"use client";
import { useState } from "react";
import { csvCell } from "@/domain/vault";
import { storedZip, type ZipEntry } from "@/lib/zip";
import { primaryButton } from "@/app/(app)/finance/rent/ui";

export interface ExportFile {
  versionId: string;
  name: string;
  sizeBytes: number;
  archived: boolean;
  mine: boolean;
  date: string;
}

const mb = (n: number) => (n < 104_858 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1_048_576).toFixed(1)} MB`);

export function ExportButton({ files, contacts, today }: { files: ExportFile[]; contacts: string[][]; today: string }) {
  const [withArchived, setWithArchived] = useState(false);
  const [state, setState] = useState<{ busy: boolean; done: number; failed: string[]; finished: boolean }>({
    busy: false,
    done: 0,
    failed: [],
    finished: false,
  });
  const chosen = files.filter((f) => withArchived || !f.archived);
  const total = chosen.reduce((n, f) => n + f.sizeBytes, 0);
  const archivedCount = files.filter((f) => f.archived).length;
  const privateCount = chosen.filter((f) => f.mine).length;

  async function run() {
    setState({ busy: true, done: 0, failed: [], finished: false });
    const entries: ZipEntry[] = [];
    const failed: string[] = [];
    for (const f of chosen) {
      try {
        const res = await fetch(`/api/vault/${f.versionId}`, { cache: "no-store" });
        if (!res.ok) throw new Error(String(res.status));
        entries.push({ name: f.name, data: new Uint8Array(await res.arrayBuffer()), date: new Date(f.date) });
      } catch {
        failed.push(f.name);
      }
      setState((s) => ({ ...s, done: s.done + 1 }));
    }
    const enc = new TextEncoder();
    if (contacts.length) {
      const csv = [["Name", "Kind", "Phone", "Note"], ...contacts].map((r) => r.map(csvCell).join(",")).join("\r\n");
      entries.push({ name: "Contacts.csv", data: enc.encode(`﻿${csv}\r\n`) });
    }
    const readme = [
      `Out of Office household vault, downloaded ${today}.`,
      `${entries.length - (contacts.length ? 1 : 0)} of ${chosen.length} documents (latest version of each).`,
      ...(failed.length ? ["", "These could not be downloaded; try again later:", ...failed.map((n) => `- ${n}`)] : []),
      "",
      "This file holds household documents. Keep it somewhere private.",
    ].join("\r\n");
    entries.push({ name: "README.txt", data: enc.encode(readme + "\r\n") });
    const zip = storedZip(entries);
    const url = URL.createObjectURL(new Blob([zip.buffer as ArrayBuffer], { type: "application/zip" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `ooo-vault-${today}.zip`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    setState({ busy: false, done: chosen.length, failed, finished: true });
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="rounded-2xl bg-surface p-4 text-sm">
        {chosen.length === 0
          ? "There are no documents you can open yet."
          : `${chosen.length} document${chosen.length === 1 ? "" : "s"}, about ${mb(total)}.`}{" "}
        {contacts.length ? `${contacts.length} contact${contacts.length === 1 ? "" : "s"} as a spreadsheet file.` : ""}
        {privateCount ? ` Includes ${privateCount} that only you can see.` : ""}
      </p>
      {archivedCount ? (
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" checked={withArchived} onChange={(e) => setWithArchived(e.target.checked)} className="size-5" disabled={state.busy} />
          Include {archivedCount} archived document{archivedCount === 1 ? "" : "s"}
        </label>
      ) : null}
      <button type="button" onClick={run} disabled={state.busy || (chosen.length === 0 && contacts.length === 0)} className={primaryButton}>
        {state.busy ? `Downloading ${state.done} of ${chosen.length}…` : "Download as a zip"}
      </button>
      <p role="status" className="text-sm">
        {state.finished
          ? state.failed.length
            ? `Saved, but ${state.failed.length} file${state.failed.length === 1 ? "" : "s"} couldn't be downloaded. README.txt in the zip lists them.`
            : "Saved. Keep the zip somewhere private."
          : ""}
      </p>
      <p className="text-xs text-muted">
        The zip is put together on this device. Nothing is copied to a new place on the server, and the download isn&apos;t
        encrypted, so treat it like the documents themselves.
      </p>
    </div>
  );
}
