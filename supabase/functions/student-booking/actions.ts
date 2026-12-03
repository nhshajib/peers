import type { Actions } from "../_shared/http.ts";
import { rpcAction, tok } from "../_shared/builders.ts";
import { A } from "../_shared/rpc.ts";
import { confirmationCode, isoDate, uuid } from "../_shared/validate.ts";

export const actions: Actions = {
  get_picker: rpcAction("get_picker", {}, (ctx) => ({ p_token: tok(ctx) })),
  get_slots: rpcAction("get_slots", { speech_type_id: uuid }, (ctx, i) => ({ p_token: tok(ctx), p_type: A.uuid(i.speech_type_id) })),
  lock_slot: rpcAction("lock_slot", { slot_id: uuid }, (ctx, i) => ({ p_token: tok(ctx), p_slot: A.uuid(i.slot_id) })),
  unlock_slot: rpcAction("unlock_slot", { slot_id: uuid }, (ctx, i) => ({ p_token: tok(ctx), p_slot: A.uuid(i.slot_id) })),
  unlock_all_session: rpcAction("unlock_all_session", {}, (ctx) => ({ p_token: tok(ctx) })),
  book: rpcAction("book_slot", { slot_id: uuid }, (ctx, i) => ({ p_token: tok(ctx), p_slot: A.uuid(i.slot_id) })),
  book_makeup: rpcAction("book_makeup", { slot_id: uuid, original_speech_type_id: uuid },
    (ctx, i) => ({ p_token: tok(ctx), p_slot: A.uuid(i.slot_id), p_original: A.uuid(i.original_speech_type_id) })),
  cancel: rpcAction("cancel_booking", { booking_id: uuid }, (ctx, i) => ({ p_token: tok(ctx), p_booking: A.uuid(i.booking_id) })),
  reschedule: rpcAction("reschedule_booking", { booking_id: uuid, new_slot_id: uuid },
    (ctx, i) => ({ p_token: tok(ctx), p_booking: A.uuid(i.booking_id), p_new_slot: A.uuid(i.new_slot_id) })),
  get_my_bookings: rpcAction("get_my_bookings", {}, (ctx) => ({ p_token: tok(ctx) })),
  lookup: rpcAction("lookup_booking", { confirmation_code: confirmationCode },
    (ctx, i) => ({ p_token: tok(ctx), p_code: A.text(i.confirmation_code) })),
  join_waitlist: rpcAction("join_waitlist", { speech_type_id: uuid, desired_date: isoDate },
    (ctx, i) => ({ p_token: tok(ctx), p_type: A.uuid(i.speech_type_id), p_desired_date: A.date(i.desired_date) })),
  leave_waitlist: rpcAction("leave_waitlist", { waitlist_id: uuid }, (ctx, i) => ({ p_token: tok(ctx), p_waitlist: A.uuid(i.waitlist_id) })),
  my_waitlists: rpcAction("my_waitlists", {}, (ctx) => ({ p_token: tok(ctx) })),
};
