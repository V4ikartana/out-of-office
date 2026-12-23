import Link from "next/link";
import { EmptyNote } from "@/components/fun/bits";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageHeader } from "@/components/shell/page";
import { assetCategoryLabel, assetStatusLabel, formatShare, locationLabel, warrantyEndingSoon } from "@/domain/assets";
import { formatBusinessDate, istToday } from "@/lib/dates";
import { flags } from "@/lib/flags";
import { requireMember } from "@/server/auth";
import { householdResidents } from "@/server/finance/queries";
import { householdAssets, type Asset } from "@/server/household/assets";
import { Loading } from "@/app/(app)/finance/rent/ui";

export const metadata = { title: "Assets" };

export default function AssetsPage() {
  if (!flags.assets()) notFound();
  return (
    <>
      <PageHeader label={{ plain: "Assets", fun: "Asset Registry" }}>
        <p className="text-muted">
          Who owns what in the flat. Nothing changes hands unless every owner agrees.
        </p>
      </PageHeader>
      <Link
        href="/household/assets/new"
        className="flex h-12 items-center justify-center rounded-xl bg-accent font-semibold text-accent-ink"
      >
        Add an asset
      </Link>
      <Suspense fallback={<Loading tall />}>
        <Assets />
      </Suspense>
    </>
  );
}

async function Assets() {
  const me = await requireMember();
  const [assets, residents] = await Promise.all([householdAssets(me.householdId), householdResidents(me.householdId)]);
  const today = istToday(new Date());
  const nameOf = (id: string) => (id === me.userId ? "you" : (residents.find((r) => r.userId === id)?.displayName ?? "a former resident"));
  const live = assets.filter((a) => a.status === "active" || a.status === "for_replacement");
  const gone = assets.filter((a) => !live.includes(a));
  const soon = live.filter((a) => warrantyEndingSoon(a.warrantyUntil, today) && a.owners.some((o) => o.userId === me.userId));
  return (
    <>
      {soon.length ? (
        <p role="status" className="rounded-2xl bg-warning-soft p-4 text-sm">
          Warranty ending soon on something you own:{" "}
          {soon.map((a) => `${a.name} (${formatBusinessDate(a.warrantyUntil!)})`).join(", ")}.
        </p>
      ) : null}
      {live.length === 0 ? <EmptyNote emoji="🪑" title="Nothing recorded yet." joke="Asset Registry pending. The sofa remains unaudited." /> : null}
      <ul className="flex flex-col gap-2">
        {live.map((a) => (
          <Row key={a.id} a={a} owners={ownerLine(a, nameOf)} />
        ))}
      </ul>
      {gone.length ? (
        <details className="text-sm">
          <summary className="min-h-11 cursor-pointer content-center text-muted">No longer here ({gone.length})</summary>
          <ul className="mt-2 flex flex-col gap-2">
            {gone.map((a) => (
              <Row key={a.id} a={a} owners={ownerLine(a, nameOf)} />
            ))}
          </ul>
        </details>
      ) : null}
    </>
  );
}

function ownerLine(a: Asset, nameOf: (id: string) => string) {
  if (a.owners.length === 0) return "Owners not agreed yet";
  if (a.owners.length === 1) return `Owned by ${nameOf(a.owners[0].userId)}`;
  return `Shared: ${a.owners.map((o) => `${nameOf(o.userId)} ${formatShare(o.shareBp)}`).join(", ")}`;
}

function Row({ a, owners }: { a: Asset; owners: string }) {
  return (
    <li>
      <Link href={`/household/assets/${a.id}`} className="flex flex-col gap-1 rounded-2xl bg-surface p-4 active:bg-surface-sunken">
        <span className="font-medium">{a.name}</span>
        <span className="text-xs text-muted">
          {assetCategoryLabel(a.category)} · {a.location === "private_room" ? "in a room" : locationLabel(a.location)} · {assetStatusLabel(a.status)}
        </span>
        <span className="text-xs text-muted">{owners}</span>
      </Link>
    </li>
  );
}
