import { describe, expect, it } from "vitest";
import { safeNextPath } from "@/lib/safe-redirect";

describe("safeNextPath (no open redirects)", () => {
  it.each([
    ["/finance", "/finance"],
    ["/finance?tab=ledger#x", "/finance?tab=ledger#x"],
    ["%2Fhousehold%2Fguests", "/household/guests"],
  ])("allows internal path %s", (input, out) => expect(safeNextPath(input)).toBe(out));

  it.each([
    "https://evil.example",
    "//evil.example/path",
    "/\\evil.example",
    "%2F%2Fevil.example",
    "javascript:alert(1)",
    "/ok\u0000",
    "relative/path",
    "%E0%A4%A",
  ])("rejects %s", (input) => expect(safeNextPath(input)).toBe("/"));

  it("uses the fallback for empty input", () => expect(safeNextPath(null, "/home")).toBe("/home"));
});
