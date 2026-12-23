import { describe, expect, it } from "vitest";
import { NAV_ITEMS, activeNavKey } from "@/components/shell/nav";
import { NAV_LABELS, displayLabel } from "@/lib/copy";

describe("navigation", () => {
  it("has exactly five destinations and no admin or hierarchy entries", () => {
    expect(NAV_ITEMS.map((i) => i.href)).toEqual(["/", "/finance", "/household/movies", "/intern", "/household"]);
    const words = NAV_ITEMS.flatMap((i) => [i.label.plain, i.label.fun ?? ""]).join(" ").toLowerCase();
    for (const banned of ["admin", "owner", "manager", "boss", "superuser", "settings for everyone"]) {
      expect(words).not.toContain(banned);
    }
  });

  it.each([
    ["/", "home"],
    ["/finance", "finance"],
    ["/finance/expenses/123", "finance"],
    ["/finance/", "finance"],
    ["/profile/install?x=1", null],
    ["/household#meals", "household"],
    ["/household/movies", "downtime"],
    ["/household/polls/abc", "downtime"],
    ["/household/groceries", "household"],
    ["/financexyz", null],
    ["/notifications", null],
  ])("%s → %s", (path, key) => {
    expect(activeNavKey(path)).toBe(key);
  });

  it("shows the humorous label by default and the plain label in plain-language mode", () => {
    expect(displayLabel(NAV_LABELS.finance)).toBe("Cost Centre");
    expect(displayLabel(NAV_LABELS.finance, true)).toBe("Money");
    expect(displayLabel(NAV_LABELS.profile)).toBe("Profile");
  });
});
