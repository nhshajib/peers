import { ApiError } from "@/lib/api/http";

/**
 * Every roster and request failure from instructor-api (supabase/functions/README.md,
 * "Roster", "Requests", "Reports") as one sentence on what happened and what to do.
 * `field` says which form field to mark, so the message sits under that input.
 */
export type RosterField = "first_name" | "last_name" | "university_id";
export type RosterProblem = { code: string; message: string; field?: RosterField };

export function rosterProblem(e: unknown, sectionName = "this section"): RosterProblem {
  const code = e instanceof ApiError ? e.code : "network";
  const status = e instanceof ApiError ? e.status : 0;
  switch (code) {
    case "student_exists":
      return { code, field: "last_name", message: `A student with this name is already on the ${sectionName} roster. Check the roster, or add a middle initial to tell them apart.` };
    case "invalid_name":
      return { code, field: "first_name", message: "Names need 1 to 80 characters each. Check the first and last name." };
    case "invalid_university_id":
      return { code, field: "university_id", message: "That university ID could not be saved. Enter it again, 3 to 32 characters." };
    case "university_id_in_use":
      return { code, field: "university_id", message: "Another student in your sections already has this university ID. Check the number." };
    case "student_has_feedback":
      return {
        code,
        message:
          "This student has given or received feedback, so deleting them would change other students' days counted. Set them inactive instead: their grades stay and they can no longer sign in.",
      };
    case "student_not_found":
      return { code, message: "This student is no longer on the roster. The list has been refreshed." };
    case "already_claimed":
      return { code, message: "This student has already set a PIN. Use Reset PIN instead; it gives you a new claim code." };
    case "request_not_found":
      return { code, message: "This request no longer exists. The list has been refreshed." };
    case "request_already_handled":
      return { code, message: "This request was already handled. The list has been refreshed." };
    case "student_unknown":
      return { code, message: "This request does not match a student on the roster. Decline it, then add or rename the student yourself." };
    case "request_or_student_required":
      return { code, message: "Pick a student or a request first." };
    case "too_many_rows":
      return { code, message: "One import takes at most 500 students. Split the list and import it in parts." };
    case "invalid_rows":
      return { code, message: "The list could not be read. Check that each row has a first and a last name." };
    case "invalid_input": {
      const msg = e instanceof ApiError ? e.message : "";
      if (/university_id/.test(msg)) return { code, field: "university_id", message: "University IDs need 3 to 32 characters." };
      if (/first_name/.test(msg)) return { code, field: "first_name", message: "Enter a first name, up to 80 characters." };
      if (/last_name/.test(msg)) return { code, field: "last_name", message: "Enter a last name, up to 80 characters." };
      return { code, message: "Something in the form is not valid. Check each field and try again." };
    }
    case "forbidden":
      return { code, message: "This student or section belongs to another instructor. Pick one of your sections." };
    case "unauthorized":
      return { code, message: "Your session ended. Sign in again to continue." };
    case "rate_limited":
      return { code, message: "Too many changes in a short time. Wait a minute, then try again." };
    case "busy":
    case "timeout":
      return { code, message: "The server is busy. Wait a moment and try again." };
    case "network":
      return { code, message: "Couldn’t reach the server. Check your connection and try again." };
    default:
      return {
        code,
        message: status >= 500 ? "The server had a problem. Try again in a moment." : "That did not work. Try again, and reload the page if it keeps happening.",
      };
  }
}

/** Server import results name rows as 1-based positions in what was sent. */
export function importRowProblem(code: string): string {
  switch (code) {
    case "duplicate":
      return "Already on the roster (same name or university ID)";
    case "invalid_university_id":
      return "University ID could not be saved";
    default:
      return "Could not be added";
  }
}
