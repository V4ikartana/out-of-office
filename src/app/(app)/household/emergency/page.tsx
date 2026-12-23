import { Suspense } from "react";
import { PageHeader } from "@/components/shell/page";
import { EMERGENCY_BANNER, EMERGENCY_NUMBERS } from "@/domain/repairs";
import { Loading } from "@/app/(app)/finance/rent/ui";
import { ContactsSection } from "./contacts";

export const metadata = { title: "Emergency numbers" };


/** Always available, whatever flags say (A-12). Plain wording only: no humour here. */
export default function EmergencyPage(props: PageProps<"/household/emergency">) {
  return (
    <>
      <PageHeader label={{ plain: "Emergency numbers" }}>
        <p className="font-semibold">{EMERGENCY_BANNER}</p>
      </PageHeader>
      <section aria-labelledby="national" className="flex flex-col gap-2">
        <h2 id="national" className="font-semibold">
          National numbers (India)
        </h2>
        <ul className="flex flex-col gap-2">
          {EMERGENCY_NUMBERS.map((n, i) => (
            <li key={n.number}>
              <a
                href={`tel:${n.number}`}
                className={`flex min-h-14 items-center justify-between rounded-2xl p-4 ${i === 0 ? "bg-danger text-inverse-ink" : "bg-surface"}`}
              >
                <span className="font-medium">{n.label}</span>
                <span className="text-lg font-semibold tabular-nums">Call {n.number}</span>
              </a>
            </li>
          ))}
        </ul>
      </section>
      <Suspense fallback={<Loading />}>
        <Contacts searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

async function Contacts({ searchParams }: { searchParams: PageProps<"/household/emergency">["searchParams"] }) {
  return <ContactsSection sp={await searchParams} back="/household/emergency" />;
}
