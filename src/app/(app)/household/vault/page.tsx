import Link from "next/link";
import { EmptyNote } from "@/components/fun/bits";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageHeader } from "@/components/shell/page";
import { FOLDERS, canRestore, scopeLabel } from "@/domain/vault";
import { formatIstDateTime } from "@/lib/dates";
import { flags } from "@/lib/flags";
import { requireMember } from "@/server/auth";
import { vaultDocuments, type VaultDocument } from "@/server/household/vault";
import { Banner, Loading } from "@/app/(app)/finance/rent/ui";

export const metadata = { title: "Vault" };

export default function VaultPage(props: PageProps<"/household/vault">) {
  if (!flags.vault()) notFound();
  return (
    <>
      <PageHeader label={{ plain: "Documents", fun: "Household Vault" }}>
        <p className="text-muted">
          Lease, bills, receipts and warranties. Each file is visible to everyone, some of us or only you, as its
          uploader chose.
        </p>
      </PageHeader>
      <Link
        href="/household/vault/new"
        className="flex h-12 items-center justify-center rounded-xl bg-accent font-semibold text-accent-ink"
      >
        Upload a document
      </Link>
      <Suspense fallback={<Loading tall />}>
        <Documents searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

async function Documents({ searchParams }: { searchParams: PageProps<"/household/vault">["searchParams"] }) {
  const me = await requireMember();
  const sp = await searchParams;
  const docs = await vaultDocuments(me.householdId);
  const now = new Date();
  const live = docs.filter((d) => !d.archivedAt);
  const archived = docs.filter((d) => d.archivedAt && canRestore(d.archivedAt, now));
  return (
    <>
      {sp.archived ? <Banner>Archived. It can be restored for 30 days; after that it and its files are deleted for good.</Banner> : null}
      {live.length === 0 ? <EmptyNote emoji="🗂️" title="No documents yet." joke="The filing cabinet is pristine. Suspicious." /> : null}
      {FOLDERS.map((f) => {
        const inFolder = live.filter((d) => d.folder === f.folder);
        if (inFolder.length === 0) return null;
        return (
          <section key={f.folder} className="flex flex-col gap-2">
            <h2 className="font-semibold">{f.label}</h2>
            <ul className="flex flex-col gap-2">
              {inFolder.map((d) => (
                <Row key={d.id} d={d} />
              ))}
            </ul>
          </section>
        );
      })}
      {archived.length ? (
        <details className="text-sm">
          <summary className="min-h-11 cursor-pointer content-center text-muted">Archived ({archived.length})</summary>
          <ul className="mt-2 flex flex-col gap-2">
            {archived.map((d) => (
              <Row key={d.id} d={d} />
            ))}
          </ul>
        </details>
      ) : null}
      <nav aria-label="More in the vault" className="flex flex-col gap-1 text-sm">
        <Link href="/household/vault/contacts" className="flex min-h-11 items-center underline underline-offset-4">
          Service contacts: plumber, electrician, building desk
        </Link>
        <Link href="/household/vault/export" className="flex min-h-11 items-center underline underline-offset-4">
          Download everything as a zip
        </Link>
      </nav>
    </>
  );
}

function Row({ d }: { d: VaultDocument }) {
  return (
    <li>
      <Link href={`/household/vault/${d.id}`} className="flex flex-col gap-1 rounded-2xl bg-surface p-4 active:bg-surface-sunken">
        <span className="font-medium">{d.title}</span>
        <span className="text-xs text-muted">
          {scopeLabel(d.scope)} · version {d.versions[0].version} · {formatIstDateTime(d.updatedAt)}
          {d.tags.length ? ` · ${d.tags.join(", ")}` : ""}
        </span>
      </Link>
    </li>
  );
}
