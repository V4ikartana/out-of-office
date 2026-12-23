import { describe, expect, it } from "vitest";
import {
  absenceText,
  buildAbsence,
  buildProvider,
  buildScheduleSlot,
  buildStaffTerms,
  cookAwayDates,
  payPeriod,
  periodLabel,
} from "@/domain/staff";
import { renderInbox } from "@/domain/notifications";
import { containsIdNumber } from "@/lib/sensitive";

const provider = {
  name: "Demo Cook",
  role: "cook",
  phone: "",
  phoneConsent: false,
  payCycle: "monthly",
  notes: "",
};

describe("service providers (FSD §6.5)", () => {
  it("keeps the minimum: a first name or alias, role and pay cycle", () => {
    const r = buildProvider(provider);
    expect(r.ok && r.provider).toEqual({
      displayName: "Demo Cook",
      role: "cook",
      phone: null,
      payCycle: "monthly",
      notes: null,
    });
  });

  it("stores a phone only with their consent, normalised to +91 (AC4)", () => {
    const noConsent = buildProvider({ ...provider, phone: "98765 43210" });
    expect(!noConsent.ok && noConsent.errors.map((e) => e.field)).toEqual([
      "phoneConsent",
    ]);
    for (const phone of [
      "9876543210",
      "+91 98765 43210",
      "098765-43210",
      "919876543210",
    ]) {
      const r = buildProvider({ ...provider, phone, phoneConsent: true });
      expect(r.ok && r.provider.phone).toBe("+919876543210");
    }
    const bad = buildProvider({
      ...provider,
      phone: "12345",
      phoneConsent: true,
    });
    expect(!bad.ok && bad.errors[0].field).toBe("phone");
  });

  it("refuses ID numbers in any text field (AC4)", () => {
    expect(containsIdNumber("Aadhaar 1234 5678 9012")).toBe(true);
    expect(containsIdNumber("123456789012")).toBe(true);
    expect(containsIdNumber("PAN ABCDE1234F")).toBe(true);
    expect(containsIdNumber("Comes at 7, leaves by 9; 2 rotis each")).toBe(
      false,
    );
    expect(containsIdNumber("call 9876543210")).toBe(false); // a 10-digit phone isn't an ID
    const r = buildProvider({ ...provider, notes: "Aadhaar 1234-5678-9012" });
    expect(!r.ok && r.errors.map((e) => e.field)).toEqual(["notes"]);
    const n = buildProvider({ ...provider, name: "ABCDE1234F" });
    expect(!n.ok && n.errors[0].field).toBe("name");
  });

  it("has no ratings, scores or salary on the provider form", () => {
    const r = buildProvider({
      ...provider,
      rating: "5",
      salary: "10000",
    } as typeof provider);
    expect(r.ok && Object.keys(r.provider).sort()).toEqual([
      "displayName",
      "notes",
      "payCycle",
      "phone",
      "role",
    ]);
  });
});

describe("schedule and absences", () => {
  it("takes weekly slots with an end after the start", () => {
    expect(
      buildScheduleSlot({
        weekday: "1",
        start: "07:00",
        end: "09:30",
        tasks: "Breakfast and lunch",
      }),
    ).toEqual({
      ok: true,
      slot: {
        weekday: 1,
        startTime: "07:00",
        endTime: "09:30",
        tasks: "Breakfast and lunch",
      },
    });
    expect(
      buildScheduleSlot({
        weekday: "8",
        start: "07:00",
        end: "09:00",
        tasks: "",
      }).ok,
    ).toBe(false);
    expect(
      buildScheduleSlot({
        weekday: "2",
        start: "09:00",
        end: "08:00",
        tasks: "",
      }).ok,
    ).toBe(false);
  });

  it("records an absence of up to 31 days, reason optional", () => {
    const today = "2026-12-16";
    expect(
      buildAbsence(
        { from: "2026-12-17", to: "", reason: "", note: "" },
        { today },
      ),
    ).toEqual({
      ok: true,
      absence: {
        dateFrom: "2026-12-17",
        dateTo: "2026-12-17",
        reason: null,
        replacementNote: null,
      },
    });
    expect(
      buildAbsence(
        { from: "2026-12-17", to: "2026-12-16", reason: "", note: "" },
        { today },
      ).ok,
    ).toBe(false);
    expect(
      buildAbsence(
        { from: "2026-12-17", to: "2027-02-01", reason: "", note: "" },
        { today },
      ).ok,
    ).toBe(false);
    expect(
      buildAbsence(
        { from: "2026-10-01", to: "", reason: "", note: "" },
        { today },
      ).ok,
    ).toBe(false);
    expect(
      buildAbsence(
        { from: "2026-12-17", to: "", reason: "punished", note: "" },
        { today },
      ).ok,
    ).toBe(false);
  });

  it("marks the meal days a cook is away, ignoring other roles and cancelled absences (AC1)", () => {
    const away = cookAwayDates(
      [
        {
          role: "cook",
          dateFrom: "2026-12-17",
          dateTo: "2026-12-18",
          status: "reported",
        },
        {
          role: "maid",
          dateFrom: "2026-12-19",
          dateTo: "2026-12-19",
          status: "reported",
        },
        {
          role: "cook",
          dateFrom: "2026-12-20",
          dateTo: "2026-12-20",
          status: "cancelled",
        },
        {
          role: "cook",
          dateFrom: "2026-12-10",
          dateTo: "2026-12-15",
          status: "reported",
        },
      ],
      { from: "2026-12-14", to: "2026-12-20" },
    );
    expect([...away].sort()).toEqual([
      "2026-12-14",
      "2026-12-15",
      "2026-12-17",
      "2026-12-18",
    ]);
  });

  it("words absences neutrally, with the joke only as the second label", () => {
    expect(
      absenceText("cook", "2026-12-17", "2026-12-17", "2026-12-16"),
    ).toEqual({
      plain: "Cook unavailable tomorrow",
      fun: "Managed service interruption: cook unavailable tomorrow.",
    });
    expect(
      absenceText("maid", "2026-12-18", "2026-12-20", "2026-12-16").plain,
    ).toBe("Maid unavailable Fri 18 Dec – Sun 20 Dec");
    const inbox = renderInbox({
      eventType: "service.absence",
      actorName: "Demo Resident B",
      payload: { role: "cook", date_from: "2026-12-17", date_to: "2026-12-17" },
      title: "",
      body: "",
    });
    expect(inbox.text).toContain("Cook unavailable");
  });
});

describe("pay periods and salary terms", () => {
  it("names one period per pay cycle", () => {
    expect(payPeriod("monthly", "2026-12-16")).toBe("2026-12");
    expect(payPeriod("weekly", "2026-12-16")).toBe("2026-W51");
    expect(payPeriod("weekly", "2027-01-01")).toBe("2026-W53");
    expect(payPeriod("weekly", "2026-01-01")).toBe("2026-W01");
    expect(payPeriod("per_visit", "2026-12-16")).toBe("2026-12-16");
    expect(periodLabel("2026-12")).toBe("December 2026");
    expect(periodLabel("2026-W51")).toBe("Week 51, 2026");
  });

  it("builds the salary proposal in paise; salary only changes this way (AC3)", () => {
    expect(
      buildStaffTerms({
        providerId: "p1",
        salary: "12,500",
        payCycle: "monthly",
      }),
    ).toEqual({
      ok: true,
      payload: {
        provider_id: "p1",
        agreed_salary_paise: 1_250_000,
        pay_cycle: "monthly",
      },
    });
    expect(
      buildStaffTerms({ providerId: "p1", salary: "0", payCycle: "monthly" })
        .ok,
    ).toBe(false);
    expect(
      buildStaffTerms({ providerId: "p1", salary: "500", payCycle: "hourly" })
        .ok,
    ).toBe(false);
  });
});

describe("staff on the calendar", () => {
  it("exports a multi-day absence as one all-day event ending the day after", async () => {
    const { toIcs } = await import("@/domain/calendar");
    const ics = toIcs(
      [
        {
          uid: "staff-absence:a1",
          source: "staff",
          title: "Cook unavailable",
          allDay: true,
          start: "2026-12-18",
          end: "2026-12-20",
          location: null,
          description: null,
          href: "/household/staff/p1",
        },
      ],
      { host: "ooo.example.test", now: new Date("2026-12-16T00:00:00Z") },
    );
    expect(ics).toContain("DTSTART;VALUE=DATE:20261218");
    expect(ics).toContain("DTEND;VALUE=DATE:20261221");
    expect(ics).toContain("CATEGORIES:Staff");
  });
});

describe("push subscriptions", () => {
  it("stores only https endpoints with well-formed keys", async () => {
    const { parsePushSubscription } = await import("@/domain/notifications");
    const keys = { p256dh: "B".repeat(87), auth: "A".repeat(22) };
    expect(
      parsePushSubscription({
        endpoint: "https://push.example.test/abc",
        keys,
      }),
    ).toEqual({ endpoint: "https://push.example.test/abc", ...keys });
    expect(
      parsePushSubscription({ endpoint: "http://push.example.test/abc", keys }),
    ).toBeNull();
    expect(
      parsePushSubscription({
        endpoint: "https://u:p@push.example.test/abc",
        keys,
      }),
    ).toBeNull();
    expect(
      parsePushSubscription({
        endpoint: "https://push.example.test/abc",
        keys: { ...keys, auth: "x" },
      }),
    ).toBeNull();
    expect(parsePushSubscription("nope")).toBeNull();
  });
});
