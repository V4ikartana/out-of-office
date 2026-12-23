import { randomUUID } from "node:crypto";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { WhoIsAway } from "@/components/away/cards";
import { PageHeader } from "@/components/shell/page";
import { formatPaise } from "@/domain/finance";
import {
  EMERGENCY_BANNER,
  ISSUE_PHOTO_ACCEPT,
  MAX_ISSUE_PHOTOS,
  categoryLabel,
  contactKindLabel,
  effectiveStatus,
  needsEmergencyBanner,
  nextSteps,
  severityLabel,
  statusLabel,
} from "@/domain/repairs";
import { formatBusinessDate, istToday } from "@/lib/dates";
import { flags } from "@/lib/flags";
import { requireMember } from "@/server/auth";
import { expenseDetail, householdResidents } from "@/server/finance/queries";
import { householdContacts, issuePhotos, repairIssue } from "@/server/household/repairs";
import { Banner, Loading, inputClass, primaryButton, secondaryButton } from "@/app/(app)/finance/rent/ui";
import { payRepair, setIssueStatus, volunteer } from "../actions";
import { addIssuePhoto, removeIssuePhoto } from "../photo-actions";

export const metadata = { title: "Repair" };

const ERRORS: Record<string, string> = {
  taken: "Someone else already volunteered for this.",
  step: "It can't move to that status any more. Reload to see where it is.",
  resolution: "Say how it was fixed, so the others know.",
  reason: "Say why it won't be fixed.",
  sensitive: "Please don't store ID or card numbers here.",
  amount: "Enter the amount in rupees, like 1,200.",
  paid: "This repair already has an expense. Reverse that one first to record a different amount.",
  failed: "That didn't save. Please try again.",
};

const STEP_LABEL: Record<string, string> = { open: "Reopen", in_progress: "Mark being fixed", resolved: "Mark fixed", wont_fix: "Not fixing it" };

export default function IssuePage(props: PageProps<"/household/issues/[id]">) {
  if (!flags.maintenance()) notFound();
  return (
    <>
      <Link href="/household/issues" className="min-h-11 content-center text-sm text-muted">
        ← Repairs
      </Link>
      <Suspense fallback={<Loading tall />}>
        <IssueView params={props.params} searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

async function IssueView({
  params,
  searchParams,
}: {
  params: PageProps<"/household/issues/[id]">["params"];
  searchParams: PageProps<"/household/issues/[id]">["searchParams"];
}) {
  const me = await requireMember();
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const issue = await repairIssue(me.householdId, id);
  if (!issue) notFound();
  const [residents, contacts, photos] = await Promise.all([
    householdResidents(me.householdId),
    householdContacts(me.householdId),
    issuePhotos(issue.id),
  ]);
  const expense = issue.expenseId ? await expenseDetail(me.householdId, issue.expenseId) : null;
  const now = new Date();
  const status = effectiveStatus(issue, now);
  const nameOf = (uid: string | null) =>
    uid === me.userId ? "you" : (residents.find((r) => r.userId === uid)?.displayName ?? "a former resident");
  const contact = contacts.find((c) => c.id === issue.contactId);
  const live = status === "open" || status === "in_progress";
  const error = typeof sp.error === "string" ? ERRORS[sp.error] : undefined;
  const steps = status === "closed" ? [] : nextSteps(issue.status);
  const posted = expense && expense.status === "posted";
  return (
    <>
      <PageHeader label={{ plain: issue.title }}>
        <p className="text-muted">
          {severityLabel(issue.severity)} · {categoryLabel(issue.category)} · {statusLabel(status)}
        </p>
      </PageHeader>
      {live && needsEmergencyBanner(issue.category, issue.severity) ? (
        <p role="alert" className="rounded-2xl bg-danger p-4 font-semibold text-inverse-ink">
          {EMERGENCY_BANNER}{" "}
          <a href="tel:112" className="underline">
            Call 112
          </a>
        </p>
      ) : null}
      {sp.reported ? (
        <Banner>
          Reported.{" "}
          {issue.severity === "urgent" || issue.severity === "high" ? "The others have been told." : "It's on the list for everyone."}
        </Banner>
      ) : null}
      {sp.saved ? <Banner>Saved.</Banner> : null}
      {sp.paid ? <Banner>Repair cost added as a shared expense.</Banner> : null}
      {error ? <Banner tone="warn">{error}</Banner> : null}

      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 card rounded-3xl p-4 text-sm">
        <dt className="text-muted">Reported</dt>
        <dd>
          by {nameOf(issue.reportedBy)}, {formatBusinessDate(istToday(new Date(issue.createdAt)))}
        </dd>
        <dt className="text-muted">On it</dt>
        <dd>{issue.volunteerId ? nameOf(issue.volunteerId) : "Nobody yet"}</dd>
        {issue.details ? (
          <>
            <dt className="text-muted">Details</dt>
            <dd className="whitespace-pre-wrap">{issue.details}</dd>
          </>
        ) : null}
        {contact ? (
          <>
            <dt className="text-muted">Call</dt>
            <dd>
              <a href={`tel:${contact.phone}`} className="font-medium underline">
                {contact.name}
              </a>{" "}
              <span className="text-muted">({contactKindLabel(contact.kind)})</span>
            </dd>
          </>
        ) : null}
        {issue.resolution && issue.status === "resolved" ? (
          <>
            <dt className="text-muted">Fix</dt>
            <dd>{issue.resolution}</dd>
          </>
        ) : null}
        {issue.wontFixReason && issue.status === "wont_fix" ? (
          <>
            <dt className="text-muted">Why not</dt>
            <dd>{issue.wontFixReason}</dd>
          </>
        ) : null}
        {posted ? (
          <>
            <dt className="text-muted">Cost</dt>
            <dd>
              <Link href={`/finance/expenses/${expense.id}`} className="underline">
                {formatPaise(expense.totalPaise)}, shared equally
              </Link>
            </dd>
          </>
        ) : null}
      </dl>

      {live ? <WhoIsAway /> : null}
      {live ? (
        <form action={volunteer}>
          <input type="hidden" name="issueId" value={issue.id} />
          {issue.volunteerId === me.userId ? (
            <button name="on" value="0" className={`${secondaryButton} w-full`}>
              Step back from this
            </button>
          ) : !issue.volunteerId ? (
            <button name="on" value="1" className={`${primaryButton} w-full`}>
              I&apos;ll handle it
            </button>
          ) : null}
        </form>
      ) : null}

      {steps.length ? (
        <section aria-labelledby="move-title" className="flex flex-col gap-2 card rounded-3xl p-4">
          <h2 id="move-title" className="font-semibold">
            Update it
          </h2>
          <form action={setIssueStatus} className="flex flex-col gap-2">
            <input type="hidden" name="issueId" value={issue.id} />
            <label className="flex flex-col gap-1 text-sm">
              Note (needed for fixed or not fixing)
              <input name="note" maxLength={1000} className={inputClass} placeholder="Plumber replaced the washer" />
            </label>
            <div className="flex flex-wrap gap-2">
              {steps.map((s) => (
                <button key={s} name="status" value={s} className={secondaryButton}>
                  {STEP_LABEL[s]}
                </button>
              ))}
            </div>
          </form>
        </section>
      ) : null}

      <IssuePhotos issueId={issue.id} photos={photos} status={typeof sp.photo === "string" ? sp.photo : undefined} />

      {!posted && issue.status !== "wont_fix" ? (
        <section aria-labelledby="cost-title" className="flex flex-col gap-2 card rounded-3xl p-4">
          <h2 id="cost-title" className="font-semibold">
            Record the repair cost
          </h2>
          <p className="text-sm text-muted">Paid by you, split equally between everyone living here now.</p>
          <form action={payRepair} className="flex gap-2">
            <input type="hidden" name="issueId" value={issue.id} />
            <input type="hidden" name="expenseId" value={randomUUID()} />
            <input name="amount" required inputMode="decimal" className={inputClass} placeholder="₹ amount" aria-label="Amount in rupees" />
            <button className={primaryButton}>Add</button>
          </form>
        </section>
      ) : null}
    </>
  );
}

const PHOTO_BANNERS: Record<string, { text: string; tone: "ok" | "warn" }> = {
  added: { text: "Photo added.", tone: "ok" },
  removed: { text: "Photo removed.", tone: "ok" },
  file: { text: "Only a photo (JPEG or PNG) up to 10 MB.", tone: "warn" },
  limit: { text: "An issue can have up to three photos. Remove one first.", tone: "warn" },
  failed: { text: "That didn't work. Please try again.", tone: "warn" },
};

/** Up to three photos of the problem (D-045). Location and camera data are stripped before storing. */
function IssuePhotos({ issueId, photos, status }: { issueId: string; photos: { id: string }[]; status?: string }) {
  const banner = status ? PHOTO_BANNERS[status] : undefined;
  return (
    <section id="photos" aria-labelledby="photos-title" className="flex flex-col gap-2 card rounded-3xl p-4">
      <h2 id="photos-title" className="font-semibold">
        Photos
      </h2>
      {banner ? (
        <p role="status" className={`rounded-2xl p-3 text-sm ${banner.tone === "ok" ? "bg-accent-soft" : "bg-warning-soft"}`}>
          {banner.text}
        </p>
      ) : null}
      {photos.length ? (
        <ul className="grid grid-cols-3 gap-2">
          {photos.map((p, i) => (
            <li key={p.id} className="flex flex-col gap-1">
              <a
                href={`/api/issue-photos/${p.id}`}
                target="_blank"
                rel="noopener"
                className="flex aspect-square items-center justify-center overflow-hidden rounded-2xl border border-line bg-surface-sunken"
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL, not optimisable */}
                <img src={`/api/issue-photos/${p.id}`} alt={`Photo ${i + 1} of the problem`} className="size-full object-cover" />
              </a>
              <form action={removeIssuePhoto}>
                <input type="hidden" name="issueId" value={issueId} />
                <input type="hidden" name="photoId" value={p.id} />
                <button className="min-h-11 w-full text-xs text-muted underline">Remove</button>
              </form>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted">No photos yet. A picture helps whoever comes to fix it.</p>
      )}
      {photos.length < MAX_ISSUE_PHOTOS ? (
        <form action={addIssuePhoto} className="flex flex-col gap-2">
          <input type="hidden" name="issueId" value={issueId} />
          <label className="flex flex-col gap-1 text-sm">
            Add a photo
            <input
              type="file"
              name="file"
              required
              accept={ISSUE_PHOTO_ACCEPT}
              className="rounded-xl border border-line-strong bg-surface-sunken p-2 text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-accent file:px-3 file:py-2 file:font-semibold file:text-accent-ink"
            />
          </label>
          <button className={secondaryButton}>Add photo</button>
          <p className="text-xs text-muted">Location and camera details are removed before the photo is stored.</p>
        </form>
      ) : null}
    </section>
  );
}
