import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageHeader } from "@/components/shell/page";
import { FOLDERS, IDENTITY_WARNING, SCOPES } from "@/domain/vault";
import { flags } from "@/lib/flags";
import { requireMember } from "@/server/auth";
import { activeResidents, householdResidents } from "@/server/finance/queries";
import { Banner, Loading, inputClass, primaryButton } from "@/app/(app)/finance/rent/ui";
import { uploadDocument } from "../actions";

export const metadata = { title: "Upload a document" };

const ERRORS: Record<string, string> = {
  file: "Choose a PDF, JPEG, PNG, WebP or HEIC file up to 10 MB.",
  title: "Name it in up to 120 characters, with no ID numbers.",
  folder: "Choose a folder.",
  scope: "Choose who can see it.",
  memberIds: "For “Some of us”, choose at least one other person who lives here.",
  tags: "Up to 10 short tags, separated by commas.",
  identity: "Identity documents stay with you unless you tick the box to share it.",
  upload: "The file didn't upload. Please try again.",
  failed: "That didn't save. Please try again.",
};

export default function NewDocumentPage(props: PageProps<"/household/vault/new">) {
  if (!flags.vault()) notFound();
  return (
    <>
      <PageHeader label={{ plain: "Upload a document" }}>
        <p className="text-muted">PDF or photo, up to 10 MB. The file is checked before it&apos;s stored.</p>
      </PageHeader>
      <Suspense fallback={<Loading tall />}>
        <Upload searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

async function Upload({ searchParams }: { searchParams: PageProps<"/household/vault/new">["searchParams"] }) {
  const me = await requireMember();
  const sp = await searchParams;
  const others = activeResidents(await householdResidents(me.householdId)).filter((r) => r.userId !== me.userId);
  const error = typeof sp.error === "string" ? ERRORS[sp.error] : undefined;
  return (
    <form action={uploadDocument} className="flex flex-col gap-4">
      {error ? <Banner tone="warn">{error}</Banner> : null}
      <label className="flex flex-col gap-1 text-sm">
        File
        <input
          type="file"
          name="file"
          required
          accept="application/pdf,image/jpeg,image/png,image/webp,image/heic,.heic"
          className={inputClass}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Title
        <input name="title" required maxLength={120} className={inputClass} placeholder="Lease agreement" />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Folder
        <select
          name="folder"
          defaultValue={typeof sp.folder === "string" && FOLDERS.some((f) => f.folder === sp.folder) ? sp.folder : "other"}
          className={inputClass}
        >
          {FOLDERS.map((f) => (
            <option key={f.folder} value={f.folder}>
              {f.label}
            </option>
          ))}
        </select>
      </label>
      <fieldset className="flex flex-col gap-1">
        <legend className="mb-1 text-sm">Who can see it</legend>
        {SCOPES.map((s) => (
          <label key={s.scope} className="flex min-h-11 items-center gap-3 text-sm">
            <input type="radio" name="scope" value={s.scope} defaultChecked={s.scope === "household"} className="size-5" />
            {s.label}
          </label>
        ))}
        {others.length ? (
          <div className="ml-8 flex flex-col gap-1">
            <span className="text-xs text-muted">For “Some of us”: who besides you</span>
            {others.map((r) => (
              <label key={r.userId} className="flex min-h-11 items-center gap-3 text-sm">
                <input type="checkbox" name="member" value={r.userId} className="size-5" />
                {r.displayName}
              </label>
            ))}
          </div>
        ) : null}
      </fieldset>
      <label className="flex flex-col gap-1 text-sm">
        Tags (optional, separated by commas)
        <input name="tags" maxLength={300} className={inputClass} />
      </label>
      <fieldset className="flex flex-col gap-2 rounded-2xl bg-warning-soft p-4 text-sm">
        <label className="flex items-center gap-3">
          <input type="checkbox" name="identity" value="1" className="size-5" />
          This is an identity document
        </label>
        <p>{IDENTITY_WARNING} If you tick the box above, it&apos;s kept to Only me unless you also tick:</p>
        <label className="flex items-center gap-3">
          <input type="checkbox" name="identityConfirmed" value="1" className="size-5" />
          Yes, share it as chosen above
        </label>
      </fieldset>
      <button className={primaryButton}>Upload</button>
    </form>
  );
}
