/**
 * Repairs (BR-CARE-01, FSD §6.7) and the emergency page. Demo fixtures only (D-015).
 */
import { describe, expect, it } from "vitest";
import {
  EMERGENCY_NUMBERS,
  buildContact,
  buildIssue,
  canMoveTo,
  effectiveStatus,
  needsEmergencyBanner,
  nextSteps,
} from "@/domain/repairs";

const ok = { title: "Kitchen tap leaking", category: "plumbing", severity: "medium", details: "" };

describe("reporting an issue", () => {
  it("accepts a plain report and trims it", () => {
    expect(buildIssue({ ...ok, title: "  Kitchen tap leaking  " })).toEqual({
      ok: true,
      issue: { title: "Kitchen tap leaking", category: "plumbing", severity: "medium", details: null },
    });
  });

  it("refuses short titles, unknown choices, long details and ID numbers", () => {
    expect(buildIssue({ ...ok, title: "ab" })).toMatchObject({ ok: false, field: "title" });
    expect(buildIssue({ ...ok, category: "vibes" })).toMatchObject({ ok: false, field: "category" });
    expect(buildIssue({ ...ok, severity: "meh" })).toMatchObject({ ok: false, field: "severity" });
    expect(buildIssue({ ...ok, details: "x".repeat(1001) })).toMatchObject({ ok: false, field: "details" });
    expect(buildIssue({ ...ok, details: "Landlord Aadhaar 1234 5678 9012" })).toMatchObject({ ok: false, field: "details" });
  });

  it("shows the emergency banner for urgent, and for high electrical or security issues", () => {
    expect(needsEmergencyBanner("other", "urgent")).toBe(true);
    expect(needsEmergencyBanner("electrical", "high")).toBe(true);
    expect(needsEmergencyBanner("security", "high")).toBe(true);
    expect(needsEmergencyBanner("electrical", "medium")).toBe(false);
    expect(needsEmergencyBanner("plumbing", "high")).toBe(false);
  });
});

describe("status", () => {
  it("follows open → in progress → resolved → closed, with won't fix and reopen", () => {
    expect(canMoveTo("open", "in_progress")).toBe(true);
    expect(canMoveTo("open", "resolved")).toBe(true);
    expect(canMoveTo("in_progress", "wont_fix")).toBe(true);
    expect(canMoveTo("resolved", "open")).toBe(true);
    expect(canMoveTo("resolved", "wont_fix")).toBe(false);
    expect(canMoveTo("closed", "open")).toBe(false);
    expect(canMoveTo("wont_fix", "open")).toBe(false);
    expect(nextSteps("open")).toEqual(["in_progress", "resolved", "wont_fix"]);
  });

  it("closes a resolved issue 7 days after it was resolved", () => {
    const resolvedAt = "2026-12-01T10:00:00Z";
    expect(effectiveStatus({ status: "resolved", resolvedAt }, new Date("2026-12-08T09:59:00Z"))).toBe("resolved");
    expect(effectiveStatus({ status: "resolved", resolvedAt }, new Date("2026-12-08T10:00:00Z"))).toBe("closed");
    expect(effectiveStatus({ status: "open", resolvedAt: null }, new Date())).toBe("open");
  });
});

describe("contacts and emergency numbers", () => {
  it("keeps a contact's name, kind and number", () => {
    expect(buildContact({ name: " Building security ", kind: "building", phone: "+91 98765 43210", note: "" })).toEqual({
      ok: true,
      contact: { name: "Building security", kind: "building", phone: "+919876543210", note: null },
    });
    expect(buildContact({ name: "Gas leak line", kind: "utility", phone: "1906", note: "" })).toMatchObject({ ok: true });
    expect(buildContact({ name: "X", kind: "plumber", phone: "call him", note: "" })).toMatchObject({ ok: false, field: "phone" });
    expect(buildContact({ name: "X", kind: "boss", phone: "1906", note: "" })).toMatchObject({ ok: false, field: "kind" });
  });

  it("accepts a number pasted from a phone's contacts, with hidden marks and odd spaces", () => {
    const ok = (phone: string) => buildContact({ name: "Demo landlord", kind: "landlord", phone, note: "" });
    for (const pasted of [
      "\u202A+91 98765 43210\u202C", // iOS Contacts wraps numbers in direction marks
      "\u200E+919876543210", // a left-to-right mark from WhatsApp
      "+91\u00A098765\u00A043210", // non-breaking spaces
      "+91\u202F98765\u202F43210", // narrow no-break spaces
      "\uFF0B919876543210", // a full-width plus
      "+91 98765\u201343210", // an en dash
      "+91.98765.43210",
      " +919876543210\uFEFF",
    ]) {
      expect(ok(pasted), JSON.stringify(pasted)).toEqual({
        ok: true,
        contact: { name: "Demo landlord", kind: "landlord", phone: "+919876543210", note: null },
      });
    }
    expect(ok("\uFF10\uFF12\uFF10 2612 3456")).toMatchObject({ ok: true, contact: { phone: "02026123456" } });
    // Letters and stray symbols are still refused rather than silently dropped.
    for (const bad of ["+91 98765 4321O", "98765#43210", "+91 98765 43210 ext 2", "++919876543210"]) {
      expect(ok(bad), bad).toMatchObject({ ok: false, field: "phone" });
    }
  });

  it("lists 112 first, as tel: numbers", () => {
    expect(EMERGENCY_NUMBERS[0]).toMatchObject({ number: "112" });
    for (const n of EMERGENCY_NUMBERS) expect(n.number).toMatch(/^\d{3,4}$/);
  });
});
