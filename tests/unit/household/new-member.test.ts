import { describe, expect, it } from "vitest";
import { buildNewMember, describeProposal } from "@/domain/governance";

describe("proposing a new resident (FSD §4.2.2, §6.12 replacement)", () => {
  it("lower-cases the email and keeps an optional note", () => {
    expect(buildNewMember({ email: "  Demo.New@Example.TEST ", note: " Takes the small room " })).toEqual({
      ok: true,
      value: { email: "demo.new@example.test", note: "Takes the small room" },
    });
    expect(buildNewMember({ email: "a@b.test", note: "" })).toEqual({ ok: true, value: { email: "a@b.test", note: null } });
  });

  it("refuses a bad email, a long note or an ID number in the note", () => {
    expect(buildNewMember({ email: "not-an-email", note: "" })).toMatchObject({ ok: false, field: "email" });
    expect(buildNewMember({ email: `${"a".repeat(250)}@b.test`, note: "" })).toMatchObject({ ok: false, field: "email" });
    expect(buildNewMember({ email: "a@b.test", note: "x".repeat(281) })).toMatchObject({ ok: false, field: "note" });
    expect(buildNewMember({ email: "a@b.test", note: "PAN ABCDE1234F" })).toMatchObject({ ok: false, field: "note" });
  });

  it("describes the vote plainly", () => {
    expect(describeProposal("membership_add", { email: "demo.new@example.test" })).toBe("Invite demo.new@example.test to live here");
  });
});
