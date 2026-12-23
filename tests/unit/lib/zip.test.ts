import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { crc32, storedZip } from "@/lib/zip";
import { csvCell, exportFileName } from "@/domain/vault";

const enc = new TextEncoder();

describe("storedZip (D-073)", () => {
  it("computes the standard CRC-32", () => {
    expect(crc32(enc.encode("123456789"))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array())).toBe(0);
  });

  it("writes an archive that standard tools read back byte for byte", () => {
    const files = [
      { name: "Lease/Lease 2026.pdf", data: enc.encode("%PDF-1.4 demo") },
      { name: "Warranties/फ्रिज.jpg", data: new Uint8Array([0xff, 0xd8, 0xff, 0, 1, 2, 3]) },
      { name: "contacts.csv", data: enc.encode('"Name"\n"Demo plumber"\n') },
    ];
    const zip = storedZip(files, new Date(2026, 11, 17, 10, 30));
    const dir = mkdtempSync(join(tmpdir(), "ooo-zip-"));
    const path = join(dir, "t.zip");
    writeFileSync(path, zip);
    // Python's zipfile checks the headers, the central directory and every CRC.
    const out = execFileSync("python3", [
      "-I",
      "-c",
      "import sys,zipfile,json;z=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None;print(json.dumps([[i.filename,list(z.read(i)),i.date_time[:5]] for i in z.infolist()]))",
      path,
    ]).toString();
    const read = JSON.parse(out) as [string, number[], number[]][];
    expect(read.map((r) => r[0])).toEqual(files.map((f) => f.name));
    read.forEach((r, i) => expect(r[1]).toEqual([...files[i].data]));
    expect(read[0][2]).toEqual([2026, 12, 17, 10, 30]);
  });

  it("makes an empty archive too", () => {
    expect(storedZip([]).length).toBe(22);
  });
});

describe("export names and CSV", () => {
  it("files documents under their folder with safe, unique names", () => {
    const taken = new Set<string>();
    expect(exportFileName("lease", "Lease: 2026/27?", "application/pdf", taken)).toBe("Lease/Lease 2026 27.pdf");
    expect(exportFileName("lease", "lease  2026 27", "application/pdf", taken)).toBe("Lease/lease 2026 27, 2.pdf");
    expect(exportFileName("warranties", "...", "image/jpeg", taken)).toBe("Warranties/Untitled.jpg");
    expect(exportFileName("other", "Scan", "application/x-unknown", taken)).toBe("Other/Scan.bin");
  });

  it("quotes cells and defuses formulas but keeps phone numbers", () => {
    expect(csvCell('Say "hi"')).toBe('"Say ""hi"""');
    expect(csvCell("=HYPERLINK(1)")).toBe(`"'=HYPERLINK(1)"`);
    expect(csvCell("-cmd")).toBe(`"'-cmd"`);
    expect(csvCell("+91 98765 43210")).toBe('"+91 98765 43210"');
  });
});
