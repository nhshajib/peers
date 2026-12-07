-- slots_list: every slot of one speech type in a section, for the instructor booking grid (empty slots included).
-- Replaces the grid's direct read of booking_slots through PostgREST, so all instructor reads go through the API.
create or replace function app.slots_list(p_user uuid, p_section uuid, p_type uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.assert_owner(p_user, p_section);
  return jsonb_build_object('slots', coalesce((
    select jsonb_agg(jsonb_build_object('id', s.id, 'slot_date', s.slot_date, 'slot_number', s.slot_number,
             'status', s.status, 'lock_expires_at', s.lock_expires_at) order by s.slot_date, s.slot_number)
      from public.booking_slots s
     where s.section_id = p_section and s.speech_type_id = p_type), '[]'::jsonb), 'server_now', now());
end $$;
revoke all on function app.slots_list(uuid, uuid, uuid) from public;
grant execute on function app.slots_list(uuid, uuid, uuid) to app_edge;
