import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageHeader } from "@/components/shell/page";
import { flags } from "@/lib/flags";
import { Loading } from "@/app/(app)/finance/rent/ui";
import { ContactsSection } from "../../emergency/contacts";

export const metadata = { title: "Service contacts" };

/** FSD §6.9 `/household/vault/contacts`: the same list as the emergency page, with editing. */
export default function VaultContactsPage(props: PageProps<"/household/vault/contacts">) {
  if (!flags.vault()) notFound();
  return (
    <>
      <PageHeader label={{ plain: "Service contacts" }}>
        <p className="text-muted">
          Plumber, electrician, building desk, landlord. Everyone in the flat sees the same list. The{" "}
          <Link href="/household/emergency" className="underline">
            emergency page
          </Link>{" "}
          shows it too.
        </p>
      </PageHeader>
      <Suspense fallback={<Loading />}>
        <Body searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

async function Body({ searchParams }: { searchParams: PageProps<"/household/vault/contacts">["searchParams"] }) {
  return <ContactsSection sp={await searchParams} back="/household/vault/contacts" editable />;
}
