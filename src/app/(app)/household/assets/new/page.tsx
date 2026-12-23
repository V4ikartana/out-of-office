import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageHeader } from "@/components/shell/page";
import { istToday } from "@/lib/dates";
import { flags } from "@/lib/flags";
import { requireMember } from "@/server/auth";
import { activeResidents, expenseDetail, householdResidents } from "@/server/finance/queries";
import { ownerPercentsFromSplit } from "@/domain/assets";
import { formatPaise } from "@/domain/finance";
import { Banner, Loading, primaryButton } from "@/app/(app)/finance/rent/ui";
import { addAsset } from "../actions";
import { ASSET_ERRORS, DetailFields, OwnerFields } from "../fields";

export const metadata = { title: "Add an asset" };

export default function NewAssetPage(props: PageProps<"/household/assets/new">) {
  if (!flags.assets()) notFound();
  return (
    <>
      <PageHeader label={{ plain: "Add an asset" }}>
        <p className="text-muted">
          If you name anyone else as an owner, it waits until they agree. Nobody&apos;s things are signed over for them.
        </p>
      </PageHeader>
      <Suspense fallback={<Loading tall />}>
        <NewAsset searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

async function NewAsset({ searchParams }: { searchParams: PageProps<"/household/assets/new">["searchParams"] }) {
  const me = await requireMember();
  const sp = await searchParams;
  const residents = activeResidents(await householdResidents(me.householdId));
  const error = typeof sp.error === "string" ? ASSET_ERRORS[sp.error] : undefined;
  const today = istToday(new Date());
  // "Add it to the asset register" on an expense (D-072): details and shares start from that expense.
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const x = typeof sp.expense === "string" && UUID.test(sp.expense) ? await expenseDetail(me.householdId, sp.expense) : null;
  const from = x && x.status === "posted" ? x : null;
  const active = new Set(residents.map((r) => r.userId));
  const split = from ? ownerPercentsFromSplit(from.shares.filter((s) => active.has(s.userId)), from.id) : {};
  return (
    <form action={addAsset} className="flex flex-col gap-4">
      {error ? <Banner tone="warn">{error}</Banner> : null}
      {from ? (
        <p className="rounded-2xl bg-accent-soft p-4 text-sm">
          From the expense &quot;{from.title}&quot; ({formatPaise(from.totalPaise)}). Owners start at each person&apos;s share of
          that cost; change them if you agreed otherwise. Anyone named other than you still has to agree.
          <input type="hidden" name="expenseId" value={from.id} />
        </p>
      ) : null}
      <DetailFields
        today={today}
        d={{
          name: from?.title ?? "",
          category: "appliance",
          cost: from ? (from.totalPaise / 100).toFixed(2) : "",
          purchaseDate: from?.expenseDate ?? "",
          warrantyUntil: "",
          condition: from ? "new" : "good",
          location: "living_room",
          notes: "",
        }}
      />
      <OwnerFields
        residents={residents.map((r) => ({ userId: r.userId, name: r.userId === me.userId ? "You" : r.displayName }))}
        shares={from && Object.keys(split).length ? split : { [me.userId]: "100" }}
      />
      <button className={primaryButton}>Add it</button>
    </form>
  );
}
