import Link from "next/link";
import { PageHeader } from "@/components/shell/page";

export const metadata = { title: "Privacy and your data" };

const row = "flex min-h-14 items-center justify-between rounded-2xl border border-line bg-surface px-4 font-medium";

/** What's shared, what's yours alone, and how to take a copy (D-056). Statements here match the code. */
export default function PrivacyPage() {
  return (
    <>
      <PageHeader label={{ plain: "Privacy and your data", fun: "Data governance" }}>
        <p className="text-muted">Who sees what, and a copy of everything that names you.</p>
      </PageHeader>
      <section className="card flex flex-col gap-2 rounded-3xl p-5">
        <h2 className="font-semibold">Shared with the household</h2>
        <p className="text-sm text-muted">
          Expenses, balances, payments, rent, bills, groceries (except private items), meal totals, guests, repairs, decisions,
          polls, movies, documents and any dates you say you&apos;re away. Everyone has the same view and the same say.
        </p>
      </section>
      <section className="card flex flex-col gap-2 rounded-3xl p-5">
        <h2 className="font-semibold">Only yours</h2>
        <p className="text-sm text-muted">
          Your Intern chats and drafts, private expenses, food preferences, notification and display settings, private grocery items, your own film
          ratings (others see only the average) and, before a poll shows results, your vote. Nothing tracks where you are, when
          you&apos;re home, or how much you do. Away dates exist only if you enter them, and are deleted the day after you&apos;re back.
        </p>
      </section>
      <section className="card flex flex-col gap-2 rounded-3xl p-5">
        <h2 className="font-semibold">Backups</h2>
        <p className="text-sm text-muted">
          One resident&apos;s computer may keep locked daily backups of everything here, private records included, in case the database
          is lost. Only someone with the recovery key and its passphrase could open one. Something you delete can stay in a locked
          backup for up to 12 months.
        </p>
      </section>
      <section className="card flex flex-col gap-3 rounded-3xl p-5">
        <h2 className="font-semibold">Download my data</h2>
        <p className="text-sm text-muted">
          One file (JSON) with every record that names you: shared ones that involve you and your private ones. Secrets like
          notification keys are left out. Nothing is kept after the download.
        </p>
        <a href="/api/profile/export" download className="press flex h-12 items-center justify-center rounded-xl bg-accent font-semibold text-accent-ink">
          Download my data
        </a>
      </section>
      <Link href="/intern" className={row}>
        Delete my Intern history <span aria-hidden="true">→</span>
      </Link>
      <Link href="/profile/food" className={row}>
        Remove my food preferences <span aria-hidden="true">→</span>
      </Link>
      <Link href="/profile/offboarding" className={row}>
        Moving out <span aria-hidden="true">→</span>
      </Link>
      <p className="text-xs text-muted">
        Money records can&apos;t be deleted: the ledger is append-only, so mistakes are corrected with a reversal everyone can see.
      </p>
    </>
  );
}
