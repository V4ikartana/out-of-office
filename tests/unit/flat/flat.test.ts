import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ROOMS, lightsLine, litRooms, placeFor, skyAt } from "@/domain/flat";
import { ROOM_LISTS } from "@/domain/flat/lists";
import { BOUNCE, SETTLE } from "@/lib/spring";

const APP = join(process.cwd(), "src/app/(app)");
const pages = readdirSync(APP, { recursive: true, encoding: "utf8" })
  .filter((f) => /(^|\/)page\.tsx$/.test(f))
  .map((f) => "/" + f.replace(/\/?page\.tsx$/, ""));

describe("every page has a place in the flat", () => {
  it("finds the signed-in pages", () => expect(pages.length).toBeGreaterThanOrEqual(70));
  it.each(pages)("%s", (path) => {
    const p = placeFor(path);
    expect(p.room ?? p.depth).not.toBe("sub");
  });
  it("links only to pages that exist", () => {
    for (const i of Object.values(ROOM_LISTS).flat()) expect(pages).toContain(i.href);
  });
  it("keeps every link the old hub screens had", () => {
    const money = ["rent", "cashback", "bills", "deposits", "digest", "me", "summary", "budgets", "statements", "ledger", "settlements", "export"];
    const house = ["groceries", "decisions", "staff", "guests", "meals", "calendar", "issues", "emergency", "pantry", "vault", "polls", "movies", "assets", "residents", "move-in"];
    expect(ROOM_LISTS.money.map((i) => i.href)).toEqual(expect.arrayContaining(money.map((k) => `/finance/${k}`)));
    expect(ROOM_LISTS.house.map((i) => i.href)).toEqual(expect.arrayContaining(house.map((k) => `/household/${k}`)));
  });
});

describe("placeFor", () => {
  it.each([
    ["/", null, "home"],
    ["/finance", "money", "hub"],
    ["/finance/expenses/abc?added=1", "money", "sub"],
    ["/household/movies/", "downtime", "hub"],
    ["/household/polls/abc", "downtime", "sub"],
    ["/household/groceries", "food", "sub"],
    ["/household/emergency", "house", "plain"],
    ["/profile/display", "house", "sub"],
    ["/financexyz", null, "sub"],
  ])("%s", (path, room, depth) => expect(placeFor(path)).toEqual({ room, depth }));
});

describe("lights", () => {
  const none = { paymentsToConfirm: 0, filmVotes: 0, mealVotes: 0, decisions: 0, rulesToAccept: false, urgentRepairs: 0 };
  it("are all off when nothing waits on you", () => {
    expect(litRooms(none)).toEqual([]);
    expect(lightsLine(0)).toMatch(/off/);
  });
  it("light the room the task is in", () => {
    expect(litRooms({ ...none, paymentsToConfirm: 1 })).toEqual(["money"]);
    expect(litRooms({ ...none, mealVotes: 1, filmVotes: 2 })).toEqual(["downtime", "food"]);
    expect(litRooms({ ...none, rulesToAccept: true })).toEqual(["house"]);
    expect(lightsLine(1)).toBe("One room has a light on for you.");
    expect(lightsLine(3)).toBe("3 rooms have a light on for you.");
  });
});

describe("sky", () => {
  const lum = (rgb: string) => {
    const [r, g, b] = rgb.match(/\d+/g)!.map((n) => +n / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  it("keeps white text readable (WCAG AA) at every hour", () => {
    for (let h = 0; h < 24; h += 0.25) expect(1.05 / (lum(skyAt(h).rgb) + 0.05), `hour ${h}`).toBeGreaterThanOrEqual(4.5);
  });
  it("has the sun by day and the moon by night, always above the roof", () => {
    expect(skyAt(12).day).toBe(true);
    expect(skyAt(23).day).toBe(false);
    for (let h = 0; h < 24; h += 0.5) {
      expect(skyAt(h).y).toBeLessThan(ROOMS.intern.y);
      expect(skyAt(h).x).toBeGreaterThan(ROOMS.intern.x + 19); // never behind the greeting
    }
  });
});

describe("spring", () => {
  it("starts at rest, ends on target and overshoots only when bouncy", () => {
    const pts = (e: string) => e.slice(7, -1).split(",").map(Number);
    for (const e of [SETTLE, BOUNCE]) {
      expect(pts(e)[0]).toBe(0);
      expect(pts(e).at(-1)).toBe(1);
    }
    expect(Math.max(...pts(SETTLE))).toBeLessThan(1.02);
    expect(Math.max(...pts(BOUNCE))).toBeGreaterThan(1.1);
  });
});
