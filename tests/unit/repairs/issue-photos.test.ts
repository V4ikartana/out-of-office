import { describe, expect, it } from "vitest";
import { MAX_ISSUE_PHOTOS, prepareIssuePhoto } from "@/domain/repairs";

const jpegWithExif = new Uint8Array([
  0xff, 0xd8,
  0xff, 0xe1, 0x00, 0x08, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00, // APP1 "Exif"
  0xff, 0xdb, 0x00, 0x04, 0x01, 0x02,
  0xff, 0xda, 0x00, 0x02, 0x11, 0x22, 0xff, 0xd9,
]);

describe("repair issue photos (FSD §6.7)", () => {
  it("accepts a JPEG and strips location and camera data", () => {
    const r = prepareIssuePhoto(jpegWithExif);
    expect(r).toMatchObject({ ok: true, mime: "image/jpeg" });
    if (r.ok) expect(r.bytes.length).toBe(jpegWithExif.length - 10);
  });

  it("takes photos only: no PDFs, other images or anything over 10 MB", () => {
    expect(prepareIssuePhoto(new TextEncoder().encode("%PDF-1.7\n"))).toMatchObject({ ok: false, message: expect.stringContaining("JPEG or PNG") });
    expect(prepareIssuePhoto(new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8 "))).toMatchObject({ ok: false });
    expect(prepareIssuePhoto(new Uint8Array())).toMatchObject({ ok: false });
    const big = new Uint8Array(10 * 1024 * 1024 + 1);
    big.set([0xff, 0xd8, 0xff]);
    expect(prepareIssuePhoto(big)).toMatchObject({ ok: false, message: expect.stringContaining("10 MB") });
    expect(MAX_ISSUE_PHOTOS).toBe(3);
  });
});
