import Link from "next/link";
import { Suspense } from "react";
import { PageHeader } from "@/components/shell/page";
import { roomFeatureLabel } from "@/domain/finance";
import { requireMember } from "@/server/auth";
import { householdRooms } from "@/server/finance/rent";
import { Banner, Loading } from "../ui";
import { ArchiveRoomButton, RoomForm } from "./room-form";

export const metadata = { title: "Rooms" };

export default function RoomsPage({
  searchParams,
}: PageProps<"/finance/rent/rooms">) {
  return (
    <>
      <PageHeader label={{ plain: "Rooms", fun: "Floor plan" }}>
        <p className="text-muted">
          Describe the rooms so a rent plan can refer to them. Nothing here sets
          anyone&apos;s rent.
        </p>
      </PageHeader>
      <Suspense fallback={<Loading tall />}>
        <Rooms searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Rooms({
  searchParams,
}: {
  searchParams: PageProps<"/finance/rent/rooms">["searchParams"];
}) {
  const [query, me] = await Promise.all([searchParams, requireMember()]);
  const rooms = await householdRooms(me.householdId);
  const current = rooms.filter((r) => !r.archived);
  const archived = rooms.filter((r) => r.archived);
  const editing =
    typeof query.edit === "string"
      ? current.find((r) => r.id === query.edit)
      : undefined;

  return (
    <>
      {query.saved ? <Banner>Room saved.</Banner> : null}
      {query.archived ? <Banner>Room archived.</Banner> : null}

      {current.length === 0 ? (
        <p className="card rounded-3xl p-5 text-sm text-muted">
          No rooms yet. Rooms are optional unless you split rent by room.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {current.map((r) => (
            <li key={r.id} className="card rounded-3xl p-4">
              <div className="flex items-baseline justify-between gap-3">
                <p className="font-semibold">{r.name}</p>
                <Link
                  href={`/finance/rent/rooms?edit=${r.id}`}
                  className="min-h-11 content-center text-sm underline"
                >
                  Edit
                </Link>
              </div>
              {r.features.length || r.areaSqFt ? (
                <p className="text-sm text-muted">
                  {[
                    ...r.features.map(roomFeatureLabel),
                    r.areaSqFt ? `${r.areaSqFt} sq ft` : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              ) : null}
              {r.featureNote ? (
                <p className="text-sm">{r.featureNote}</p>
              ) : null}
              {r.notes ? <p className="text-sm text-muted">{r.notes}</p> : null}
              <ArchiveRoomButton roomId={r.id} />
            </li>
          ))}
        </ul>
      )}

      <RoomForm
        key={editing?.id ?? "new"}
        initial={{
          roomId: editing?.id ?? "",
          name: editing?.name ?? "",
          features: editing?.features ?? [],
          featureNote: editing?.featureNote ?? "",
          area: editing?.areaSqFt ? String(editing.areaSqFt) : "",
          notes: editing?.notes ?? "",
        }}
        otherNames={current
          .filter((r) => r.id !== editing?.id)
          .map((r) => r.name)}
      />

      {archived.length ? (
        <p className="text-xs text-muted">
          Archived: {archived.map((r) => r.name).join(", ")}
        </p>
      ) : null}
      <Link
        href="/finance/rent"
        className="flex min-h-11 items-center justify-center text-sm text-muted underline"
      >
        Back to rent
      </Link>
    </>
  );
}
