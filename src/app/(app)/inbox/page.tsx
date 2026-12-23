import { Suspense } from "react";
import { PushStatus } from "./push-status";
import { pushConfig } from "@/server/push";
import { PageHeader } from "@/components/shell/page";
import { renderInbox } from "@/domain/notifications";
import { formatIstDateTime } from "@/lib/dates";
import { requireMember } from "@/server/auth";
import { householdResidents } from "@/server/finance/queries";
import { myInbox } from "@/server/notifications";
import { markAllRead, openNotification } from "./actions";

export const metadata = { title: "Inbox" };

export default function InboxPage() {
  return (
    <>
      <PageHeader label={{ plain: "Inbox", fun: "Memos" }}>
        <p className="text-muted">
          Things that need you, or that you&apos;d want to know. You never get
          told about your own actions.
        </p>
      </PageHeader>
      <Suspense fallback={null}>
        <PhoneStatus />
      </Suspense>
      <Suspense
        fallback={
          <div
            className="h-64 shimmer rounded-3xl bg-surface-sunken"
            aria-label="Loading"
          />
        }
      >
        <Items />
      </Suspense>
    </>
  );
}

async function PhoneStatus() {
  const me = await requireMember();
  return <PushStatus userId={me.userId} publicKey={pushConfig().publicKey} />;
}

async function Items() {
  const me = await requireMember();
  const [items, residents] = await Promise.all([
    myInbox(me.householdId),
    householdResidents(me.householdId),
  ]);
  const nameOf = (id: string | null) =>
    id
      ? (residents.find((r) => r.userId === id)?.displayName ??
        "A former resident")
      : null;
  const unread = items.filter((i) => !i.readAt).length;
  if (items.length === 0)
    return (
      <p className="text-sm text-muted">
        Nothing yet. Inbox zero, achieved without trying.
      </p>
    );
  return (
    <>
      {unread > 0 ? (
        <form action={markAllRead} className="flex justify-end">
          <button type="submit" className="min-h-11 text-sm underline">
            Mark all {unread} as read
          </button>
        </form>
      ) : null}
      <ul className="flex flex-col gap-2">
        {items.map((i) => {
          const r = renderInbox({
            eventType: i.eventType,
            actorName: nameOf(i.actorId),
            payload: i.payload,
            title: i.title,
            body: i.body,
            viewerId: me.userId,
            nameOf: (id) => nameOf(id) ?? "A resident",
          });
          return (
            <li key={i.id}>
              <form action={openNotification}>
                <input type="hidden" name="id" value={i.id} />
                <button
                  type="submit"
                  className={`flex w-full flex-col gap-1 rounded-2xl p-4 text-left ${i.readAt ? "bg-surface" : "bg-accent-soft"}`}
                >
                  <span className="flex items-center justify-between gap-2 text-xs text-muted">
                    <span>{i.readAt ? i.title : `New · ${i.title}`}</span>
                    <span>{formatIstDateTime(i.createdAt)}</span>
                  </span>
                  <span>{r.text}</span>
                  {r.fun ? (
                    <span className="joke text-xs text-muted">{r.fun}</span>
                  ) : null}
                </button>
              </form>
            </li>
          );
        })}
      </ul>
    </>
  );
}
