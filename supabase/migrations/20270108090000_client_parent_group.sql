-- Client groups: a client can belong to a parent client, e.g. La Banque
-- Postale and BGPN (Branche Grand Public et Numérique) under La Poste.
-- One parent per client; deleting a parent leaves its subsidiaries
-- standalone. A trigger refuses cycles (a client under its own subsidiary).
-- sales_clients keeps its admin-only RLS policy, so the column needs no
-- grants of its own.

alter table public.sales_clients
  add column parent_client_id uuid references public.sales_clients(id) on delete set null
    check (parent_client_id is distinct from id);

create index sales_clients_parent_idx on public.sales_clients(parent_client_id)
  where parent_client_id is not null;

create or replace function private.sales_clients_no_parent_cycle()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.parent_client_id is null then
    return new;
  end if;
  if exists (
    with recursive chain(id) as (
      select new.parent_client_id
      union
      select c.parent_client_id
      from public.sales_clients c
      join chain on c.id = chain.id
      where c.parent_client_id is not null
    )
    select 1 from chain where id = new.id
  ) then
    raise exception 'A client cannot belong to one of its own subsidiaries.'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger sales_clients_no_parent_cycle
  before insert or update of parent_client_id on public.sales_clients
  for each row execute function private.sales_clients_no_parent_cycle();

notify pgrst, 'reload schema';
