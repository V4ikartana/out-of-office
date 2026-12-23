import { describe, expect, it } from "vitest";
import {
  buildFoodPrefs,
  buildSlot,
  consolidateNotes,
  cookSheetText,
  effectiveState,
  isPastCutoff,
  mealCutoff,
  parseTags,
  servings,
  weekDates,
  weekStart,
} from "@/domain/meals";
import {
  agenda,
  buildSocialEvent,
  eventDate,
  groupByDate,
  toIcs,
  type CalendarEvent,
} from "@/domain/calendar";

describe("meals (FSD §6.1)", () => {
  it("computes default cut-offs in IST", () => {
    expect(mealCutoff("2026-12-17", "breakfast")).toBe(
      "2026-12-16T15:30:00.000Z",
    ); // 21:00 IST the day before
    expect(mealCutoff("2026-12-17", "lunch")).toBe("2026-12-17T03:30:00.000Z"); // 09:00 IST
    expect(mealCutoff("2026-12-17", "dinner")).toBe("2026-12-17T09:30:00.000Z"); // 15:00 IST
    expect(
      isPastCutoff("2026-12-17", "lunch", new Date("2026-12-17T03:29:59Z")),
    ).toBe(false);
    expect(
      isPastCutoff("2026-12-17", "lunch", new Date("2026-12-17T03:30:00Z")),
    ).toBe(true);
  });

  it("finds the Monday of the week", () => {
    expect(weekStart("2026-12-16")).toBe("2026-12-14"); // Wednesday
    expect(weekStart("2026-12-14")).toBe("2026-12-14");
    expect(weekStart("2026-12-20")).toBe("2026-12-14"); // Sunday
    expect(weekDates("2026-12-28")).toEqual([
      "2026-12-28",
      "2026-12-29",
      "2026-12-30",
      "2026-12-31",
      "2027-01-01",
      "2027-01-02",
      "2027-01-03",
    ]);
  });

  it("uses my default unless I chose for this slot; opting out reduces servings by one (AC1)", () => {
    expect(effectiveState(null, "in")).toBe("in");
    expect(effectiveState("out", "in")).toBe("out");
    expect(servings({ inCount: 3, extraServings: 2 })).toBe(5);
    expect(servings({ inCount: 2, extraServings: 2 })).toBe(4);
    expect(servings({ inCount: 3, extraServings: 2, cancelled: true })).toBe(0);
  });

  it("validates a slot", () => {
    const ok = buildSlot(
      {
        date: "2026-12-17",
        meal: "dinner",
        dish: " Dal  rice ",
        notesForCook: "",
        extraServings: "",
      },
      { today: "2026-12-16" },
    );
    expect(ok.ok && ok.slot).toEqual({
      date: "2026-12-17",
      meal: "dinner",
      dish: "Dal rice",
      notesForCook: null,
      extraServings: 0,
    });
    const bad = buildSlot(
      {
        date: "2026-12-01",
        meal: "brunch",
        dish: "x".repeat(121),
        notesForCook: "",
        extraServings: "21",
      },
      { today: "2026-12-16" },
    );
    expect(bad.ok).toBe(false);
    if (!bad.ok)
      expect(bad.errors.map((e) => e.field).sort()).toEqual([
        "date",
        "dish",
        "extraServings",
        "meal",
      ]);
    expect(
      buildSlot(
        {
          date: "2027-03-01",
          meal: "lunch",
          dish: "",
          notesForCook: "",
          extraServings: "0",
        },
        { today: "2026-12-16" },
      ).ok,
    ).toBe(false);
  });

  it("parses tags and needs consent before the first save", () => {
    expect(parseTags("Peanuts, shellfish ,, peanuts")).toEqual([
      "peanuts",
      "shellfish",
    ]);
    const base = {
      diet: "vegetarian",
      allergies: "peanuts",
      dislikes: "",
      shareWithHousehold: false,
      shareWithCookSheet: true,
    };
    expect(
      buildFoodPrefs({ ...base, consent: false, alreadyConsented: false }).ok,
    ).toBe(false);
    expect(
      buildFoodPrefs({ ...base, consent: false, alreadyConsented: true }).ok,
    ).toBe(true);
    const r = buildFoodPrefs({
      ...base,
      consent: true,
      alreadyConsented: false,
    });
    expect(r.ok && r.prefs).toMatchObject({
      diet: "vegetarian",
      allergies: ["peanuts"],
      shareWithCookSheet: true,
    });
    expect(
      buildFoodPrefs({
        ...base,
        diet: "carnivore",
        consent: true,
        alreadyConsented: false,
      }).ok,
    ).toBe(false);
    expect(
      buildFoodPrefs({
        ...base,
        allergies: Array.from({ length: 21 }, (_, i) => `a${i}`).join(","),
        consent: true,
        alreadyConsented: false,
      }).ok,
    ).toBe(false);
  });

  it("builds a cook sheet without names and without AI (AC4)", () => {
    const notes = [
      { diet: "vegetarian", allergies: ["peanuts"] },
      { diet: "vegetarian", allergies: ["shellfish", "peanuts"] },
    ];
    expect(consolidateNotes(notes)).toEqual({
      diets: [{ label: "Vegetarian", count: 2 }],
      allergies: ["peanuts", "shellfish"],
    });
    const text = cookSheetText(
      "Thu 17 Dec",
      [
        {
          meal: "lunch",
          dish: "Rajma chawal",
          notesForCook: "Less oil",
          inCount: 2,
          extraServings: 1,
          lateChanges: 1,
          cancelled: false,
        },
        {
          meal: "dinner",
          dish: null,
          notesForCook: null,
          inCount: 3,
          extraServings: 0,
          lateChanges: 0,
          cancelled: true,
        },
      ],
      notes,
    );
    expect(text).toContain("Breakfast: not planned");
    expect(text).toContain("Lunch: Rajma chawal · 3 servings");
    expect(text).toContain("Changed after the cut-off");
    expect(text).toContain("Dinner: cancelled");
    expect(text).toContain(
      "Allergies: peanuts, shellfish (please check ingredients)",
    );
  });
});

const ev = (over: Partial<CalendarEvent>): CalendarEvent => ({
  uid: "social:1",
  source: "social",
  title: "Board games",
  allDay: false,
  start: "2026-12-18T14:30:00.000Z",
  end: null,
  location: null,
  description: null,
  href: null,
  ...over,
});

describe("calendar (FSD §6.6)", () => {
  it("dates timed events in IST and sorts all-day first", () => {
    expect(eventDate(ev({ start: "2026-12-18T19:00:00.000Z" }))).toBe(
      "2026-12-19",
    ); // 00:30 IST next day
    const list = agenda(
      [
        ev({ uid: "social:late", start: "2026-12-18T14:30:00.000Z" }),
        ev({
          uid: "rent:1",
          source: "rent",
          allDay: true,
          start: "2026-12-18",
        }),
        ev({ uid: "social:old", start: "2026-12-01T10:00:00.000Z" }),
      ],
      { from: "2026-12-16", to: "2027-03-16" },
    );
    expect(list.map((e) => e.uid)).toEqual(["rent:1", "social:late"]);
    expect(groupByDate(list)).toHaveLength(1);
  });

  it("validates social events, typed in IST", () => {
    const r = buildSocialEvent(
      {
        title: "Movie night",
        date: "2026-12-18",
        allDay: false,
        startTime: "20:00",
        endTime: "23:00",
        location: "Living room",
        description: "",
      },
      { today: "2026-12-16" },
    );
    expect(r.ok && r.event).toEqual({
      title: "Movie night",
      allDay: false,
      startsAt: "2026-12-18T14:30:00.000Z",
      endsAt: "2026-12-18T17:30:00.000Z",
      location: "Living room",
      description: null,
    });
    const bad = buildSocialEvent(
      {
        title: "",
        date: "2026-12-18",
        allDay: false,
        startTime: "20:00",
        endTime: "19:00",
        location: "",
        description: "",
      },
      { today: "2026-12-16" },
    );
    expect(bad.ok).toBe(false);
    if (!bad.ok)
      expect(bad.errors.map((e) => e.field).sort()).toEqual([
        "endTime",
        "title",
      ]);
    const allDay = buildSocialEvent(
      {
        title: "Holi",
        date: "2027-03-04",
        allDay: true,
        startTime: "",
        endTime: "",
        location: "",
        description: "",
      },
      { today: "2026-12-16" },
    );
    expect(allDay.ok && allDay.event.startsAt).toBe("2027-03-03T18:30:00.000Z");
  });

  it("exports valid iCalendar text with escaping, folding and stable UIDs", () => {
    const ics = toIcs(
      [
        ev({
          title: "Dinner, drinks; games",
          description: "Line one\nline two",
          location: "Terrace",
        }),
        ev({
          uid: "rent:abc",
          source: "rent",
          allDay: true,
          start: "2026-12-31",
          title: "Rent due",
        }),
        ev({ uid: "social:long", title: "x".repeat(120) }),
      ],
      { now: new Date("2026-12-16T06:00:00.000Z"), host: "ooo.example.test" },
    );
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics).toContain("SUMMARY:Dinner\\, drinks\\; games");
    expect(ics).toContain("DESCRIPTION:Line one\\nline two");
    expect(ics).toContain("DTSTART:20261218T143000Z");
    expect(ics).toContain(
      "DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101",
    );
    expect(ics).toContain("UID:rent:abc@ooo.example.test");
    expect(ics).toContain("DTSTAMP:20261216T060000Z");
    for (const line of ics.split("\r\n"))
      expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    expect(ics).not.toMatch(/[^\r]\n/); // CRLF only
  });
});
