import { describe, expect, it } from "vitest";
import { isUpiId, upiPayLink } from "@/domain/finance/upi";

describe("UPI pay link (D-058)", () => {
  it("fills in payee, amount in rupees and a note", () => {
    expect(upiPayLink({ upiId: "demo.b@okdemo", name: "Demo Resident B", paise: 123456, note: "OOO settle-up" })).toBe(
      "upi://pay?pa=demo.b%40okdemo&pn=Demo%20Resident%20B&am=1234.56&cu=INR&tn=OOO%20settle-up",
    );
    expect(upiPayLink({ upiId: "xy@okdemo", name: "X", paise: 5000, note: "n" })).toContain("am=50.00");
  });
  it("refuses bad IDs and non-positive amounts", () => {
    expect(isUpiId("demo@okdemo")).toBe(true);
    expect(isUpiId("demo")).toBe(false);
    expect(upiPayLink({ upiId: "bad", name: "X", paise: 100, note: "" })).toBeNull();
    expect(upiPayLink({ upiId: "a@okdemo", name: "X", paise: 0, note: "" })).toBeNull();
  });
});
