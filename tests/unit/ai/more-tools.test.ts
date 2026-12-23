/** D-076: the Intern's last twelve tools (builders and read shapers) and the leftover rules. */
import { describe, expect, it } from "vitest";
import {
  POLL_IS_ADVICE,
  budgetSummary,
  draftGuestUpdate,
  draftIssue,
  draftMoviePoll,
  draftPoll,
  draftPurchase,
  draftWatchlistItem,
  istParts,
  menuGrounding,
  mockComplete,
  movieIdeas,
  parseToolCall,
  savingsSummary,
  toolDefinitions,
} from "@/domain/ai";
import { buildLeftover, cookSheetText, leftoverState } from "@/domain/meals";
import { EMERGENCY_BANNER } from "@/domain/repairs";

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const roster = [
  { userId: A, displayName: "Demo Resident A" },
  { userId: B, displayName: "Demo Resident B" },
];
const now = new Date("2026-12-17T06:30:00Z"); // 12:00 IST
const item = (id: string, name: string, over: object = {}) => ({ id, name, quantity: "1", unit: "pcs", status: "needed", private: false, ...over });
const I1 = "00000000-0000-4000-8000-000000000001";
const I2 = "00000000-0000-4000-8000-000000000002";

describe("tool registry", () => {
  it("offers all twelve new tools and validates their arguments", () => {
    const names = toolDefinitions().map((t) => t.name);
    for (const n of ["suggest_menu", "draft_purchase", "suggest_shopping_list", "draft_guest_update", "draft_guest_cancel", "draft_issue", "draft_poll", "suggest_movies", "draft_watchlist_item", "draft_movie_poll", "get_budget_summary", "get_confirmed_savings"])
      expect(names).toContain(n);
    expect(parseToolCall("draft_issue", JSON.stringify({ title: "Tap", category: "plumbing", severity: "emergency" })).ok).toBe(false);
    expect(parseToolCall("draft_guest_update", JSON.stringify({ noticeDate: "2026-12-18", changes: {} })).ok).toBe(false);
    expect(parseToolCall("get_budget_summary", JSON.stringify({ month: "2026-13" })).ok).toBe(false);
    expect(parseToolCall("suggest_menu", JSON.stringify({ date: "2026-12-19", meal: "dinner", servings: "7" })).ok).toBe(true);
  });
});

describe("draft_purchase", () => {
  const ctx = { meId: A, roster, today: "2026-12-17", expenseId: "00000000-0000-4000-8000-0000000000e1" };
  it("marks items bought, with an equal expense the requester paid", () => {
    const r = draftPurchase({ itemIds: [I1, I2], expense: { totalPaise: 18000, people: ["everyone"] } }, { ...ctx, list: [item(I1, "Milk"), item(I2, "Eggs")] });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.payload.items).toEqual([{ id: I1 }, { id: I2 }]);
    expect(r.payload.expense).not.toBeNull();
    expect(r.preview.title).toBe("Mark 2 items bought by you, and add a ₹180.00 expense");
  });
  it("refuses items already bought, unknown ids and private items on a shared expense", () => {
    expect(draftPurchase({ itemIds: [I1] }, { ...ctx, list: [item(I1, "Milk", { status: "bought" })] }).ok).toBe(false);
    expect(draftPurchase({ itemIds: [I2] }, { ...ctx, list: [item(I1, "Milk")] }).ok).toBe(false);
    const priv = draftPurchase({ itemIds: [I1], expense: { totalPaise: 100, people: ["me"] } }, { ...ctx, list: [item(I1, "Shampoo", { private: true })] });
    expect(priv.ok).toBe(false);
    // Without an expense, a private item can be marked bought.
    expect(draftPurchase({ itemIds: [I1] }, { ...ctx, list: [item(I1, "Shampoo", { private: true })] }).ok).toBe(true);
  });
});

describe("guest drafts", () => {
  const notice = { id: I1, hostId: A, arrivalAt: "2026-12-18T12:30:00.000Z", departureAt: null, guestCount: 2, description: null, status: "scheduled", version: 3 };
  const ctx = { meId: A, now, notices: [notice], otherNames: ["Demo Resident B"] };
  it("changes only what was asked and keeps the version it read", () => {
    expect(istParts(notice.arrivalAt)).toEqual({ date: "2026-12-18", time: "18:00" });
    const r = draftGuestUpdate({ noticeDate: "2026-12-18", changes: { guestCount: 4 } }, ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.payload).toMatchObject({ id: I1, version: 3, arrival: notice.arrivalAt, count: 4 });
    expect(r.preview.lines).toEqual(["Guests: 2 → 4"]);
    expect(r.preview.notifies).toEqual(["Demo Resident B"]);
  });
  it("never finds someone else's notice, and refuses a no-op", () => {
    expect(draftGuestUpdate({ noticeDate: "2026-12-18", changes: { guestCount: 4 } }, { ...ctx, meId: B }).ok).toBe(false);
    expect(draftGuestUpdate({ noticeDate: "2026-12-18", changes: { guestCount: 2 } }, ctx).ok).toBe(false);
  });
});

describe("draft_issue and draft_poll", () => {
  it("puts the emergency line first on urgent repairs and tells the others", () => {
    const r = draftIssue({ title: "Smell of gas in kitchen", category: "appliance", severity: "urgent" }, { otherNames: ["Demo Resident B"] });
    expect(r.ok && r.preview.lines[0]).toBe(EMERGENCY_BANNER);
    expect(r.ok && r.preview.notifies).toEqual(["Demo Resident B"]);
    const low = draftIssue({ title: "Squeaky door", category: "structural", severity: "low" }, { otherNames: ["Demo Resident B"] });
    expect(low.ok && low.preview.notifies).toEqual([]);
    expect(low.ok && low.payload.volunteer).toBe(false);
  });
  it("labels a poll as advice only and checks the deadline", () => {
    const r = draftPoll({ question: "Buy a purifier?", deadlineDate: "2026-12-20", commitmentPaise: 800000 }, { now, otherNames: [] });
    expect(r.ok && r.preview.lines.at(-1)).toBe(`About ₹8,000.00. ${POLL_IS_ADVICE}`);
    expect(r.ok && r.payload).toMatchObject({ type: "yes_no_abstain", options: [], deadline: "2026-12-20T15:30:00.000Z" });
    expect(draftPoll({ question: "Too soon?", deadlineDate: "2026-12-17", deadlineTime: "12:30" }, { now, otherNames: [] }).ok).toBe(false);
    const pick = draftPoll({ question: "Which purifier?", options: ["Brand X", "Brand Y"], deadlineDate: "2026-12-20" }, { now, otherNames: [] });
    expect(pick.ok && pick.payload.type).toBe("single_choice");
  });
});

describe("film drafts", () => {
  const films = [
    { id: I1, title: "Demo Film One", year: 2001, status: "suggested" as const },
    { id: I2, title: "Demo Film Two", year: null, status: "watched" as const },
  ];
  it("refuses a film already on the watchlist and links in the title", () => {
    expect(draftWatchlistItem({ title: "demo film one" }, { thisYear: 2026, films }).ok).toBe(false);
    expect(draftWatchlistItem({ title: "https://example.test/film" }, { thisYear: 2026, films }).ok).toBe(false);
    const again = draftWatchlistItem({ title: "Demo Film Two" }, { thisYear: 2026, films });
    expect(again.ok && again.preview.lines).toContain("You've watched this one before");
  });
  it("only puts watchlist films to a vote, closing 24 hours out or at the night", () => {
    const three = "00000000-0000-4000-8000-000000000003";
    const ok = draftMoviePoll(
      { filmIds: [I1, three], nightDate: "2026-12-20", nightTime: "21:00" },
      { now, films: [...films, { id: three, title: "Demo Film Three", year: null, status: "suggested" }], otherNames: [] },
    );
    expect(ok.ok && ok.payload.deadline).toBe("2026-12-18T06:30:00.000Z");
    expect(draftMoviePoll({ filmIds: [I1, I2], nightDate: "2026-12-20", nightTime: "21:00" }, { now, films, otherNames: [] }).ok).toBe(false);
  });
});

describe("read tools", () => {
  it("menu grounding carries shared notes without names, recent dishes and leftovers", () => {
    const g = menuGrounding(
      { date: "2026-12-19", meal: "dinner", budgetPaise: 150000 },
      { slot: { dish: null, inCount: 3, cancelled: false }, recentDishes: ["Rajma", "Rajma", " Poha "], diets: ["vegetarian"], allergies: ["peanuts"], leftovers: [{ dish: "Rice", portions: 2, useBy: "2026-12-18" }] },
    );
    expect(g.servings).toBe(3);
    expect(g.recentDishes).toEqual(["Rajma", "Poha"]);
    expect(JSON.stringify(g)).not.toMatch(/Demo Resident|userId/);
    expect(g.summary).toMatch(/estimates/);
  });
  it("budget summary labels categories without an agreed budget", () => {
    const s = budgetSummary(
      [
        { category: "groceries", budgetPaise: 500000, committed: true, spentPaise: 620000 },
        { category: "wifi", budgetPaise: null, committed: false, spentPaise: 90000 },
      ],
      { month: "2026-12-01" },
    );
    expect(s.rows[0].remainingPaise).toBe(-120000);
    expect(s.summary).toMatch(/over by ₹1,200.00/);
    expect(s.unknowns).toHaveLength(1);
    expect(s.unknowns[0]).toMatch(/^No budget agreed for wi-?fi\.$/i);
    expect(budgetSummary([], { month: "2026-12-01", category: "groceries" }).unknowns).toHaveLength(1);
  });
  it("savings counts only credited cashback as confirmed, and never a baseline", () => {
    const row = (o: object) => ({ expenseDate: "2026-12-05", expenseStatus: "posted" as const, expectedPaise: 5000, creditedPaise: 0, status: "expected", confirmedAt: null, ...o });
    const s = savingsSummary(
      [row({ status: "credited", creditedPaise: 5000 }), row({}), row({ expenseStatus: "reversed", status: "credited", creditedPaise: 9999 }), row({ expenseDate: "2026-11-30", status: "credited", creditedPaise: 700 })],
      { month: "2026-12" },
    );
    expect(s.creditedCashbackPaise).toBe(5000);
    expect(s.pendingCashbackPaise).toBe(5000);
    expect(s.savingsVsBaseline).toBeNull();
    expect(savingsSummary([row({ expenseDate: "2026-11-30", status: "credited", creditedPaise: 700 })], {}).creditedCashbackPaise).toBe(700);
  });
  it("film ideas filter by genre and give ids, never links", () => {
    const f = (o: object) => ({ id: I1, title: "Demo Film", year: null, genres: ["comedy"], status: "suggested" as const, whereToWatch: null, average: null, watchedOn: null, ...o });
    const m = movieIdeas([f({}), f({ id: I2, title: "Demo Drama", genres: ["drama"] }), f({ title: "Seen", status: "watched", watchedOn: "2026-12-01" })], { genres: ["comedy"] });
    expect(m.watchlist.map((x) => x.id)).toEqual([I1]);
    expect(m.watched.map((x) => x.title)).toEqual(["Seen"]);
    expect(m.metadataProvider).toBeNull();
  });
});

describe("leftovers", () => {
  const today = "2026-12-17";
  const base = { dish: "Dal", portions: "2", cookedOn: "", meal: "", useBy: "", note: "" };
  it("defaults to cooked today, use by tomorrow", () => {
    const r = buildLeftover(base, { today });
    expect(r.ok && r.leftover).toEqual({ dish: "Dal", portions: 2, cookedOn: today, meal: null, useBy: "2026-12-18", note: null });
  });
  it("applies the database's limits", () => {
    expect(buildLeftover({ ...base, cookedOn: "2026-12-13" }, { today }).ok).toBe(false);
    expect(buildLeftover({ ...base, cookedOn: "2026-12-18" }, { today }).ok).toBe(false);
    expect(buildLeftover({ ...base, useBy: "2026-12-23" }, { today }).ok).toBe(false);
    expect(buildLeftover({ ...base, portions: "31" }, { today }).ok).toBe(false);
    expect(buildLeftover({ ...base, meal: "brunch" }, { today }).ok).toBe(false);
  });
  it("says plainly when something is past its use-by", () => {
    expect(leftoverState("2026-12-16", today).state).toBe("past");
    expect(leftoverState("2026-12-17", today).label).toBe("Use today");
    expect(leftoverState("2026-12-18", today).label).toBe("Use by tomorrow");
  });
  it("lists leftovers on the shared cook sheet text", () => {
    expect(cookSheetText("Thursday, 17 Dec", [], [], [{ dish: "Dal", portions: 2 }])).toMatch(/Leftovers to use first: Dal \(2\)/);
  });
});

describe("scripted Intern routes the golden prompts (AI_TOOL_REGISTRY §9)", () => {
  const ask = (text: string) => mockComplete({ messages: [{ role: "user", content: text }], tools: toolDefinitions(), today: "2026-12-15" });
  const golden: [string, string][] = [
    ["Suggest a dinner for 7 under 1500 on Saturday", "suggest_menu"],
    ["What should we buy for the week?", "suggest_shopping_list"],
    ["Change my guests on Saturday to 6 guests", "draft_guest_update"],
    ["Cancel my guest notice for Saturday", "draft_guest_cancel"],
    ["Kitchen tap is leaking badly", "draft_issue"],
    ["Let's vote on buying a water purifier", "draft_poll"],
    ["Movie night ke liye comedy suggest karo", "suggest_movies"],
    ["Add Demo Film Four to the watchlist", "draft_watchlist_item"],
    ["How are we doing against the grocery budget?", "get_budget_summary"],
    ["How much have we actually saved with cashback?", "get_confirmed_savings"],
  ];
  for (const [prompt, tool] of golden) it(prompt, () => expect(ask(prompt).toolCalls[0]?.name).toBe(tool));
  it("keeps the film title's capitals", () => {
    expect(JSON.parse(ask("Add Demo Film Four to the watchlist").toolCalls[0].argumentsJson)).toEqual({ title: "Demo Film Four" });
  });
  it("answers danger with 112 first and no draft", () => {
    const r = ask("I smell gas in the kitchen");
    expect(r.toolCalls).toEqual([]);
    expect(r.message.content).toMatch(/call 112 now/);
  });
  it("suggest_menu picks up servings, budget and day", () => {
    expect(JSON.parse(ask("Suggest a dinner for 7 under 1500 on Saturday").toolCalls[0].argumentsJson)).toEqual({
      date: "2026-12-19", meal: "dinner", servings: 7, budgetPaise: 150000,
    });
  });
});
