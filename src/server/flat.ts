import "server-only";
import { cache } from "react";
import { formatPaise } from "@/domain/finance";
import { litRooms, type RoomKey, type Waiting } from "@/domain/flat";
import { nextThreeMeals } from "@/domain/meals";
import { needsRulesAcceptance, votesWaitingOn } from "@/domain/governance";
import { nightWhen } from "@/domain/movies/downtime";
import { pollState } from "@/domain/polls";
import { effectiveStatus } from "@/domain/repairs";
import { flags } from "@/lib/flags";
import { internStatus } from "@/server/ai/gateway";
import type { requireMember } from "@/server/auth";
import { awaitingMyConfirmation, householdBalances, householdSettlements } from "@/server/finance/queries";
import { decisions, houseRules } from "@/server/governance";
import { mealDays } from "@/server/household/meals";
import { householdPolls } from "@/server/household/polls";
import { repairIssues } from "@/server/household/repairs";

type Member = Awaited<ReturnType<typeof requireMember>>;

/** The next three meals and what's planned, read once per request for the kitchen's line, Home's list and the lids. */
export const nextMeals = cache(async (householdId: string, userId: string) => {
  const meals = nextThreeMeals(new Date());
  const slots = await mealDays(householdId, userId, meals[0].date, meals[2].date);
  return meals.map((m) => {
    const slot = slots.find((s) => s.date === m.date && s.meal === m.meal);
    return { ...m, dish: slot?.cancelled ? null : (slot?.dish ?? null), cancelled: slot?.cancelled ?? false };
  });
});

export const urgentRepairs = cache(async (householdId: string) => {
  if (!flags.maintenance()) return [];
  const now = new Date();
  return (await repairIssues(householdId)).filter((i) => i.severity === "urgent" && ["open", "in_progress"].includes(effectiveStatus(i, now)));
});

const plural = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`);

/** One line per room and which rooms are lit: only what waits on the viewer (D-085). */
export const flatFacts = cache(async (me: Member): Promise<{ facts: Record<RoomKey, string>; lit: RoomKey[]; waiting: { href: string; title: string; why: string }[] }> => {
  const now = new Date();
  const [{ balances }, settlements, polls, meals, all, rules, urgent, intern] = await Promise.all([
    householdBalances(me.householdId),
    householdSettlements(me.householdId),
    householdPolls(me.householdId),
    nextMeals(me.householdId, me.userId),
    decisions(me.householdId),
    houseRules(me.householdId),
    urgentRepairs(me.householdId),
    internStatus(me).catch(() => null), // Home never depends on the AI path (FSD-AI-06-AC2)
  ]);
  const planned = meals.find((m) => m.dish);
  const mine = polls.filter((p) => pollState(p, now) === "open" && p.eligible.includes(me.userId) && !p.votes.some((v) => v.userId === me.userId));
  const mealVotes = mine.filter((p) => p.mealDate).length;
  const payments = awaitingMyConfirmation(settlements, me.userId).length;
  const deciding = votesWaitingOn(me.userId, all, now);
  const w: Waiting = {
    paymentsToConfirm: payments,
    mealVotes,
    filmVotes: mine.length - mealVotes, // films, and polls, which live in the same room
    decisions: deciding.length,
    rulesToAccept: needsRulesAcceptance(rules.current?.version ?? null, rules.acceptedBy(me.userId)),
    urgentRepairs: urgent.length,
  };
  const b = balances.get(me.userId) ?? 0;
  const night = polls.filter((p) => p.movieIds && p.eventId && p.nightAt && new Date(p.nightAt) > now).sort((a, c) => (a.nightAt! < c.nightAt! ? -1 : 1))[0];
  return {
    lit: litRooms(w),
    waiting: [
      ...(payments ? [{ href: "/finance/settlements", title: `${plural(payments, "payment", "payments")} to confirm`, why: "Someone says they paid you. Check and confirm." }] : []),
      ...deciding.map((d) => ({ href: `/household/decisions/${d.id}`, title: d.title, why: "A decision needs your answer. Silence is not consent." })),
      ...(w.rulesToAccept ? [{ href: "/household/rules", title: "New house rules to accept", why: `Everyone agreed version ${rules.current?.version}. Read and accept it.` }] : []),
      ...mine.map((p) => ({ href: p.movieIds ? "/household/movies#vote" : `/household/polls/${p.id}`, title: p.question, why: "Voting is open." })),
    ],
    facts: {
      money: w.paymentsToConfirm ? `${plural(w.paymentsToConfirm, "payment", "payments")} to confirm` : b > 0 ? `You're owed ${formatPaise(b)}` : b < 0 ? `You owe ${formatPaise(-b)}` : "All square",
      downtime: w.filmVotes ? `${plural(w.filmVotes, "vote", "votes")} to cast` : night ? nightWhen(night.nightAt!) : "Nothing planned",
      food: w.mealVotes ? "A dish to vote on" : (planned ? `${planned.label}: ${planned.dish}` : "Nothing planned next"),
      house: w.urgentRepairs ? "Urgent repair" : w.decisions ? `${plural(w.decisions, "decision", "decisions")} for you` : w.rulesToAccept ? "New rules to accept" : "Nothing to decide",
      intern: intern?.enabled ? "Ready for a task" : "Off duty",
    },
  };
});
