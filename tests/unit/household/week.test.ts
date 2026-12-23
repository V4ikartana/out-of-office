import { describe, expect, it } from "vitest";
import { weekGrid, weekStart, type CalendarEvent } from "@/domain/calendar";

describe("calendar week view (D-062)", () => {
  it("starts weeks on Monday", () => {
    expect(weekStart("2026-12-17")).toBe("2026-12-14"); // Thursday
    expect(weekStart("2026-12-14")).toBe("2026-12-14");
    expect(weekStart("2026-12-20")).toBe("2026-12-14"); // Sunday
    expect(weekStart("2027-01-01")).toBe("2026-12-28");
  });
  it("gives seven days, free ones empty, events on their IST day", () => {
    const e = { uid: "social:1", source: "social", title: "Demo dinner", start: "2026-12-16T14:30:00Z", allDay: false } as CalendarEvent;
    const g = weekGrid("2026-12-14", [e]);
    expect(g.map((d) => d.date)).toEqual(["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19", "2026-12-20"]);
    expect(g[2].events.map((x) => x.title)).toEqual(["Demo dinner"]);
    expect(g.filter((d) => d.events.length).length).toBe(1);
  });
});
