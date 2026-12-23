import { describe, expect, it } from "vitest";
import { ownerPercentsFromSplit } from "@/domain/assets";

describe("ownerPercentsFromSplit (D-072)", () => {
  it("turns an expense split into owner percentages that total exactly 100", () => {
    const p = ownerPercentsFromSplit(
      [{ userId: "a", sharePaise: 100000 }, { userId: "b", sharePaise: 100000 }, { userId: "c", sharePaise: 100000 }],
      "seed",
    );
    expect(Object.values(p).reduce((n, v) => n + Math.round(Number(v) * 100), 0)).toBe(10000);
    expect(Object.values(p).sort()).toEqual(["33.33", "33.33", "33.34"]);
  });
  it("keeps uneven splits and drops people with no share", () => {
    expect(ownerPercentsFromSplit([{ userId: "a", sharePaise: 75000 }, { userId: "b", sharePaise: 25000 }, { userId: "c", sharePaise: 0 }], "s")).toEqual({ a: "75", b: "25" });
    expect(ownerPercentsFromSplit([], "s")).toEqual({});
  });
});
