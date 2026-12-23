import { describe, expect, it } from "vitest";
import { usualDifference } from "@/domain/finance/usual";

describe("usualDifference (D-070)", () => {
  it("says nothing without usual months", () => expect(usualDifference(5000, null)).toEqual({ kind: "none" }));
  it("treats within 2% as about usual", () => {
    expect(usualDifference(102000, 100000)).toEqual({ kind: "about" });
    expect(usualDifference(0, 0)).toEqual({ kind: "about" });
  });
  it("gives the difference in paise either way", () => {
    expect(usualDifference(130000, 100000)).toEqual({ kind: "more", paise: 30000 });
    expect(usualDifference(0, 15000)).toEqual({ kind: "less", paise: 15000 });
    expect(usualDifference(500, 0)).toEqual({ kind: "more", paise: 500 });
  });
});
