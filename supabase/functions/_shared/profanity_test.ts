import assert from "node:assert/strict";
import { filterProfanity } from "./profanity.ts";

Deno.test("clean text is untouched", () => {
  const r = filterProfanity("Great eye contact and clear structure. Maybe slow down a little!");
  assert.equal(r.filtered, false);
  assert.equal(r.text, "Great eye contact and clear structure. Maybe slow down a little!");
});

Deno.test("flagged words are masked, rest and punctuation kept", () => {
  const r = filterProfanity("This was shit! Really.");
  assert.equal(r.filtered, true);
  assert.equal(r.text, "This was s***! Really.");
});

Deno.test("word boundaries: no false positives inside longer words", () => {
  for (const t of ["classic assessment", "Scunthorpe", "Dickinson hello", "the passage", "grassy hill", "Essex", "cocktail", "analysis"]) {
    assert.equal(filterProfanity(t).filtered, false, t);
  }
});

Deno.test("case, inflections, repeated letters and simple leetspeak are caught", () => {
  for (const t of ["FUCK", "Fucking boring", "you bitches", "sh1t", "f@ck".replace("@", "u") + "er", "fuuuuuck", "$hit", "shitty slides", "shitting"]) {
    assert.equal(filterProfanity(t).filtered, true, t);
  }
});

Deno.test("numbers alone are not obfuscated words", () => {
  assert.equal(filterProfanity("I scored 5 and 10 and 1337").filtered, false);
});

Deno.test("masks keep first letter and length", () => {
  assert.equal(filterProfanity("bastard").text, "b******");
});

Deno.test("empty input", () => {
  assert.deepEqual(filterProfanity(""), { text: "", filtered: false });
});
