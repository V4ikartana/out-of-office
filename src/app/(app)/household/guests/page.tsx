import Link from "next/link";
import { EmptyNote } from "@/components/fun/bits";
import { Suspense } from "react";
import { PageHeader } from "@/components/shell/page";
import { formatWhen, guestDisplayStatus } from "@/domain/guests";
import { requireMember } from "@/server/auth";
import { householdResidents } from "@/server/finance/queries";
import { guestNotices, type GuestNotice } from "@/server/household/guests";

export const metadata = { title: "Guests" };

export default function GuestsPage() {
  return (
    <>
      <PageHeader label={{ plain: "Guests", fun: "External stakeholders" }}>
        <p className="text-muted">
          A heads-up, not a request. Nobody approves guests, and nobody needs
          their names.
        </p>
      </PageHeader>
      <Link
        href="/household/guests/new"
        className="flex h-12 items-center justify-center rounded-xl bg-accent font-semibold text-accent-ink"
      >
        Post a guest notice
      </Link>
      <Suspense
        fallback={
          <div
            className="h-64 shimmer rounded-3xl bg-surface-sunken"
            aria-label="Loading"
          />
        }
      >
        <Notices />
      </Suspense>
    </>
  );
}

async function Notices() {
  const me = await requireMember();
  const [notices, residents] = await Promise.all([
    guestNotices(me.householdId),
    householdResidents(me.householdId),
  ]);
  const now = new Date();
  const nameOf = (id: string) =>
    id === me.userId
      ? "You"
      : (residents.find((r) => r.userId === id)?.displayName ??
        "A former resident");
  const withStatus = notices.map((n) => ({ n, s: guestDisplayStatus(n, now) }));
  const upcoming = withStatus.filter(
    (x) => x.s === "scheduled" || x.s === "updated",
  );
  const past = withStatus
    .filter((x) => x.s === "completed" || x.s === "cancelled")
    .reverse();
  return (
    <>
      <section aria-labelledby="upcoming-title" className="flex flex-col gap-2">
        <h2 id="upcoming-title" className="font-semibold">
          Upcoming
        </h2>
        {upcoming.length === 0 ? (
          <EmptyNote emoji="🛎️" title="No guests expected." joke="No external stakeholders on site." />
        ) : null}
        <ul className="flex flex-col gap-2">
          {upcoming.map(({ n }) => (
            <NoticeRow key={n.id} n={n} host={nameOf(n.hostId)} />
          ))}
        </ul>
      </section>
      {past.length ? (
        <details className="text-sm">
          <summary className="min-h-11 cursor-pointer content-center text-muted">
            Past 30 days ({past.length})
          </summary>
          <ul className="mt-2 flex flex-col gap-2">
            {past.map(({ n, s }) => (
              <NoticeRow
                key={n.id}
                n={n}
                host={nameOf(n.hostId)}
                label={s === "cancelled" ? "Cancelled" : "Done"}
              />
            ))}
          </ul>
        </details>
      ) : null}
    </>
  );
}

function NoticeRow({
  n,
  host,
  label,
}: {
  n: GuestNotice;
  host: string;
  label?: string;
}) {
  return (
    <li>
      <Link
        href={`/household/guests/${n.id}`}
        className="flex flex-col gap-1 rounded-2xl bg-surface p-4 active:bg-surface-sunken"
      >
        <span className="font-medium">
          {n.guestCount === 1 ? "1 guest" : `${n.guestCount} guests`} ·{" "}
          {formatWhen(n.arrivalAt)}
          {n.overnight ? " · overnight" : ""}
        </span>
        <span className="text-xs text-muted">
          Posted by {host}
          {label ? ` · ${label}` : n.status === "updated" ? " · updated" : ""}
        </span>
      </Link>
    </li>
  );
}
