import { action } from "../_shared/http.ts";
import type { Actions } from "../_shared/http.ts";
import { rpcAction, tok } from "../_shared/builders.ts";
import { A, rateLimit, rpc } from "../_shared/rpc.ts";
import { pinProof } from "../_shared/crypto.ts";
import { assertStrongPin } from "../_shared/pin.ts";
import { claimCode, docType, optText, pin, shortText, uuid } from "../_shared/validate.ts";

/**
 * Per-IP limits of the public sign-in wizard. A whole class sits behind one NAT address and opens the page at the same
 * moment, so these are sized for a classroom (every student does a few lookups) and the block is only one minute: they
 * exist to stop scripts, not to punish a lecture hall. PIN guessing is bounded per student in SQL, not here.
 */
export const LIMITS = {
  list_sections: { limit: 300, window: "1 minute", block: "1 minute" },
  get_roster_names: { limit: 300, window: "1 minute", block: "1 minute" },
  validate_name: { limit: 240, window: "1 minute", block: "1 minute" },
} as const;

export const actions: Actions = {
  list_sections: action({}, ["list_public_sections", "rl_hit"], async (ctx) => {
    await rateLimit("sections_ip", ctx.ip, LIMITS.list_sections.limit, LIMITS.list_sections.window, LIMITS.list_sections.block);
    return rpc("list_public_sections");
  }),
  get_roster_names: action({ section_id: uuid }, ["get_roster_names", "rl_hit"], async (ctx, i) => {
    await rateLimit("roster_names_ip", ctx.ip, LIMITS.get_roster_names.limit, LIMITS.get_roster_names.window, LIMITS.get_roster_names.block);
    return rpc("get_roster_names", { p_section: A.uuid(i.section_id) });
  }),
  validate_name: action({ section_id: uuid, first: shortText(80), last: shortText(80) }, ["validate_name", "rl_hit"], async (ctx, i) => {
    await rateLimit("validate_name_ip", ctx.ip, LIMITS.validate_name.limit, LIMITS.validate_name.window, LIMITS.validate_name.block);
    return rpc("validate_name", { p_section: A.uuid(i.section_id), p_first: A.text(i.first), p_last: A.text(i.last) });
  }),
  claim: action({ student_id: uuid, pin, claim_code: claimCode.optional() }, ["student_claim"], async (ctx, i) => {
    assertStrongPin(i.pin);
    return rpc("student_claim", {
      p_student: A.uuid(i.student_id), p_proof: A.text(await pinProof(i.student_id, i.pin)),
      p_claim_code: A.text(i.claim_code ?? null), p_ip: A.inet(ctx.ip), p_ua: A.text(ctx.ua),
    });
  }),
  login: action({ student_id: uuid, pin }, ["student_login"], async (ctx, i) =>
    rpc("student_login", {
      p_student: A.uuid(i.student_id), p_proof: A.text(await pinProof(i.student_id, i.pin)),
      p_ip: A.inet(ctx.ip), p_ua: A.text(ctx.ua),
    })),
  logout: rpcAction("student_logout", {}, (ctx) => ({ p_token: tok(ctx) }), "student"),
  request_pin_reset: rpcAction("request_pin_reset", { student_id: uuid, note: optText(500).optional() },
    (ctx, i) => ({ p_student: A.uuid(i.student_id), p_note: A.text(i.note ?? null), p_ip: A.inet(ctx.ip) })),
  submit_name_correction: rpcAction("submit_name_correction", {
    section_id: uuid, typed_name: shortText(160), requested_first: shortText(80), requested_last: shortText(80),
    student_id: uuid.optional(), reason: optText(500).optional(),
  }, (ctx, i) => ({
    p_section: A.uuid(i.section_id), p_typed_name: A.text(i.typed_name), p_first: A.text(i.requested_first),
    p_last: A.text(i.requested_last), p_student: A.uuid(i.student_id ?? null), p_reason: A.text(i.reason ?? null),
    p_ip: A.inet(ctx.ip),
  })),
  get_legal_current: rpcAction("get_legal_current", { doc_type: docType }, (_c, i) => ({ p_doc_type: A.text(i.doc_type) })),
  server_time: rpcAction("server_time", {}, () => ({})),
};

