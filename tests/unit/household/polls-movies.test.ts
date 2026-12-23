/**
 * Polls (BR-DEC-01, FSD §6.10) and movies (BR-FUN-01, FSD §6.11). Demo fixtures only (D-015).
 */
import { describe, expect, it } from "vitest";
import { buildMovie, containsLink, ratingSummary } from "@/domain/movies";
import { buildPoll, checkChoices, istInstant, pollState, tallyPoll, winningOption } from "@/domain/polls";

const now = new Date("2026-12-16T06:00:00Z");
const in2days = "2026-12-18T06:00:00.000Z";

describe("creating a poll", () => {
  it("fixes the options for yes/no/abstain and trims the question", () => {
    expect(buildPoll({ question: "  Get a water purifier?  ", type: "yes_no_abstain", options: [], deadline: in2days, showResults: "after_vote" }, { now })).toEqual({
      ok: true,
      poll: { question: "Get a water purifier?", type: "yes_no_abstain", options: ["Yes", "No", "Abstain"], deadline: in2days, showResults: "after_vote" },
    });
  });

  it("needs 2–8 short distinct options for choice polls, and a deadline 1 hour to 30 days away", () => {
    const base = { question: "Which sofa?", type: "single_choice", options: ["Grey", "Blue"], deadline: in2days, showResults: "after_close" };
    expect(buildPoll(base, { now })).toMatchObject({ ok: true });
    expect(buildPoll({ ...base, options: ["Grey"] }, { now })).toMatchObject({ ok: false, field: "options" });
    expect(buildPoll({ ...base, options: ["Grey", " grey "] }, { now })).toMatchObject({ ok: false, field: "options" });
    expect(buildPoll({ ...base, options: ["x".repeat(61), "y"] }, { now })).toMatchObject({ ok: false, field: "options" });
    expect(buildPoll({ ...base, deadline: "2026-12-16T06:30:00Z" }, { now })).toMatchObject({ ok: false, field: "deadline" });
    expect(buildPoll({ ...base, deadline: "2027-01-20T06:00:00Z" }, { now })).toMatchObject({ ok: false, field: "deadline" });
    expect(buildPoll({ ...base, question: "Hi" }, { now })).toMatchObject({ ok: false, field: "question" });
  });
});

describe("voting and results", () => {
  it("checks choices for the poll type", () => {
    expect(checkChoices("yes_no_abstain", 3, [0])).toBe(true);
    expect(checkChoices("single_choice", 3, [0, 1])).toBe(false);
    expect(checkChoices("multi_choice", 3, [0, 2])).toBe(true);
    expect(checkChoices("multi_choice", 3, [0, 0])).toBe(false);
    expect(checkChoices("multi_choice", 3, [3])).toBe(false);
    expect(checkChoices("multi_choice", 3, [])).toBe(false);
  });

  it("closes at the deadline, and counts votes per option without ranking anyone", () => {
    expect(pollState({ status: "open", deadline: in2days }, now)).toBe("open");
    expect(pollState({ status: "open", deadline: in2days }, new Date(in2days))).toBe("closed");
    expect(pollState({ status: "cancelled", deadline: in2days }, now)).toBe("cancelled");
    const counts = tallyPoll(3, [{ choices: [0] }, { choices: [0, 2] }, { choices: [2] }]);
    expect(counts).toEqual([2, 0, 2]);
    expect(winningOption(counts)).toBeNull(); // a tie has no winner
    expect(winningOption([1, 3, 0])).toBe(1);
    expect(winningOption([0, 0])).toBeNull();
  });
});

describe("times typed in India", () => {
  it("turns an IST date and time into UTC", () => {
    expect(istInstant("2026-12-19", "20:30")).toBe("2026-12-19T15:00:00.000Z");
    expect(istInstant("2026-12-19", "25:00")).toBeNull();
    expect(istInstant("19/12/2026", "20:30")).toBeNull();
  });
});

describe("movies (FSD-FUN-01)", () => {
  it("takes user-entered titles and refuses links anywhere (AC1, AC2)", () => {
    expect(buildMovie({ title: " Demo Film ", year: "2019", genres: ["comedy", "drama"], whereToWatch: "Some subscription service" }, { thisYear: 2026 })).toEqual({
      ok: true,
      movie: { title: "Demo Film", year: 2019, genres: ["comedy", "drama"], whereToWatch: "Some subscription service" },
    });
    expect(buildMovie({ title: "Film", year: "", genres: [], whereToWatch: "https://example.test/watch" }, { thisYear: 2026 })).toMatchObject({ ok: false, field: "whereToWatch" });
    expect(buildMovie({ title: "www.example.test", year: "", genres: [], whereToWatch: "" }, { thisYear: 2026 })).toMatchObject({ ok: false, field: "title" });
    expect(buildMovie({ title: "Film", year: "1700", genres: [], whereToWatch: "" }, { thisYear: 2026 })).toMatchObject({ ok: false, field: "year" });
    expect(buildMovie({ title: "Film", year: "", genres: ["sports-ball"], whereToWatch: "" }, { thisYear: 2026 })).toMatchObject({ ok: false, field: "genres" });
    expect(containsLink("see example.test/x")).toBe(true);
    expect(containsLink("Season 2, ep. 3")).toBe(false);
  });

  it("shows ratings only as an average and a count", () => {
    expect(ratingSummary([5, 4, 4])).toEqual({ average: "4.3", count: 3 });
    expect(ratingSummary([])).toEqual({ average: null, count: 0 });
  });
});
