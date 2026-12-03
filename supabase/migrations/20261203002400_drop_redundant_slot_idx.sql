-- slot_bookings_slot_idx (slot_id) is a prefix of slot_bookings_slot_fk_idx (slot_id, section_id, speech_type_id).
drop index if exists public.slot_bookings_slot_idx;
