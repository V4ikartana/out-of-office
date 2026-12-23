import Link from "next/link";
import { EmptyNote } from "@/components/fun/bits";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageHeader } from "@/components/shell/page";
import { GROCERY_UNITS, quantityLabel } from "@/domain/groceries";
import { PANTRY_LOCATIONS, PANTRY_STATUS_LABELS, expiringSoon, pantryStatus } from "@/domain/pantry";
import { formatBusinessDate, istToday } from "@/lib/dates";
import { flags } from "@/lib/flags";
import { requireMember } from "@/server/auth";
import { pantryItems, type PantryRow } from "@/server/household/pantry";
import { Banner, Loading, inputClass, primaryButton, secondaryButton } from "@/app/(app)/finance/rent/ui";
import { pantryStep, savePantryItem } from "./actions";

export const metadata = { title: "Pantry" };

const ERRORS: Record<string, string> = {
  name: "Give it a name, up to 80 characters.",
  quantity: "Enter how much is left: 0 or more, up to 9999.",
  unit: "Choose a unit.",
  lowThreshold: "Enter a number for 'running low at', or leave it blank.",
  expiryDate: "Enter an expiry date from today onwards.",
  location: "Choose where it's kept.",
  duplicate: "That's already in the pantry with the same unit.",
  failed: "That didn't save. Please try again.",
};
const locationLabel = (l: string) => PANTRY_LOCATIONS.find((x) => x.location === l)?.label ?? "Other";

export default function PantryPage(props: PageProps<"/household/pantry">) {
  if (!flags.pantry()) notFound();
  return (
    <>
      <Link href="/household" className="min-h-11 content-center text-sm text-muted">
        ← Household
      </Link>
      <PageHeader label={{ plain: "Pantry", fun: "Inventory Management (loosely)" }}>
        <p className="text-muted">
          Optional: track only what&apos;s worth tracking. Running low suggests a grocery item; it never adds one by itself.
        </p>
      </PageHeader>
      <Suspense fallback={<Loading tall />}>
        <Pantry searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

async function Pantry({ searchParams }: { searchParams: PageProps<"/household/pantry">["searchParams"] }) {
  const me = await requireMember();
  const [sp, items] = await Promise.all([searchParams, pantryItems(me.householdId)]);
  const today = istToday(new Date());
  const error = typeof sp.error === "string" ? (ERRORS[sp.error] ?? ERRORS.failed) : undefined;
  const live = items.filter((i) => !i.archived);
  const archived = items.filter((i) => i.archived);
  const expiring = live.filter((i) => expiringSoon(i.expiryDate, today));
  return (
    <>
      {sp.saved ? <Banner>Saved.</Banner> : null}
      {sp.listed ? <Banner>On the grocery list.</Banner> : null}
      {sp.restocked ? <Banner>Added to the pantry.</Banner> : null}
      {error ? <Banner tone="warn">{error}</Banner> : null}
      {expiring.length ? (
        <p className="rounded-3xl bg-warning-soft p-4 text-sm">
          {expiring.length === 1 ? "1 item expires" : `${expiring.length} items expire`} within two days or already has:{" "}
          {expiring.map((i) => i.name).join(", ")}.
        </p>
      ) : null}
      {live.length === 0 ? <EmptyNote emoji="🥫" title="Nothing tracked yet." joke="That&apos;s allowed. Inventory audits are optional here." /> : null}
      <ul className="flex flex-col gap-2">
        {live.map((i) => (
          <Item key={i.id} i={i} today={today} />
        ))}
      </ul>

      <details className="card rounded-3xl p-4">
        <summary className="min-h-11 cursor-pointer content-center font-semibold">Track something</summary>
        <ItemForm />
      </details>

      {archived.length ? (
        <details>
          <summary className="min-h-11 cursor-pointer content-center text-sm text-muted">Archived ({archived.length})</summary>
          <ul className="flex flex-col gap-1 text-sm">
            {archived.map((i) => (
              <li key={i.id} className="flex items-center justify-between">
                <span>{i.name}</span>
                <form action={pantryStep}>
                  <input type="hidden" name="itemId" value={i.id} />
                  <button name="op" value="restore" className="min-h-11 px-2 underline">
                    Restore
                  </button>
                </form>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      <p className="text-xs text-muted">
        Expiry reminders as notifications aren&apos;t switched on yet; expiring items show here.
      </p>
    </>
  );
}

function Item({ i, today }: { i: PantryRow; today: string }) {
  const status = pantryStatus(i);
  const tone = status === "out" ? "bg-danger text-inverse-ink" : status === "low" ? "bg-warning-soft" : "bg-surface-sunken";
  return (
    <li className="flex flex-col gap-2 rounded-2xl bg-surface p-4">
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-medium">{i.name}</span>
        <span className={`rounded-full px-2 py-0.5 text-xs ${tone}`}>{PANTRY_STATUS_LABELS[status]}</span>
      </div>
      <span className="text-sm text-muted">
        {quantityLabel(i.quantity, i.unit)} · {locationLabel(i.location)}
        {i.lowThreshold !== null ? ` · low at ${quantityLabel(i.lowThreshold, i.unit)}` : ""}
        {i.expiryDate ? ` · ${expiringSoon(i.expiryDate, today) ? "expires" : "use by"} ${formatBusinessDate(i.expiryDate)}` : ""}
      </span>
      <form action={pantryStep} className="flex flex-wrap gap-2">
        <input type="hidden" name="itemId" value={i.id} />
        <button name="op" value="minus" className="size-11 rounded-xl border border-line-strong" aria-label={`One less ${i.name}`}>
          −
        </button>
        <button name="op" value="plus" className="size-11 rounded-xl border border-line-strong" aria-label={`One more ${i.name}`}>
          +
        </button>
        {status === "low" || status === "out" ? (
          <button name="op" value="groceries" className="min-h-11 rounded-xl bg-accent-soft px-3 text-sm font-semibold">
            Add to groceries
          </button>
        ) : null}
        <button name="op" value="archive" className="min-h-11 px-2 text-sm text-muted underline">
          Archive
        </button>
      </form>
      <details>
        <summary className="min-h-11 cursor-pointer content-center text-sm">Edit</summary>
        <ItemForm i={i} />
      </details>
    </li>
  );
}

function ItemForm({ i }: { i?: PantryRow }) {
  return (
    <form action={savePantryItem} className="mt-3 flex flex-col gap-3">
      {i ? <input type="hidden" name="itemId" value={i.id} /> : null}
      <label className="flex flex-col gap-1 text-sm">
        Name
        <input name="name" required maxLength={80} defaultValue={i?.name} className={inputClass} />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="flex flex-col gap-1 text-sm">
          How much is left
          <input name="quantity" inputMode="decimal" maxLength={9} defaultValue={i?.quantity.replace(/\.?0+$/, "") ?? "1"} className={inputClass} />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Unit
          <select name="unit" defaultValue={i?.unit ?? "pcs"} className={inputClass}>
            {GROCERY_UNITS.map((u) => (
              <option key={u.unit} value={u.unit}>
                {u.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Running low at (optional)
          <input name="lowThreshold" inputMode="decimal" maxLength={9} defaultValue={i?.lowThreshold?.replace(/\.?0+$/, "") ?? ""} className={inputClass} />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Expires (optional)
          <input name="expiryDate" type="date" defaultValue={i?.expiryDate ?? ""} className={inputClass} />
        </label>
      </div>
      <label className="flex flex-col gap-1 text-sm">
        Kept in
        <select name="location" defaultValue={i?.location ?? "kitchen"} className={inputClass}>
          {PANTRY_LOCATIONS.map((l) => (
            <option key={l.location} value={l.location}>
              {l.label}
            </option>
          ))}
        </select>
      </label>
      <button className={i ? secondaryButton : primaryButton}>{i ? "Save changes" : "Add to pantry"}</button>
    </form>
  );
}
