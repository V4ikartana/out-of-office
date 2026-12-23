import { describe, expect, it } from "vitest";
import { addDays, formatBusinessDate, isIsoDate, istToday } from "@/lib/dates";
import { containsCardNumber } from "@/lib/sensitive";

describe("IST business dates (D-018)", () => {
  it("rolls over at midnight IST, not UTC", () => {
    expect(istToday(new Date("2026-12-15T18:29:59Z"))).toBe("2026-12-15");
    expect(istToday(new Date("2026-12-15T18:30:00Z"))).toBe("2026-12-16");
  });

  it("adds days across month and year ends", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });

  it("validates real calendar dates", () => {
    expect(isIsoDate("2028-02-29")).toBe(true);
    expect(isIsoDate("2026-02-29")).toBe(false);
    expect(isIsoDate("16-12-2026")).toBe(false);
  });

  it("formats a business date without shifting the day", () => {
    expect(formatBusinessDate("2026-12-01")).toBe("1 Dec 2026");
  });
});

describe("containsCardNumber", () => {
  it.each(["4111111111111111", "4111 1111 1111 1111", "5500-0000-0000-0004", "card: 378282246310005"])(
    "flags %j",
    (text) => expect(containsCardNumber(text)).toBe(true),
  );

  it.each(["4111111111111112", "UPI ref 412345678901", "Bill 2026-12-16 ₹1,000", "+91 98765 43210", ""])(
    "allows %j",
    (text) => expect(containsCardNumber(text)).toBe(false),
  );
});
