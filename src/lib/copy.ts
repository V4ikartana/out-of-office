/**
 * UI copy: plain label first, optional humorous label second (CONTRIBUTING.md conventions).
 * Humour never appears in urgent, emergency or safety text.
 */
export interface Label {
  plain: string;
  fun?: string;
}

export const NAV_LABELS = {
  home: { plain: "Home", fun: "After Hours" },
  finance: { plain: "Money", fun: "Cost Centre" },
  downtime: { plain: "Movies", fun: "Downtime" },
  intern: { plain: "Assistant", fun: "Intern" },
  household: { plain: "Household" }, // BRD §7 gives this tab no joke label (D-075)
  profile: { plain: "Profile" },
} as const satisfies Record<string, Label>;

/** Page titles in the brand voice (D-040). The plain word stays as the kicker, read first. */
export const PAGE_LABELS = {
  home: { plain: "Home", fun: "The After Hours" },
  finance: { plain: "Money", fun: "The Cost Centre" },
  meals: { plain: "Meals", fun: "Food for Thought" },
  movies: { plain: "Movies", fun: "Mandatory Downtime" },
  intern: { plain: "Assistant", fun: "The Unpaid Intern" },
} as const satisfies Record<string, Label>;

export const HOME_COPY = {
  subline: "Another day of high-performing resources returning to base.",
  footer: "No hierarchy. No appraisals. No timesheets. Just bills.",
  financeTagline: "Because adulthood comes with invoices.",
  moviesTagline: "All production activities are suspended.",
  moviesFooter: "No meetings. No incidents. Just popcorn.",
} as const;

/**
 * The BRD's fictional household metrics (BR-UX-02). They are jokes: always shown under a label saying so, never
 * next to real figures, and hidden in plain-language mode.
 */
export const JOKE_METRICS = {
  title: "Quarterly results",
  label: "A joke. None of these are real numbers.",
  rows: [
    ["Household revenue", "₹0"],
    ["EBITDA", "Aggressively negative"],
    ["AI adoption", "Unnecessarily high"],
    ["Business value realised", "At least we're eating at home"],
  ],
} as const;

export const QUICK_ADD_LABELS = {
  expense: { plain: "Expense", fun: "Expense a thing" },
  grocery: { plain: "Grocery", fun: "Procurement" },
  guest: { plain: "Guest", fun: "Visitor badge" },
  meal: { plain: "Skip a meal", fun: "Out of office (lunch)" },
  away: { plain: "I'm away", fun: "Out of office (all of it)" },
} as const satisfies Record<string, Label>;

export const OFFLINE_COPY = {
  banner: "You're offline. You can browse what's loaded; nothing new will be saved.",
  pageTitle: "You're offline.",
  pageBody: "Nothing new was saved. Reconnect and try again.",
  joke: "Signal lost somewhere over the balcony.",
} as const;

/** The visible label. Humorous by default; plain-language mode (a profile setting, slice 11) shows plain only. */
export function displayLabel(label: Label, plainLanguage = false): string {
  return plainLanguage || !label.fun ? label.plain : label.fun;
}

/**
 * The brand voice for states and sections (D-053): dry, self-deprecating office humour about running a
 * flat. Rules: the fact comes first in plain words; the joke is the second line and never carries a
 * number; nothing here is used for urgent, emergency or safety text; no hierarchy jokes (no bosses,
 * managers or appraisals beyond the approved footer).
 */
export const FUN_COPY = {
  greetingWave: "👋",
  balanceSquare: { title: "All square", joke: "Suspiciously harmonious. Nobody touch anything." },
  balanceOwe: "The ledger remembers. Settle when you can.",
  balanceOwed: "Reimbursement is in the pipeline. Allegedly.",
  inboxZero: { title: "Inbox zero", joke: "Frame this moment. It won't last." },
  inboxSome: "Memos from the household. Mandatory reading.",
  noApprovals: { title: "No pending approvals", joke: "The household is (temporarily) in sync." },
  approvals: "Someone says they paid you. Kindly approve the reimbursement.",
  overheads: { title: "Infrastructure Overheads", subtitle: "A.k.a. things that keep the flat (and us) running." },
  reconciliation: { title: "Financial Reconciliation", subtitle: "Who owes what? Let's close the loop." },
  backOffice: { title: "Back Office", subtitle: "Rent, bills, budgets and other paperwork nobody asked for." },
  spendSubtitle: "This month's household spend",
  noSpend: "No shared spending yet this month. Suspiciously frugal.",
  food: "This week's meal plan (by popular demand)",
  foodEmpty: "Menu pending cross-functional alignment.",
  movieEmpty: "No movie night planned. Motion to watch something?",
  internSub: "Your (slightly) intelligent household assistant.",
  decisions: "Your vote is needed. Silence is not consent.",
} as const;

/** Residents' own AI agents over MCP (D-081). Plain first; the one joke is in the subtitle, never in a warning. */
export const AGENTS_COPY = {
  title: { plain: "AI agents", fun: "Outside Consultants" },
  consentTitle: "Connect an AI agent",
  consentSub: "An outside consultant wants in. You decide, as always.",
  canDo: [
    "Read what you can see in OOO: money, meals, groceries, guests, staff, repairs and decisions.",
    "Draft changes for you. Nothing changes until you confirm each one.",
  ],
  cannotDo: "It can't see other residents' private things, and it can't confirm anything for you.",
} as const;
