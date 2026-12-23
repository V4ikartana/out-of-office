import { describe, expect, it } from "vitest";
import {
  PROPOSAL_KIND_LABELS,
  RULES_TEMPLATE,
  buildHouseRules,
  describeProposal,
  needsRulesAcceptance,
  rulesDiff,
  votesWaitingOn,
} from "@/domain/governance";

const today = "2026-12-16";

describe("house rules (BR-GOV-02)", () => {
  it("takes the rules text and a start date within 90 days", () => {
    const r = buildHouseRules(
      { body: RULES_TEMPLATE, effectiveFrom: "", note: "" },
      { today },
    );
    expect(r.ok && r.payload).toEqual({
      body_md: RULES_TEMPLATE.trim(),
      effective_from: today,
    });
    expect(
      buildHouseRules(
        { body: "Too short", effectiveFrom: "", note: "" },
        { today },
      ).ok,
    ).toBe(false);
    expect(
      buildHouseRules(
        { body: RULES_TEMPLATE, effectiveFrom: "2026-12-01", note: "" },
        { today },
      ).ok,
    ).toBe(false);
    expect(
      buildHouseRules(
        { body: RULES_TEMPLATE, effectiveFrom: "2027-06-01", note: "" },
        { today },
      ).ok,
    ).toBe(false);
    expect(
      buildHouseRules(
        { body: "x".repeat(20_001), effectiveFrom: "", note: "" },
        { today },
      ).ok,
    ).toBe(false);
  });

  it("refuses card and ID numbers in the rules", () => {
    const r = buildHouseRules(
      {
        body: `${RULES_TEMPLATE}\nWi-Fi bill on card 4111 1111 1111 1111`,
        effectiveFrom: "",
        note: "",
      },
      { today },
    );
    expect(!r.ok && r.message).toMatch(/card/);
  });

  it("has a generic starter template with no household details", () => {
    expect(RULES_TEMPLATE.length).toBeGreaterThan(200);
    expect(RULES_TEMPLATE).not.toMatch(/@|\d{10}|₹\s?\d/);
    expect(RULES_TEMPLATE).not.toMatch(/admin|owner|boss|manager/i); // equal say (BRD)
  });

  it("shows what changed line by line", () => {
    expect(rulesDiff("a\nb\nc", "a\nB\nc\nd")).toEqual([
      { kind: "same", text: "a" },
      { kind: "removed", text: "b" },
      { kind: "added", text: "B" },
      { kind: "same", text: "c" },
      { kind: "added", text: "d" },
    ]);
    expect(rulesDiff("", "x")).toEqual([{ kind: "added", text: "x" }]);
  });

  it("asks you to accept the newest version until you have", () => {
    expect(needsRulesAcceptance(null, [])).toBe(false); // no rules yet
    expect(needsRulesAcceptance(2, ["v1"])).toBe(true);
    expect(needsRulesAcceptance(2, ["v1", "v2"])).toBe(false);
  });
});

describe("decisions", () => {
  it("summarises each kind of proposal in plain words", () => {
    expect(PROPOSAL_KIND_LABELS.house_rules).toBe("House rules");
    expect(
      describeProposal("house_rules", {
        version: 2,
        effective_from: "2026-12-20",
      }),
    ).toBe("House rules, version 2, from 20 Dec 2026");
    expect(
      describeProposal("staff_terms", {
        agreed_salary_paise: 1_200_000,
        pay_cycle: "monthly",
      }),
    ).toBe("Staff pay: ₹12,000.00 monthly");
    expect(
      describeProposal("rent_allocation", {
        total_paise: 6_000_000,
        effective_from: "2027-01-01",
      }),
    ).toBe("Rent plan: ₹60,000.00 a month from January 2027");
    expect(describeProposal("general", {})).toBe("Household decision");
  });

  it("lists the open proposals still waiting on you, never anyone else's record", () => {
    const now = new Date("2026-12-16T06:00:00Z");
    const ps = [
      {
        id: "p1",
        status: "open",
        required: ["a", "b"],
        votes: [{ userId: "b", response: "approve" }],
        expiresAt: "2026-12-20T00:00:00Z",
      },
      {
        id: "p2",
        status: "open",
        required: ["a", "b"],
        votes: [{ userId: "a", response: "approve" }],
        expiresAt: "2026-12-20T00:00:00Z",
      },
      {
        id: "p3",
        status: "open",
        required: ["a"],
        votes: [],
        expiresAt: "2026-12-01T00:00:00Z",
      }, // past deadline
      {
        id: "p4",
        status: "approved",
        required: ["a"],
        votes: [],
        expiresAt: "2026-12-20T00:00:00Z",
      },
    ];
    expect(votesWaitingOn("a", ps, now).map((p) => p.id)).toEqual(["p1"]);
  });
});
