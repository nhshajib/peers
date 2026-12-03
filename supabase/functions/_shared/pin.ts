import { isWeakPin } from "./weak_pins.ts";
import { fail } from "./errors.ts";

/** 422 weak_pin for repeats, runs and other guessable PINs. */
export function assertStrongPin(p: string): void {
  if (isWeakPin(p)) fail(422, "weak_pin", "Choose a PIN that is not a repeat or a sequence (not 0000, 1234, 1111 ...).");
}
