-- 1300: instructor RPCs, part 1: init and profile, semesters, speech types, sections, roster,
-- schedule, submit codes, feedback config. Every function takes p_user (the verified JWT subject)
-- and re-checks identity and ownership in SQL. Unknown ids and other people's ids both answer PF404/PF403.

-- init and profile ---------------------------------------------------------------------------------
create function app.whoami(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.assert_instructor(p_user);
  return jsonb_build_object('user_id', p_user, 'is_super_admin', app.is_super(p_user));
end $$;

create function app.get_profile(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.assert_instructor(p_user);
  return (select jsonb_build_object('user_id', p.user_id, 'display_name', p.display_name, 'time_zone', p.time_zone,
                 'ai_provider_order', to_jsonb(p.ai_provider_order), 'ai_models', p.ai_models,
                 'email', (select u.email from auth.users u where u.id = p.user_id),
                 'is_super_admin', app.is_super(p_user),
                 'ai_keys', coalesce((select jsonb_agg(jsonb_build_object('provider', k.provider, 'key_hint', k.key_hint))
                                        from public.instructor_ai_keys k where k.user_id = p.user_id), '[]'::jsonb))
            from public.instructor_profiles p where p.user_id = p_user);
end $$;

create function app.update_profile(p_user uuid, p_display_name text default null, p_time_zone text default null,
                                   p_ai_provider_order text[] default null, p_ai_models jsonb default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform app.assert_instructor(p_user);
  if p_time_zone is not null and not exists (select 1 from pg_catalog.pg_timezone_names where name = p_time_zone) then
    perform app.fail('PF422', 'invalid_time_zone');
  end if;
  if p_ai_provider_order is not null and not (p_ai_provider_order <@ array['gemini', 'openrouter', 'groq']::text[]) then
    perform app.fail('PF422', 'invalid_provider');
  end if;
  insert into public.instructor_profiles (user_id, display_name) values (p_user, coalesce(nullif(btrim(p_display_name), ''), 'Instructor'))
  on conflict (user_id) do update set
    display_name = coalesce(nullif(btrim(p_display_name), ''), public.instructor_profiles.display_name),
    time_zone = coalesce(p_time_zone, public.instructor_profiles.time_zone),
    ai_provider_order = coalesce(p_ai_provider_order, public.instructor_profiles.ai_provider_order),
    ai_models = coalesce(p_ai_models, public.instructor_profiles.ai_models);
  return app.get_profile(p_user);
end $$;

create function app.batch_init(p_user uuid) returns jsonb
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
      'unread_messages', (select count(*) from public.student_messages m join public.sections s on s.id = m.section_id
                           where s.instructor_id = p_user and m.sender_role = 'student' and m.read_at is null),
      'reported_feedback', (select count(*) from public.peer_feedback f join public.sections s on s.id = f.section_id
                             where s.instructor_id = p_user and f.reported)),
    'server_now', now(), 'course_today', app.course_today());
end $$;

-- semesters (any instructor may add one; changing or switching the current one is super admin only) ------
create function app.semester_create(p_user uuid, p_name text, p_starts_on date, p_ends_on date) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform app.assert_instructor(p_user);
  begin
    insert into public.semesters (name, starts_on, ends_on) values (btrim(p_name), p_starts_on, p_ends_on) returning id into v_id;
  exception when unique_violation then perform app.fail('PF409', 'semester_exists');
            when check_violation then perform app.fail('PF422', 'invalid_semester');
  end;
  return jsonb_build_object('id', v_id);
end $$;

create function app.semester_update(p_user uuid, p_semester uuid, p_name text default null,
                                    p_starts_on date default null, p_ends_on date default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  perform app.assert_super(p_user);
  begin
    update public.semesters set name = coalesce(btrim(p_name), name), starts_on = coalesce(p_starts_on, starts_on),
           ends_on = coalesce(p_ends_on, ends_on) where id = p_semester;
    get diagnostics n = row_count;
  exception when unique_violation then perform app.fail('PF409', 'semester_exists');
            when check_violation then perform app.fail('PF422', 'invalid_semester');
  end;
  if n = 0 then perform app.fail('PF404', 'semester_not_found'); end if;
  return jsonb_build_object('ok', true);
end $$;

create function app.semester_set_current(p_user uuid, p_semester uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform app.assert_super(p_user);
  if not exists (select 1 from public.semesters where id = p_semester) then perform app.fail('PF404', 'semester_not_found'); end if;
  update public.semesters set is_current = false where is_current and id <> p_semester;
  update public.semesters set is_current = true where id = p_semester;
  return jsonb_build_object('ok', true);
end $$;

-- speech types ------------------------------------------------------------------------------------------
create function app.speech_type_create(p_user uuid, p_name text, p_is_makeup boolean default false,
                                       p_sort_order int default 0, p_global boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform app.assert_instructor(p_user);
  if p_global then perform app.assert_super(p_user); end if;
  begin
    insert into public.speech_types (name, is_makeup, sort_order, owner_id)
    values (btrim(p_name), coalesce(p_is_makeup, false), coalesce(p_sort_order, 0), case when p_global then null else p_user end)
    returning id into v_id;
  exception when unique_violation then perform app.fail('PF409', 'speech_type_exists');
            when check_violation then perform app.fail('PF422', 'invalid_name');
  end;
  return jsonb_build_object('id', v_id);
end $$;

create function app.speech_type_update(p_user uuid, p_id uuid, p_name text default null,
                                       p_sort_order int default null, p_is_active boolean default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t public.speech_types;
begin
  perform app.assert_instructor(p_user);
  select * into t from public.speech_types where id = p_id and (owner_id = p_user or (owner_id is null and app.is_super(p_user)));
  if t.id is null then perform app.fail('PF404', 'speech_type_not_found'); end if;
  begin
    update public.speech_types set name = coalesce(btrim(p_name), name), sort_order = coalesce(p_sort_order, sort_order),
           is_active = coalesce(p_is_active, is_active) where id = p_id;
  exception when unique_violation then perform app.fail('PF409', 'speech_type_exists');
            when check_violation then perform app.fail('PF422', 'invalid_name');
  end;
  return jsonb_build_object('ok', true);
end $$;

create function app.speech_type_delete(p_user uuid, p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t public.speech_types;
begin
  perform app.assert_instructor(p_user);
  select * into t from public.speech_types where id = p_id and (owner_id = p_user or (owner_id is null and app.is_super(p_user)));
  if t.id is null then perform app.fail('PF404', 'speech_type_not_found'); end if;
  begin
    delete from public.speech_types where id = p_id;
  exception when foreign_key_violation then perform app.fail('PF409', 'speech_type_in_use');
  end;
  return jsonb_build_object('ok', true);
end $$;

create function app.speech_type_reorder(p_user uuid, p_ids uuid[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform app.assert_instructor(p_user);
  update public.speech_types t set sort_order = x.ord::int
    from unnest(p_ids) with ordinality as x(id, ord)
   where t.id = x.id and (t.owner_id = p_user or (t.owner_id is null and app.is_super(p_user)));
  return jsonb_build_object('ok', true);
end $$;

-- sections ------------------------------------------------------------------------------------------------
create function app.section_create(p_user uuid, p_name text, p_semester uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_sem uuid; v_id uuid;
begin
  perform app.assert_instructor(p_user);
  v_sem := coalesce(p_semester, (select id from public.semesters where is_current));
  if v_sem is null or not exists (select 1 from public.semesters where id = v_sem) then
    perform app.fail('PF422', 'semester_required');
  end if;
  begin
    insert into public.sections (instructor_id, semester_id, name) values (p_user, v_sem, btrim(p_name)) returning id into v_id;
  exception when unique_violation then perform app.fail('PF409', 'section_exists');
            when check_violation then perform app.fail('PF422', 'invalid_name');
  end;
  insert into public.section_feedback_config (section_id, criteria) values (v_id, app.default_criteria());
  return jsonb_build_object('id', v_id);
end $$;

create function app.section_update(p_user uuid, p_section uuid, p_name text default null,
                                   p_student_view_fields jsonb default null, p_require_claim_code boolean default null,
                                   p_sign_in_enabled boolean default null, p_schedule_enabled boolean default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform app.assert_owner(p_user, p_section);
  if p_student_view_fields is not null and jsonb_typeof(p_student_view_fields) <> 'object' then
    perform app.fail('PF422', 'invalid_student_view_fields');
  end if;
  begin
    update public.sections set name = coalesce(btrim(p_name), name),
           student_view_fields = coalesce(p_student_view_fields, student_view_fields),
           require_claim_code = coalesce(p_require_claim_code, require_claim_code),
           sign_in_enabled = coalesce(p_sign_in_enabled, sign_in_enabled),
           schedule_enabled = coalesce(p_schedule_enabled, schedule_enabled)
     where id = p_section;
  exception when unique_violation then perform app.fail('PF409', 'section_exists');
            when check_violation then perform app.fail('PF422', 'invalid_name');
  end;
  return jsonb_build_object('ok', true);
end $$;

-- the cascade is declarative (every child FK is ON DELETE CASCADE); the BEFORE DELETE trigger audits
create function app.delete_section(p_user uuid, p_section uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform app.assert_owner(p_user, p_section);
  delete from public.sections where id = p_section;
  return jsonb_build_object('ok', true);
end $$;

create function app.feedback_config_get(p_user uuid, p_section uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.assert_owner(p_user, p_section);
  return jsonb_build_object('section_id', p_section,
    'criteria', coalesce((select criteria from public.section_feedback_config where section_id = p_section), app.default_criteria()));
end $$;

create function app.feedback_config_set(p_user uuid, p_section uuid, p_criteria jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare k text; e jsonb;
begin
  perform app.assert_owner(p_user, p_section);
  if p_criteria is null or jsonb_typeof(p_criteria) <> 'array' or jsonb_array_length(p_criteria) <> 5 then
    perform app.fail('PF422', 'invalid_criteria');
  end if;
  for e in select * from jsonb_array_elements(p_criteria) loop
    if jsonb_typeof(e) <> 'object' or length(btrim(coalesce(e ->> 'label', ''))) = 0 or length(e ->> 'label') > 60
       or length(coalesce(e ->> 'description', '')) > 200
       or (e ->> 'key') not in ('preparation', 'nonverbals', 'clarity', 'interest', 'dynamism') then
      perform app.fail('PF422', 'invalid_criteria');
    end if;
  end loop;
  insert into public.section_feedback_config (section_id, criteria) values (p_section, p_criteria)
  on conflict (section_id) do update set criteria = excluded.criteria;
  return jsonb_build_object('ok', true);
end $$;

-- roster -------------------------------------------------------------------------------------------------------
create function app.students_list(p_user uuid, p_section uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.assert_owner(p_user, p_section);
  return jsonb_build_object('students', coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', r.id, 'first_name', r.first_name, 'last_name', r.last_name, 'display_name', r.display_name,
             'is_active', r.is_active, 'is_claimed', k.pin_hash is not null, 'claimed_at', r.claimed_at,
             'locked_until', case when k.locked_until > now() then k.locked_until end,
             'failed_count', k.failed_count, 'has_claim_code', k.claim_code_hash is not null and k.claim_code_expires_at > now(),
             'has_university_id', exists (select 1 from public.roster_private p where p.student_id = r.id))
             order by lower(r.last_name), lower(r.first_name))
      from public.students_roster r join public.student_credentials k on k.student_id = r.id
     where r.section_id = p_section), '[]'::jsonb), 'server_now', now());
end $$;

-- university ids arrive already encrypted (AES-GCM in the edge) with a keyed HMAC for dedupe
create function app.student_add(p_user uuid, p_section uuid, p_first text, p_last text,
                                p_univ_hmac bytea default null, p_univ_ct bytea default null,
                                p_key_version int default 1) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform app.assert_owner(p_user, p_section);
  if (p_univ_hmac is null) <> (p_univ_ct is null) then perform app.fail('PF422', 'invalid_university_id'); end if;
  begin
    insert into public.students_roster (section_id, first_name, last_name) values (p_section, btrim(p_first), btrim(p_last))
    returning id into v_id;
    if p_univ_hmac is not null then
      insert into public.roster_private (student_id, section_id, univ_id_hmac, univ_id_ct, key_version)
      values (v_id, p_section, p_univ_hmac, p_univ_ct, coalesce(p_key_version, 1));
    end if;
  exception when unique_violation then perform app.fail('PF409', 'student_exists');
            when check_violation then perform app.fail('PF422', 'invalid_name');
  end;
  return jsonb_build_object('id', v_id);
end $$;

-- p_rows: [{first_name, last_name, univ_id_hmac (hex), univ_id_ct (hex), key_version}], at most 500
create function app.import_students(p_user uuid, p_section uuid, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r record; v_id uuid; v_ins int := 0; v_dups jsonb := '[]'; v_errs jsonb := '[]'; v_hmac text; v_ct text;
begin
  perform app.assert_owner(p_user, p_section);
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then perform app.fail('PF422', 'invalid_rows'); end if;
  if jsonb_array_length(p_rows) > 500 then perform app.fail('PF422', 'too_many_rows'); end if;
  for r in select t.e, t.ord from jsonb_array_elements(p_rows) with ordinality as t(e, ord) loop
    begin
      v_hmac := nullif(r.e ->> 'univ_id_hmac', '');
      v_ct := nullif(r.e ->> 'univ_id_ct', '');
      if (v_hmac is null) <> (v_ct is null) then raise exception 'invalid_university_id' using errcode = 'PF422'; end if;
      insert into public.students_roster (section_id, first_name, last_name)
      values (p_section, btrim(r.e ->> 'first_name'), btrim(r.e ->> 'last_name')) returning id into v_id;
      if v_hmac is not null then
        insert into public.roster_private (student_id, section_id, univ_id_hmac, univ_id_ct, key_version)
        values (v_id, p_section, decode(v_hmac, 'hex'), decode(v_ct, 'hex'), coalesce((r.e ->> 'key_version')::int, 1));
      end if;
      v_ins := v_ins + 1;
    exception
      when unique_violation then v_dups := v_dups || jsonb_build_object('row', r.ord, 'code', 'duplicate');
      when others then v_errs := v_errs || jsonb_build_object('row', r.ord, 'code', 'invalid_row', 'sqlstate', sqlstate);
    end;
  end loop;
  return jsonb_build_object('inserted', v_ins, 'duplicates', v_dups, 'errors', v_errs);
end $$;

create function app.student_set_university_id(p_user uuid, p_student uuid, p_univ_hmac bytea, p_univ_ct bytea,
                                              p_key_version int default 1) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_section uuid;
begin
  v_section := app.own_student(p_user, p_student);
  begin
    insert into public.roster_private (student_id, section_id, univ_id_hmac, univ_id_ct, key_version)
    values (p_student, v_section, p_univ_hmac, p_univ_ct, coalesce(p_key_version, 1))
    on conflict (student_id) do update set univ_id_hmac = excluded.univ_id_hmac, univ_id_ct = excluded.univ_id_ct,
                                           key_version = excluded.key_version;
  exception when unique_violation then perform app.fail('PF409', 'university_id_in_use');
  end;
  return jsonb_build_object('ok', true);
end $$;

create function app.student_update(p_user uuid, p_student uuid, p_first text, p_last text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform app.own_student(p_user, p_student);
  begin
    update public.students_roster set first_name = coalesce(btrim(p_first), first_name), last_name = coalesce(btrim(p_last), last_name)
     where id = p_student;
  exception when unique_violation then perform app.fail('PF409', 'student_exists');
            when check_violation then perform app.fail('PF422', 'invalid_name');
  end;
  return jsonb_build_object('ok', true);
end $$;

create function app.student_toggle_active(p_user uuid, p_student uuid, p_active boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform app.own_student(p_user, p_student);
  update public.students_roster set is_active = coalesce(p_active, not is_active) where id = p_student;
  if p_active is false then
    update public.student_sessions set revoked_at = now() where student_id = p_student and revoked_at is null;
  end if;
  return jsonb_build_object('ok', true);
end $$;

create function app.student_delete(p_user uuid, p_student uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform app.own_student(p_user, p_student);
  delete from public.students_roster where id = p_student;     -- cascades; the sync trigger frees booked slots
  return jsonb_build_object('ok', true);
end $$;

create function app.student_unlock(p_user uuid, p_student uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform app.own_student(p_user, p_student);
  update public.student_credentials set failed_count = 0, locked_until = null where student_id = p_student;
  insert into public.security_events (actor_kind, actor_id, event, meta)
  values ('instructor', p_user, 'student_unlock', jsonb_build_object('student_id', p_student));
  return jsonb_build_object('ok', true);
end $$;

-- one-time claim code (24h). The instructor hands it to the student in person or by message.
create function app.issue_claim_code(p_student uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_code text := app.random_code(6); v_exp timestamptz := now() + interval '24 hours';
begin
  update public.student_credentials
     set claim_code_hash = extensions.crypt(v_code, extensions.gen_salt('bf', 8)), claim_code_expires_at = v_exp
   where student_id = p_student;
  return jsonb_build_object('claim_code', v_code, 'expires_at', v_exp);
end $$;

create function app.student_issue_claim_code(p_user uuid, p_student uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform app.own_student(p_user, p_student);
  if exists (select 1 from public.student_credentials where student_id = p_student and pin_hash is not null) then
    perform app.fail('PF409', 'already_claimed');
  end if;
  return app.issue_claim_code(p_student) || jsonb_build_object('server_now', now());
end $$;

-- schedule ---------------------------------------------------------------------------------------------------------
create function app.presenters_list(p_user uuid, p_section uuid, p_from date default null, p_to date default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.assert_owner(p_user, p_section);
  return jsonb_build_object('rows', coalesce((
    select jsonb_agg(jsonb_build_object('id', ps.id, 'student_id', ps.student_id, 'display_name', r.display_name,
             'speech_type_id', ps.speech_type_id, 'speech_type', t.name, 'scheduled_date', ps.scheduled_date,
             'presentation_order', ps.presentation_order, 'published_at', ps.published_at)
             order by ps.scheduled_date, t.name, ps.presentation_order)
      from public.presenter_schedule ps
      join public.students_roster r on r.id = ps.student_id
      join public.speech_types t on t.id = ps.speech_type_id
     where ps.section_id = p_section and (p_from is null or ps.scheduled_date >= p_from)
       and (p_to is null or ps.scheduled_date <= p_to)), '[]'::jsonb), 'server_now', now());
end $$;

-- p_rows: [{student_id, speech_type_id, scheduled_date, presentation_order}]. For every (type, date) pair in the
-- payload the stored lineup is replaced (draft); publishing is a separate step.
create function app.presenters_save(p_user uuid, p_section uuid, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0;
begin
  perform app.assert_owner(p_user, p_section);
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then perform app.fail('PF422', 'invalid_rows'); end if;
  if exists (select 1 from jsonb_to_recordset(p_rows) as x(student_id uuid, speech_type_id uuid)
              where not exists (select 1 from public.students_roster ro where ro.id = x.student_id and ro.section_id = p_section)
                 or not exists (select 1 from public.speech_types t where t.id = x.speech_type_id
                                 and (t.owner_id is null or t.owner_id = p_user))) then
    perform app.fail('PF422', 'invalid_row_reference');
  end if;
  delete from public.presenter_schedule ps
   where ps.section_id = p_section
     and (ps.speech_type_id, ps.scheduled_date) in (select x.speech_type_id, x.scheduled_date
                                                      from jsonb_to_recordset(p_rows) as x(speech_type_id uuid, scheduled_date date));
  begin
    insert into public.presenter_schedule (section_id, student_id, speech_type_id, scheduled_date, presentation_order)
    select p_section, x.student_id, x.speech_type_id, x.scheduled_date, x.presentation_order
      from jsonb_to_recordset(p_rows) as x(student_id uuid, speech_type_id uuid, scheduled_date date, presentation_order int);
    get diagnostics n = row_count;
    set constraints public.presenter_schedule_order_uk immediate;   -- check the lineup now, not at commit
    set constraints public.presenter_schedule_order_uk deferred;
  exception when unique_violation then perform app.fail('PF409', 'duplicate_schedule_row');
            when check_violation or not_null_violation then perform app.fail('PF422', 'invalid_row');
  end;
  return jsonb_build_object('saved', n);
end $$;

create function app.presenters_delete(p_user uuid, p_section uuid, p_ids uuid[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  perform app.assert_owner(p_user, p_section);
  delete from public.presenter_schedule where section_id = p_section and id = any (p_ids);
  get diagnostics n = row_count;
  return jsonb_build_object('deleted', n);
end $$;

-- submit codes ------------------------------------------------------------------------------------------------------------
create function app.upsert_submit_code(p_section uuid, p_type uuid, p_valid_on date, p_rotate boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; i int;
begin
  for i in 1..20 loop
    begin
      insert into public.access_codes as a (section_id, speech_type_id, valid_on, expires_at, code)
      values (p_section, p_type, p_valid_on, ((p_valid_on + 1)::timestamp at time zone 'America/New_York'), app.random_code(6))
      on conflict (section_id, code_type, valid_on, speech_type_id)
        do update set code = excluded.code, active = true, expires_at = excluded.expires_at where p_rotate
      returning a.id into v_id;
      return v_id is not null;
    exception when unique_violation then
      null;                                          -- (section_id, code) collision: draw another code
    end;
  end loop;
  perform app.fail('PF409', 'code_generation_failed');
  return false;
end $$;

create function app.generate_submit_codes_from_schedule(p_user uuid, p_section uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0;
begin
  perform app.assert_owner(p_user, p_section);
  for r in select distinct ps.scheduled_date, ps.speech_type_id from public.presenter_schedule ps
            where ps.section_id = p_section and ps.published_at is not null and ps.scheduled_date >= app.course_today() loop
    if app.upsert_submit_code(p_section, r.speech_type_id, r.scheduled_date, false) then n := n + 1; end if;
  end loop;
  return jsonb_build_object('created', n);
end $$;

-- publishing makes the lineup visible to students and creates one submit code per (date, speech type)
create function app.schedule_publish(p_user uuid, p_section uuid, p_speech_type uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare n int; v_codes jsonb;
begin
  perform app.assert_owner(p_user, p_section);
  update public.presenter_schedule set published_at = now()
   where section_id = p_section and published_at is null and (p_speech_type is null or speech_type_id = p_speech_type);
  get diagnostics n = row_count;
  update public.sections set schedule_enabled = true where id = p_section;
  v_codes := app.generate_submit_codes_from_schedule(p_user, p_section);
  return jsonb_build_object('published', n, 'codes', v_codes);
end $$;

create function app.codes_list(p_user uuid, p_section uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.assert_owner(p_user, p_section);
  return jsonb_build_object('codes', coalesce((
    select jsonb_agg(jsonb_build_object('id', c.id, 'code', c.code, 'speech_type_id', c.speech_type_id,
             'speech_type', t.name, 'valid_on', c.valid_on, 'expires_at', c.expires_at,
             'active', c.active and c.expires_at > now()) order by c.valid_on desc, t.name)
      from public.access_codes c join public.speech_types t on t.id = c.speech_type_id
     where c.section_id = p_section), '[]'::jsonb), 'server_now', now());
end $$;

create function app.codes_generate(p_user uuid, p_section uuid, p_speech_type uuid, p_valid_on date) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform app.assert_owner(p_user, p_section);
  if not exists (select 1 from public.speech_types where id = p_speech_type and (owner_id is null or owner_id = p_user)) then
    perform app.fail('PF404', 'speech_type_not_found');
  end if;
  if p_valid_on is null or p_valid_on < app.course_today() then perform app.fail('PF422', 'invalid_date'); end if;
  if not app.upsert_submit_code(p_section, p_speech_type, p_valid_on, false) then
    perform app.fail('PF409', 'code_exists');
  end if;
  return jsonb_build_object('ok', true);
end $$;

create function app.codes_regenerate(p_user uuid, p_code uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c public.access_codes;
begin
  c := app.own_code(p_user, p_code);
  perform app.upsert_submit_code(c.section_id, c.speech_type_id, c.valid_on, true);
  return jsonb_build_object('ok', true, 'code', (select code from public.access_codes where id = p_code));
end $$;

create function app.codes_deactivate(p_user uuid, p_code uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c public.access_codes;
begin
  c := app.own_code(p_user, p_code);
  update public.access_codes set active = false where id = p_code;
  return jsonb_build_object('ok', true);
end $$;
