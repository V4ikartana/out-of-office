/**
 * Decisions and house rules (FSD §4.2.3–4.2.4, BR-GOV-02). Pure: no I/O. The database enforces the
 * same rules (migration 0012): house rules change only through a proposal every resident approves,
 * and each resident accepts each new version separately.
 */
import { formatPaise } from "@/domain/finance/money";
import { proposalTally } from "@/domain/finance/rent";
import {
  addDays,
  formatBusinessDate,
  formatMonth,
  isIsoDate,
} from "@/lib/dates";
import {
  CARD_NUMBER_MESSAGE,
  ID_NUMBER_MESSAGE,
  containsCardNumber,
  containsIdNumber,
} from "@/lib/sensitive";

export const PROPOSAL_KIND_LABELS: Record<string, string> = {
  rent_allocation: "Rent plan",
  recurring_split: "Recurring split",
  membership_add: "New resident",
  membership_exit: "Moving out",
  house_rules: "House rules",
  budget_commitment: "Budget",
  purchase: "Purchase",
  staff_terms: "Staff pay",
  asset_change: "Asset",
  general: "Household decision",
};

/** A generic starting point. No names, amounts or roles: every resident has the same say. */
export const RULES_TEMPLATE = `# House rules

These are agreed by everyone who lives here, and change only when everyone agrees again.

## Quiet and sleep
- Quiet hours are 11 pm to 7 am on weekdays. Headphones after that.
- Knock before going into anyone's room.

## Kitchen and shared spaces
- Wash your own dishes the same day, or leave them soaking, not stacked.
- Label food that's yours; everything else on the shared shelf is fair game.
- Shared areas get a proper clean once a week; we take turns.

## Guests
- Post a guest notice in OOO for visits, and give a day's notice for overnight stays where you can.
- Guests follow these rules too.

## Money
- Shared expenses go into OOO the same week.
- Settle up at least once a month.

## Talking it through
- If something bothers you, say so directly and kindly. Any of us can propose a change to these rules.
`;

export interface HouseRulesPayload {
  body_md: string;
  effective_from: string;
}

/** Validate a proposed version. The database adds the version number and the one it replaces. */
export function buildHouseRules(
  input: { body: string; effectiveFrom: string; note: string },
  { today }: { today: string },
):
  | { ok: true; payload: HouseRulesPayload; note: string | null }
  | { ok: false; message: string } {
  const body = input.body.replace(/\r\n/g, "\n").trim();
  if (body.length < 50)
    return {
      ok: false,
      message: "Write out the rules (at least a few lines).",
    };
  if (body.length > 20_000)
    return { ok: false, message: "Keep the rules under 20,000 characters." };
  if (containsCardNumber(body) || containsCardNumber(input.note))
    return { ok: false, message: CARD_NUMBER_MESSAGE };
  if (containsIdNumber(body) || containsIdNumber(input.note))
    return { ok: false, message: ID_NUMBER_MESSAGE };
  const from = input.effectiveFrom || today;
  if (!isIsoDate(from) || from < today || from > addDays(today, 90))
    return {
      ok: false,
      message: "Choose a start date from today up to 90 days ahead.",
    };
  const note = input.note.trim();
  if (note.length > 1000)
    return { ok: false, message: "Keep the note under 1,000 characters." };
  return {
    ok: true,
    payload: { body_md: body, effective_from: from },
    note: note || null,
  };
}

export type DiffLine = { kind: "same" | "added" | "removed"; text: string };

/** Line-by-line changes between two versions (longest common subsequence). */
export function rulesDiff(before: string, after: string): DiffLine[] {
  const a = before ? before.split("\n") : [];
  const b = after ? after.split("\n") : [];
  const lcs: number[][] = Array.from({ length: a.length + 1 }, () =>
    new Array<number>(b.length + 1).fill(0),
  );
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      lcs[i][j] =
        a[i] === b[j]
          ? lcs[i + 1][j + 1] + 1
          : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      out.push({ kind: "same", text: a[i] });
      i++;
      j++;
    } else if (lcs[i + 1][j] >= lcs[i][j + 1])
      out.push({ kind: "removed", text: a[i++] });
    else out.push({ kind: "added", text: b[j++] });
  }
  while (i < a.length) out.push({ kind: "removed", text: a[i++] });
  while (j < b.length) out.push({ kind: "added", text: b[j++] });
  return out;
}

/** True when there are rules and you haven't accepted the newest version (A-05: a banner, no lock). */
export function needsRulesAcceptance(
  currentVersion: number | null,
  acceptedVersions: readonly string[],
): boolean {
  return (
    currentVersion !== null && !acceptedVersions.includes(`v${currentVersion}`)
  );
}

const num = (v: unknown) => (typeof v === "number" ? v : Number(v ?? NaN));
const str = (v: unknown) => (typeof v === "string" ? v : "");

/** One plain line about what a proposal would change. */
export function describeProposal(
  kind: string,
  payload: Record<string, unknown>,
): string {
  switch (kind) {
    case "house_rules": {
      const from = str(payload.effective_from);
      return `House rules, version ${num(payload.version)}${isIsoDate(from) ? `, from ${formatBusinessDate(from)}` : ""}`;
    }
    case "staff_terms": {
      const cycle =
        str(payload.pay_cycle) === "per_visit"
          ? "per visit"
          : str(payload.pay_cycle);
      return `Staff pay: ${formatPaise(num(payload.agreed_salary_paise))} ${cycle}`;
    }
    case "rent_allocation": {
      const from = str(payload.effective_from);
      return `Rent plan: ${formatPaise(num(payload.total_paise))} a month${isIsoDate(from) ? ` from ${formatMonth(from)}` : ""}`;
    }
    case "recurring_split": {
      const people = Array.isArray(payload.participants) ? payload.participants.length : 0;
      return payload.previous_participants == null
        ? `New recurring bill shared by ${people} people`
        : `Change who shares a recurring bill: ${people} people`;
    }
    case "budget_commitment": {
      const amt = payload.amount_paise;
      return amt == null ? `End the agreed ${str(payload.category).replace(/_/g, " ")} budget` : `Agreed budget: ${formatPaise(num(amt))} a month for ${str(payload.category).replace(/_/g, " ")}`;
    }
    case "membership_add": {
      const email = str(payload.email);
      return email ? `Invite ${email} to live here` : "New resident";
    }
    case "membership_exit": {
      if (str(payload.step) === "deposit") {
        const lines = Array.isArray(payload.lines) ? (payload.lines as Record<string, unknown>[]) : [];
        const deducted = lines.reduce((n, l) => n + num(l.deduction_paise), 0);
        return `Deposit at move-out: ${formatPaise(num(payload.refund_paise))} back to them${deducted ? `, ${formatPaise(deducted)} deducted` : ", nothing deducted"}`;
      }
      const d = str(payload.move_out);
      return `Moving out${isIsoDate(d) ? ` on ${formatBusinessDate(d)}` : ""}`;
    }
    case "asset_change": {
      if (str(payload.change) === "owners") {
        const owners = Array.isArray(payload.owners) ? payload.owners : [];
        return `Asset owners: ${owners.length === 1 ? "1 owner" : `${owners.length} owners`} (${owners
          .map((o) => `${(num((o as Record<string, unknown>).share_bp) / 100).toFixed(2).replace(/\.00$/, "")}%`)
          .join(" / ")})`;
      }
      const what: Record<string, string> = { sold: "sold", donated: "given away", discarded: "thrown out", taken_by_owner: "taken by an owner" };
      return `Asset ${what[str(payload.type)] ?? "retired"}${num(payload.proceeds_paise) > 0 ? ` for ${formatPaise(num(payload.proceeds_paise))}` : ""}`;
    }
    default:
      return PROPOSAL_KIND_LABELS[kind] ?? "Household decision";
  }
}

export interface ProposalForTally {
  id: string;
  status: string;
  required: readonly string[];
  votes: readonly { userId: string; response: string }[];
  expiresAt: string;
}

/** Open proposals that ask for your answer and don't have it yet. About you only; nobody is ranked. */
export function votesWaitingOn<T extends ProposalForTally>(
  userId: string,
  proposals: readonly T[],
  now: Date,
): T[] {
  return proposals.filter((p) => {
    if (!p.required.includes(userId)) return false;
    const t = proposalTally({
      status: p.status,
      required: p.required,
      votes: p.votes,
      expiresAt: p.expiresAt,
      now,
    });
    return t.state === "open" && t.waitingFor.includes(userId);
  });
}

/**
 * A new resident (FSD §4.2.2; also the replacement step of moving out, §6.12). Everyone living here approves,
 * then any resident creates a one-time invite link to share by hand. The app sends no email.
 */
export function buildNewMember(input: { email: string; note: string }):
  | { ok: true; value: { email: string; note: string | null } }
  | { ok: false; field: "email" | "note"; message: string } {
  const email = input.email.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, field: "email", message: "That doesn't look like an email address." };
  }
  const note = input.note.trim();
  if (note.length > 280) return { ok: false, field: "note", message: "Keep the note under 280 characters." };
  if (containsIdNumber(note)) return { ok: false, field: "note", message: "Leave ID numbers out of the note." };
  return { ok: true, value: { email, note: note || null } };
}
