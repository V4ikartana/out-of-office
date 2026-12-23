import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageHeader } from "@/components/shell/page";
import { SCOPES, canRestore, folderLabel, formatBytes, scopeLabel } from "@/domain/vault";
import { formatIstDateTime } from "@/lib/dates";
import { flags } from "@/lib/flags";
import { requireMember } from "@/server/auth";
import { activeResidents, householdResidents } from "@/server/finance/queries";
import { vaultDocuments } from "@/server/household/vault";
import { Banner, Loading, inputClass, secondaryButton } from "@/app/(app)/finance/rent/ui";
import { addVersion, setArchived, setScope } from "../actions";

export const metadata = { title: "Document" };

const ERRORS: Record<string, string> = {
  file: "Choose a PDF, JPEG, PNG, WebP or HEIC file up to 10 MB.",
  upload: "The file didn't upload. Please try again.",
  late: "It's been archived for over 30 days, so it can't be restored.",
  failed: "That didn't work. Please try again.",
  scope: "Choose who can see it.",
  members: "For \u201cSome of us\u201d, choose at least one other person.",
  identity: "This is marked as an identity document. Tick the box to confirm sharing it.",
};

export default function DocumentPage(props: PageProps<"/household/vault/[id]">) {
  if (!flags.vault()) notFound();
  return (
    <>
      <Link href="/household/vault" className="min-h-11 content-center text-sm text-muted">
        ← Documents
      </Link>
      <Suspense fallback={<Loading tall />}>
        <DocumentView params={props.params} searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

async function DocumentView({
  params,
  searchParams,
}: {
  params: PageProps<"/household/vault/[id]">["params"];
  searchParams: PageProps<"/household/vault/[id]">["searchParams"];
}) {
  const me = await requireMember();
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const [docs, residents] = await Promise.all([vaultDocuments(me.householdId), householdResidents(me.householdId)]);
  const d = docs.find((x) => x.id === id);
  if (!d) notFound();
  const nameOf = (uid: string) => (uid === me.userId ? "you" : (residents.find((r) => r.userId === uid)?.displayName ?? "a former resident"));
  const error = typeof sp.error === "string" ? ERRORS[sp.error] : undefined;
  const latest = d.versions[0];
  const others = activeResidents(residents).filter((r) => r.userId !== me.userId);
  return (
    <>
      <PageHeader label={{ plain: d.title }}>
        <p className="text-muted">
          {folderLabel(d.folder)} · {d.scope === "members" ? `Only ${d.memberIds!.map(nameOf).join(", ")}` : scopeLabel(d.scope)}
          {d.tags.length ? ` · ${d.tags.join(", ")}` : ""}
        </p>
      </PageHeader>
      {sp.added ? <Banner>Uploaded.</Banner> : null}
      {sp.version ? <Banner>New version added. Earlier versions are kept.</Banner> : null}
      {sp.restored ? <Banner>Restored.</Banner> : null}
      {sp.scoped ? <Banner>Saved. Who can see it has changed.</Banner> : null}
      {error ? <Banner tone="warn">{error}</Banner> : null}
      {d.containsIdentity ? <Banner tone="warn">Marked as an identity document.</Banner> : null}

      <a
        href={`/api/vault/${latest.id}`}
        target="_blank"
        rel="noopener noreferrer"
        className="flex h-12 items-center justify-center rounded-xl bg-accent font-semibold text-accent-ink"
      >
        Open version {latest.version}
      </a>
      <p className="text-xs text-muted">Links to files work for 60 seconds and are never cached on this phone.</p>

      <section className="flex flex-col gap-2 card rounded-3xl p-4">
        <h2 className="font-semibold">Versions</h2>
        <ul className="flex flex-col gap-2 text-sm">
          {d.versions.map((v) => (
            <li key={v.id} className="flex items-center justify-between gap-3">
              <span>
                Version {v.version} · {formatBytes(v.sizeBytes)} · {nameOf(v.uploadedBy)}, {formatIstDateTime(v.createdAt)}
              </span>
              <a href={`/api/vault/${v.id}`} target="_blank" rel="noopener noreferrer" className="min-h-11 content-center underline">
                Open
              </a>
            </li>
          ))}
        </ul>
      </section>

      {d.archivedAt ? (
        canRestore(d.archivedAt, new Date()) ? (
          <form action={setArchived}>
            <input type="hidden" name="documentId" value={d.id} />
            <input type="hidden" name="archived" value="0" />
            <button className={`${secondaryButton} w-full`}>Restore</button>
          </form>
        ) : null
      ) : (
        <>
          <details className="card rounded-3xl p-4">
            <summary className="min-h-11 cursor-pointer content-center font-semibold">Upload a new version</summary>
            <form action={addVersion} className="mt-3 flex flex-col gap-3">
              <input type="hidden" name="documentId" value={d.id} />
              <input
                type="file"
                name="file"
                required
                accept="application/pdf,image/jpeg,image/png,image/webp,image/heic,.heic"
                className={inputClass}
              />
              <button className={secondaryButton}>Add version</button>
            </form>
          </details>
          {d.createdBy === me.userId ? (
            <details id="who" className="card rounded-3xl p-4">
              <summary className="min-h-11 cursor-pointer content-center font-semibold">Change who can see it</summary>
              <form action={setScope} className="mt-3 flex flex-col gap-1">
                <input type="hidden" name="documentId" value={d.id} />
                {SCOPES.map((s) => (
                  <label key={s.scope} className="flex min-h-11 items-center gap-3 text-sm">
                    <input type="radio" name="scope" value={s.scope} defaultChecked={s.scope === d.scope} className="size-5" />
                    {s.label}
                  </label>
                ))}
                {others.length ? (
                  <div className="ml-8 flex flex-col gap-1">
                    <span className="text-xs text-muted">For “Some of us”: who besides you</span>
                    {others.map((r) => (
                      <label key={r.userId} className="flex min-h-11 items-center gap-3 text-sm">
                        <input type="checkbox" name="member" value={r.userId} defaultChecked={d.memberIds?.includes(r.userId)} className="size-5" />
                        {r.displayName}
                      </label>
                    ))}
                  </div>
                ) : null}
                {d.containsIdentity ? (
                  <label className="flex min-h-11 items-center gap-3 rounded-2xl bg-warning-soft p-3 text-sm">
                    <input type="checkbox" name="identityConfirmed" value="1" className="size-5" />
                    Yes, share this identity document as chosen above
                  </label>
                ) : null}
                <p className="text-xs text-muted">
                  Only you can change this, because you uploaded it. If it stops being visible to everyone, it&apos;s no
                  longer linked as a warranty card.
                </p>
                <button className={`${secondaryButton} mt-2`}>Save</button>
              </form>
            </details>
          ) : null}
          <form action={setArchived}>
            <input type="hidden" name="documentId" value={d.id} />
            <input type="hidden" name="archived" value="1" />
            <button className={`${secondaryButton} w-full`}>Archive</button>
          </form>
        </>
      )}
    </>
  );
}
