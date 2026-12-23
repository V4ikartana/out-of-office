import { describe, expect, it } from "vitest";
import { nightLabel, nightWhen, timeLeft, visibleTally } from "@/domain/movies/downtime";

const now = new Date("2026-12-17T06:30:00Z"); // 12:00 IST

describe("Downtime helpers (D-057)", () => {
  it("says how long a vote has left in plain words", () => {
    expect(timeLeft("2026-12-19T07:00:00Z", now)).toBe("2d left");
    expect(timeLeft("2026-12-17T11:30:00Z", now)).toBe("5h left");
    expect(timeLeft("2026-12-17T06:50:00Z", now)).toBe("20m left");
    expect(timeLeft("2026-12-17T06:00:00Z", now)).toBe("Closed");
  });

  it("names movie night in India time, today first", () => {
    expect(nightLabel("2026-12-17T15:30:00Z", now)).toBe("Movie night at 9 PM");
    expect(nightLabel("2026-12-18T15:45:00Z", now)).toBe("Movie night tomorrow at 9:15 PM");
    expect(nightLabel("2026-12-19T14:30:00Z", now)).toBe("Movie night Sat at 8 PM");
    expect(nightLabel("2027-01-02T14:30:00Z", now)).toBe("Movie night 2 Jan at 8 PM");
  });

  it("writes a night's date the way people say it", () => {
    expect(nightWhen("2026-12-20T15:30:00Z")).toBe("Sun 20 Dec, 9 PM");
    expect(nightWhen("2026-12-20T15:45:00Z")).toBe("Sun 20 Dec, 9:15 PM");
  });

  it("hides counts the viewer may not see yet", () => {
    const votes = [{ userId: "me", choices: [1] }, { userId: "x", choices: [0] }];
    expect(visibleTally({ showResults: "after_vote", open: true, options: 2, votes, me: "me" })).toEqual([1, 1]);
    expect(visibleTally({ showResults: "after_vote", open: true, options: 2, votes: [votes[1]], me: "me" })).toBeNull();
    expect(visibleTally({ showResults: "after_close", open: true, options: 2, votes, me: "me" })).toBeNull();
    expect(visibleTally({ showResults: "after_close", open: false, options: 2, votes, me: "me" })).toEqual([1, 1]);
  });
});
