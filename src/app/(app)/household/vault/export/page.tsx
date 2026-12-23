import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageHeader } from "@/components/shell/page";
import { exportFileName } from "@/domain/vault";
import { contactKindLabel } from "@/domain/repairs";
import { flags } from "@/lib/flags";
import { istToday } from "@/lib/dates";
import { requireMember } from "@/server/auth";
import { householdContacts } from "@/server/household/repairs";
import { vaultDocuments } from "@/server/household/vault";
import { Loading } from "@/app/(app)/finance/rent/ui";
import { ExportButton, type ExportFile } from "./export-button";

export const metadata = { title: "Download the vault" };

/**
 * Bulk export (BR-VAULT-01, D-073): a zip of the latest version of every document this resident can open,
 * plus the service contacts. The browser fetches each file through the usual checked route and builds the
 * zip itself, so nothing new is stored or sent anywhere, and no file passes through the server twice.
 */
export default function VaultExportPage() {
  if (!flags.vault()) notFound();
  return (
    <>
      <PageHeader label={{ plain: "Download the vault" }}>
        <p className="text-muted">
          One zip with the latest version of every document you can open, sorted into folders, and the contacts list.
        </p>
      </PageHeader>
      <Suspense fallback={<Loading />}>
        <Body />
      </Suspense>
    </>
  );
}

async function Body() {
  const me = await requireMember();
  const [docs, contacts] = await Promise.all([vaultDocuments(me.householdId), householdContacts(me.householdId)]);
  const taken = new Set<string>();
  const latest = (d: (typeof docs)[number]) => [...d.versions].sort((a, b) => b.version - a.version)[0];
  const files: ExportFile[] = docs
    .filter((d) => d.versions.length)
    .sort((a, b) => a.folder.localeCompare(b.folder) || a.title.localeCompare(b.title))
    .map((d) => {
      const v = latest(d);
      return {
        versionId: v.id,
        name: exportFileName(d.folder, d.title, v.mime, taken),
        sizeBytes: v.sizeBytes,
        archived: Boolean(d.archivedAt),
        mine: d.scope === "owner_private",
        date: v.createdAt,
      };
    });
  const rows = contacts
    .filter((c) => !c.archived)
    .map((c) => [c.name, contactKindLabel(c.kind), c.phone, c.note ?? ""]);
  return <ExportButton files={files} contacts={rows} today={istToday(new Date())} />;
}
