import { Suspense } from "react";
import { Loading } from "@/app/(app)/finance/rent/ui";
import { PageHeader } from "@/components/shell/page";
import { RULES_TEMPLATE } from "@/domain/governance";
import { istToday } from "@/lib/dates";
import { requireMember } from "@/server/auth";
import { houseRules } from "@/server/governance";
import { RulesForm } from "./rules-form";

export const metadata = { title: "Propose house rules" };

export default function ProposeRulesPage() {
  return (
    <>
      <PageHeader
        label={{ plain: "Propose house rules", fun: "Policy update" }}
      />
      <Suspense fallback={<Loading tall />}>
        <Propose />
      </Suspense>
    </>
  );
}

async function Propose() {
  const me = await requireMember();
  const rules = await houseRules(me.householdId);
  const current = rules.current?.body ?? null;
  return (
    <RulesForm
      current={current}
      start={current ?? RULES_TEMPLATE}
      today={istToday(new Date())}
    />
  );
}
