import Link from "next/link";
import { Suspense } from "react";
import { PageHeader } from "@/components/shell/page";
import { formatPaise, paymentMethodLabel } from "@/domain/finance";
import { requireMember } from "@/server/auth";
import { householdResidents, householdSettlements, type SettlementRow } from "@/server/finance/queries";
import { RespondForm, WithdrawForm } from "./respond";

export const metadata = { title: "Payments" };

const STATUS_LABEL: Record<SettlementRow["status"], string> = {
  recorded: "Waiting for confirmation",
  confirmed: "Confirmed",
  disputed: "Flagged",
  cancelled: "Withdrawn",
};

const BANNERS: Record<string, string> = {
  recorded: "Recorded. They'll see it here and confirm it; balances change when they do.",
  confirmed: "Confirmed. Balances are updated.",
  disputed: "Flagged. The payer can see your note and sort it out.",
  withdrawn: "Withdrawn. Nothing on the ledger changed.",
};

export default function SettlementsPage({ searchParams }: PageProps<"/finance/settlements">) {
  return (
    <>
      <PageHeader label={{ plain: "Payments", fun: "Reconciliation" }}>
        <Link href="/finance" className="min-h-11 content-center text-sm text-muted underline">
          ← Money
        </Link>
      </PageHeader>
      <Link
        href="/finance/settlements/new"
        className="flex h-12 items-center justify-center rounded-xl border border-line-strong font-semibold"
      >
        Record a payment
      </Link>
      <Suspense fallback={<div className="h-64 shimmer rounded-3xl bg-surface-sunken" aria-label="Loading" />}>
        <Settlements searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Settlements({ searchParams }: { searchParams: PageProps<"/finance/settlements">["searchParams"] }) {
  const [query, me] = await Promise.all([searchParams, requireMember()]);
  const [residents, rows] = await Promise.all([householdResidents(me.householdId), householdSettlements(me.householdId)]);
  const name = (id: string) => (id === me.userId ? "You" : (residents.find((r) => r.userId === id)?.displayName ?? "Former resident"));
  const banner = Object.keys(BANNERS).find((k) => query[k]);

  const toConfirm = rows.filter((s) => s.toUser === me.userId && (s.status === "recorded" || s.status === "disputed"));
  const myOpen = rows.filter((s) => s.fromUser === me.userId && (s.status === "recorded" || s.status === "disputed"));
  const othersOpen = rows.filter(
    (s) => s.fromUser !== me.userId && s.toUser !== me.userId && (s.status === "recorded" || s.status === "disputed"),
  );
  const history = rows.filter((s) => s.status === "confirmed" || s.status === "cancelled");

  return (
    <>
      {banner ? (
        <p role="status" className="rounded-2xl bg-accent-soft p-4 text-sm">
          {BANNERS[banner]}
        </p>
      ) : null}

      <Group title="Waiting for you to confirm" empty="Nothing to confirm.">
        {toConfirm.map((s) => (
          <Item key={s.id} s={s} name={name}>
            <RespondForm settlementId={s.id} disputed={s.status === "disputed"} />
          </Item>
        ))}
      </Group>

      <Group title="Your payments waiting on others" empty="None waiting.">
        {myOpen.map((s) => (
          <Item key={s.id} s={s} name={name}>
            <WithdrawForm settlementId={s.id} />
          </Item>
        ))}
      </Group>

      {othersOpen.length > 0 ? (
        <Group title="Between the others" empty="">
          {othersOpen.map((s) => (
            <Item key={s.id} s={s} name={name} />
          ))}
        </Group>
      ) : null}

      <Group title="History" empty="No confirmed payments yet.">
        {history.map((s) => (
          <Item key={s.id} s={s} name={name} />
        ))}
      </Group>
    </>
  );
}

function Group({ title, empty, children }: { title: string; empty: string; children: React.ReactNode[] }) {
  return (
    <section className="flex flex-col gap-3" aria-label={title}>
      <h2 className="font-semibold">{title}</h2>
      {children.length > 0 ? (
        <ul className="flex flex-col gap-3">{children}</ul>
      ) : (
        <p className="text-sm text-muted">{empty}</p>
      )}
    </section>
  );
}

function Item({ s, name, children }: { s: SettlementRow; name: (id: string) => string; children?: React.ReactNode }) {
  const dim = s.status === "cancelled";
  return (
    <li className="card rounded-3xl p-4">
      <div className="flex items-baseline justify-between gap-3">
        <span className={dim ? "line-through text-muted" : ""}>
          {name(s.fromUser)} → {name(s.toUser).replace(/^You$/, "you")}
        </span>
        <span className={`font-semibold tabular-nums ${dim ? "line-through text-muted" : ""}`}>{formatPaise(s.amountPaise)}</span>
      </div>
      <p className="mt-1 text-xs text-muted">
        {paymentMethodLabel(s.method)} · {STATUS_LABEL[s.status]}
        {s.reference ? ` · “${s.reference}”` : ""}
      </p>
      {s.status === "disputed" && s.disputeReason ? (
        <p className="mt-2 rounded-xl bg-warning-soft p-3 text-sm">Flagged: {s.disputeReason}</p>
      ) : null}
      {children}
    </li>
  );
}
