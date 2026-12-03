// Word-boundary profanity filter for peer comments. Whole words only (no "Scunthorpe" problem): a token is flagged when it,
// or itself minus a common suffix, is on the list after undoing simple obfuscation (leetspeak, repeated letters).
const WORDS = new Set([
  "fuck", "fucker", "fuckers", "motherfucker", "shit", "bullshit", "shitty", "bitch", "bastard", "asshole", "arsehole", "cunt",
  "piss", "slut", "whore", "dumbass", "jackass", "dipshit", "douche", "douchebag", "wanker", "twat", "prick", "bollocks",
  "damn", "goddamn", "dammit", "retard", "retarded", "faggot", "fag", "nigger", "nigga", "stfu", "wtf", "kys",
]);
const SUFFIXES = ["", "s", "es", "ed", "ing", "er", "ers", "in", "y", "ty"];
const LEET: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", "$": "s", "!": "i" };

// letters, digits and the symbols commonly used to disguise letters, with an optional apostrophe part
const TOKEN = /[\p{L}\p{N}@$](?:[\p{L}\p{N}@$!]*[\p{L}\p{N}@$])?(?:['\u2019]\p{L}+)?/gu;

function normalise(w: string): string {
  let s = w.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "");
  s = s.replace(/['’].*$/, "");
  s = [...s].map((c) => LEET[c] ?? c).join("");
  return s.replace(/(.)\1{2,}/g, "$1$1"); // fuuuuck -> fuuck
}

function isBad(word: string): boolean {
  // only treat digit/symbol-substituted words as obfuscation when they contain at least one letter
  if (!/\p{L}/u.test(word)) return false;
  const n = normalise(word);
  const variants = new Set([n, n.replace(/(.)\1/g, "$1")]); // fuuck -> fuck; also keeps "shit" safe
  for (const v of variants) {
    for (const suf of SUFFIXES) {
      if (suf && !v.endsWith(suf)) continue;
      const stem = suf ? v.slice(0, -suf.length) : v;
      if (stem.length >= 3 && WORDS.has(stem)) return true;
      // doubled final consonant before -ing/-ed/-er (shitting, shitted)
      if (suf && stem.length >= 4 && stem.at(-1) === stem.at(-2) && WORDS.has(stem.slice(0, -1))) return true;
    }
  }
  return false;
}

export interface FilterResult {
  text: string;
  filtered: boolean;
}

/** Masks each flagged word as first letter + asterisks ("f***"). `filtered` tells the DB the comment was altered. */
export function filterProfanity(input: string): FilterResult {
  let filtered = false;
  const text = input.replace(TOKEN, (w) => {
    if (!isBad(w)) return w;
    filtered = true;
    return w[0] + "*".repeat(Math.max(2, [...w].length - 1));
  });
  return { text, filtered };
}
