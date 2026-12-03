-- 1400: instructor RPCs, part 2: feedback moderation, PIN resets, name corrections, messages, reports,
-- AI helpers, backup codes, instructor login throttling.

-- moderation -------------------------------------------------------------------------------------------------
create function app.feedback_list(p_user uuid, p_section uuid, p_speech_type uuid default null, p_presenter uuid default null,
                                  p_status text default 'all', p_page int default 1, p_page_size int default 50) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_size int := least(greatest(coalesce(p_page_size, 50), 1), 200); v_page int := greatest(coalesce(p_page, 1), 1);
        v_total int; v_items jsonb;
begin
  perform app.assert_owner(p_user, p_section);
  if p_status not in ('all', 'flagged', 'reported', 'hidden', 'unreleased', 'released') then
    perform app.fail('PF422', 'invalid_status');
  end if;
  select count(*) into v_total from public.peer_feedback f
   where f.section_id = p_section and (p_speech_type is null or f.speech_type_id = p_speech_type)
     and (p_presenter is null or f.presenter_id = p_presenter)
     and case p_status when 'flagged' then f.flagged when 'reported' then f.reported when 'hidden' then f.hidden
                       when 'unreleased' then not f.feedback_released when 'released' then f.feedback_released else true end;
  select coalesce(jsonb_agg(x.j order by x.created_at desc, x.id), '[]'::jsonb) into v_items from (
    select f.id, f.created_at, jsonb_build_object(
             'id', f.id, 'speech_type_id', f.speech_type_id, 'speech_type', t.name,
             'reviewer_id', f.reviewer_id, 'reviewer_name', rv.display_name,
             'presenter_id', f.presenter_id, 'presenter_name', pr.display_name,
             'feedback_date', f.feedback_date,
             'ratings', jsonb_build_object('preparation', f.preparation, 'nonverbals', f.nonverbals, 'clarity', f.clarity,
                                           'interest', f.interest, 'dynamism', f.dynamism),
             'comments', f.comments, 'comments_original', f.comments_original, 'comments_filtered', f.comments_filtered,
             'feedback_released', f.feedback_released, 'released_at', f.released_at, 'hidden', f.hidden,
             'flagged', f.flagged, 'flag_reason', f.flag_reason, 'reported', f.reported, 'report_reason', f.report_reason,
             'created_at', f.created_at) as j
      from public.peer_feedback f
      join public.speech_types t on t.id = f.speech_type_id
      join public.students_roster rv on rv.id = f.reviewer_id
      join public.students_roster pr on pr.id = f.presenter_id
     where f.section_id = p_section and (p_speech_type is null or f.speech_type_id = p_speech_type)
       and (p_presenter is null or f.presenter_id = p_presenter)
       and case p_status when 'flagged' then f.flagged when 'reported' then f.reported when 'hidden' then f.hidden
                         when 'unreleased' then not f.feedback_released when 'released' then f.feedback_released else true end
     order by f.created_at desc, f.id limit v_size offset (v_page - 1) * v_size) x;
  return jsonb_build_object('items', v_items, 'total', v_total, 'page', v_page, 'page_size', v_size, 'server_now', now());
end $$;

-- scope: presenter (needs section + presenter) | section (needs section) | all (every section the caller owns)
create function app.feedback_release(p_user uuid, p_scope text, p_section uuid default null, p_presenter uuid default null,
                                     p_speech_type uuid default null, p_release boolean default true) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  perform app.assert_instructor(p_user);
  if p_scope not in ('presenter', 'section', 'all') then perform app.fail('PF422', 'invalid_scope'); end if;
  if p_scope <> 'all' then perform app.assert_owner(p_user, p_section); end if;
  if p_scope = 'presenter' and p_presenter is null then perform app.fail('PF422', 'presenter_required'); end if;
  update public.peer_feedback f
     set feedback_released = coalesce(p_release, true),
         released_at = case when coalesce(p_release, true) then coalesce(f.released_at, now()) end
   where f.section_id in (select s.id from public.sections s where s.instructor_id = p_user
                             and (p_scope = 'all' or s.id = p_section))
     and (p_scope <> 'presenter' or f.presenter_id = p_presenter)
     and (p_speech_type is null or f.speech_type_id = p_speech_type)
     and f.feedback_released is distinct from coalesce(p_release, true);
  get diagnostics n = row_count;
  return jsonb_build_object('updated', n);
end $$;

create function app.feedback_moderate(p_user uuid, p_feedback uuid, p_hidden boolean default null,
                                      p_comments text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare f public.peer_feedback;
begin
  f := app.own_feedback(p_user, p_feedback);
  if length(coalesce(p_comments, '')) > 2000 then perform app.fail('PF422', 'comments_too_long'); end if;
  update public.peer_feedback
     set hidden = coalesce(p_hidden, hidden),
         comments_original = case when p_comments is not null and p_comments is distinct from comments
                                  then coalesce(comments_original, comments) else comments_original end,
         comments = case when p_comments is not null then nullif(btrim(p_comments), '') else comments end,
         moderated_by = p_user, moderated_at = now()
   where id = p_feedback;
  return jsonb_build_object('ok', true);
end $$;

create function app.feedback_flag(p_user uuid, p_feedback uuid, p_flagged boolean, p_reason text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare f public.peer_feedback;
begin
  f := app.own_feedback(p_user, p_feedback);
  update public.peer_feedback set flagged = coalesce(p_flagged, true),
         flag_reason = case when coalesce(p_flagged, true) then left(p_reason, 500) end
   where id = p_feedback;
  return jsonb_build_object('ok', true);
end $$;

create function app.feedback_reassign(p_user uuid, p_feedback uuid, p_new_presenter uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare f public.peer_feedback;
begin
  f := app.own_feedback(p_user, p_feedback);
  if not exists (select 1 from public.students_roster where id = p_new_presenter and section_id = f.section_id) then
    perform app.fail('PF422', 'student_not_in_section');
  end if;
  if p_new_presenter = f.reviewer_id then perform app.fail('PF422', 'cannot_rate_self'); end if;
  begin
    update public.peer_feedback set presenter_id = p_new_presenter, moderated_by = p_user, moderated_at = now()
     where id = p_feedback;
  exception when unique_violation then perform app.fail('PF409', 'already_submitted');
  end;
  return jsonb_build_object('ok', true);
end $$;

create function app.feedback_clear_report(p_user uuid, p_feedback uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare f public.peer_feedback;
begin
  f := app.own_feedback(p_user, p_feedback);
  update public.peer_feedback set reported = false, report_reason = null, reported_by = null where id = p_feedback;
  return jsonb_build_object('ok', true);
end $$;

-- PIN resets and name corrections ----------------------------------------------------------------------------------------
create function app.pin_resets_list(p_user uuid, p_section uuid, p_status text default 'pending') returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.assert_owner(p_user, p_section);
  return jsonb_build_object('requests', coalesce((
    select jsonb_agg(jsonb_build_object('id', q.id, 'student_id', q.student_id, 'display_name', r.display_name,
             'status', q.status, 'note', q.note, 'created_at', q.created_at, 'handled_at', q.handled_at)
             order by q.created_at desc)
      from public.pin_reset_requests q join public.students_roster r on r.id = q.student_id
     where q.section_id = p_section and (p_status is null or q.status = p_status)), '[]'::jsonb));
end $$;

-- clears the credentials, bumps pin_version (kills every session) and issues a ONE-TIME claim code so that
-- nobody else can claim the account in the gap. The instructor gives the code to the student.
create function app.reset_student_pin(p_user uuid, p_request uuid default null, p_student uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare q public.pin_reset_requests; v_student uuid; v_code jsonb;
begin
  if p_request is not null then
    q := app.own_pin_request(p_user, p_request);
    v_student := q.student_id;
  elsif p_student is not null then
    perform app.own_student(p_user, p_student);
    v_student := p_student;
  else
    perform app.fail('PF422', 'request_or_student_required');
  end if;
  update public.student_credentials
     set pin_hash = null, failed_count = 0, locked_until = null, pin_version = pin_version + 1
   where student_id = v_student;
  update public.student_sessions set revoked_at = now() where student_id = v_student and revoked_at is null;
  v_code := app.issue_claim_code(v_student);
  update public.pin_reset_requests set status = 'completed', handled_by = p_user, handled_at = now()
   where student_id = v_student and status = 'pending';
  insert into public.security_events (actor_kind, actor_id, event, meta)
  values ('instructor', p_user, 'student_pin_reset', jsonb_build_object('student_id', v_student));
  return v_code || jsonb_build_object('student_id', v_student, 'server_now', now());
end $$;

create function app.pin_reset_reject(p_user uuid, p_request uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare q public.pin_reset_requests;
begin
  q := app.own_pin_request(p_user, p_request);
  update public.pin_reset_requests set status = 'rejected', handled_by = p_user, handled_at = now()
   where id = p_request and status = 'pending';
  return jsonb_build_object('ok', true);
end $$;

create function app.name_corrections_list(p_user uuid, p_section uuid, p_status text default 'pending') returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.assert_owner(p_user, p_section);
  return jsonb_build_object('requests', coalesce((
    select jsonb_agg(jsonb_build_object('id', q.id, 'student_id', q.student_id, 'current_name', r.display_name,
             'typed_name', q.typed_name, 'requested_first', q.requested_first, 'requested_last', q.requested_last,
             'reason', q.reason, 'status', q.status, 'created_at', q.created_at) order by q.created_at desc)
      from public.name_correction_requests q left join public.students_roster r on r.id = q.student_id
     where q.section_id = p_section and (p_status is null or q.status = p_status)), '[]'::jsonb));
end $$;

-- ids, not names, are the keys: a correction rewrites the roster row and nothing downstream is orphaned
create function app.name_correction_approve(p_user uuid, p_request uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare q public.name_correction_requests;
begin
  q := app.own_name_request(p_user, p_request);
  if q.status <> 'pending' then perform app.fail('PF409', 'request_already_handled'); end if;
  if q.student_id is null then perform app.fail('PF422', 'student_unknown'); end if;
  begin
    update public.students_roster set first_name = q.requested_first, last_name = q.requested_last where id = q.student_id;
  exception when unique_violation then perform app.fail('PF409', 'student_exists');
  end;
  update public.name_correction_requests set status = 'approved', handled_by = p_user, handled_at = now() where id = p_request;
  return jsonb_build_object('ok', true);
end $$;

create function app.name_correction_reject(p_user uuid, p_request uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare q public.name_correction_requests;
begin
  q := app.own_name_request(p_user, p_request);
  update public.name_correction_requests set status = 'rejected', handled_by = p_user, handled_at = now()
   where id = p_request and status = 'pending';
  return jsonb_build_object('ok', true);
end $$;

-- messages -----------------------------------------------------------------------------------------------------------------
create function app.messages_list_section(p_user uuid, p_section uuid, p_unread_only boolean default false,
                                          p_limit int default 100) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.assert_owner(p_user, p_section);
  return jsonb_build_object('messages', coalesce((
    select jsonb_agg(jsonb_build_object('id', m.id, 'student_id', m.student_id, 'student_name', r.display_name,
             'sender_role', m.sender_role, 'parent_id', m.parent_id, 'subject', m.subject, 'body', m.body,
             'read_at', m.read_at, 'created_at', m.created_at) order by m.created_at desc)
      from (select * from public.student_messages
             where section_id = p_section and (not coalesce(p_unread_only, false) or (sender_role = 'student' and read_at is null))
             order by created_at desc limit least(greatest(coalesce(p_limit, 100), 1), 500)) m
      join public.students_roster r on r.id = m.student_id), '[]'::jsonb),
    'unread_count', (select count(*) from public.student_messages where section_id = p_section and sender_role = 'student' and read_at is null));
end $$;

create function app.message_reply(p_user uuid, p_parent uuid, p_body text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m public.student_messages; v_id uuid;
begin
  m := app.own_message(p_user, p_parent);
  if length(btrim(coalesce(p_body, ''))) = 0 or length(p_body) > 4000 then perform app.fail('PF422', 'invalid_message'); end if;
  insert into public.student_messages (section_id, student_id, sender_role, parent_id, subject, body)
  values (m.section_id, m.student_id, 'instructor', coalesce(m.parent_id, m.id), m.subject, btrim(p_body))
  returning id into v_id;
  update public.student_messages set read_at = coalesce(read_at, now()) where id = p_parent and sender_role = 'student';
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create function app.message_mark_read(p_user uuid, p_ids uuid[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  perform app.assert_instructor(p_user);
  update public.student_messages m set read_at = now()
   where m.id = any (p_ids) and m.sender_role = 'student' and m.read_at is null
     and exists (select 1 from public.sections s where s.id = m.section_id and s.instructor_id = p_user);
  get diagnostics n = row_count;
  return jsonb_build_object('ok', true, 'updated', n);
end $$;

-- reports ---------------------------------------------------------------------------------------------------------------------
create function app.stats(p_user uuid, p_section uuid) returns jsonb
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
    'unread_messages', (select count(*) from public.student_messages where section_id = p_section and sender_role = 'student' and read_at is null),
    'server_now', now());
end $$;

-- one definition of the participation grade: least(10, distinct New York days with a rating)
create function app.export_grades(p_user uuid, p_section uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.assert_owner(p_user, p_section);
  return jsonb_build_object('rows', coalesce((
    select jsonb_agg(jsonb_build_object('student_id', x.id, 'name', x.display_name, 'is_active', x.is_active,
             'days_submitted', x.days, 'score', app.participation_score(x.days)) order by lower(x.last_name), lower(x.first_name))
      from (select r.id, r.display_name, r.first_name, r.last_name, r.is_active, app.days_submitted(r.id) as days
              from public.students_roster r where r.section_id = p_section) x), '[]'::jsonb), 'server_now', now());
end $$;

create function app.legal_get_current(p_user uuid, p_doc_type text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.assert_instructor(p_user);
  return app.get_legal_current(p_doc_type);
end $$;

-- AI ------------------------------------------------------------------------------------------------------------------------------
-- anonymised: no names, no ids of students, only aggregates and comment text
create function app.ai_context(p_user uuid, p_section uuid, p_presenter uuid default null, p_speech_type uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.assert_owner(p_user, p_section);
  return jsonb_build_object(
    'criteria', coalesce((select criteria from public.section_feedback_config where section_id = p_section), app.default_criteria()),
    'count', (select count(*) from public.peer_feedback f where f.section_id = p_section and not f.hidden
               and (p_presenter is null or f.presenter_id = p_presenter) and (p_speech_type is null or f.speech_type_id = p_speech_type)),
    'averages', (select jsonb_build_object('preparation', round(avg(preparation), 2), 'nonverbals', round(avg(nonverbals), 2),
                        'clarity', round(avg(clarity), 2), 'interest', round(avg(interest), 2), 'dynamism', round(avg(dynamism), 2))
                   from public.peer_feedback f where f.section_id = p_section and not f.hidden
                    and (p_presenter is null or f.presenter_id = p_presenter) and (p_speech_type is null or f.speech_type_id = p_speech_type)),
    'comments', coalesce((select jsonb_agg(c.comments) from (
                  select f.comments from public.peer_feedback f
                   where f.section_id = p_section and not f.hidden and f.comments is not null
                     and (p_presenter is null or f.presenter_id = p_presenter) and (p_speech_type is null or f.speech_type_id = p_speech_type)
                   order by f.created_at desc limit 100) c), '[]'::jsonb),
    'provider_order', (select to_jsonb(ai_provider_order) from public.instructor_profiles where user_id = p_user),
    'ai_models', (select ai_models from public.instructor_profiles where user_id = p_user));
end $$;

create function app.ai_key_put(p_user uuid, p_provider text, p_ciphertext bytea, p_hint text, p_key_version int default 1) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform app.assert_instructor(p_user);
  if p_provider not in ('gemini', 'openrouter', 'groq') then perform app.fail('PF422', 'invalid_provider'); end if;
  insert into public.instructor_ai_keys (user_id, provider, ciphertext, key_hint, key_version)
  values (p_user, p_provider, p_ciphertext, left(p_hint, 8), coalesce(p_key_version, 1))
  on conflict (user_id, provider) do update set ciphertext = excluded.ciphertext, key_hint = excluded.key_hint,
                                                key_version = excluded.key_version, updated_at = now();
  return jsonb_build_object('ok', true, 'provider', p_provider, 'key_hint', left(p_hint, 8));
end $$;

create function app.ai_key_delete(p_user uuid, p_provider text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform app.assert_instructor(p_user);
  delete from public.instructor_ai_keys where user_id = p_user and provider = p_provider;
  return jsonb_build_object('ok', true);
end $$;

-- ciphertext as hex, for the edge to decrypt (AES-GCM with AI_KEY_SECRET). Never returned to the browser.
create function app.ai_keys_get(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.assert_instructor(p_user);
  return jsonb_build_object('keys', coalesce((select jsonb_agg(jsonb_build_object('provider', k.provider,
            'ciphertext_hex', encode(k.ciphertext, 'hex'), 'key_version', k.key_version))
            from public.instructor_ai_keys k where k.user_id = p_user), '[]'::jsonb));
end $$;

create function app.ai_run_record(p_user uuid, p_section uuid, p_provider text, p_model text, p_scope jsonb, p_result jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform app.assert_owner(p_user, p_section);
  insert into public.ai_insight_runs (section_id, requested_by, provider, model, scope, result)
  values (p_section, p_user, p_provider, p_model, coalesce(p_scope, '{}'::jsonb), p_result) returning id into v_id;
  return jsonb_build_object('id', v_id);
end $$;

-- backup codes (one-time recovery codes for the TOTP factor) ---------------------------------------------------------------------
create function app.backup_codes_generate(p_user uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_codes text[] := '{}'; v text; i int;
begin
  perform app.assert_instructor(p_user);
  delete from public.instructor_backup_codes where user_id = p_user;
  for i in 1..10 loop
    v := app.random_code(10);
    v_codes := v_codes || v;
    insert into public.instructor_backup_codes (user_id, code_hash) values (p_user, extensions.crypt(v, extensions.gen_salt('bf', 8)));
  end loop;
  insert into public.security_events (actor_kind, actor_id, event) values ('instructor', p_user, 'backup_codes_generated');
  return jsonb_build_object('codes', to_jsonb(v_codes));    -- shown once
end $$;

create function app.backup_code_redeem(p_email text, p_code text, p_ip inet) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_email text := lower(btrim(coalesce(p_email, ''))); v_user uuid; r record; v_hit uuid;
begin
  if app.rl_blocked('backup_code', v_email) then
    return jsonb_build_object('ok', false, 'code', 'rate_limited');
  end if;
  select u.id into v_user from auth.users u
    join public.allowed_instructors a on a.accepted_user_id = u.id and a.revoked_at is null
   where lower(u.email) = v_email;
  if v_user is not null then
    for r in select id, code_hash from public.instructor_backup_codes where user_id = v_user and used_at is null loop
      if extensions.crypt(upper(btrim(coalesce(p_code, ''))), r.code_hash) = r.code_hash then v_hit := r.id; exit; end if;
    end loop;
  end if;
  if v_hit is null then
    perform app.rl_hit('backup_code', v_email, 5, interval '1 hour', interval '1 hour');
    return jsonb_build_object('ok', false, 'code', 'invalid_code');
  end if;
  update public.instructor_backup_codes set used_at = now() where id = v_hit;
  insert into public.security_events (actor_kind, actor_id, event, ip) values ('instructor', v_user, 'backup_code_redeemed', p_ip);
  return jsonb_build_object('ok', true, 'user_id', v_user);
end $$;

-- instructor login proxy ---------------------------------------------------------------------------------------------------------
-- email: 5 misses / 15 min -> 15 min lock.  ip: 30 failures / 24 h -> 7 day block.
create function app.instructor_login_precheck(p_email text, p_ip inet) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case
    when app.rl_blocked('instr_login_ip', coalesce(host(p_ip), 'unknown')) then jsonb_build_object('allowed', false, 'code', 'ip_blocked')
    when app.rl_blocked('instr_login_email', lower(btrim(coalesce(p_email, '')))) then jsonb_build_object('allowed', false, 'code', 'locked')
    else jsonb_build_object('allowed', true) end $$;

create function app.instructor_login_record(p_email text, p_ip inet, p_ok boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_email text := lower(btrim(coalesce(p_email, '')));
begin
  if p_ok then
    perform app.rl_clear('instr_login_email', v_email);
  else
    perform app.rl_hit('instr_login_email', v_email, 5, interval '15 minutes', interval '15 minutes');
    perform app.rl_hit('instr_login_ip', coalesce(host(p_ip), 'unknown'), 30, interval '24 hours', interval '7 days');
  end if;
  return jsonb_build_object('ok', true);
end $$;
