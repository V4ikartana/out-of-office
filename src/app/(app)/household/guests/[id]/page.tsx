import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ShareButton } from "@/components/share-button";
import { PageHeader } from "@/components/shell/page";
import {
  GUEST_TYPES,
  formatWhen,
  guestDisplayStatus,
  guestShareText,
} from "@/domain/guests";
import { publicEnv } from "@/lib/env";
import { requireMember } from "@/server/auth";
import { activeResidents, householdResidents } from "@/server/finance/queries";
import { guestNotices } from "@/server/household/guests";
import { cancelGuestNotice } from "../actions";
import { GuestForm } from "../guest-form";

export const metadata = { title: "Guest notice" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const istDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" });
const istHm = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Kolkata",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export default function GuestPage({
  params,
  searchParams,
}: PageProps<"/household/guests/[id]">) {
  return (
    <>
      <PageHeader label={{ plain: "Guest notice", fun: "Visitor badge" }} />
      <Suspense
        fallback={
          <div
            className="h-96 shimmer rounded-3xl bg-surface-sunken"
            aria-label="Loading"
          />
        }
      >
        <Notice params={params} searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Notice({
  params,
  searchParams,
}: {
  params: PageProps<"/household/guests/[id]">["params"];
  searchParams: PageProps<"/household/guests/[id]">["searchParams"];
}) {
  const [{ id }, query, me] = await Promise.all([
    params,
    searchParams,
    requireMember(),
  ]);
  if (!UUID.test(id)) notFound();
  const [notices, residents] = await Promise.all([
    guestNotices(me.householdId),
    householdResidents(me.householdId),
  ]);
  const n = notices.find((x) => x.id === id);
  if (!n) notFound();
  const now = new Date();
  const status = guestDisplayStatus(n, now);
  const isHost = n.hostId === me.userId;
  const open = status === "scheduled" || status === "updated";
  const host = isHost
    ? "You"
    : (residents.find((r) => r.userId === n.hostId)?.displayName ??
      "A former resident");
  const others = activeResidents(residents).filter(
    (r) => r.userId !== me.userId,
  );
  const origin = publicEnv()?.NEXT_PUBLIC_APP_URL ?? "";
  const shareText = guestShareText(n, `${origin}/household/guests/${n.id}`);

  return (
    <>
      {query.posted ? (
        <Banner>
          Posted.{" "}
          {others.length ? "The others will see it in their inbox." : ""}
        </Banner>
      ) : null}
      {query.updated ? (
        <Banner>Updated. The others will see the change in their inbox.</Banner>
      ) : null}
      {query.cancelled ? (
        <Banner>Cancelled. The others will see that in their inbox.</Banner>
      ) : null}
      {query.error ? (
        <p role="alert" className="rounded-2xl bg-warning-soft p-4 text-sm">
          {query.error === "host"
            ? "Only the person who posted this notice can cancel it."
            : "That didn't work. Nothing changed; please try again."}
        </p>
      ) : null}
      <section className="flex flex-col gap-2 card rounded-3xl p-5">
        <p className="text-lg font-semibold">
          {n.guestCount === 1 ? "1 guest" : `${n.guestCount} guests`}
          {n.guestType
            ? ` · ${GUEST_TYPES.find((g) => g.type === n.guestType)?.label}`
            : ""}
        </p>
        <p>Arriving {formatWhen(n.arrivalAt)}</p>
        {n.departureAt ? <p>Leaving {formatWhen(n.departureAt)}</p> : null}
        {n.overnight ? (
          <p className="text-sm text-muted">Overnight stay</p>
        ) : null}
        {n.description ? <p className="text-sm">{n.description}</p> : null}
        <p className="text-xs text-muted">
          Posted by {host} ·{" "}
          {status === "cancelled"
            ? "Cancelled"
            : status === "completed"
              ? "Done"
              : status === "updated"
                ? "Updated"
                : "Scheduled"}
        </p>
      </section>
      {isHost || open ? <ShareButton text={shareText} /> : null}
      {isHost && open ? (
        <>
          <details className="card rounded-3xl p-4">
            <summary className="min-h-11 cursor-pointer content-center font-semibold">
              Change this notice
            </summary>
            <div className="mt-3">
              <GuestForm
                defaults={{
                  id: n.id,
                  date: istDate.format(new Date(n.arrivalAt)),
                  time: istHm.format(new Date(n.arrivalAt)),
                  departureDate: n.departureAt
                    ? istDate.format(new Date(n.departureAt))
                    : "",
                  departureTime: n.departureAt
                    ? istHm.format(new Date(n.departureAt))
                    : "",
                  count: String(n.guestCount),
                  type: n.guestType ?? "",
                  description: n.description ?? "",
                }}
                recipients={others.map((r) => r.displayName)}
                nowIso={now.toISOString()}
              />
            </div>
          </details>
          <form action={cancelGuestNotice}>
            <input type="hidden" name="id" value={n.id} />
            <button
              type="submit"
              className="min-h-11 text-sm text-muted underline"
            >
              Cancel this notice
            </button>
          </form>
        </>
      ) : null}
      {!isHost && open ? (
        <p className="text-xs text-muted">
          Only {host} can change or cancel this notice.
        </p>
      ) : null}
      <Link
        href="/household/guests"
        className="min-h-11 content-center text-sm underline"
      >
        ← All guest notices
      </Link>
    </>
  );
}

function Banner({ children }: { children: React.ReactNode }) {
  return (
    <p role="status" className="rounded-2xl bg-accent-soft p-4 text-sm">
      {children}
    </p>
  );
}
