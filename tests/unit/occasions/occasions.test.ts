/** Days off, festivals and birthdays (D-087). Invented names and dates only. */
import { describe, expect, it } from "vitest";
import { birthdayOn, breakAround, daysBetween, nextBirthday, occasionLabel, occasionLine, officeLine, parseHolidayList, todaysLook, bestBridge, windowFor, type Holiday } from "@/domain/occasions";
import { LOOKS, LOOK_KEYS, safeLook, suggestLook } from "@/domain/occasions/looks";

const H = (firstDay: string, lastDay = firstDay, officeClosed = true, name = "Demo Day", look = "dayoff"): Holiday => ({ id: firstDay, name, firstDay, lastDay, look, officeClosed });

describe("breaks", () => {
  it("joins a holiday to the weekend beside it", () => {
    expect(breakAround(H("2027-03-22"), [H("2027-03-22")])).toEqual({ from: "2027-03-20", to: "2027-03-22", days: 3 }); // a Monday
    expect(breakAround(H("2027-01-27"), [H("2027-01-27")])).toEqual({ from: "2027-01-27", to: "2027-01-27", days: 1 }); // a Wednesday
  });
  it("joins holidays that touch, across a year end", () => {
    const all = [H("2027-12-31"), H("2028-01-03")]; // Friday, Monday
    expect(breakAround(all[0], all)).toEqual({ from: "2027-12-31", to: "2028-01-03", days: 4 });
  });
  it("never counts a festival as a day off", () => {
    const fest = H("2027-03-23", undefined, false);
    expect(breakAround(H("2027-03-22"), [H("2027-03-22"), fest])!.days).toBe(3);
    expect(breakAround(fest, [fest])).toBeNull();
    expect(bestBridge(fest, [fest])).toBeNull();
  });
});

describe("bridges", () => {
  it("finds the leave that joins two holidays and two weekends", () => {
    const all = [H("2027-03-22"), H("2027-03-26")]; // Monday and Friday
    const want = { leave: ["2027-03-23", "2027-03-24", "2027-03-25"], from: "2027-03-20", to: "2027-03-28", days: 9 };
    expect(bestBridge(all[0], all)).toEqual(want);
    expect(bestBridge(all[1], all)).toEqual(want);
  });
  it("prefers the least leave", () => {
    expect(bestBridge(H("2027-01-26"), [H("2027-01-26")])).toEqual({ leave: ["2027-01-25"], from: "2027-01-23", to: "2027-01-26", days: 4 }); // a Tuesday
  });
  it("suggests nothing when leave only adds itself", () => {
    expect(bestBridge(H("2027-03-22"), [H("2027-03-22")])).toBeNull(); // already a long weekend
    expect(bestBridge(H("2027-05-01"), [H("2027-05-01")])).toBeNull(); // a Saturday
  });
});

describe("words", () => {
  it("says there's no office only for a weekday the office is closed", () => {
    expect(officeLine(H("2027-03-22"), "2027-03-22")).toBe("No office today.");
    expect(officeLine(H("2027-05-01"), "2027-05-01")).toBeNull();
    expect(officeLine(H("2027-08-17", undefined, false), "2027-08-17")).toBeNull();
  });
  it("labels holidays and weekend festivals, and leaves working-day festivals alone", () => {
    expect(occasionLabel(H("2027-03-22"))).toEqual({ fun: "Officially Out of Office", plain: "Day off" });
    expect(occasionLabel(H("2027-12-25", undefined, false))).toEqual({ fun: "Out of Office anyway", plain: "Weekend festival" });
    expect(occasionLabel(H("2027-08-17", undefined, false))).toEqual({ fun: "Festival", plain: "Festival" });
  });
  it("greets by the look only when the name matches it", () => {
    expect(occasionLine(H("2027-10-29", undefined, true, "Diwali", "diwali"), "2027-10-29")).toEqual({ greeting: "Happy Diwali", line: "No office today." });
    expect(occasionLine(H("2027-10-29", undefined, true, "Office party", "diwali"), "2027-10-29")).toEqual({ greeting: null, line: "Office party. No office today." });
    expect(occasionLine(H("2027-03-26", undefined, true, "Good Friday", "goodfriday"), "2027-03-26").greeting).toBeNull();
  });
  it("says when it is", () => {
    expect(windowFor(H("2027-03-22"), "2027-03-14")).toBeNull();
    expect(windowFor(H("2027-03-22"), "2027-03-15")).toBe("before");
    expect(windowFor(H("2027-03-22", "2027-03-23"), "2027-03-23")).toBe("today");
    expect(windowFor(H("2027-03-22"), "2027-03-23")).toBeNull();
    expect(daysBetween("2027-12-31", "2028-01-01")).toBe(1);
  });
});

describe("looks", () => {
  it.each([
    ["New Year's Day", "newyear"], ["Makar Sankranti", "sankranti"], ["Republic Day", "republic"], ["Holi", "holi"], ["Dhulivandan", "holi"],
    ["Good Friday", "goodfriday"], ["Maharashtra Day / Labour Day", "maharashtra"], ["Bakri Eid", "bakrieid"], ["Eid al-Adha", "bakrieid"],
    ["Eid ul-Fitr", "eidulfitr"], ["Ramzan Eid", "eidulfitr"], ["Independence Day", "independence"], ["Gandhi Jayanti", "gandhi"], ["Diwali", "diwali"],
    ["Deepavali", "diwali"], ["Maha Shivratri", "shivratri"], ["Mahashivaratri", "shivratri"], ["Easter Sunday", "easter"], ["Ganesh Chaturthi", "ganesh"],
    ["Onam", "onam"], ["Dussehra", "dussehra"], ["Vijayadashami", "dussehra"], ["Bhai Dooj", "bhaidooj"], ["Guru Nanak Jayanti", "gurpurab"],
    ["Christmas", "christmas"], ["Gudi Padwa", "gudipadwa"], ["Hindu New Year (Gudi Padwa)", "gudipadwa"], ["Raksha Bandhan", "rakshabandhan"],
    ["Janmashtami", "janmashtami"], ["Krishna Janmashtami", "janmashtami"], ["Founders' Day", "dayoff"],
  ])("%s → %s", (name, look) => expect(suggestLook(name, true)).toBe(look));
  it("falls back to a plain look", () => {
    expect(suggestLook("Harvest", false)).toBe("festival");
    expect(safeLook("nope", true)).toBe("dayoff");
    expect(safeLook("toString", false)).toBe("festival");
  });
  it("keeps greetings short enough for one line, and none on quiet days", () => {
    for (const k of LOOK_KEYS) {
      const l = LOOKS[k] as { greet?: string; quiet?: true };
      expect((l.greet ?? "").length, k).toBeLessThanOrEqual(15);
      if (l.quiet) expect(l.greet, k).toBeUndefined();
    }
  });
});

describe("what the flat wears", () => {
  const h = H("2027-10-29", "2027-10-30", true, "Diwali", "diwali");
  it("changes at midnight, and a birthday comes first", () => {
    expect(todaysLook("2027-10-27", [h], [])).toBeNull();
    expect(todaysLook("2027-10-30", [h], [])).toEqual({ look: "diwali", name: "" });
    expect(todaysLook("2027-10-30", [h], ["Demo Resident A"])).toEqual({ look: "birthday", name: "Demo Resident A" });
    expect(todaysLook("2027-10-30", [], ["Demo A", "Demo B"])).toEqual({ look: "birthday", name: "Demo A & Demo B" });
  });
});

describe("birthdays", () => {
  it("keeps 29 February on the 28th in other years", () => {
    expect(birthdayOn(2, 29, 2027)).toBe("2027-02-28");
    expect(birthdayOn(2, 29, 2028)).toBe("2028-02-29");
    expect(nextBirthday(2, 29, "2027-03-01")).toBe("2028-02-29");
    expect(nextBirthday(1, 3, "2026-12-30")).toBe("2027-01-03");
    expect(nextBirthday(1, 3, "2027-01-03")).toBe("2027-01-03");
  });
});

describe("pasting a list", () => {
  const read = (t: string) => parseHolidayList(t, "2026-12-23").map((r) => (r.ok ? `${r.item.firstDay}${r.item.lastDay === r.item.firstDay ? "" : `>${r.item.lastDay}`} ${r.item.name}${r.item.officeClosed ? "" : " *"}` : `? ${r.reason}`));
  it("reads dates the way people write them", () => {
    expect(read("1 Jan 2027, New Year\n26th January - Republic Day\nHoli: 22 March 2027\n2027-04-14 Demo Fair\n15/08/2027 Independence Day\nJan 15 Makar Sankranti\nFriday, 26 Mar 2027 | Good Friday\n17-May-2027\tBakri Eid"))
      .toEqual(["2027-01-01 New Year", "2027-01-26 Republic Day", "2027-03-22 Holi", "2027-04-14 Demo Fair", "2027-08-15 Independence Day", "2027-01-15 Makar Sankranti", "2027-03-26 Good Friday", "2027-05-17 Bakri Eid"]);
  });
  it("reads ranges, including over a month or year end", () => {
    for (const [line, want] of [
      ["29-30 Oct 2027 Diwali", "2027-10-29>2027-10-30 Diwali"],
      ["29 and 30 Oct Diwali", "2027-10-29>2027-10-30 Diwali"],
      ["Oct 29 - 30, 2027 Diwali", "2027-10-29>2027-10-30 Diwali"],
      ["30 Oct - 1 Nov Demo Fair", "2027-10-30>2027-11-01 Demo Fair"],
      ["31 Dec to 1 Jan Demo Night", "2026-12-31>2027-01-01 Demo Night"],
      ["31 Dec to 1 Jan 2028 Demo Night", "2027-12-31>2028-01-01 Demo Night"],
      ["29 Oct 2027 – 30 Oct 2027 Diwali", "2027-10-29>2027-10-30 Diwali"],
    ])
      expect(read(line)).toEqual([want]);
  });
  it("marks festivals, skips bullets and blank lines, and keeps numbers in names", () => {
    expect(read("\n• 25 Dec 2027 Christmas (festival)\n1. 5 June 2027 Demo Fair *\n\n4 July 2027 Demo Day 2")).toEqual(["2027-12-25 Christmas *", "2027-06-05 Demo Fair *", "2027-07-04 Demo Day 2"]);
  });
  it("gives a reason for lines it can't read, and keeps the rest", () => {
    expect(read("Demo Day\n31 Feb 2027 Oops\n5 May 2027\n1 May - 20 May 2027 Long one\n6 May 2027 Fine")).toEqual([
      "? There's no date here.", "? That date doesn't exist.", "? There's no name here.", "? A day off can last 7 days at most.", "2027-05-06 Fine",
    ]);
    expect(read("1 Jan 2020 Old")).toEqual(["? That's in the past."]);
  });
  it("spots overlaps inside the list", () => {
    expect(read("29-30 Oct 2027 Diwali\n30 Oct 2027 Demo Day")[1]).toBe("? That overlaps Diwali.");
  });
});

describe("quiet days", () => {
  it("never carry the joke label", () => {
    const h = { id: "1", name: "Good Friday", firstDay: "2027-03-26", lastDay: "2027-03-26", look: "goodfriday" as const, officeClosed: true };
    expect(occasionLabel(h).fun).toBe("Day off");
    expect(occasionLabel({ ...h, look: "holi" }).fun).toBe("Officially Out of Office");
    expect(occasionLabel({ ...h, firstDay: "2027-03-06", lastDay: "2027-03-06", look: "shivratri", officeClosed: false }).fun).toBe("Weekend festival");
  });
});

describe("New Year's Eve", () => {
  it("has its own look, and never wishes a happy new year a day early", () => {
    for (const n of ["New Year's Eve", "New Year\u2019s Eve", "New Years Eve", "31st Night"]) expect(suggestLook(n, false), n).toBe("newyearseve");
    for (const n of ["New Year's Day", "New Year"]) expect(suggestLook(n, true), n).toBe("newyear");
    const eve = { id: "1", name: "New Year's Eve", firstDay: "2026-12-31", lastDay: "2026-12-31", look: "newyearseve" as const, officeClosed: false };
    expect(occasionLine(eve, "2026-12-31").greeting).toBeNull();
  });
});
