import { describe, expect, it } from "vitest";
import { ApiError } from "@/lib/api/http";
import { importRowProblem, rosterProblem } from "../errors";
import { parseClassList, splitFullName, splitRows, swapNames, toCsv } from "../importParse";

const err = (status: number, code: string, message = "") => new ApiError(status, code, message);

describe("rosterProblem", () => {
  it("maps every roster and request code to a sentence, with the field where one applies", () => {
    const cases: Array<[ApiError, string | undefined]> = [
      [err(409, "student_exists"), "last_name"],
      [err(422, "invalid_name"), "first_name"],
      [err(422, "invalid_university_id"), "university_id"],
      [err(409, "university_id_in_use"), "university_id"],
      [err(409, "student_has_feedback"), undefined],
      [err(404, "student_not_found"), undefined],
      [err(409, "already_claimed"), undefined],
      [err(404, "request_not_found"), undefined],
      [err(409, "request_already_handled"), undefined],
      [err(422, "student_unknown"), undefined],
      [err(422, "request_or_student_required"), undefined],
      [err(422, "too_many_rows"), undefined],
      [err(422, "invalid_rows"), undefined],
      [err(403, "forbidden"), undefined],
      [err(429, "rate_limited"), undefined],
      [err(503, "busy"), undefined],
      [err(504, "timeout"), undefined],
    ];
    for (const [e, field] of cases) {
      const p = rosterProblem(e, "Section 4");
      expect(p.code).toBe(e.code);
      expect(p.field).toBe(field);
      expect(p.message).toMatch(/\.$/);
      expect(p.message).not.toMatch(/sorry|oops/i);
    }
  });

  it("names the section for a duplicate and steers student_has_feedback to deactivation", () => {
    expect(rosterProblem(err(409, "student_exists"), "Section 4").message).toContain("Section 4");
    expect(rosterProblem(err(409, "student_has_feedback")).message).toMatch(/inactive/);
  });

  it("reads the field from a Zod invalid_input message", () => {
    expect(rosterProblem(err(422, "invalid_input", "university_id: String must contain at least 3 character(s)")).field).toBe("university_id");
    expect(rosterProblem(err(422, "invalid_input", "last_name: Required")).field).toBe("last_name");
    expect(rosterProblem(err(422, "invalid_input", "rows.0")).field).toBeUndefined();
  });

  it("treats a non-API error as a network problem and unknown codes by status", () => {
    expect(rosterProblem(new TypeError("Failed to fetch")).code).toBe("network");
    expect(rosterProblem(err(500, "internal_error")).message).toMatch(/server/);
    expect(rosterProblem(err(400, "weird")).message).toMatch(/Try again/);
  });

  it("labels server import rows", () => {
    expect(importRowProblem("duplicate")).toMatch(/Already on the roster/);
    expect(importRowProblem("invalid_row")).toBe("Could not be added");
  });
});

describe("class list parsing", () => {
  it("splits CSV with quotes, CRLF, a BOM and tabs", () => {
    expect(splitRows('\uFEFFfirst,last\r\n"Ada, Jr.",Lovelace\r\n\r\n')).toEqual([
      ["first", "last"],
      ["Ada, Jr.", "Lovelace"],
    ]);
    expect(splitRows("Ada\tLovelace\nAlan\tTuring")).toEqual([
      ["Ada", "Lovelace"],
      ["Alan", "Turing"],
    ]);
    expect(splitRows('a,"say ""hi"""')).toEqual([["a", 'say "hi"']]);
  });

  it("splits full names both ways", () => {
    expect(splitFullName("Lovelace, Ada")).toEqual({ first: "Ada", last: "Lovelace" });
    expect(splitFullName("Mary Ann  Evans")).toEqual({ first: "Mary Ann", last: "Evans" });
    expect(splitFullName("Cher")).toEqual({ first: "Cher", last: "" });
  });

  it("maps headers in any order and flags each row's problem", () => {
    const r = parseClassList(
      "Student ID,Last Name,First Name\n12345,Lovelace,Ada\n1,Turing,Alan\n,Hopper,\n99999,Lovelace,ada\n55555,Diaz,Mateo",
      [{ first_name: "Mateo", last_name: "Diaz" }],
    );
    expect(r.hasHeader).toBe(true);
    expect(r.columns).toBe("university ID, last name, first name");
    expect(r.rows.map((x) => x.problem)).toEqual([
      null,
      "University ID needs 3 to 32 characters",
      "First name missing",
      "Same name as row 1",
      "Already on the roster",
    ]);
    expect(r.rows[0]).toMatchObject({ line: 1, first_name: "Ada", last_name: "Lovelace", university_id: "12345" });
  });

  it("guesses columns without a header", () => {
    expect(parseClassList("Ada Lovelace\nTuring,Alan\nMary Ann Evans").rows.map((x) => [x.first_name, x.last_name])).toEqual([
      ["Ada", "Lovelace"],
      ["Turing", "Alan"],
      ["Mary Ann", "Evans"],
    ]);
    const three = parseClassList("Ada,Lovelace,A100\nAlan,Turing,").rows;
    expect(three[0].university_id).toBe("A100");
    expect(three[1].problem).toBeNull();
    expect(parseClassList("   \n").rows).toEqual([]);
  });

  it("swaps first and last and re-checks the roster", () => {
    const rows = parseClassList("Lovelace,Ada\nDiaz,Mateo").rows;
    const swapped = swapNames(rows, [{ first_name: "Mateo", last_name: "Diaz" }]);
    expect(swapped.map((x) => [x.first_name, x.last_name, x.problem])).toEqual([
      ["Ada", "Lovelace", null],
      ["Mateo", "Diaz", "Already on the roster"],
    ]);
  });

  it("writes CSV that spreadsheets cannot run as formulas", () => {
    const csv = toCsv(["Name", "Days"], [["=HYPERLINK()", 3], ['Ada "A", L', 10]]);
    expect(csv.startsWith("\uFEFFName,Days\r\n")).toBe(true);
    expect(csv).toContain("'=HYPERLINK(),3");
    expect(csv).toContain('"Ada ""A"", L",10');
  });
});
