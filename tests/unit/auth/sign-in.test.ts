import { describe, expect, it } from "vitest";
import { callbackFailed, normaliseSignInCode } from "@/lib/sign-in";

describe("callbackFailed", () => {
  it("is true when the link came back with an error", () => {
    expect(callbackFailed(new URLSearchParams("error=access_denied&error_description=Signups+not+allowed"))).toBe(true);
    expect(callbackFailed(new URLSearchParams("error_code=signup_disabled"))).toBe(true);
  });
  it("is false for a normal code or token callback", () => {
    expect(callbackFailed(new URLSearchParams("code=abc&next=%2F"))).toBe(false);
    expect(callbackFailed(new URLSearchParams("token_hash=abc&type=email"))).toBe(false);
  });
});

describe("normaliseSignInCode", () => {
  it("accepts 6 to 10 digits, ignoring spaces and dashes people type", () => {
    expect(normaliseSignInCode("123456")).toBe("123456");
    expect(normaliseSignInCode(" 123 456 ")).toBe("123456");
    expect(normaliseSignInCode("1234-5678")).toBe("12345678");
  });
  it("refuses anything else", () => {
    expect(normaliseSignInCode("12345")).toBeNull();
    expect(normaliseSignInCode("12345678901")).toBeNull();
    expect(normaliseSignInCode("12a456")).toBeNull();
    expect(normaliseSignInCode("")).toBeNull();
  });
});
