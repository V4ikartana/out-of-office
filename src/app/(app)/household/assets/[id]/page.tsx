import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageHeader } from "@/components/shell/page";
import {
  DISPOSITIONS,
  assetCategoryLabel,
  assetStatusLabel,
  conditionLabel,
  dispositionLabel,
  formatShare,
  locationLabel,
  warrantyEndingSoon,
} from "@/domain/assets";
import { formatPaise } from "@/domain/finance";
import { formatBusinessDate, istToday } from "@/lib/dates";
import { flags } from "@/lib/flags";
import { requireMember } from "@/server/auth";
import { activeResidents, householdResidents } from "@/server/finance/queries";
import { decisions } from "@/server/governance";
import { householdAssets } from "@/server/household/assets";
import { vaultDocuments } from "@/server/household/vault";
import { Banner, Loading, inputClass, primaryButton, secondaryButton } from "@/app/(app)/finance/rent/ui";
import { proposeDisposal, proposeOwners, saveAssetDetails, setWarrantyDoc } from "../actions";
import { ASSET_ERRORS, DetailFields, OwnerFields } from "../fields";

export const metadata = { title: "Asset" };

export default function AssetPage(props: PageProps<"/household/assets/[id]">) {
  if (!flags.assets()) notFound();
  return (
    <>
      <Link href="/household/assets" className="min-h-11 content-center text-sm text-muted">
        ← Assets
      </Link>
      <Suspense fallback={<Loading tall />}>
        <AssetView params={props.params} searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

async function AssetView({
  params,
  searchParams,
}: {
  params: PageProps<"/household/assets/[id]">["params"];
  searchParams: PageProps<"/household/assets/[id]">["searchParams"];
}) {
  const me = await requireMember();
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const [assets, residents, all, docs] = await Promise.all([
    householdAssets(me.householdId),
    householdResidents(me.householdId),
    decisions(me.householdId),
    flags.vault() ? vaultDocuments(me.householdId) : Promise.resolve([]),
  ]);
  // Only documents everyone can open can hold a warranty (D-072); warranties folder first.
  const choosable = docs
    .filter((d) => d.scope === "household" && !d.archivedAt && d.versions.length)
    .sort((x, y) => Number(y.folder === "warranties") - Number(x.folder === "warranties") || x.title.localeCompare(y.title));
  const a = assets.find((x) => x.id === id);
  if (!a) notFound();
  const today = istToday(new Date());
  const nameOf = (uid: string | null) =>
    uid === me.userId ? "you" : (residents.find((r) => r.userId === uid)?.displayName ?? "a former resident");
  const current = activeResidents(residents).map((r) => ({ userId: r.userId, name: r.userId === me.userId ? "You" : r.displayName }));
  const live = a.status === "active" || a.status === "for_replacement";
  const open = all.find((d) => d.kind === "asset_change" && d.status === "open" && d.payload.asset_id === a.id);
  const error = typeof sp.error === "string" ? ASSET_ERRORS[sp.error] : undefined;
  const rupees = (p: number | null) => (p === null ? "" : (p / 100).toFixed(2));
  return (
    <>
      <PageHeader label={{ plain: a.name }}>
        <p className="text-muted">
          {assetCategoryLabel(a.category)} · {assetStatusLabel(a.status)}
        </p>
      </PageHeader>
      {sp.added ? <Banner>Added to the register.</Banner> : null}
      {sp.pending ? <Banner>Added. It shows no owners until everyone you named agrees.</Banner> : null}
      {sp.saved ? <Banner>Saved.</Banner> : null}
      {error ? <Banner tone="warn">{error}</Banner> : null}
      {open ? (
        <Link href={`/household/decisions/${open.id}`} className="block rounded-3xl bg-accent-soft p-5">
          <p className="font-semibold">A change is waiting for the owners</p>
          <p className="text-sm">{open.title} →</p>
        </Link>
      ) : null}

      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 card rounded-3xl p-4 text-sm">
        <dt className="text-muted">Owners</dt>
        <dd>
          {a.owners.length === 0
            ? "Not agreed yet"
            : a.owners.map((o) => `${nameOf(o.userId)} ${a.owners.length > 1 ? formatShare(o.shareBp) : ""}`.trim()).join(", ")}
        </dd>
        <dt className="text-muted">Where</dt>
        <dd>{locationLabel(a.location)}</dd>
        <dt className="text-muted">Condition</dt>
        <dd>{conditionLabel(a.condition)}</dd>
        {a.costPaise !== null ? (
          <>
            <dt className="text-muted">Price</dt>
            <dd>
              {formatPaise(a.costPaise)}
              {a.purchaseDate ? `, ${formatBusinessDate(a.purchaseDate)}` : ""}
            </dd>
          </>
        ) : null}
        {a.warrantyUntil ? (
          <>
            <dt className="text-muted">Warranty</dt>
            <dd>
              until {formatBusinessDate(a.warrantyUntil)}
              {warrantyEndingSoon(a.warrantyUntil, today) ? " (ending soon)" : a.warrantyUntil < today ? " (ended)" : ""}
            </dd>
          </>
        ) : null}
        {a.sourceExpenseId ? (
          <>
            <dt className="text-muted">Bought on</dt>
            <dd>
              <Link href={`/finance/expenses/${a.sourceExpenseId}`} className="underline">
                the shared expense
              </Link>
            </dd>
          </>
        ) : null}
        {a.warrantyDocId ? (
          <>
            <dt className="text-muted">Warranty card</dt>
            <dd>
              <Link href={`/household/vault/${a.warrantyDocId}`} className="underline">
                {docs.find((d) => d.id === a.warrantyDocId)?.title ?? "In the vault"}
              </Link>
            </dd>
          </>
        ) : null}
        {a.notes ? (
          <>
            <dt className="text-muted">Notes</dt>
            <dd>{a.notes}</dd>
          </>
        ) : null}
        {a.dispositionType ? (
          <>
            <dt className="text-muted">What happened</dt>
            <dd>
              {dispositionLabel(a.dispositionType)}, {formatBusinessDate(a.dispositionDate!)}
              {a.proceedsPaise ? ` for ${formatPaise(a.proceedsPaise)}, held by ${nameOf(a.proceedsHolder)}` : ""}
            </dd>
          </>
        ) : null}
      </dl>

      {live ? (
        <>
          <details id="details" className="card rounded-3xl p-4">
            <summary className="min-h-11 cursor-pointer content-center font-semibold">Edit details</summary>
            <form action={saveAssetDetails} className="mt-3 flex flex-col gap-3">
              <input type="hidden" name="assetId" value={a.id} />
              <DetailFields
                today={today}
                d={{
                  name: a.name,
                  category: a.category,
                  cost: rupees(a.costPaise),
                  purchaseDate: a.purchaseDate ?? "",
                  warrantyUntil: a.warrantyUntil ?? "",
                  condition: a.condition,
                  location: a.location,
                  notes: a.notes ?? "",
                }}
              />
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="status" value="for_replacement" defaultChecked={a.status === "for_replacement"} className="size-5" />
                Due for replacing
              </label>
              <button className={primaryButton}>Save details</button>
            </form>
          </details>

          {flags.vault() ? (
            <details id="warranty" className="card rounded-3xl p-4">
              <summary className="min-h-11 cursor-pointer content-center font-semibold">Warranty document</summary>
              {choosable.length ? (
                <form action={setWarrantyDoc} className="mt-3 flex flex-col gap-3">
                  <input type="hidden" name="assetId" value={a.id} />
                  <label className="flex flex-col gap-1 text-sm">
                    A document everyone in the household can open
                    <select name="docId" defaultValue={a.warrantyDocId ?? ""} className={inputClass}>
                      <option value="">None</option>
                      {choosable.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.title}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button className={secondaryButton}>Save</button>
                </form>
              ) : (
                <p className="mt-2 text-sm text-muted">No household-wide documents yet.</p>
              )}
              <Link href="/household/vault/new?folder=warranties" className="mt-2 flex min-h-11 items-center text-sm underline">
                Upload the warranty card to the vault
              </Link>
              <p className="text-xs text-muted">Owners get a note 30 days before the warranty date above.</p>
            </details>
          ) : null}

          {!open ? (
            <>
              <details id="owners" className="card rounded-3xl p-4">
                <summary className="min-h-11 cursor-pointer content-center font-semibold">Propose a change of owners</summary>
                <p className="mt-2 text-sm text-muted">Every current owner and every new owner must agree before it changes.</p>
                <form action={proposeOwners} className="mt-3 flex flex-col gap-3">
                  <input type="hidden" name="assetId" value={a.id} />
                  <OwnerFields
                    residents={current}
                    shares={Object.fromEntries(a.owners.map((o) => [o.userId, (o.shareBp / 100).toString()]))}
                  />
                  <button className={secondaryButton}>Propose</button>
                </form>
              </details>

              {a.owners.length ? (
                <details id="retire" className="card rounded-3xl p-4">
                  <summary className="min-h-11 cursor-pointer content-center font-semibold">It&apos;s been sold or is gone</summary>
                  <p className="mt-2 text-sm text-muted">
                    Every owner must agree. Sale money is split by ownership share, and whoever holds it owes the others
                    their part in the balances.
                  </p>
                  <form action={proposeDisposal} className="mt-3 flex flex-col gap-3">
                    <input type="hidden" name="assetId" value={a.id} />
                    <label className="flex flex-col gap-1 text-sm">
                      What happened
                      <select name="type" className={inputClass} defaultValue="sold">
                        {DISPOSITIONS.map((d) => (
                          <option key={d.type} value={d.type}>
                            {d.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="flex flex-col gap-1 text-sm">
                      When
                      <input type="date" name="date" max={today} defaultValue={today} className={inputClass} />
                    </label>
                    <label className="flex flex-col gap-1 text-sm">
                      Sold for (only if sold)
                      <input name="proceeds" inputMode="decimal" maxLength={15} className={inputClass} placeholder="₹" />
                    </label>
                    <label className="flex flex-col gap-1 text-sm">
                      Who has the money (only if sold)
                      <select name="holderId" className={inputClass} defaultValue={me.userId}>
                        {current.map((r) => (
                          <option key={r.userId} value={r.userId}>
                            {r.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button className={secondaryButton}>Propose</button>
                  </form>
                </details>
              ) : null}
            </>
          ) : null}
        </>
      ) : null}
    </>
  );
}
