-- CRA validation: an admin/HR sign-off between the consultant's CRA and invoicing.
-- A validated month is locked for the consultant; invoicing (server side) only
-- drafts validated months. Spec: docs/superpowers/specs/2026-12-22-cra-validation-design.md

alter table public.cra_months
 add column validated_at timestamptz,
 add column validated_by uuid references public.profiles(id);

-- History reads correctly: a month already invoiced (finalized or paid) counts as validated.
update public.cra_months m set validated_at = now()
 where m.validated_at is null and private.cra_invoiced(m.employee_id, m.month);

create function private.cra_validated(employee uuid, target_month date) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.cra_months where employee_id=employee and month=target_month and validated_at is not null);
$$;
revoke all on function private.cra_validated(uuid, date) from public;
grant execute on function private.cra_validated(uuid, date) to authenticated;

create or replace function public.cra_month_snapshot(target_employee uuid, target_month date) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not private.cra_access(target_employee) then raise exception 'You cannot access this employee CRA.'; end if;
 if target_month is null or extract(day from target_month)<>1 then raise exception 'Choose the first day of a month.'; end if;
 return jsonb_build_object(
  'version',coalesce((select version from public.cra_months where employee_id=target_employee and month=target_month),0),
  'invoiced',private.cra_invoiced(target_employee,target_month),
  'updated_at',(select updated_at from public.cra_months where employee_id=target_employee and month=target_month),
  'updated_by',(select p.email from public.cra_months m join public.profiles p on p.id=m.updated_by where m.employee_id=target_employee and m.month=target_month),
  'validated_at',(select validated_at from public.cra_months where employee_id=target_employee and month=target_month),
  'validated_by',(select p.email from public.cra_months m join public.profiles p on p.id=m.validated_by where m.employee_id=target_employee and m.month=target_month),
  'entries',coalesce((select jsonb_agg(jsonb_build_object('day',day,'part',part,'status',status,'project_id',project_id) order by day,part) from public.cra_entries where employee_id=target_employee and month=target_month),'[]')
 );
end;
$$;

-- Same body as 20261119090000_client_invoicing.sql, plus the validated lock for consultants.
-- Admin/HR may still save a validated month; it stays validated.
create or replace function public.cra_save_month(target_employee uuid, target_month date, expected_version integer, entries jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare employment public.employees; current_version integer; entry jsonb; entry_day date; entry_part text; entry_status text; entry_project uuid;
begin
 if not private.cra_access(target_employee) then raise exception 'You cannot edit this employee CRA.'; end if;
 if private.workspace_user_id() is null then raise exception 'Sign in to save your CRA.'; end if;
 if not (private.is_admin() or private.hr_operator()) and private.cra_invoiced(target_employee,target_month) then raise exception 'This CRA month has been invoiced and is locked. Ask an admin to change it.'; end if;
 if not (private.is_admin() or private.hr_operator()) and private.cra_validated(target_employee,target_month) then raise exception 'This CRA has been validated and is locked. Ask an admin or HR to reopen it.'; end if;
 if target_month is null or extract(day from target_month)<>1 then raise exception 'Choose the first day of a month.'; end if;
 if expected_version is null or expected_version<0 then raise exception 'A CRA version is required.'; end if;
 if entries is null or jsonb_typeof(entries)<>'array' then raise exception 'CRA entries must be an array.'; end if;
 if jsonb_array_length(entries)>62 then raise exception 'Only two entries per day are allowed.'; end if;
 select * into employment from public.employees where id=target_employee for share;
 if not found then raise exception 'Employee not found.'; end if;
 insert into public.cra_months(employee_id,month) values(target_employee,target_month) on conflict do nothing;
 select version into current_version from public.cra_months where employee_id=target_employee and month=target_month for update;
 if current_version<>expected_version then raise exception 'This CRA was changed by another person. Reload the month before saving.'; end if;
 -- At most one entry per (day,part); a day cannot mix a full-day entry with halves.
 if (select count(*)<>count(distinct (item->>'day',coalesce(item->>'part','full'))) from jsonb_array_elements(entries) item) then raise exception 'Only one entry per day and part is allowed.'; end if;
 if exists(select 1 from jsonb_array_elements(entries) item group by item->>'day' having count(*)>1 and bool_or(coalesce(item->>'part','full')='full')) then raise exception 'A day cannot mix a full day with a morning or afternoon.'; end if;
 for entry in select value from jsonb_array_elements(entries) loop
  if jsonb_typeof(entry)<>'object' or not(entry ?& array['day','status','project_id']) or exists(select 1 from jsonb_object_keys(entry) k where k not in ('day','part','status','project_id')) then raise exception 'Each entry needs a day, part, status and project reference.'; end if;
  entry_day:=(entry->>'day')::date; entry_part:=coalesce(entry->>'part','full'); entry_status:=entry->>'status'; entry_project:=(entry->>'project_id')::uuid;
  if entry_day is null or entry_day<target_month or entry_day>=(target_month+interval '1 month')::date then raise exception 'Every entry must belong to the selected month.'; end if;
  if entry_day<employment.start_date or (employment.end_date is not null and entry_day>employment.end_date) then raise exception 'Every entry must fall within the employment period.'; end if;
  if entry_part not in ('full','am','pm') then raise exception 'Choose a valid entry part.'; end if;
  if entry_status is null or entry_status not in ('rtt','unpaid_leave','paid_leave','internal','client_project') then raise exception 'Choose a valid CRA status.'; end if;
  if (entry_status='client_project')<>(entry_project is not null) then raise exception 'Only Client Project entries require a project.'; end if;
  if entry_status='client_project' then
   perform 1 from public.employee_project_assignments a where a.employee_id=target_employee and a.project_id=entry_project
    and a.status in ('confirmed','active','completed') and a.start_date<=entry_day and (a.end_date is null or a.end_date>=entry_day) for share;
   if not found then raise exception 'The client project must be assigned to this employee on the selected day.'; end if;
  end if;
 end loop;
 delete from public.cra_entries where employee_id=target_employee and month=target_month;
 insert into public.cra_entries(employee_id,month,day,part,status,project_id)
  select target_employee,target_month,(item->>'day')::date,coalesce(item->>'part','full'),item->>'status',(item->>'project_id')::uuid from jsonb_array_elements(entries) item;
 update public.cra_months set version=version+1,updated_by=private.workspace_user_id(),updated_at=now() where employee_id=target_employee and month=target_month;
 return public.cra_month_snapshot(target_employee,target_month);
end;
$$;

-- Sign off on the version the validator saw.
create function public.cra_validate_month(target_employee uuid, target_month date, expected_version integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare current_version integer;
begin
 if not (private.is_admin() or private.hr_operator()) then raise exception 'Only admins and HR can validate a CRA.'; end if;
 if target_month is null or extract(day from target_month)<>1 then raise exception 'Choose the first day of a month.'; end if;
 select version into current_version from public.cra_months where employee_id=target_employee and month=target_month for update;
 if not found then raise exception 'This CRA has no entries yet.'; end if;
 if expected_version is null or current_version<>expected_version then raise exception 'This CRA was changed by another person. Reload the month before validating.'; end if;
 update public.cra_months set validated_at=now(),validated_by=private.workspace_user_id() where employee_id=target_employee and month=target_month;
 return public.cra_month_snapshot(target_employee,target_month);
end;
$$;

create function public.cra_unvalidate_month(target_employee uuid, target_month date) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if not (private.is_admin() or private.hr_operator()) then raise exception 'Only admins and HR can reopen a CRA.'; end if;
 if target_month is null or extract(day from target_month)<>1 then raise exception 'Choose the first day of a month.'; end if;
 update public.cra_months set validated_at=null,validated_by=null where employee_id=target_employee and month=target_month;
 return public.cra_month_snapshot(target_employee,target_month);
end;
$$;

-- Everyone employed during the month, with their CRA for it (admin/HR team overview).
create function public.cra_team_month(target_month date) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not (private.is_admin() or private.hr_operator()) then raise exception 'Only admins and HR can see the team CRAs.'; end if;
 if target_month is null or extract(day from target_month)<>1 then raise exception 'Choose the first day of a month.'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object(
   'employee_id',e.id,'person_id',e.person_id,'full_name',p.full_name,'role',e.role,'contract_type',e.contract_type,
   'start_date',e.start_date,'end_date',e.end_date,
   'version',coalesce(m.version,0),'updated_at',m.updated_at,
   'invoiced',private.cra_invoiced(e.id,target_month),
   'validated_at',m.validated_at,'validated_by',vp.email,
   'entries',coalesce((select jsonb_agg(jsonb_build_object('day',c.day,'part',c.part,'status',c.status,'project_id',c.project_id) order by c.day,c.part)
     from public.cra_entries c where c.employee_id=e.id and c.month=target_month),'[]'),
   'projects',coalesce((select jsonb_agg(jsonb_build_object('project_id',x.project_id,'title',sp.title,'client_name',sc.name,'days',x.days) order by x.days desc, sp.title)
     from (select c.project_id, sum(case when c.part='full' then 1 else 0.5 end) days from public.cra_entries c
       where c.employee_id=e.id and c.month=target_month and c.project_id is not null group by c.project_id) x
     join public.sales_projects sp on sp.id=x.project_id join public.sales_clients sc on sc.id=sp.client_id),'[]')
  ) order by p.full_name, e.start_date desc)
  from public.employees e
  join public.hr_people p on p.id=e.person_id
  left join public.cra_months m on m.employee_id=e.id and m.month=target_month
  left join public.profiles vp on vp.id=m.validated_by
  where e.start_date<(target_month+interval '1 month')::date and (e.end_date is null or e.end_date>=target_month)),'[]');
end;
$$;

revoke all on function public.cra_validate_month(uuid,date,integer), public.cra_unvalidate_month(uuid,date), public.cra_team_month(date) from public, anon;
grant execute on function public.cra_validate_month(uuid,date,integer), public.cra_unvalidate_month(uuid,date), public.cra_team_month(date) to authenticated;
notify pgrst, 'reload schema';
