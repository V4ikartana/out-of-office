import { Suspense } from "react";
import { WhoIsAway } from "@/components/away/cards";
import { PageHeader } from "@/components/shell/page";
import { requireMember } from "@/server/auth";
import { householdContacts } from "@/server/household/repairs";
import { Banner, Loading } from "@/app/(app)/finance/rent/ui";
import { IssueForm } from "../issue-form";

export const metadata = { title: "Report a repair" };

const ERRORS: Record<string, string> = {
  title: "Describe it in 3 to 120 characters, with no ID or card numbers.",
  category: "Choose what kind of problem it is.",
  severity: "Choose how soon it needs fixing.",
  details: "Keep the details under 1,000 characters, with no ID or card numbers.",
  failed: "That didn't save. Please try again.",
};

export default function NewIssuePage(props: PageProps<"/household/issues/new">) {
  return (
    <>
      <PageHeader label={{ plain: "Report a repair", fun: "File an incident" }}>
        <p className="text-muted">Urgent reports reach everyone in the flat straight away.</p>
      </PageHeader>
      <Suspense fallback={<Loading tall />}>
        <NewIssue searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

async function NewIssue({ searchParams }: { searchParams: PageProps<"/household/issues/new">["searchParams"] }) {
  const me = await requireMember();
  const sp = await searchParams;
  const error = typeof sp.error === "string" ? ERRORS[sp.error] : undefined;
  const contacts = (await householdContacts(me.householdId)).filter((c) => !c.archived);
  return (
    <>
      {error ? <Banner tone="warn">{error}</Banner> : null}
      <WhoIsAway />
      <IssueForm contacts={contacts.map((c) => ({ id: c.id, name: c.name }))} />
    </>
  );
}
