/** The backup script's own rules (D-090). */
import { describe, expect, it } from "vitest";
import { copyField, plist, readDump, toKeep } from "../../../scripts/backup.mts";

const days = (from: string, n: number) => Array.from({ length: n }, (_, i) => new Date(Date.parse(from) + i * 86400000).toISOString().slice(0, 10));

describe("backup rules", () => {
  it("keeps 30 days and the last one of each of 12 months", () => {
    const kept = toKeep(days("2026-01-01", 500)); // to 15 May 2027
    expect(kept.slice(-30)).toEqual(days("2027-04-16", 30));
    expect(kept.slice(0, -30)).toEqual(["2026-06-30", "2026-07-31", "2026-08-31", "2026-09-30", "2026-10-31", "2026-11-30", "2026-12-31", "2027-01-31", "2027-02-28", "2027-03-31"]);
    expect(toKeep(["2027-01-02"])).toEqual(["2027-01-02"]);
    expect(toKeep([])).toEqual([]);
  });
  it("counts rows and finds stored files in a dump", () => {
    const d = readDump();
    for (const l of ["-- COPY x", 'COPY public.households (id, "name") FROM stdin;', "1\tDemo", "2\tCOPY public.x (a) FROM stdin;", "\\.", "",
      "COPY storage.objects (id, bucket_id, name, updated_at, metadata, version) FROM stdin;",
      'x\treceipts\ta b/c\\\\d.jpg\t2026-12-23\t{"size": 12}\tv1', "y\treceipts\tfolder/.keep\t2026-12-23\t\\N\t\\N", "\\."]) d.line(l);
    expect(d.rows).toEqual({ "public.households": 2, "storage.objects": 2 });
    expect(d.files).toHaveLength(1);
    expect(d.files[0]).toMatchObject({ bucket: "receipts", name: "a b/c\\d.jpg", size: 12 });
  });
  it("reads COPY's escapes", () => {
    expect(copyField("a\\tb\\\\n")).toBe("a\tb\\n");
    expect(copyField("\\N")).toBeNull();
  });
  it("the daily job names no secret and escapes its paths", () => {
    const p = plist("/a/node", "/Users/x/A & B/backup.mts", "/l.log");
    expect(p).toContain("A &amp; B");
    expect(p).not.toMatch(/password|sb_secret|PGPASS/i);
  });
});
