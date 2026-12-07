-- Two-step sign-in also applies to direct reads. Signed-in instructors may SELECT their own rows through PostgREST
-- and Realtime (0800). Those policies looked only at auth.uid(), so a password-only session (aal1) of an account
-- that has a verified authenticator could read rosters and feedback straight from /rest/v1 without the code step,
-- while the edge functions already refused it (403 mfa_required). Every table readable by `authenticated` now also
-- carries a RESTRICTIVE policy: an account with a verified factor needs an aal2 token. Accounts without a factor
-- are unaffected. site_legal_current stays public (anon can read it too).

create or replace function authz.mfa_ok() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select auth.jwt()) ->> 'aal', 'aal1') = 'aal2'
      or not exists (select 1 from auth.mfa_factors f
                      where f.user_id = (select auth.uid()) and f.status = 'verified') $$;
revoke execute on function authz.mfa_ok() from public, anon;
grant execute on function authz.mfa_ok() to authenticated;

do $$
declare t text;
begin
  for t in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'public' and c.relkind = 'r' and c.relname <> 'site_legal_current'
              and has_table_privilege('authenticated', c.oid, 'select') loop
    execute format('drop policy if exists %I on public.%I', t || '_require_mfa', t);
    execute format('create policy %I on public.%I as restrictive for select to authenticated using ((select authz.mfa_ok()))',
                   t || '_require_mfa', t);
  end loop;
end $$;
