import { describe, expect, it } from "vitest";
import { MAX_BILL_BYTES, MAX_BILLS_PER_EXPENSE, prepareBillFile } from "@/domain/finance";

const jpegWithExif = new Uint8Array([
  0xff, 0xd8, // SOI
  0xff, 0xe1, 0x00, 0x08, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00, // APP1 "Exif" (location would live here)
  0xff, 0xdb, 0x00, 0x04, 0x01, 0x02, // DQT, kept
  0xff, 0xda, 0x00, 0x02, 0x11, 0x22, 0xff, 0xd9, // SOS + data + EOI
]);

describe("bill photos (BR-FIN-05)", () => {
  it("accepts JPEG and strips location and camera data before storing", () => {
    const r = prepareBillFile(jpegWithExif);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.mime).toBe("image/jpeg");
    expect(Array.from(r.bytes)).toEqual([0xff, 0xd8, 0xff, 0xdb, 0x00, 0x04, 0x01, 0x02, 0xff, 0xda, 0x00, 0x02, 0x11, 0x22, 0xff, 0xd9]);
  });

  it("accepts a PDF bill as it is", () => {
    const pdf = new TextEncoder().encode("%PDF-1.7\n...");
    expect(prepareBillFile(pdf)).toMatchObject({ ok: true, mime: "application/pdf" });
  });

  it("refuses empty, oversized and anything that isn't a PDF, JPEG or PNG, whatever its name says", () => {
    expect(prepareBillFile(new Uint8Array())).toMatchObject({ ok: false });
    expect(prepareBillFile(new TextEncoder().encode("<html><script>"))).toMatchObject({ ok: false });
    const webp = new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8 ");
    expect(prepareBillFile(webp)).toMatchObject({ ok: false }); // metadata can't be stripped, so not accepted
    const big = new Uint8Array(MAX_BILL_BYTES + 1);
    big.set([0xff, 0xd8, 0xff]);
    expect(prepareBillFile(big)).toMatchObject({ ok: false, message: expect.stringContaining("10 MB") });
    expect(MAX_BILLS_PER_EXPENSE).toBe(5);
  });
});
