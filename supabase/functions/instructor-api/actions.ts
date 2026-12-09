// Instructor actions. Identity comes only from the verified JWT (ctx.user.id -> p_user); ownership is re-checked in SQL.
import { action } from "../_shared/http.ts";
import type { Actions } from "../_shared/http.ts";
import { rpcAction, usr } from "../_shared/builders.ts";
import { A, rpc } from "../_shared/rpc.ts";
import { protectUnivId, toHex } from "../_shared/crypto.ts";
import { adminClient } from "../_shared/auth.ts";
import { HttpError } from "../_shared/errors.ts";
import { criteria, isoDate, isoTimestamp, optText, provider, shortText, uuid, uuidArray } from "../_shared/validate.ts";
import { z } from "../_shared/deps.ts";

const univId = z.string().trim().min(3).max(32);
const name = shortText(80);
const page = z.number().int().min(1).max(10_000);
const pageSize = z.number().int().min(1).max(200);
const sectionOnly = { section_id: uuid };

const bookingCfg = z.object({
  enabled: z.boolean(),
  opens_at: isoTimestamp.nullable(),
  closes_at: isoTimestamp.nullable(),
  max_slots_per_student: z.number().int().min(1).max(10),            // the SQL check constraint allows 1..10
  hold_seconds: z.number().int().min(30).max(900),
  allow_multi_slot: z.boolean(),
  sequential_day_lock: z.boolean(),
  /** original speech type id -> max make-up bookings */
  makeup_limits: z.record(uuid, z.number().int().min(0).max(1000)),
}).partial().strict();

const presenterRow = z.object({
  student_id: uuid, speech_type_id: uuid, scheduled_date: isoDate, presentation_order: z.number().int().min(1).max(500),
}).strict();

/** feedback_release: scope presenter/section needs a section (and presenter needs a presenter): 422 invalid_input, not a SQL surprise. */
export function releaseScopeProblem(i: { scope: string; section_id?: string; presenter_id?: string }): string | null {
  if (i.scope !== "all" && !i.section_id) return "section_id: required";
  if (i.scope === "presenter" && !i.presenter_id) return "presenter_id: required";
  return null;
}

export const actions: Actions = {
  // ---- init and profile --------------------------------------------------------------------------------------------
  whoami: rpcAction("whoami", {}, (c) => ({ p_user: usr(c) })),
  batch_init: rpcAction("batch_init", {}, (c) => ({ p_user: usr(c) })),
  get_profile: rpcAction("get_profile", {}, (c) => ({ p_user: usr(c) })),
  update_profile: rpcAction("update_profile", {
    display_name: optText(80).optional(), time_zone: z.string().min(1).max(64).optional(),
    ai_provider_order: z.array(provider).max(3).optional(),
    ai_models: z.record(provider, z.string().max(120)).optional(),
  }, (c, i) => ({
    p_user: usr(c), p_display_name: A.text(i.display_name), p_time_zone: A.text(i.time_zone),
    p_ai_provider_order: A.texts(i.ai_provider_order), p_ai_models: i.ai_models === undefined ? undefined : A.jsonb(i.ai_models),
  })),
  // database rows first (revokes the whitelist entry, cascades sections), then the Auth user
  delete_account: action({ confirm: z.literal(true) }, ["delete_instructor_account"], async (ctx) => {
    const id = ctx.user!.id;
    const r = await rpc("delete_instructor_account", { p_user: A.uuid(id) });
    const { error } = await adminClient().auth.admin.deleteUser(id);
    if (error) throw new HttpError(502, "auth_delete_failed", "Account data was deleted but the login could not be removed. Contact support.");
    return r;
  }),

  // ---- semesters and speech types --------------------------------------------------------------------------------
  semester_create: rpcAction("semester_create", { name: shortText(80), starts_on: isoDate, ends_on: isoDate },
    (c, i) => ({ p_user: usr(c), p_name: A.text(i.name), p_starts_on: A.date(i.starts_on), p_ends_on: A.date(i.ends_on) })),
  semester_update: rpcAction("semester_update", { semester_id: uuid, name: name.optional(), starts_on: isoDate.optional(), ends_on: isoDate.optional() },
    (c, i) => ({ p_user: usr(c), p_semester: A.uuid(i.semester_id), p_name: A.text(i.name), p_starts_on: A.date(i.starts_on), p_ends_on: A.date(i.ends_on) })),
  semester_set_current: rpcAction("semester_set_current", { semester_id: uuid },
    (c, i) => ({ p_user: usr(c), p_semester: A.uuid(i.semester_id) })),
  speech_type_create: rpcAction("speech_type_create", {
    name, is_makeup: z.boolean().optional(), sort_order: z.number().int().min(0).max(1000).optional(), global: z.boolean().optional(),
  }, (c, i) => ({ p_user: usr(c), p_name: A.text(i.name), p_is_makeup: A.bool(i.is_makeup), p_sort_order: A.int(i.sort_order), p_global: A.bool(i.global) })),
  speech_type_update: rpcAction("speech_type_update", {
    speech_type_id: uuid, name: name.optional(), sort_order: z.number().int().min(0).max(1000).optional(), is_active: z.boolean().optional(),
  }, (c, i) => ({ p_user: usr(c), p_id: A.uuid(i.speech_type_id), p_name: A.text(i.name), p_sort_order: A.int(i.sort_order), p_is_active: A.bool(i.is_active) })),
  speech_type_delete: rpcAction("speech_type_delete", { speech_type_id: uuid }, (c, i) => ({ p_user: usr(c), p_id: A.uuid(i.speech_type_id) })),
  speech_type_reorder: rpcAction("speech_type_reorder", { ids: uuidArray(100) }, (c, i) => ({ p_user: usr(c), p_ids: A.uuids(i.ids) })),

  // ---- sections and feedback config ------------------------------------------------------------------------------
  section_create: rpcAction("section_create", { name: shortText(120), semester_id: uuid.optional() },
    (c, i) => ({ p_user: usr(c), p_name: A.text(i.name), p_semester: A.uuid(i.semester_id) })),
  section_update: rpcAction("section_update", {
    section_id: uuid, name: shortText(120).optional(), student_view_fields: z.record(z.string().max(40), z.boolean()).optional(),
    require_claim_code: z.boolean().optional(), sign_in_enabled: z.boolean().optional(), schedule_enabled: z.boolean().optional(),
  }, (c, i) => ({
    p_user: usr(c), p_section: A.uuid(i.section_id), p_name: A.text(i.name),
    p_student_view_fields: i.student_view_fields === undefined ? undefined : A.jsonb(i.student_view_fields),
    p_require_claim_code: A.bool(i.require_claim_code), p_sign_in_enabled: A.bool(i.sign_in_enabled), p_schedule_enabled: A.bool(i.schedule_enabled),
  })),
  section_delete: rpcAction("delete_section", sectionOnly, (c, i) => ({ p_user: usr(c), p_section: A.uuid(i.section_id) })),
  feedback_config_get: rpcAction("feedback_config_get", sectionOnly, (c, i) => ({ p_user: usr(c), p_section: A.uuid(i.section_id) })),
  feedback_config_set: rpcAction("feedback_config_set", { section_id: uuid, criteria },
    (c, i) => ({ p_user: usr(c), p_section: A.uuid(i.section_id), p_criteria: A.jsonb(i.criteria) })),

  // ---- roster (university ids are encrypted and HMACed here, never sent to SQL in clear) -------------------------------
  students_list: rpcAction("students_list", sectionOnly, (c, i) => ({ p_user: usr(c), p_section: A.uuid(i.section_id) })),
  student_add: action({ section_id: uuid, first_name: name, last_name: name, university_id: univId.optional() }, ["student_add"],
    async (ctx, i) => {
      const p = i.university_id ? await protectUnivId(i.university_id) : null;
      return rpc("student_add", {
        p_user: A.uuid(ctx.user!.id), p_section: A.uuid(i.section_id), p_first: A.text(i.first_name), p_last: A.text(i.last_name),
        p_univ_hmac: p ? A.bytea(p.hmac) : undefined, p_univ_ct: p ? A.bytea(p.ct) : undefined, p_key_version: p ? A.int(p.keyVersion) : undefined,
      });
    }),
  students_bulk_import: action({
    section_id: uuid,
    rows: z.array(z.object({ first_name: name, last_name: name, university_id: univId.optional() }).strict()).min(1).max(500),
  }, ["import_students"], async (ctx, i) => {
    const rows = await Promise.all(i.rows.map(async (r) => {
      if (!r.university_id) return { first_name: r.first_name, last_name: r.last_name };
      const p = await protectUnivId(r.university_id);
      return {
        first_name: r.first_name, last_name: r.last_name, univ_id_hmac: toHex(p.hmac), univ_id_ct: toHex(p.ct), key_version: p.keyVersion,
      };
    }));
    return rpc("import_students", { p_user: A.uuid(ctx.user!.id), p_section: A.uuid(i.section_id), p_rows: A.jsonb(rows) });
  }),
  student_set_university_id: action({ student_id: uuid, university_id: univId }, ["student_set_university_id"], async (ctx, i) => {
    const p = await protectUnivId(i.university_id);
    return rpc("student_set_university_id", {
      p_user: A.uuid(ctx.user!.id), p_student: A.uuid(i.student_id), p_univ_hmac: A.bytea(p.hmac), p_univ_ct: A.bytea(p.ct), p_key_version: A.int(p.keyVersion),
    });
  }),
  student_update: rpcAction("student_update", { student_id: uuid, first_name: name.optional(), last_name: name.optional() },
    (c, i) => ({ p_user: usr(c), p_student: A.uuid(i.student_id), p_first: A.text(i.first_name ?? null), p_last: A.text(i.last_name ?? null) })),
  student_toggle_active: rpcAction("student_toggle_active", { student_id: uuid, active: z.boolean() },
    (c, i) => ({ p_user: usr(c), p_student: A.uuid(i.student_id), p_active: A.bool(i.active) })),
  student_delete: rpcAction("student_delete", { student_id: uuid }, (c, i) => ({ p_user: usr(c), p_student: A.uuid(i.student_id) })),
  student_unlock: rpcAction("student_unlock", { student_id: uuid }, (c, i) => ({ p_user: usr(c), p_student: A.uuid(i.student_id) })),
  student_issue_claim_code: rpcAction("student_issue_claim_code", { student_id: uuid },
    (c, i) => ({ p_user: usr(c), p_student: A.uuid(i.student_id) })),

  // ---- schedule and submit codes ----------------------------------------------------------------------------------
  presenters_list: rpcAction("presenters_list", { section_id: uuid, from: isoDate.optional(), to: isoDate.optional() },
    (c, i) => ({ p_user: usr(c), p_section: A.uuid(i.section_id), p_from: A.date(i.from), p_to: A.date(i.to) })),
  presenters_save: rpcAction("presenters_save", { section_id: uuid, rows: z.array(presenterRow).max(500) },
    (c, i) => ({ p_user: usr(c), p_section: A.uuid(i.section_id), p_rows: A.jsonb(i.rows) })),
  schedule_publish: rpcAction("schedule_publish", { section_id: uuid, speech_type_id: uuid.optional() },
    (c, i) => ({ p_user: usr(c), p_section: A.uuid(i.section_id), p_speech_type: A.uuid(i.speech_type_id) })),
  presenters_delete: rpcAction("presenters_delete", { section_id: uuid, ids: uuidArray(500) },
    (c, i) => ({ p_user: usr(c), p_section: A.uuid(i.section_id), p_ids: A.uuids(i.ids) })),
  generate_submit_codes_from_schedule: rpcAction("generate_submit_codes_from_schedule", sectionOnly,
    (c, i) => ({ p_user: usr(c), p_section: A.uuid(i.section_id) })),
  codes_list: rpcAction("codes_list", sectionOnly, (c, i) => ({ p_user: usr(c), p_section: A.uuid(i.section_id) })),
  codes_generate: rpcAction("codes_generate", { section_id: uuid, speech_type_id: uuid, valid_on: isoDate },
    (c, i) => ({ p_user: usr(c), p_section: A.uuid(i.section_id), p_speech_type: A.uuid(i.speech_type_id), p_valid_on: A.date(i.valid_on) })),
  codes_regenerate: rpcAction("codes_regenerate", { code_id: uuid }, (c, i) => ({ p_user: usr(c), p_code: A.uuid(i.code_id) })),
  codes_deactivate: rpcAction("codes_deactivate", { code_id: uuid }, (c, i) => ({ p_user: usr(c), p_code: A.uuid(i.code_id) })),
  // class check-in (only students checked in while the window is open can rate); the instructor's address is the room's
  checkin_open: rpcAction("checkin_open", { code_id: uuid, minutes: z.number().int().min(5).max(240).optional() },
    (c, i) => ({ p_user: usr(c), p_code: A.uuid(i.code_id), p_minutes: A.int(i.minutes ?? 90), p_ip: A.inet(c.ip) })),
  checkin_close: rpcAction("checkin_close", { code_id: uuid }, (c, i) => ({ p_user: usr(c), p_code: A.uuid(i.code_id) })),
  checkins_list: rpcAction("checkins_list", { code_id: uuid }, (c, i) => ({ p_user: usr(c), p_code: A.uuid(i.code_id), p_ip: A.inet(c.ip) })),
  checkin_add: rpcAction("checkin_add", { code_id: uuid, student_id: uuid },
    (c, i) => ({ p_user: usr(c), p_code: A.uuid(i.code_id), p_student: A.uuid(i.student_id) })),
  checkin_remove: rpcAction("checkin_remove", { code_id: uuid, student_id: uuid },
    (c, i) => ({ p_user: usr(c), p_code: A.uuid(i.code_id), p_student: A.uuid(i.student_id) })),
  // live class: presenters under a code, Start class, calling who presents next
  class_start: rpcAction("class_start", { code_id: uuid, minutes: z.number().int().min(5).max(240).optional() },
    (c, i) => ({ p_user: usr(c), p_code: A.uuid(i.code_id), p_minutes: A.int(i.minutes ?? 90), p_ip: A.inet(c.ip) })),
  class_end: rpcAction("class_end", { code_id: uuid }, (c, i) => ({ p_user: usr(c), p_code: A.uuid(i.code_id) })),
  class_state: rpcAction("class_state", { code_id: uuid }, (c, i) => ({ p_user: usr(c), p_code: A.uuid(i.code_id), p_ip: A.inet(c.ip) })),
  class_call: rpcAction("class_call", { code_id: uuid, student_id: uuid },
    (c, i) => ({ p_user: usr(c), p_code: A.uuid(i.code_id), p_student: A.uuid(i.student_id) })),
  class_next: rpcAction("class_next", { code_id: uuid, after: uuid.nullable() },
    (c, i) => ({ p_user: usr(c), p_code: A.uuid(i.code_id), p_after: A.uuid(i.after) })),
  class_uncall: rpcAction("class_uncall", { code_id: uuid, student_id: uuid },
    (c, i) => ({ p_user: usr(c), p_code: A.uuid(i.code_id), p_student: A.uuid(i.student_id) })),
  code_presenters_add: rpcAction("code_presenters_add", { code_id: uuid, student_id: uuid },
    (c, i) => ({ p_user: usr(c), p_code: A.uuid(i.code_id), p_student: A.uuid(i.student_id) })),
  code_presenters_remove: rpcAction("code_presenters_remove", { code_id: uuid, student_id: uuid },
    (c, i) => ({ p_user: usr(c), p_code: A.uuid(i.code_id), p_student: A.uuid(i.student_id) })),
  code_presenters_reorder: rpcAction("code_presenters_reorder", { code_id: uuid, order: uuidArray(200).min(1) },
    (c, i) => ({ p_user: usr(c), p_code: A.uuid(i.code_id), p_order: A.uuids(i.order) })),

  // ---- moderation -------------------------------------------------------------------------------------------------
  feedback_list: rpcAction("feedback_list", {
    section_id: uuid, speech_type_id: uuid.optional(), presenter_id: uuid.optional(),
    status: z.enum(["all", "flagged", "reported", "hidden", "unreleased", "released"]).optional(), page: page.optional(), page_size: pageSize.optional(),
  }, (c, i) => ({
    p_user: usr(c), p_section: A.uuid(i.section_id), p_speech_type: A.uuid(i.speech_type_id), p_presenter: A.uuid(i.presenter_id),
    p_status: A.text(i.status), p_page: A.int(i.page), p_page_size: A.int(i.page_size),
  })),
  feedback_release: action({
    scope: z.enum(["presenter", "section", "all"]), section_id: uuid.optional(), presenter_id: uuid.optional(),
    speech_type_id: uuid.optional(), release: z.boolean().optional(),
  }, ["feedback_release"], (ctx, i) => rpc("feedback_release", {
    p_user: A.uuid(ctx.user!.id), p_scope: A.text(i.scope), p_section: A.uuid(i.section_id), p_presenter: A.uuid(i.presenter_id),
    p_speech_type: A.uuid(i.speech_type_id), p_release: A.bool(i.release),
  }), undefined, (i) => releaseScopeProblem(i)),
  feedback_moderate: rpcAction("feedback_moderate", { feedback_id: uuid, hidden: z.boolean().optional(), comments: z.string().max(2000).optional() },
    (c, i) => ({ p_user: usr(c), p_feedback: A.uuid(i.feedback_id), p_hidden: A.bool(i.hidden), p_comments: A.text(i.comments) })),
  feedback_flag: rpcAction("feedback_flag", { feedback_id: uuid, flagged: z.boolean(), reason: optText(300).optional() },
    (c, i) => ({ p_user: usr(c), p_feedback: A.uuid(i.feedback_id), p_flagged: A.bool(i.flagged), p_reason: A.text(i.reason) })),
  feedback_reassign: rpcAction("feedback_reassign", { feedback_id: uuid, new_presenter_id: uuid },
    (c, i) => ({ p_user: usr(c), p_feedback: A.uuid(i.feedback_id), p_new_presenter: A.uuid(i.new_presenter_id) })),
  feedback_clear_report: rpcAction("feedback_clear_report", { feedback_id: uuid },
    (c, i) => ({ p_user: usr(c), p_feedback: A.uuid(i.feedback_id) })),

  // ---- booking admin ----------------------------------------------------------------------------------------------
  booking_config_get: rpcAction("booking_config_get", sectionOnly, (c, i) => ({ p_user: usr(c), p_section: A.uuid(i.section_id) })),
  booking_config_set: rpcAction("booking_config_set", { section_id: uuid, speech_type_id: uuid, config: bookingCfg },
    (c, i) => ({ p_user: usr(c), p_section: A.uuid(i.section_id), p_type: A.uuid(i.speech_type_id), p_cfg: A.jsonb(i.config) })),
  slots_generate: rpcAction("slots_generate", {
    section_id: uuid, speech_type_id: uuid, dates: z.array(isoDate).min(1).max(120), slots_per_day: z.number().int().min(1).max(50),
  }, (c, i) => ({
    p_user: usr(c), p_section: A.uuid(i.section_id), p_type: A.uuid(i.speech_type_id), p_dates: A.dates(i.dates), p_slots_per_day: A.int(i.slots_per_day),
  })),
  slots_delete_empty: rpcAction("slots_delete_empty", { section_id: uuid, speech_type_id: uuid, dates: z.array(isoDate).max(120).optional() },
    (c, i) => ({ p_user: usr(c), p_section: A.uuid(i.section_id), p_type: A.uuid(i.speech_type_id), p_dates: A.dates(i.dates) })),
  copy_booking_settings: rpcAction("copy_booking_settings", {
    source_section_id: uuid, target_section_ids: uuidArray(50).min(1), speech_type_ids: uuidArray(50).optional(),
    parts: z.array(z.enum(["rules", "windows", "makeup", "dates_slots"])).max(4).optional(),
  }, (c, i) => ({
    p_user: usr(c), p_source: A.uuid(i.source_section_id), p_targets: A.uuids(i.target_section_ids), p_types: A.uuids(i.speech_type_ids), p_parts: A.texts(i.parts),
  })),
  bookings_list: rpcAction("bookings_list", { section_id: uuid, speech_type_id: uuid.optional(), status: z.enum(["active", "cancelled", "all"]).optional() },
    (c, i) => ({ p_user: usr(c), p_section: A.uuid(i.section_id), p_type: A.uuid(i.speech_type_id), p_status: A.text(i.status) })),
  admin_book_student: rpcAction("admin_book_student", { student_id: uuid, slot_id: uuid, original_speech_type_id: uuid.optional() },
    (c, i) => ({ p_user: usr(c), p_student: A.uuid(i.student_id), p_slot: A.uuid(i.slot_id), p_original: A.uuid(i.original_speech_type_id) })),
  admin_move_booking: rpcAction("admin_move_booking", { booking_id: uuid, new_slot_id: uuid, original_speech_type_id: uuid.optional() },
    (c, i) => ({ p_user: usr(c), p_booking: A.uuid(i.booking_id), p_new_slot: A.uuid(i.new_slot_id), p_original: A.uuid(i.original_speech_type_id) })),
  admin_cancel_booking: rpcAction("admin_cancel_booking", { booking_id: uuid }, (c, i) => ({ p_user: usr(c), p_booking: A.uuid(i.booking_id) })),
  admin_force_swap: rpcAction("admin_force_swap", { booking_a_id: uuid, booking_b_id: uuid },
    (c, i) => ({ p_user: usr(c), p_booking_a: A.uuid(i.booking_a_id), p_booking_b: A.uuid(i.booking_b_id) })),
  get_auto_assign_eligibility: rpcAction("get_auto_assign_eligibility", { section_id: uuid, speech_type_id: uuid },
    (c, i) => ({ p_user: usr(c), p_section: A.uuid(i.section_id), p_type: A.uuid(i.speech_type_id) })),
  auto_assign_remaining_slots: rpcAction("auto_assign_remaining_slots", { section_id: uuid, speech_type_id: uuid },
    (c, i) => ({ p_user: usr(c), p_section: A.uuid(i.section_id), p_type: A.uuid(i.speech_type_id) })),
  slots_list: rpcAction("slots_list", { section_id: uuid, speech_type_id: uuid },
    (c, i) => ({ p_user: usr(c), p_section: A.uuid(i.section_id), p_type: A.uuid(i.speech_type_id) })),
  waitlist_list: rpcAction("waitlist_list", { section_id: uuid, speech_type_id: uuid.optional() },
    (c, i) => ({ p_user: usr(c), p_section: A.uuid(i.section_id), p_type: A.uuid(i.speech_type_id) })),
  waitlist_remove: rpcAction("waitlist_remove", { waitlist_id: uuid }, (c, i) => ({ p_user: usr(c), p_waitlist: A.uuid(i.waitlist_id) })),

  // ---- requests -------------------------------------------------------------------------------------------------
  pin_resets_list: rpcAction("pin_resets_list", { section_id: uuid, status: z.enum(["pending", "completed", "rejected"]).optional() },
    (c, i) => ({ p_user: usr(c), p_section: A.uuid(i.section_id), p_status: A.text(i.status) })),
  reset_student_pin: rpcAction("reset_student_pin", { request_id: uuid.optional(), student_id: uuid.optional() },
    (c, i) => ({ p_user: usr(c), p_request: A.uuid(i.request_id), p_student: A.uuid(i.student_id) })),
  pin_reset_reject: rpcAction("pin_reset_reject", { request_id: uuid }, (c, i) => ({ p_user: usr(c), p_request: A.uuid(i.request_id) })),
  name_corrections_list: rpcAction("name_corrections_list", { section_id: uuid, status: z.enum(["pending", "approved", "rejected"]).optional() },
    (c, i) => ({ p_user: usr(c), p_section: A.uuid(i.section_id), p_status: A.text(i.status) })),
  name_correction_approve: rpcAction("name_correction_approve", { request_id: uuid }, (c, i) => ({ p_user: usr(c), p_request: A.uuid(i.request_id) })),
  name_correction_reject: rpcAction("name_correction_reject", { request_id: uuid }, (c, i) => ({ p_user: usr(c), p_request: A.uuid(i.request_id) })),

  // ---- reports ----------------------------------------------------------------------------------------------------
  stats: rpcAction("stats", sectionOnly, (c, i) => ({ p_user: usr(c), p_section: A.uuid(i.section_id) })),
  export_grades: rpcAction("export_grades", sectionOnly, (c, i) => ({ p_user: usr(c), p_section: A.uuid(i.section_id) })),
  legal_get_current: rpcAction("legal_get_current", { doc_type: z.enum(["privacy", "terms", "cookies"]) },
    (c, i) => ({ p_user: usr(c), p_doc_type: A.text(i.doc_type) })),
};
