-- 1600: super-admin RPCs (invites, legal, vault) and account deletion.
-- The edge calls auth.admin.inviteUserByEmail / deleteUser around these; the database side only owns the rows.

create function app.sa_invite_add(p_user uuid, p_email text, p_is_super boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_email text := lower(btrim(coalesce(p_email, '')));
begin
  perform app.assert_super(p_user);
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 320 then perform app.fail('PF422', 'invalid_email'); end if;
  insert into public.allowed_instructors (email, is_super_admin, invited_by) values (v_email, coalesce(p_is_super, false), p_user)
  on conflict (email) do update set revoked_at = null, is_super_admin = excluded.is_super_admin, invited_by = excluded.invited_by,
                                    invited_at = now()
   where public.allowed_instructors.accepted_user_id is null or public.allowed_instructors.revoked_at is not null;
  insert into public.security_events (actor_kind, actor_id, event, meta) values ('instructor', p_user, 'instructor_invited', jsonb_build_object('super', coalesce(p_is_super, false)));
  return jsonb_build_object('ok', true, 'email', v_email);
end $$;

-- revoked emails cannot re-register (the row stays); the last active super admin cannot be revoked
create function app.sa_invite_revoke(p_user uuid, p_email text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_email text := lower(btrim(coalesce(p_email, ''))); a public.allowed_instructors;
begin
  perform app.assert_super(p_user);
  select * into a from public.allowed_instructors where email = v_email for update;
  if a.email is null then perform app.fail('PF404', 'invite_not_found'); end if;
  if a.is_super_admin and a.revoked_at is null
     and (select count(*) from public.allowed_instructors where is_super_admin and revoked_at is null) <= 1 then
    perform app.fail('PF409', 'last_super_admin');
  end if;
  update public.allowed_instructors set revoked_at = coalesce(revoked_at, now()) where email = v_email;
  insert into public.security_events (actor_kind, actor_id, event, meta) values ('instructor', p_user, 'instructor_revoked',
    jsonb_build_object('accepted_user_id', a.accepted_user_id));
  return jsonb_build_object('ok', true, 'accepted_user_id', a.accepted_user_id);
end $$;

create function app.sa_instructors_list(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.assert_super(p_user);
  return jsonb_build_object('instructors', coalesce((
    select jsonb_agg(jsonb_build_object('email', a.email, 'is_super_admin', a.is_super_admin, 'invited_at', a.invited_at,
             'accepted', a.accepted_user_id is not null, 'accepted_user_id', a.accepted_user_id, 'accepted_at', a.accepted_at,
             'revoked_at', a.revoked_at,
             'section_count', (select count(*) from public.sections s where s.instructor_id = a.accepted_user_id))
             order by a.invited_at desc)
      from public.allowed_instructors a), '[]'::jsonb));
end $$;

-- legal -------------------------------------------------------------------------------------------------------------------
create function app.legal_publish(p_user uuid, p_doc_type text, p_body_md text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_ver int; v_id uuid;
begin
  perform app.assert_super(p_user);
  if p_doc_type not in ('privacy', 'terms', 'cookies') then perform app.fail('PF422', 'invalid_doc_type'); end if;
  if length(btrim(coalesce(p_body_md, ''))) = 0 or length(p_body_md) > 200000 then perform app.fail('PF422', 'invalid_body'); end if;
  perform pg_advisory_xact_lock(hashtext('legal:' || p_doc_type));
  select coalesce(max(version), 0) + 1 into v_ver from public.site_legal_versions where doc_type = p_doc_type;
  insert into public.site_legal_versions (doc_type, version, body_md, published_by) values (p_doc_type, v_ver, p_body_md, p_user)
  returning id into v_id;
  insert into public.site_legal_current (doc_type, version_id) values (p_doc_type, v_id)
  on conflict (doc_type) do update set version_id = excluded.version_id;
  return jsonb_build_object('ok', true, 'version', v_ver, 'id', v_id);
end $$;

create function app.legal_history(p_user uuid, p_doc_type text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.assert_super(p_user);
  return jsonb_build_object('versions', coalesce((
    select jsonb_agg(jsonb_build_object('id', v.id, 'version', v.version, 'body_md', v.body_md, 'published_by', v.published_by,
             'published_at', v.published_at, 'is_current', c.version_id = v.id) order by v.version desc)
      from public.site_legal_versions v left join public.site_legal_current c on c.doc_type = v.doc_type
     where v.doc_type = p_doc_type), '[]'::jsonb));
end $$;

-- vault: AES-GCM ciphertext produced in the edge; the database stores and audits reveals ------------------------------------------
create function app.vault_put(p_user uuid, p_label text, p_ciphertext bytea, p_nonce bytea, p_key_version int default 1) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform app.assert_super(p_user);
  insert into public.admin_vault_credentials (label, ciphertext, nonce, key_version, created_by)
  values (btrim(p_label), p_ciphertext, p_nonce, coalesce(p_key_version, 1), p_user)
  on conflict (label) do update set ciphertext = excluded.ciphertext, nonce = excluded.nonce, key_version = excluded.key_version;
  insert into public.security_events (actor_kind, actor_id, event, meta) values ('instructor', p_user, 'vault_put', jsonb_build_object('label', btrim(p_label)));
  return jsonb_build_object('ok', true);
end $$;

create function app.vault_list(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.assert_super(p_user);
  return jsonb_build_object('labels', coalesce((select jsonb_agg(jsonb_build_object('label', label, 'created_at', created_at,
           'last_revealed_at', last_revealed_at) order by label) from public.admin_vault_credentials), '[]'::jsonb));
end $$;

create function app.vault_reveal(p_user uuid, p_label text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v public.admin_vault_credentials;
begin
  perform app.assert_super(p_user);
  select * into v from public.admin_vault_credentials where label = p_label for update;
  if v.id is null then perform app.fail('PF404', 'vault_entry_not_found'); end if;
  update public.admin_vault_credentials set last_revealed_at = now() where id = v.id;
  insert into public.security_events (actor_kind, actor_id, event, meta) values ('instructor', p_user, 'vault_reveal', jsonb_build_object('label', p_label));
  return jsonb_build_object('label', v.label, 'ciphertext_hex', encode(v.ciphertext, 'hex'),
                            'nonce_hex', encode(v.nonce, 'hex'), 'key_version', v.key_version);
end $$;

create function app.vault_delete(p_user uuid, p_label text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform app.assert_super(p_user);
  delete from public.admin_vault_credentials where label = p_label;
  insert into public.security_events (actor_kind, actor_id, event, meta) values ('instructor', p_user, 'vault_delete', jsonb_build_object('label', p_label));
  return jsonb_build_object('ok', true);
end $$;

-- account deletion: the edge calls this, then auth.admin.deleteUser (FK cascades remove the profile, keys, codes).
-- The whitelist row stays, revoked, so the same email cannot sign up again.
create function app.delete_instructor_account(p_user uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform app.assert_instructor(p_user);
  if app.is_super(p_user) and (select count(*) from public.allowed_instructors where is_super_admin and revoked_at is null) <= 1 then
    perform app.fail('PF409', 'last_super_admin');
  end if;
  update public.allowed_instructors set revoked_at = coalesce(revoked_at, now()) where accepted_user_id = p_user;
  insert into public.security_events (actor_kind, actor_id, event) values ('instructor', p_user, 'account_deleted');
  delete from public.sections where instructor_id = p_user;
  return jsonb_build_object('ok', true);
end $$;
