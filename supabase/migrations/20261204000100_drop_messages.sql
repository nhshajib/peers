-- Remove student/instructor messaging entirely (owner decision, 2026-12-04).
-- Drops the student_messages table, its RPCs and helper, its realtime publication entry, and the
-- unread_messages counts in batch_init and stats. Notifications and PIN/name requests stay.

do $$
begin
  if exists (select 1 from pg_publication_tables
              where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'student_messages') then
    alter publication supabase_realtime drop table public.student_messages;
  end if;
end $$;

create or replace function app.batch_init(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.assert_instructor(p_user);
  return jsonb_build_object(
    'profile', app.get_profile(p_user),
    'is_super_admin', app.is_super(p_user),
    'semesters', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'starts_on', m.starts_on,
                    'ends_on', m.ends_on, 'is_current', m.is_current) order by m.starts_on desc) from public.semesters m), '[]'::jsonb),
    'sections', coalesce((select jsonb_agg(jsonb_build_object(
                    'id', s.id, 'name', s.name, 'semester_id', s.semester_id,
                    'student_view_fields', s.student_view_fields, 'require_claim_code', s.require_claim_code,
                    'sign_in_enabled', s.sign_in_enabled, 'schedule_enabled', s.schedule_enabled,
                    'student_count', (select count(*) from public.students_roster r where r.section_id = s.id and r.is_active),
                    'claimed_count', (select count(*) from public.students_roster r where r.section_id = s.id and r.claimed_at is not null))
                    order by s.name) from public.sections s where s.instructor_id = p_user), '[]'::jsonb),
    'speech_types', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'is_makeup', t.is_makeup,
                    'sort_order', t.sort_order, 'is_active', t.is_active, 'is_global', t.owner_id is null)
                    order by t.sort_order, t.name)
                    from public.speech_types t where t.owner_id is null or t.owner_id = p_user), '[]'::jsonb),
    'pending', jsonb_build_object(
      'pin_resets', (select count(*) from public.pin_reset_requests q join public.sections s on s.id = q.section_id
                      where s.instructor_id = p_user and q.status = 'pending'),
      'name_corrections', (select count(*) from public.name_correction_requests q join public.sections s on s.id = q.section_id
                            where s.instructor_id = p_user and q.status = 'pending'),
      'reported_feedback', (select count(*) from public.peer_feedback f join public.sections s on s.id = f.section_id
                             where s.instructor_id = p_user and f.reported)),
    'server_now', now(), 'course_today', app.course_today());
end $$;

create or replace function app.stats(p_user uuid, p_section uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.assert_owner(p_user, p_section);
  return jsonb_build_object(
    'students', (select count(*) from public.students_roster where section_id = p_section and is_active),
    'claimed', (select count(*) from public.students_roster where section_id = p_section and is_active and claimed_at is not null),
    'locked', (select count(*) from public.students_roster r join public.student_credentials k on k.student_id = r.id
                where r.section_id = p_section and k.locked_until > now()),
    'feedback_total', (select count(*) from public.peer_feedback where section_id = p_section),
    'feedback_released', (select count(*) from public.peer_feedback where section_id = p_section and feedback_released),
    'feedback_flagged', (select count(*) from public.peer_feedback where section_id = p_section and flagged),
    'feedback_reported', (select count(*) from public.peer_feedback where section_id = p_section and reported),
    'feedback_by_type', coalesce((select jsonb_agg(jsonb_build_object('speech_type_id', t.id, 'name', t.name, 'count', x.n))
                                    from (select speech_type_id, count(*) n from public.peer_feedback
                                           where section_id = p_section group by 1) x
                                    join public.speech_types t on t.id = x.speech_type_id), '[]'::jsonb),
    'active_bookings', (select count(*) from public.slot_bookings where section_id = p_section and status = 'active'),
    'open_slots', (select count(*) from public.booking_slots where section_id = p_section and status <> 'booked'
                    and slot_date >= app.course_today()),
    'waiting', (select count(*) from public.swap_waitlist where section_id = p_section and status = 'waiting'),
    'pending_pin_resets', (select count(*) from public.pin_reset_requests where section_id = p_section and status = 'pending'),
    'pending_name_corrections', (select count(*) from public.name_correction_requests where section_id = p_section and status = 'pending'),
    'server_now', now());
end $$;

drop function app.student_message_send(text, text, text);
drop function app.student_messages_list(text);
drop function app.student_message_mark_read(text, uuid[]);
drop function app.messages_list_section(uuid, uuid, boolean, integer);
drop function app.message_reply(uuid, uuid, text);
drop function app.message_mark_read(uuid, uuid[]);
drop function app.own_message(uuid, uuid);

drop table public.student_messages;
