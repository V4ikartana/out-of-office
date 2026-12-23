import Link from "next/link";
import { Suspense } from "react";
import { PageHeader } from "@/components/shell/page";
import { EXPORT_DATASETS } from "@/domain/finance";
import { isMonth } from "@/lib/dates";

export const metadata = { title: "Export" };

export default function ExportPage({
  searchParams,
}: PageProps<"/finance/export">) {
  return (
    <>
      <PageHeader label={{ plain: "Export", fun: "Audit-ready deliverables" }}>
        <Link
          href="/finance"
          className="min-h-11 content-center text-sm text-muted underline"
        >
          ← Money
        </Link>
      </PageHeader>
      <p className="text-sm text-muted">
        CSV files that open in Excel, Numbers or Google Sheets. Amounts come as
        rupees and as exact paise; times are IST. Files are made when you tap
        and aren&apos;t kept anywhere.
      </p>
      <Suspense
        fallback={
          <div
            className="h-64 shimmer rounded-3xl bg-surface-sunken"
            aria-label="Loading"
          />
        }
      >
        <Downloads searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Downloads({
  searchParams,
}: {
  searchParams: PageProps<"/finance/export">["searchParams"];
}) {
  const params = await searchParams;
  const raw = typeof params.month === "string" ? params.month : "";
  const month = isMonth(raw) ? raw : null;
  const suffix = month ? `&month=${month}` : "";
  return (
    <>
      <form
        method="get"
        action="/finance/export"
        className="flex items-end gap-3 card rounded-3xl p-4"
      >
        <label className="flex flex-1 flex-col gap-2">
          <span className="text-sm font-medium">One month only (optional)</span>
          <input
            name="month"
            type="month"
            defaultValue={month ?? ""}
            className="h-12 w-full rounded-xl border border-line-strong bg-surface-sunken px-4 text-base outline-none focus-visible:ring-2 focus-visible:ring-focus"
          />
        </label>
        <button
          type="submit"
          className="h-12 rounded-xl bg-inverse px-5 font-semibold text-inverse-ink"
        >
          Set
        </button>
      </form>
      <p className="text-sm" role="status">
        {month
          ? `Downloads cover ${month} only.`
          : "Downloads cover everything so far."}
      </p>
      <ul className="flex flex-col divide-y divide-line overflow-hidden card rounded-3xl">
        {EXPORT_DATASETS.map((d) => (
          <li key={d.dataset}>
            {/* A plain link, not <Link>: route handlers aren't pages (Next 16 docs). */}
            <a
              href={`/api/finance/export?dataset=${d.dataset}${suffix}`}
              className="flex min-h-16 items-center justify-between gap-3 px-4 py-3 active:bg-surface-sunken"
            >
              <span>
                <span className="block font-medium">{d.label}</span>
                <span className="block text-xs text-muted">{d.hint}</span>
              </span>
              <span className="text-sm font-semibold">CSV ↓</span>
            </a>
          </li>
        ))}
      </ul>
    </>
  );
}
