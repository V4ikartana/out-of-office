import Link from "next/link";
import { Suspense } from "react";
import { PageHeader } from "@/components/shell/page";
import {
  GROCERY_CATEGORIES,
  quantityLabel,
  type GroceryStatus,
} from "@/domain/groceries";
import { requireMember } from "@/server/auth";
import { householdResidents } from "@/server/finance/queries";
import { groceryItems, type GroceryRow } from "@/server/household/queries";
import { flags } from "@/lib/flags";
import { moveGrocery, restockPantry } from "./actions";
import { AddGroceryForm } from "./add-form";

export const metadata = { title: "Groceries" };

const ERRORS: Record<string, string> = {
  linked:
    "That item is on a posted expense. Reverse the expense first, then you can put it back.",
  old: "That was removed more than 7 days ago. Add it again instead.",
  nopantry: "There's no pantry item with that name and unit. Add it on the pantry page first.",
  restocked: "That's already been added to the pantry.",
  failed: "That didn't work. Nothing changed; reload and try again.",
  form: "That didn't work. Reload and try again.",
};

export default function GroceriesPage({
  searchParams,
}: PageProps<"/household/groceries">) {
  return (
    <>
      <PageHeader label={{ plain: "Groceries", fun: "Resource provisioning" }}>
        <p className="text-muted">
          One shared list. Nobody gets a notification every time someone adds
          milk.
        </p>
      </PageHeader>
      <AddGroceryForm />
      <Suspense
        fallback={
          <div
            className="h-64 shimmer rounded-3xl bg-surface-sunken"
            aria-label="Loading"
          />
        }
      >
        <GroceryList searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function GroceryList({
  searchParams,
}: {
  searchParams: PageProps<"/household/groceries">["searchParams"];
}) {
  const [query, me] = await Promise.all([searchParams, requireMember()]);
  const [items, residents] = await Promise.all([
    groceryItems(me.householdId),
    householdResidents(me.householdId),
  ]);
  const nameOf = (id: string | null) =>
    id
      ? (residents.find((r) => r.userId === id)?.displayName ??
        "Former resident")
      : "";
  const by = (s: GroceryStatus) => items.filter((i) => i.status === s);
  const needed = by("needed");
  const inCart = by("in_cart");
  const pantryOn = flags.pantry();
  const bought = by("bought").sort((a, b) =>
    (a.boughtAt ?? "") < (b.boughtAt ?? "") ? 1 : -1,
  );
  const removed = by("removed");
  const error =
    typeof query.error === "string" ? ERRORS[query.error] : undefined;
  const justRemoved =
    typeof query.removed === "string"
      ? removed.find((i) => i.id === query.removed)
      : undefined;

  return (
    <>
      {error ? (
        <p role="alert" className="rounded-2xl bg-warning-soft p-4 text-sm">
          {error}
        </p>
      ) : null}
      {typeof query.added === "string" ? (
        <p role="status" className="rounded-2xl bg-accent-soft p-4 text-sm">
          {query.added === "0" ? "Those were all on the list already." : `Added ${Number(query.added) || 0} to the list as needed.`}
        </p>
      ) : null}
      {justRemoved ? (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-2xl bg-surface p-4 text-sm"
        >
          <span>Removed {justRemoved.name}.</span>
          <MoveButton item={justRemoved} to="needed" label="Undo" strong />
        </div>
      ) : null}

      <section aria-labelledby="needed-title" className="flex flex-col gap-3">
        <h2 id="needed-title" className="font-semibold">
          Needed <span className="text-muted">({needed.length})</span>
        </h2>
        {needed.length === 0 ? (
          <p className="text-sm text-muted">
            Nothing needed. Suspicious, but fine.
          </p>
        ) : null}
        {GROCERY_CATEGORIES.map((c) => {
          const inSection = needed.filter((i) => i.category === c.category);
          if (!inSection.length) return null;
          return (
            <div key={c.category} className="flex flex-col gap-2">
              <h3 className="text-xs font-semibold tracking-wide text-muted uppercase">
                {c.label}
              </h3>
              <ul className="flex flex-col gap-2">
                {inSection.map((i) => (
                  <ItemRow key={i.id} item={i}>
                    <MoveButton item={i} to="in_cart" label="In cart" />
                    <MoveButton item={i} to="bought" label="Bought" strong />
                    <MoveButton item={i} to="removed" label="Remove" muted />
                  </ItemRow>
                ))}
              </ul>
            </div>
          );
        })}
      </section>

      {inCart.length ? (
        <section aria-labelledby="cart-title" className="flex flex-col gap-2">
          <h2 id="cart-title" className="font-semibold">
            In cart <span className="text-muted">({inCart.length})</span>
          </h2>
          <ul className="flex flex-col gap-2">
            {inCart.map((i) => (
              <ItemRow key={i.id} item={i}>
                <MoveButton item={i} to="bought" label="Bought" strong />
                <MoveButton item={i} to="needed" label="Not yet" />
                <MoveButton item={i} to="removed" label="Remove" muted />
              </ItemRow>
            ))}
          </ul>
        </section>
      ) : null}

      {bought.length ? (
        <section aria-labelledby="bought-title" className="flex flex-col gap-2">
          <h2 id="bought-title" className="font-semibold">
            Bought in the last 7 days
          </h2>
          {/* Ticked items go to the expense form as ?groceries=id&groceries=id (a plain GET form; the
              checkboxes join it through the form attribute so each row's own Undo form isn't nested). */}
          <div className="flex flex-col gap-2">
            <ul className="flex flex-col gap-2">
              {bought.map((i) => (
                <li
                  key={i.id}
                  className="flex items-center gap-3 rounded-2xl bg-surface p-3"
                >
                  {!i.expenseId && !i.private ? (
                    <input
                      type="checkbox"
                      form="grocery-expense"
                      name="groceries"
                      value={i.id}
                      aria-label={`Include ${i.name} in an expense`}
                      className="size-5 shrink-0"
                    />
                  ) : (
                    <span className="size-5 shrink-0" aria-hidden="true" />
                  )}
                  <span className="flex-1">
                    <span className="block">
                      {i.name}{" "}
                      <span className="text-muted">
                        · {quantityLabel(i.quantity, i.unit)}
                      </span>
                      {i.private ? (
                        <span className="text-muted"> · only you</span>
                      ) : null}
                    </span>
                    <span className="block text-xs text-muted">
                      {i.purchaserId
                        ? `Bought by ${nameOf(i.purchaserId)}`
                        : "Bought"}
                      {i.expenseId ? (
                        <>
                          {" · "}
                          <Link
                            href={`/finance/expenses/${i.expenseId}`}
                            className="underline"
                          >
                            on an expense
                          </Link>
                        </>
                      ) : null}
                    </span>
                  </span>
                  {pantryOn && !i.private && !i.pantryRestocked ? (
                    <form action={restockPantry}>
                      <input type="hidden" name="itemId" value={i.id} />
                      <button className="min-h-11 px-2 text-sm underline">
                        Add to pantry
                      </button>
                    </form>
                  ) : null}
                  {!i.expenseId ? (
                    <MoveButton item={i} to="in_cart" label="Undo" muted />
                  ) : null}
                </li>
              ))}
            </ul>
            {bought.some((i) => !i.expenseId && !i.private) ? (
              <form
                id="grocery-expense"
                action="/finance/expenses/new"
                method="get"
              >
                <button
                  type="submit"
                  className="h-12 w-full rounded-xl border border-line-strong font-semibold"
                >
                  Create an expense from ticked items
                </button>
              </form>
            ) : null}
          </div>
        </section>
      ) : null}

      {removed.length ? (
        <details className="text-sm">
          <summary className="min-h-11 cursor-pointer content-center text-muted">
            Removed in the last 7 days ({removed.length})
          </summary>
          <ul className="mt-2 flex flex-col gap-2">
            {removed.map((i) => (
              <ItemRow key={i.id} item={i}>
                <MoveButton item={i} to="needed" label="Put back" />
              </ItemRow>
            ))}
          </ul>
        </details>
      ) : null}
    </>
  );
}

function ItemRow({
  item,
  children,
}: {
  item: GroceryRow;
  children: React.ReactNode;
}) {
  return (
    <li className="flex flex-col gap-2 rounded-2xl bg-surface p-3">
      <span>
        {item.name}{" "}
        <span className="text-muted">
          · {quantityLabel(item.quantity, item.unit)}
        </span>
        {item.private ? <span className="text-muted"> · only you</span> : null}
        {item.note ? (
          <span className="block text-xs text-muted">{item.note}</span>
        ) : null}
      </span>
      <span className="flex flex-wrap gap-2">{children}</span>
    </li>
  );
}

function MoveButton({
  item,
  to,
  label,
  strong,
  muted,
}: {
  item: GroceryRow;
  to: GroceryStatus;
  label: string;
  strong?: boolean;
  muted?: boolean;
}) {
  return (
    <form action={moveGrocery}>
      <input type="hidden" name="itemId" value={item.id} />
      <input type="hidden" name="to" value={to} />
      <button
        type="submit"
        aria-label={`${label}: ${item.name}`}
        className={`min-h-11 rounded-full px-4 text-sm ${strong ? "bg-inverse font-semibold text-inverse-ink" : muted ? "text-muted underline" : "border border-line-strong"}`}
      >
        {label}
      </button>
    </form>
  );
}
