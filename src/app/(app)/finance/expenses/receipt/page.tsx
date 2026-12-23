import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageHeader } from "@/components/shell/page";
import { istToday } from "@/lib/dates";
import { flags } from "@/lib/flags";
import { requireMember } from "@/server/auth";
import { aiConfig } from "@/server/ai/config";
import { internStatus } from "@/server/ai/gateway";
import { activeResidents, householdResidents } from "@/server/finance/queries";
import { Loading } from "@/app/(app)/finance/rent/ui";
import { ReceiptReader } from "./reader";

export const metadata = { title: "Read a receipt" };

export default function ReceiptPage() {
  if (!flags.aiReceipts()) notFound();
  return (
    <>
      <Link href="/finance/expenses/new" className="min-h-11 content-center text-sm text-muted">
        ← Add expense by hand
      </Link>
      <PageHeader label={{ plain: "Read a receipt", fun: "Outsourced Data Entry" }}>
        <p className="text-muted">
          The Intern reads the photo and fills in the expense form. Nothing is saved until you check it and tap Save.
        </p>
      </PageHeader>
      <Suspense fallback={<Loading tall />}>
        <Reader />
      </Suspense>
    </>
  );
}

async function Reader() {
  const me = await requireMember();
  const cfg = aiConfig();
  if (cfg.provider === "disabled")
    return <Notice>Receipt reading isn&apos;t available here: {cfg.offReason} You can still add the expense by hand.</Notice>;
  const status = await internStatus(me);
  if (!status.enabled || !status.mine)
    return (
      <Notice>
        Receipt reading uses the Intern, and it needs everyone&apos;s agreement plus your own before anything is sent.{" "}
        <Link href="/intern" className="underline">
          Set up the Intern
        </Link>
        , or add the expense by hand.
      </Notice>
    );
  const residents = activeResidents(await householdResidents(me.householdId));
  if (residents.length < 2) return <Notice>A shared expense needs at least two residents.</Notice>;
  return (
    <ReceiptReader
      formId={crypto.randomUUID()}
      residents={residents.map((r) => ({ userId: r.userId, displayName: r.displayName }))}
      meId={me.userId}
      today={istToday(new Date())}
    />
  );
}

function Notice({ children }: { children: React.ReactNode }) {
  return <p className="rounded-3xl border border-dashed border-line-strong p-5 text-sm">{children}</p>;
}
