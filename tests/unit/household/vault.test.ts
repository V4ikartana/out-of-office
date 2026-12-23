/**
 * Household vault rules (BR-VAULT-01, FSD §6.9). Demo fixtures only (D-015).
 */
import { describe, expect, it } from "vitest";
import { MAX_FILE_BYTES, buildDocument, canRestore, checkFile, sniffFileType } from "@/domain/vault";

const bytes = (...parts: (number[] | string)[]) =>
  new Uint8Array(parts.flatMap((p) => (typeof p === "string" ? [...p].map((c) => c.charCodeAt(0)) : p)));

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const C = "00000000-0000-4000-8000-00000000000c";

describe("file checks (FSD-VAULT-01-AC2)", () => {
  it("recognises PDF, JPEG, PNG, WebP and HEIC by their first bytes, not their name", () => {
    expect(sniffFileType(bytes("%PDF-1.7\n"))).toEqual({ mime: "application/pdf", ext: "pdf" });
    expect(sniffFileType(bytes([0xff, 0xd8, 0xff, 0xe0, 0, 0]))).toEqual({ mime: "image/jpeg", ext: "jpg" });
    expect(sniffFileType(bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))).toEqual({ mime: "image/png", ext: "png" });
    expect(sniffFileType(bytes("RIFF", [1, 2, 3, 4], "WEBPVP8 "))).toEqual({ mime: "image/webp", ext: "webp" });
    expect(sniffFileType(bytes([0, 0, 0, 0x18], "ftypheic", [0, 0, 0, 0]))).toEqual({ mime: "image/heic", ext: "heic" });
  });

  it("rejects HTML, SVG, archives, executables and empty or oversized files", () => {
    expect(sniffFileType(bytes("<!doctype html><html>"))).toBeNull();
    expect(sniffFileType(bytes('<svg xmlns="http://www.w3.org/2000/svg">'))).toBeNull();
    expect(sniffFileType(bytes([0x50, 0x4b, 0x03, 0x04, 0, 0]))).toBeNull(); // zip
    expect(sniffFileType(bytes("MZ", [0x90, 0]))).toBeNull(); // Windows executable
    expect(checkFile(bytes("%PDF-1.7"), 0)).toMatchObject({ ok: false });
    expect(checkFile(bytes("%PDF-1.7"), MAX_FILE_BYTES + 1)).toMatchObject({ ok: false, message: expect.stringContaining("10 MB") });
    expect(checkFile(bytes("%PDF-1.7"), 2048)).toEqual({ ok: true, mime: "application/pdf", ext: "pdf" });
  });
});

describe("document details", () => {
  const ctx = { uploaderId: A, members: [A, B, C] };
  const base = { title: " Lease 2026 ", folder: "lease", scope: "household", memberIds: [], tags: " rent, Lease ,rent ", identity: false, identityConfirmed: false };

  it("trims the title and tidies tags", () => {
    expect(buildDocument(base, ctx)).toEqual({
      ok: true,
      doc: { title: "Lease 2026", folder: "lease", scope: "household", memberIds: [], tags: ["rent", "lease"], identity: false },
    });
  });

  it("needs a member list, including you, for 'some of us'", () => {
    expect(buildDocument({ ...base, scope: "members", memberIds: [B] }, ctx)).toMatchObject({
      ok: true,
      doc: { scope: "members", memberIds: [A, B] },
    });
    expect(buildDocument({ ...base, scope: "members", memberIds: [] }, ctx)).toMatchObject({ ok: false, field: "memberIds" });
    expect(buildDocument({ ...base, scope: "members", memberIds: [A] }, ctx)).toMatchObject({ ok: false, field: "memberIds" });
    expect(buildDocument({ ...base, scope: "members", memberIds: ["00000000-0000-4000-8000-0000000000ff"] }, ctx)).toMatchObject({ ok: false, field: "memberIds" });
  });

  it("keeps identity documents to you unless you confirm sharing them", () => {
    expect(buildDocument({ ...base, identity: true }, ctx)).toMatchObject({ ok: true, doc: { scope: "owner_private", identity: true } });
    expect(buildDocument({ ...base, identity: true, identityConfirmed: true }, ctx)).toMatchObject({ ok: true, doc: { scope: "household" } });
  });

  it("refuses ID numbers in titles and too many tags", () => {
    expect(buildDocument({ ...base, title: "PAN ABCDE1234F" }, ctx)).toMatchObject({ ok: false, field: "title" });
    expect(buildDocument({ ...base, tags: Array.from({ length: 11 }, (_, i) => `t${i}`).join(",") }, ctx)).toMatchObject({ ok: false, field: "tags" });
    expect(buildDocument({ ...base, folder: "secret" }, ctx)).toMatchObject({ ok: false, field: "folder" });
  });

  it("allows restoring for 30 days after archiving", () => {
    const now = new Date("2026-12-16T00:00:00Z");
    expect(canRestore("2026-11-20T00:00:00Z", now)).toBe(true);
    expect(canRestore("2026-11-10T00:00:00Z", now)).toBe(false);
  });
});
