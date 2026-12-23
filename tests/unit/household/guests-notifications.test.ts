import { describe, expect, it } from "vitest";
import { toIcs } from "@/domain/calendar";
import {
  buildGuestNotice,
  guestDisplayStatus,
  guestShareText,
  isOvernight,
  visitEnd,
} from "@/domain/guests";
import { renderInbox, safeDeepLink } from "@/domain/notifications";

const now = new Date("2026-12-16T06:00:00.000Z"); // 11:30 IST
const base = {
  date: "2026-12-17",
  time: "19:00",
  departureDate: "",
  departureTime: "",
  count: "",
  type: "",
  description: "",
};

describe("guest notices (FSD §6.4)", () => {
  it("needs only an arrival time; nothing about who the guest is (AC4)", () => {
    const r = buildGuestNotice(base, { now });
    expect(r.ok && r.notice).toEqual({
      arrivalAt: "2026-12-17T13:30:00.000Z",
      departureAt: null,
      guestCount: 1,
      guestType: null,
      description: null,
      overnight: false,
    });
  });

  it("validates times, count and type", () => {
    const past = buildGuestNotice(
      { ...base, date: "2026-12-16", time: "09:00" },
      { now },
    );
    expect(past.ok).toBe(false);
    expect(
      buildGuestNotice({ ...base, date: "2026-12-16", time: "11:00" }, { now })
        .ok,
    ).toBe(true); // 30 min ago
    const bad = buildGuestNotice(
      {
        ...base,
        departureDate: "2026-12-17",
        departureTime: "18:00",
        count: "21",
        type: "boss",
      },
      { now },
    );
    expect(bad.ok).toBe(false);
    if (!bad.ok)
      expect(bad.errors.map((e) => e.field).sort()).toEqual([
        "count",
        "departure",
        "type",
      ]);
  });

  it("tags overnight stays that run past 04:00 IST the next day", () => {
    expect(
      isOvernight("2026-12-17T13:30:00.000Z", "2026-12-17T22:29:00.000Z"),
    ).toBe(false); // 03:59 IST
    expect(
      isOvernight("2026-12-17T13:30:00.000Z", "2026-12-17T22:31:00.000Z"),
    ).toBe(true); // 04:01 IST
    expect(isOvernight("2026-12-17T13:30:00.000Z", null)).toBe(false);
  });

  it("completes at departure or at the end of the arrival day", () => {
    expect(visitEnd("2026-12-17T13:30:00.000Z", null)).toBe(
      "2026-12-17T18:30:00.000Z",
    ); // midnight IST
    const n = {
      status: "scheduled" as const,
      arrivalAt: "2026-12-17T13:30:00.000Z",
      departureAt: null,
    };
    expect(guestDisplayStatus(n, new Date("2026-12-17T18:29:00Z"))).toBe(
      "scheduled",
    );
    expect(guestDisplayStatus(n, new Date("2026-12-17T18:30:00Z"))).toBe(
      "completed",
    );
    expect(
      guestDisplayStatus(
        { ...n, status: "cancelled" },
        new Date("2026-12-18T00:00:00Z"),
      ),
    ).toBe("cancelled");
  });

  it("share text has the count and time but never the description", () => {
    const text = guestShareText(
      {
        status: "scheduled",
        arrivalAt: "2026-12-17T13:30:00.000Z",
        guestCount: 2,
      },
      "https://ooo.example.test/household/guests/1",
    );
    expect(text).toMatch(
      /^OOO: Guest notice — 2 guests expected Thu, 17 Dec around 7:00 pm\. Details in the app: https/,
    );
    expect(
      guestShareText(
        {
          status: "cancelled",
          arrivalAt: "2026-12-17T13:30:00.000Z",
          guestCount: 2,
        },
        "L",
      ),
    ).toBe("OOO: The guest notice for Thu, 17 Dec is cancelled. L");
  });

  it("exports a cancelled notice as the same event marked cancelled", () => {
    const ics = toIcs(
      [
        {
          uid: "guest:abc",
          source: "guest",
          title: "Guest notice: 2 guests",
          allDay: false,
          start: "2026-12-17T13:30:00.000Z",
          end: null,
          location: null,
          description: null,
          href: null,
          cancelled: true,
        },
      ],
      { now, host: "ooo.example.test" },
    );
    expect(ics).toContain("UID:guest:abc@ooo.example.test");
    expect(ics).toContain("STATUS:CANCELLED");
  });
});

describe("inbox wording (NOTIFICATION_DESIGN §1)", () => {
  const item = (
    eventType: string,
    payload: Record<string, unknown>,
    actorName: string | null = "Demo Resident A",
  ) => ({
    eventType,
    actorName,
    payload,
    title: "Stored title",
    body: "Stored body",
  });

  it("renders guest, proposal and payment events in plain words", () => {
    expect(
      renderInbox(
        item("guest.created", {
          guest_count: 2,
          arrival_at: "2026-12-17T13:30:00.000Z",
        }),
      ).text,
    ).toBe(
      "Demo Resident A posted a guest notice: 2 guests, arriving Thu, 17 Dec, 7:00 pm.",
    );
    expect(
      renderInbox(item("settlement.recorded", { amount_paise: 123456 })).text,
    ).toContain("₹1,234.56");
    expect(
      renderInbox(
        item("proposal.created", {
          title: "Rent plan from Jan",
          expires_at: "2026-12-20T12:00:00.000Z",
        }),
      ).text,
    ).toContain("Silence is not approval.");
    expect(
      renderInbox(
        item(
          "proposal.decided",
          { title: "Rent plan", status: "expired" },
          null,
        ),
      ).text,
    ).toBe("Rent plan: expired, so not applied.");
  });

  it("keeps disputes neutral and falls back to stored text for unknown events", () => {
    expect(
      renderInbox(item("settlement.disputed", { amount_paise: 500 })).fun,
    ).toBeNull();
    expect(renderInbox(item("future.thing", {})).text).toBe("Stored body");
    expect(
      renderInbox(item("settlement.confirmed", { amount_paise: "lots" })).text,
    ).toBe("Demo Resident A confirmed receiving a payment.");
  });

  it("follows internal deep links only", () => {
    expect(safeDeepLink("/household/guests/abc")).toBe("/household/guests/abc");
    expect(safeDeepLink("//evil.example")).toBe("/inbox");
    expect(safeDeepLink("https://evil.example")).toBe("/inbox");
    expect(safeDeepLink('/x"onload')).toBe("/inbox");
  });
});
