-- After 20270111090000_positions_data: statuses, one post per position, orphan posts.
do $$
begin
 if exists(select 1 from (values
   ('14000000-0000-4000-8000-000000000001'::uuid,'draft'),('14000000-0000-4000-8000-000000000002'::uuid,'draft'),
   ('14000000-0000-4000-8000-000000000003'::uuid,'open'),('14000000-0000-4000-8000-000000000004'::uuid,'open'),
   ('14000000-0000-4000-8000-000000000005'::uuid,'closed'),('14000000-0000-4000-8000-000000000006'::uuid,'filled'),
   ('14000000-0000-4000-8000-000000000007'::uuid,'closed')) expected(id,status)
   where not exists(select 1 from public.opportunities o where o.id=expected.id and o.status=expected.status)) then
  raise exception 'Legacy statuses must map to draft, open, filled or closed.';
 end if;
 if (select job_id from public.opportunities where id='14000000-0000-4000-8000-000000000012') is distinct from '14000000-0000-4000-8000-000000000101'::uuid then
  raise exception 'The most recently updated non-archived position must keep the shared post.';
 end if;
 if exists(select 1 from public.opportunities where id in ('14000000-0000-4000-8000-000000000011','14000000-0000-4000-8000-000000000013') and job_id is not null) then
  raise exception 'Other positions sharing a post must lose the link.';
 end if;
 if (select count(*) from public.opportunities where job_id='14000000-0000-4000-8000-000000000102' and title='Orphan live post' and hiring_mode='sur_profil' and justification='Created from an existing job post' and status='open')<>1 then
  raise exception 'A published orphan post must get one open position.';
 end if;
 if (select count(*) from public.opportunities where job_id='14000000-0000-4000-8000-000000000103' and title='Orphan hidden post' and hiring_mode='sur_profil' and justification='Created from an existing job post' and status='closed')<>1 then
  raise exception 'An unpublished orphan post must get one closed position.';
 end if;
 if not (select published from public.jobs where id='14000000-0000-4000-8000-000000000104') then
  raise exception 'A post on an open position stays on the website.';
 end if;
 if exists(select 1 from public.jobs where id in ('14000000-0000-4000-8000-000000000105','14000000-0000-4000-8000-000000000106','14000000-0000-4000-8000-000000000107') and published) then
  raise exception 'Posts of filled, closed or archived positions must leave the website.';
 end if;
 if exists(select 1 from public.jobs j join public.opportunities o on o.job_id=j.id where j.published and (o.status<>'open' or o.archived_at is not null)) then
  raise exception 'Only open, non-archived positions may have a post on the website.';
 end if;
 if exists(select 1 from public.jobs j where not exists(select 1 from public.opportunities o where o.job_id=j.id)) then
  raise exception 'Every job post must belong to a position.';
 end if;
 begin
  update public.opportunities set job_id='14000000-0000-4000-8000-000000000101' where id='14000000-0000-4000-8000-000000000011';
  raise exception 'A post must not be linked to two positions.';
 exception when unique_violation then null;
 end;
 begin
  update public.opportunities set status='approved' where id='14000000-0000-4000-8000-000000000011';
  raise exception 'Legacy statuses must be refused.';
 exception when check_violation then null;
 end;
end;
$$;
