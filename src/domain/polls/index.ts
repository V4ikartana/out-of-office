/**
 * Polls (BR-DEC-01, FSD §6.10). Pure. A poll is advice, never a decision: nothing it says changes any
 * setting (AC1). Votes are attributed and changeable until close; nobody is shown as "didn't vote" (AC3).
 */
export const POLL_TYPES = [
  { type: "yes_no_abstain", label: "Yes / No / Abstain" },
  { type: "single_choice", label: "Pick one" },
  { type: "multi_choice", label: "Pick any" },
] as const;
export type PollType = (typeof POLL_TYPES)[number]["type"];
export type ShowResults = "after_vote" | "after_close";
export type PollStatus = "open" | "closed" | "cancelled";

export const YES_NO_ABSTAIN = ["Yes", "No", "Abstain"];
const HOUR = 3_600_000;

export interface PollDraft {
  question: string;
  type: PollType;
  options: string[];
  deadline: string;
  showResults: ShowResults;
}

export function buildPoll(
  input: { question: string; type: string; options: string[]; deadline: string; showResults: string },
  { now }: { now: Date },
): { ok: true; poll: PollDraft } | { ok: false; field: "question" | "type" | "options" | "deadline" | "showResults"; message: string } {
  const question = input.question.trim();
  if (question.length < 3 || question.length > 140) return { ok: false, field: "question", message: "Ask it in 3 to 140 characters." };
  if (!POLL_TYPES.some((t) => t.type === input.type)) return { ok: false, field: "type", message: "Choose the kind of poll." };
  const type = input.type as PollType;
  let options = YES_NO_ABSTAIN;
  if (type !== "yes_no_abstain") {
    options = input.options.map((o) => o.trim()).filter(Boolean);
    if (options.length < 2 || options.length > 8) return { ok: false, field: "options", message: "Give 2 to 8 options." };
    if (options.some((o) => o.length > 60)) return { ok: false, field: "options", message: "Keep each option under 60 characters." };
    if (new Set(options.map((o) => o.toLowerCase())).size !== options.length)
      return { ok: false, field: "options", message: "Each option must be different." };
  }
  const at = new Date(input.deadline).getTime();
  if (Number.isNaN(at) || at < now.getTime() + HOUR || at > now.getTime() + 30 * 24 * HOUR)
    return { ok: false, field: "deadline", message: "Set a deadline between 1 hour and 30 days from now." };
  if (input.showResults !== "after_vote" && input.showResults !== "after_close")
    return { ok: false, field: "showResults", message: "Choose when results show." };
  return { ok: true, poll: { question, type, options, deadline: new Date(at).toISOString(), showResults: input.showResults } };
}

export function checkChoices(type: PollType, optionCount: number, choices: readonly number[]): boolean {
  if (choices.length === 0) return false;
  if (type !== "multi_choice" && choices.length !== 1) return false;
  if (new Set(choices).size !== choices.length) return false;
  return choices.every((c) => Number.isInteger(c) && c >= 0 && c < optionCount);
}

/** Past the deadline an open poll reads as closed; no job needed. */
export function pollState(p: { status: PollStatus; deadline: string }, now: Date): PollStatus {
  if (p.status === "open" && now.getTime() >= new Date(p.deadline).getTime()) return "closed";
  return p.status;
}

export function tallyPoll(optionCount: number, votes: readonly { choices: readonly number[] }[]): number[] {
  const counts = Array.from({ length: optionCount }, () => 0);
  for (const v of votes) for (const c of v.choices) if (c >= 0 && c < optionCount) counts[c]++;
  return counts;
}

/** The single most-chosen option, or null for no votes or a tie. */
export function winningOption(counts: readonly number[]): number | null {
  const top = Math.max(0, ...counts);
  if (top === 0) return null;
  const at = counts.flatMap((c, i) => (c === top ? [i] : []));
  return at.length === 1 ? at[0] : null;
}

/** A date and time typed in India (IST) as a UTC ISO string, or null if either is malformed. */
export function istInstant(date: string, time: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
  const d = new Date(`${date}T${time}:00+05:30`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
