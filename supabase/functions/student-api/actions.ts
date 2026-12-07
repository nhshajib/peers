import { action } from "../_shared/http.ts";
import type { Actions } from "../_shared/http.ts";
import { rpcAction, tok } from "../_shared/builders.ts";
import { A, rpc } from "../_shared/rpc.ts";
import { pinProof } from "../_shared/crypto.ts";
import { filterProfanity } from "../_shared/profanity.ts";
import { assertStrongPin } from "../_shared/pin.ts";
import { optText, pin, ratings, shortText, submitCode, uuid, uuidArray } from "../_shared/validate.ts";
import { z } from "../_shared/deps.ts";

const DEVICE_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The random id the app keeps on this phone (x-device-id), or null when missing or malformed. */
export const deviceId = (req: Request): string | null => {
  const v = req.headers.get("x-device-id")?.trim() ?? "";
  return DEVICE_RE.test(v) ? v.toLowerCase() : null;
};

export const actions: Actions = {
  session_check: rpcAction("session_check", {}, (ctx) => ({ p_token: tok(ctx) })),
  change_pin: action({ old_pin: pin, new_pin: pin }, ["student_change_pin", "session_check"], async (ctx, i) => {
    assertStrongPin(i.new_pin);
    const me = (await rpc("session_check", { p_token: tok(ctx) })) as { student: { id: string } };
    return rpc("student_change_pin", {
      p_token: tok(ctx),
      p_old_proof: A.text(await pinProof(me.student.id, i.old_pin)),
      p_new_proof: A.text(await pinProof(me.student.id, i.new_pin)),
      p_ip: A.inet(ctx.ip),
    });
  }),
  // Entering the code checks the student in (only while the instructor's check-in window is open). The address, browser
  // and the app's device id are recorded for the instructor's flags; they never block.
  verify_submit_access: rpcAction("verify_submit_access", { code: submitCode }, (ctx, i) => ({
    p_token: tok(ctx), p_code: A.text(i.code), p_ip: A.inet(ctx.ip), p_ua: A.text(ctx.ua || null), p_device: A.uuid(deviceId(ctx.req)),
  })),
  checkin_status: rpcAction("checkin_status", {}, (ctx) => ({ p_token: tok(ctx) })),
  today_presenters: rpcAction("today_presenters", { code: submitCode }, (ctx, i) => ({ p_token: tok(ctx), p_code: A.text(i.code) })),
  list_completed: rpcAction("list_completed", { code: submitCode }, (ctx, i) => ({ p_token: tok(ctx), p_code: A.text(i.code) })),
  submit_feedback: rpcAction("submit_feedback", {
    code: submitCode, presenter_id: uuid, ratings, comments: z.string().max(2000).optional(),
  }, (ctx, i) => {
    const f = filterProfanity(i.comments ?? "");
    return {
      p_token: tok(ctx), p_code: A.text(i.code), p_presenter: A.uuid(i.presenter_id), p_ratings: A.jsonb(i.ratings),
      p_comments: A.text(f.text), p_filtered: A.bool(f.filtered),
    };
  }),
  career_stats: rpcAction("career_stats", {}, (ctx) => ({ p_token: tok(ctx) })),
  get_student_feedback: rpcAction("get_student_feedback", { speech_type_id: uuid.optional() },
    (ctx, i) => ({ p_token: tok(ctx), p_speech_type: A.uuid(i.speech_type_id) })),
  get_section_roster: rpcAction("get_section_roster", {}, (ctx) => ({ p_token: tok(ctx) })),
  list_sections: rpcAction("student_list_sections", {}, (ctx) => ({ p_token: tok(ctx) })),
  report_feedback: rpcAction("report_feedback", { feedback_id: uuid, reason: optText(500).optional() },
    (ctx, i) => ({ p_token: tok(ctx), p_feedback: A.uuid(i.feedback_id), p_reason: A.text(i.reason ?? null) })),
  get_notifications: rpcAction("get_notifications", { limit: z.number().int().min(1).max(100).optional() },
    (ctx, i) => ({ p_token: tok(ctx), p_limit: A.int(i.limit) })),
  mark_notifications_read: rpcAction("mark_notifications_read", { ids: uuidArray().optional() },
    (ctx, i) => ({ p_token: tok(ctx), p_ids: A.uuids(i.ids) })),
};
