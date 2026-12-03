-- Covering indexes for foreign keys flagged by the Supabase performance advisor
-- (lint 0001_unindexed_foreign_keys). They keep ON DELETE CASCADE from a roster row,
-- slot or speech type from scanning whole tables, and serve per-student lookups.

create index if not exists access_codes_speech_type_fk_idx on public.access_codes (speech_type_id);
create index if not exists booking_slots_speech_type_fk_idx on public.booking_slots (speech_type_id);
create index if not exists makeup_limits_original_type_fk_idx on public.makeup_capacity_limits (original_speech_type_id);
create index if not exists name_corrections_student_fk_idx on public.name_correction_requests (student_id, section_id);
create index if not exists peer_feedback_presenter_fk_idx on public.peer_feedback (presenter_id, section_id);
create index if not exists peer_feedback_reviewer_fk_idx on public.peer_feedback (reviewer_id, section_id);
create index if not exists peer_feedback_speech_type_fk_idx on public.peer_feedback (speech_type_id);
create index if not exists pin_resets_student_fk_idx on public.pin_reset_requests (student_id, section_id);
create index if not exists presenter_schedule_speech_type_fk_idx on public.presenter_schedule (speech_type_id);
create index if not exists presenter_schedule_student_fk_idx on public.presenter_schedule (student_id, section_id);
create index if not exists roster_private_student_fk_idx on public.roster_private (student_id, section_id);
create index if not exists site_legal_current_version_fk_idx on public.site_legal_current (version_id);
create index if not exists slot_booking_config_speech_type_fk_idx on public.slot_booking_config (speech_type_id);
create index if not exists slot_bookings_original_type_fk_idx on public.slot_bookings (original_speech_type_id) where original_speech_type_id is not null;
create index if not exists slot_bookings_slot_fk_idx on public.slot_bookings (slot_id, section_id, speech_type_id);
create index if not exists slot_bookings_speech_type_fk_idx on public.slot_bookings (speech_type_id);
create index if not exists slot_bookings_student_fk_idx on public.slot_bookings (student_id, section_id);
create index if not exists student_messages_parent_fk_idx on public.student_messages (parent_id) where parent_id is not null;
create index if not exists student_messages_student_fk_idx on public.student_messages (student_id, section_id);
create index if not exists swap_notifications_student_fk_idx on public.swap_notifications (student_id, section_id);
create index if not exists swap_waitlist_booking_fk_idx on public.swap_waitlist (current_booking_id) where current_booking_id is not null;
create index if not exists swap_waitlist_speech_type_fk_idx on public.swap_waitlist (speech_type_id);
create index if not exists swap_waitlist_student_fk_idx on public.swap_waitlist (student_id, section_id);
