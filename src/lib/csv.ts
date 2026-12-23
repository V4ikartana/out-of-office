/**
 * RFC 4180 CSV writer (FSD §5.4.4). Pure. Lines end with CRLF; fields containing a comma,
 * quote or line break are quoted, with quotes doubled.
 *
 * Text a resident typed (titles, notes, references) is guarded against spreadsheet formula
 * injection: a leading = + - @ tab or carriage return gets a ' prefix so Excel or Sheets show it
 * as text instead of running it. Number cells are written as-is so negatives stay numeric.
 */
export type CsvCell = string | number | null | undefined | { text: string };

const FORMULA_START = /^[=+\-@\t\r]/;

/** Mark a value as free text typed by a person, so it gets the formula guard. */
export function text(value: string | null | undefined): CsvCell {
  return value == null ? null : { text: value };
}

function render(cell: CsvCell): string {
  if (cell == null) return "";
  if (typeof cell === "number") {
    if (!Number.isFinite(cell)) throw new Error("CSV numbers must be finite");
    return String(cell);
  }
  if (typeof cell === "string") return cell;
  return FORMULA_START.test(cell.text) ? `'${cell.text}` : cell.text;
}

export function csvField(cell: CsvCell): string {
  const s = render(cell);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(
  header: readonly string[],
  rows: readonly (readonly CsvCell[])[],
): string {
  for (const r of rows) {
    if (r.length !== header.length)
      throw new Error(
        `CSV row has ${r.length} cells, header has ${header.length}`,
      );
  }
  return (
    [
      header.map(csvField).join(","),
      ...rows.map((r) => r.map(csvField).join(",")),
    ].join("\r\n") + "\r\n"
  );
}
