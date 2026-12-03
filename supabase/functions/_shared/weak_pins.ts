// Weak 4-digit PINs rejected at claim and change. 10,000 values only, so the obvious ones are removed up front.
const EXPLICIT = new Set([
  "1234", "4321", "0123", "3210", "2345", "5432", "3456", "6543", "4567", "7654", "5678", "8765", "6789", "9876", "7890", "0987",
  "1212", "2121", "1122", "2211", "1313", "3131", "1010", "0101", "2020", "0202", "1004", "6969", "9696", "2580", "0852",
  "1357", "2468", "1379", "1478", "3698", "1590", "2000", "1999", "2001", "1230", "0123", "9999", "0007", "1999", "5683", "8888",
  "4200", "6666", "1000", "0001", "1111", "2222", "3333", "4444", "5555", "7777", "0000", "9090", "5050",
]);

export function isWeakPin(pin: string): boolean {
  if (!/^\d{4}$/.test(pin)) return true;
  if (EXPLICIT.has(pin)) return true;
  const d = [...pin].map(Number);
  if (d.every((x) => x === d[0])) return true; // 0000, 1111 ...
  const steps = [d[1] - d[0], d[2] - d[1], d[3] - d[2]];
  if (steps.every((s) => s === 1) || steps.every((s) => s === -1)) return true; // ascending / descending runs
  if (d[0] === d[2] && d[1] === d[3]) return true; // abab
  if (d[0] === d[1] && d[2] === d[3]) return true; // aabb
  return false;
}
