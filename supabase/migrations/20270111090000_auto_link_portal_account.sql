-- Employees who signed in on their own got a portal account with no link to
-- their HR person, so the portal showed them no payslips and no CRA
-- (my_payslips and my_employment both go through hr_person_accounts).
-- Only accounts HR created from the person page were linked.
--
-- sync_clerk_profile runs on every portal request, so it now links the
-- signed-in account to its HR person when all of these hold:
--   * the account is not linked yet and has a candidate or employee role
--     (staff accounts are left alone);
--   * exactly one HR person carries the same email (case and spaces ignored);
--   * that person is not linked to another account;
--   * that person has an employment record (current or past), so a talent
--     pool entry never hands its data to whoever signs up with that email.
-- Anything ambiguous is left for HR to link by hand, as before.
create or replace function public.sync_clerk_profile() returns text
language plpgsql security definer
set search_path = '' as $$
declare
  claims jsonb := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
  v_id uuid := private.workspace_user_id();
  v_email text;
  v_name text;
  v_person uuid;
begin
  if claims is null then raise exception 'Authentication required'; end if;
  if v_id is null then
    raise exception 'The Clerk token must carry the workspace user id (uuid) in user_metadata.user_id';
  end if;
  v_email := left(coalesce(claims ->> 'email', ''), 200);
  v_name := left(coalesce(claims -> 'user_metadata' ->> 'full_name', claims ->> 'name', ''), 200);

  -- profiles.id is keyed to auth.users; create the shadow auth user once.
  insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
  values (v_id, nullif(v_email, ''), now(), jsonb_build_object('full_name', v_name))
  on conflict (id) do nothing;

  insert into public.profiles (id, email, full_name)
  values (v_id, v_email, v_name)
  on conflict (id) do update set email = excluded.email;

  insert into public.user_roles (user_id, role) values (v_id, 'candidate')
  on conflict (user_id) do nothing;

  if trim(v_email) <> ''
     and not exists (select 1 from public.hr_person_accounts where profile_id = v_id)
     and exists (select 1 from public.user_roles where user_id = v_id and role in ('candidate', 'employee')) then
    select p.id into v_person
      from public.hr_people p
     where lower(trim(p.email)) = lower(trim(v_email))
       and exists (select 1 from public.employees e where e.person_id = p.id)
       and not exists (select 1 from public.hr_person_accounts a where a.person_id = p.id)
       and (select count(*) from public.hr_people q where lower(trim(q.email)) = lower(trim(v_email))) = 1;
    if v_person is not null then
      insert into public.hr_person_accounts (profile_id, person_id, linked_by)
      values (v_id, v_person, v_id)
      on conflict do nothing;
      if found then
        insert into public.hr_events (id, person_id, kind, next_state, actor_id, actor_email, rationale, request_id)
        values (gen_random_uuid(), v_person, 'link_account', v_id::text, v_id, lower(trim(v_email)),
                'Linked automatically on sign-in: the account email matches this person.', gen_random_uuid());
      end if;
    end if;
  end if;

  return v_id::text;
end;
$$;
