import type { Booking } from "./api/student";
import { speechName } from "./format";

/** An all-day calendar event for a booked speaking slot (no codes; speech, date, slot). */
export function icsFile(b: Pick<Booking, "booking_id" | "slot_date" | "slot_number" | "speech_type">, section: string, now = new Date()) {
  const name = speechName(b.speech_type);
  const d = b.slot_date.replace(/-/g, "");
  const next = new Date(`${b.slot_date}T12:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  const end = next.toISOString().slice(0, 10).replace(/-/g, "");
  const stamp = now.toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
  const esc = (s: string) => s.replace(/[\\,;]/g, (m) => `\\${m}`);
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//PeerFeedback//Booking//EN",
    "BEGIN:VEVENT",
    `UID:${b.booking_id}@peerfeedback`,
    `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${d}`,
    `DTEND;VALUE=DATE:${end}`,
    `SUMMARY:${esc(`${name}, slot ${b.slot_number}`)}`,
    `DESCRIPTION:${esc(`${section ? `${section}. ` : ""}You speak in slot ${b.slot_number}.`)}`,
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");
}

/** Downloads the .ics; phones offer to add it to the calendar. */
export function downloadIcs(b: Pick<Booking, "booking_id" | "slot_date" | "slot_number" | "speech_type">, section: string) {
  const url = URL.createObjectURL(new Blob([icsFile(b, section)], { type: "text/calendar" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `${speechName(b.speech_type).replace(/\s+/g, "-").toLowerCase()}-${b.slot_date}.ics`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
