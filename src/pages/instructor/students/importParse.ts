/**
 * Class list import: pasted text or a CSV file becomes rows with a per-row verdict, so
 * the instructor sees every problem before anything is sent. Pure functions, unit tested.
 */

export type ParsedRow = {
  /** 1-based line in the source (after the header, if any), for "Row 4" messages. */
  line: number;
  first_name: string;
  last_name: string;
  university_id: string;
  /** Null when the row can be imported. */
  problem: string | null;
};

export type ParseResult = { rows: ParsedRow[]; hasHeader: boolean; columns: string };

/** Splits one CSV/TSV text into cells, honouring "quoted, cells" and "" escapes. */
export function splitRows(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const firstLine = src.split("\n").find((l) => l.trim() !== "") ?? "";
  const delim = firstLine.includes("\t") ? "\t" : firstLine.includes(";") && !firstLine.includes(",") ? ";" : ",";
  const out: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell.trim() === "") {
      quoted = true;
      cell = "";
    } else if (ch === delim) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      out.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  row.push(cell);
  out.push(row);
  return out.map((r) => r.map((c) => c.trim())).filter((r) => r.some((c) => c !== ""));
}

type Col = "first" | "last" | "full" | "id";

function headerColumn(h: string): Col | null {
  const k = h.toLowerCase().replace(/[^a-z]/g, "");
  if (["first", "firstname", "given", "givenname", "forename", "preferredname"].includes(k)) return "first";
  if (["last", "lastname", "surname", "family", "familyname"].includes(k)) return "last";
  if (["name", "fullname", "student", "studentname"].includes(k)) return "full";
  if (["id", "universityid", "studentid", "uid", "idnumber", "studentnumber", "universitynumber"].includes(k)) return "id";
  return null;
}

/** "Lovelace, Ada" or "Ada Lovelace" (last word is the last name). */
export function splitFullName(full: string): { first: string; last: string } {
  const s = full.trim().replace(/\s+/g, " ");
  if (s.includes(",")) {
    const [last, ...rest] = s.split(",");
    return { first: rest.join(",").trim(), last: last.trim() };
  }
  const i = s.lastIndexOf(" ");
  return i < 0 ? { first: s, last: "" } : { first: s.slice(0, i), last: s.slice(i + 1) };
}

const key = (first: string, last: string) => `${first.trim().toLowerCase()}\u0000${last.trim().toLowerCase()}`;

/**
 * @param existing names already on the roster ({first_name,last_name}); matching rows are
 *                 flagged so a re-import never doubles anyone.
 */
export function parseClassList(text: string, existing: ReadonlyArray<{ first_name: string; last_name: string }> = []): ParseResult {
  const table = splitRows(text);
  if (table.length === 0) return { rows: [], hasHeader: false, columns: "" };

  const mapped = table[0].map(headerColumn);
  const hasHeader = mapped.some((c) => c !== null);
  // Without a header: one cell is a full name, two are first and last, three add the ID.
  const guess = (n: number): (Col | null)[] => (n === 1 ? ["full"] : n === 2 ? ["first", "last"] : ["first", "last", "id"]);
  const cols: (Col | null)[] = hasHeader ? mapped : guess(Math.max(...table.map((r) => r.length)));
  const body = hasHeader ? table.slice(1) : table;

  const onRoster = new Set(existing.map((s) => key(s.first_name, s.last_name)));
  const seen = new Map<string, number>();

  const rows = body.map((cells, i): ParsedRow => {
    const rowCols = hasHeader ? cols : guess(cells.length);
    let first = "";
    let last = "";
    let id = "";
    rowCols.forEach((c, j) => {
      const v = cells[j] ?? "";
      if (c === "first") first = v;
      else if (c === "last") last = v;
      else if (c === "id") id = v;
      else if (c === "full" && v) ({ first, last } = splitFullName(v));
    });
    const line = i + 1;
    const k = key(first, last);
    let problem: string | null = null;
    if (!first) problem = "First name missing";
    else if (!last) problem = "Last name missing";
    else if (first.length > 80 || last.length > 80) problem = "Name longer than 80 characters";
    else if (id && (id.length < 3 || id.length > 32)) problem = "University ID needs 3 to 32 characters";
    else if (onRoster.has(k)) problem = "Already on the roster";
    else if (seen.has(k)) problem = `Same name as row ${seen.get(k)}`;
    if (!seen.has(k) && first && last) seen.set(k, line);
    return { line, first_name: first, last_name: last, university_id: id, problem };
  });

  const names: Record<Col, string> = { first: "first name", last: "last name", full: "full name", id: "university ID" };
  const columns = cols.filter((c): c is Col => c !== null).map((c) => names[c]).join(", ");
  return { rows, hasHeader, columns };
}

/** Swap first and last for every row (a list pasted as "Last, First" in two columns). */
export function swapNames(rows: ParsedRow[], existing: ReadonlyArray<{ first_name: string; last_name: string }> = []): ParsedRow[] {
  const text = rows
    .map((r) => [r.last_name, r.first_name, r.university_id].map((c) => `"${c.replace(/"/g, '""')}"`).join(","))
    .join("\n");
  return parseClassList(`first,last,id\n${text}`, existing).rows.map((r, i) => ({ ...r, line: rows[i].line }));
}

/** CSV text with a header, ready for a download (Excel opens UTF-8 with the BOM). */
export function toCsv(header: string[], rows: ReadonlyArray<ReadonlyArray<string | number>>): string {
  const esc = (v: string | number) => {
    const s = String(v);
    // Leading = + - @ would run as a formula in a spreadsheet; prefix a quote.
    const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
    return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  return "\uFEFF" + [header, ...rows].map((r) => r.map(esc).join(",")).join("\r\n") + "\r\n";
}
