-- Account map: who decides at a client, refreshed weekly from Clay's people
-- search (apps/admin/server/market). Public professional details only, no
-- email or phone. Admin-only like the other sales tables; the cron uses the
-- service role.

create table public.market_accounts (
  client_id uuid primary key references public.sales_clients(id) on delete cascade,
  domain text not null check (length(domain) <= 200 and domain ~ '^[a-z0-9-]+(\.[a-z0-9-]+)+$'),
  watched boolean not null default true,
  last_synced_at timestamptz,
  last_attempt_at timestamptz,
  last_error text check (last_error in ('quota', 'auth', 'unavailable', 'failed')),
  truncated boolean not null default false,
  locked_until timestamptz,
  created_at timestamptz not null default now()
);

create table public.market_people (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.sales_clients(id) on delete cascade,
  clay_profile_id bigint not null,
  name text not null check (length(name) between 1 and 200),
  title text not null default '' check (length(title) <= 300),
  linkedin_url text not null default '' check (linkedin_url = '' or linkedin_url like 'https://www.linkedin.com/in/%'),
  linkedin_key text,
  role_family text check (role_family in ('data_ai', 'it', 'purchasing')),
  role_group text not null check (role_group in ('decider', 'buyer', 'none')),
  level text not null check (level in ('executive', 'director', 'head', 'manager', 'staff')),
  start_month date,
  end_month date,
  status text not null check (status in ('current', 'left')),
  review_reason text check (review_reason in ('missing', 'duplicate', 'also_left', 'same_role')),
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null,
  -- The user's own choices. A sync never writes these.
  manual_group text check (manual_group in ('decider', 'buyer', 'none')),
  review_ok text,
  contact_id uuid references public.sales_contacts(id) on delete set null,
  unique (client_id, clay_profile_id)
);
create index market_people_contact_idx on public.market_people(contact_id) where contact_id is not null;

-- One move per person and month: a corrected reading replaces the first one.
create table public.market_moves (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references public.market_people(id) on delete cascade,
  kind text not null check (kind in ('arrival', 'departure', 'role_change')),
  title text not null default '',
  month date not null,
  unique (person_id, month)
);

-- People removed on request, for every client. Holds an id and a hash, no name.
create table public.market_suppressed (
  clay_profile_id bigint primary key,
  linkedin_key text,
  created_at timestamptz not null default now()
);
create index market_suppressed_linkedin_idx on public.market_suppressed(linkedin_key) where linkedin_key is not null;

alter table public.market_accounts enable row level security;
alter table public.market_people enable row level security;
alter table public.market_moves enable row level security;
alter table public.market_suppressed enable row level security;
create policy market_accounts_admin on public.market_accounts for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy market_people_admin on public.market_people for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy market_moves_admin on public.market_moves for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy market_suppressed_admin on public.market_suppressed for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
revoke all on public.market_accounts, public.market_people, public.market_moves, public.market_suppressed from anon;
grant select, insert, update, delete on public.market_accounts, public.market_people, public.market_moves, public.market_suppressed to authenticated, service_role;

-- A removed person stays out, even when the removal lands during a sync.
create function private.market_people_skip_suppressed()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.market_suppressed s
    where s.clay_profile_id = new.clay_profile_id
       or (new.linkedin_key is not null and s.linkedin_key = new.linkedin_key)
  ) then
    return null;
  end if;
  return new;
end;
$$;
create trigger market_people_skip_suppressed
  before insert on public.market_people
  for each row execute function private.market_people_skip_suppressed();

-- Writes one refresh in a single transaction (see SyncPlan in sync.ts).
create function public.market_apply_sync(p_client uuid, p_plan jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update public.market_people p
     set clay_profile_id = r.clay_profile_id
    from jsonb_to_recordset(p_plan -> 'rekey') as r(id uuid, clay_profile_id bigint)
   where p.id = r.id and p.client_id = p_client;

  insert into public.market_people as p
    (client_id, clay_profile_id, name, title, linkedin_url, linkedin_key, role_family, role_group, level, start_month, end_month, status, review_reason, last_seen_at)
  select p_client, r.clay_profile_id, r.name, r.title, r.linkedin_url, r.linkedin_key, r.role_family, r.role_group, r.level, r.start_month, r.end_month, r.status, r.review_reason, r.last_seen_at
    from jsonb_to_recordset(p_plan -> 'people') as r(
      clay_profile_id bigint, name text, title text, linkedin_url text, linkedin_key text, role_family text, role_group text,
      level text, start_month date, end_month date, status text, review_reason text, last_seen_at timestamptz)
  on conflict (client_id, clay_profile_id) do update set
    name = excluded.name, title = excluded.title, linkedin_url = excluded.linkedin_url, linkedin_key = excluded.linkedin_key,
    role_family = excluded.role_family, role_group = excluded.role_group, level = excluded.level,
    start_month = excluded.start_month, end_month = excluded.end_month, status = excluded.status,
    review_reason = excluded.review_reason, last_seen_at = excluded.last_seen_at,
    -- A confirmation covers one reason: it ends when that reason does.
    review_ok = case when p.review_ok = excluded.review_reason then p.review_ok end;

  -- A corrected date or status replaces the move it corrects.
  delete from public.market_moves m
   using public.market_people p, jsonb_to_recordset(p_plan -> 'people') as r(clay_profile_id bigint, status text)
   where m.person_id = p.id and p.client_id = p_client and p.clay_profile_id = r.clay_profile_id
     and r.status = 'current' and m.kind = 'departure';
  delete from public.market_moves m
   using public.market_people p, jsonb_to_recordset(p_plan -> 'moves') as r(clay_profile_id bigint, kind text, title text, month date)
   where m.person_id = p.id and p.client_id = p_client and p.clay_profile_id = r.clay_profile_id
     and m.kind = r.kind and m.month <> r.month
     and (m.kind in ('arrival', 'departure') or m.title = r.title);

  insert into public.market_moves (person_id, kind, title, month)
  select p.id, r.kind, r.title, r.month
    from jsonb_to_recordset(p_plan -> 'moves') as r(clay_profile_id bigint, kind text, title text, month date)
    join public.market_people p on p.client_id = p_client and p.clay_profile_id = r.clay_profile_id
  on conflict (person_id, month) do update set kind = excluded.kind, title = excluded.title;
end;
$$;

-- Deletes one person everywhere and keeps them out. Their CRM contact, if any, is not touched.
create function public.market_remove_person(p_id uuid)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  target public.market_people;
begin
  select * into target from public.market_people where id = p_id;
  if not found then
    return false;
  end if;
  insert into public.market_suppressed (clay_profile_id, linkedin_key)
  values (target.clay_profile_id, target.linkedin_key)
  on conflict (clay_profile_id) do update set linkedin_key = coalesce(excluded.linkedin_key, public.market_suppressed.linkedin_key);
  delete from public.market_people
   where clay_profile_id = target.clay_profile_id
      or (target.linkedin_key is not null and linkedin_key = target.linkedin_key);
  return true;
end;
$$;

revoke all on function public.market_apply_sync(uuid, jsonb), public.market_remove_person(uuid) from public, anon;
grant execute on function public.market_apply_sync(uuid, jsonb), public.market_remove_person(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
