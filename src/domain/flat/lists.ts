import type { RoomKey } from "./index";

export interface RoomItem {
  href: string;
  title: string;
  hint: string;
  /** Module flag that hides it. Only pantry was hidden from the hub before, so only pantry is here. */
  flag?: "pantry";
  /** Plain and red: no jokes, no theatrics. */
  urgent?: true;
}

const POLLS: RoomItem = { href: "/household/polls", title: "Polls", hint: "A quick read of the room; decides nothing binding" };
const GROCERIES: RoomItem = { href: "/household/groceries", title: "Groceries", hint: "One shared list" };
const PANTRY: RoomItem = { href: "/household/pantry", title: "Pantry", hint: "What's in stock, optional", flag: "pantry" };

/** Everything in each room, by name. The drawing is an extra way in, never the only one. */
export const ROOM_LISTS: Record<Exclude<RoomKey, "intern">, RoomItem[]> = {
  money: [
    { href: "/finance/expenses", title: "All expenses", hint: "Every shared expense, month by month" },
    { href: "/finance/settlements", title: "Payments", hint: "Recorded and confirmed" },
    { href: "/finance/rent", title: "Rent", hint: "Plans everyone agrees to" },
    { href: "/finance/bills", title: "Recurring bills", hint: "Wi-Fi, power and the rest" },
    { href: "/finance/cashback", title: "Cashback", hint: "Earned on shared bills" },
    { href: "/finance/deposits", title: "Deposit", hint: "What the landlord holds" },
    { href: "/finance/budgets", title: "Budgets", hint: "Monthly targets by category" },
    { href: "/finance/me", title: "My month", hint: "Your own figures, only for you" },
    { href: "/finance/summary", title: "Usual month", hint: "This month next to a normal one" },
    { href: "/finance/digest", title: "Monthly digest", hint: "Last month on one page" },
    { href: "/finance/statements", title: "Statements", hint: "Month by month" },
    { href: "/finance/ledger", title: "Ledger", hint: "Every money movement" },
    { href: "/finance/export", title: "Export", hint: "CSV for spreadsheets" },
  ],
  downtime: [POLLS, { href: "/household/calendar", title: "Calendar", hint: "When movie night actually is" }],
  food: [
    { href: "/household/meals/plan", title: "Meal plan", hint: "The week ahead, dish by dish" },
    { href: "/household/meals/cook-sheet", title: "Cook sheet", hint: "Totals for the cook, without names" },
    GROCERIES,
    PANTRY,
    { href: "/profile/food", title: "Food preferences", hint: "Diet, allergies and your default, only yours" },
  ],
  house: [
    GROCERIES,
    { href: "/household/decisions", title: "Decisions", hint: "Proposals, votes and house rules" },
    { href: "/household/staff", title: "Staff", hint: "Who helps, when they're away, paying them" },
    { href: "/household/guests", title: "Guests", hint: "A heads-up, not a request" },
    { href: "/household/meals", title: "Meals", hint: "In or out, no reasons" },
    { href: "/household/away", title: "I'm away", hint: "Out of every meal until you're back" },
    { href: "/household/calendar", title: "Calendar", hint: "Household things only" },
    { href: "/household/days-off", title: "Days off", hint: "Holidays, festivals and who's up for plans" },
    { href: "/household/issues", title: "Repairs", hint: "Report it, volunteer, mark it fixed" },
    { href: "/household/emergency", title: "Emergency numbers", hint: "112 and the flat's own contacts", urgent: true },
    PANTRY,
    { href: "/household/vault", title: "Documents", hint: "Lease, bills, receipts, warranties" },
    POLLS,
    { href: "/household/movies", title: "Movies", hint: "Watchlist, movie nights, ratings" },
    { href: "/household/assets", title: "Assets", hint: "Who owns what, agreed by the owners" },
    { href: "/household/residents", title: "Residents", hint: "Who lives here, and who moves in" },
    { href: "/household/rules", title: "House rules", hint: "Read them, accept them, propose a change" },
    { href: "/household/move-in", title: "Move-in checklist", hint: "Setting up the flat" },
  ],
};
