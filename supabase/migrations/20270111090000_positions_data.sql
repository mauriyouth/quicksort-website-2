-- Hiring needs become positions: draft, open, filled or closed, each owning at
-- most one job post. "On the website" is the linked post's published flag.
-- - approved, published -> open; draft, pending_approval -> draft;
--   filled stays; rejected, cancelled -> closed.
-- - When several positions link the same post, the most recently updated
--   non-archived one keeps it; the others lose the link (logged below).
-- - A post no position links gets its own position, open when published.
-- - Posts of positions that are not open, or archived, leave the website.
-- hr_command moves to these statuses in 20270111090100_positions_commands.

alter table public.opportunities drop constraint opportunities_status_check;

update public.opportunities set status=case status
 when 'approved' then 'open' when 'published' then 'open'
 when 'pending_approval' then 'draft'
 when 'rejected' then 'closed' when 'cancelled' then 'closed'
 else status end
where status in ('approved','published','pending_approval','rejected','cancelled');

alter table public.opportunities add constraint opportunities_status_check
 check (status in ('draft','open','filled','closed'));

do $$
declare cleared uuid[];
begin
 with ranked as (
  select id,row_number() over (partition by job_id order by archived_at is null desc,updated_at desc,id) as rank
  from public.opportunities where job_id is not null
 ), unlinked as (
  update public.opportunities o set job_id=null from ranked where ranked.id=o.id and ranked.rank>1 returning o.id
 )
 select array_agg(id order by id) into cleared from unlinked;
 if cleared is not null then
  raise notice 'Positions that shared a job post and lost the link: %', cleared;
 end if;
end $$;

insert into public.opportunities(title,hiring_mode,job_id,justification,status)
select j.title,'sur_profil',j.id,'Created from an existing job post',case when j.published then 'open' else 'closed' end
from public.jobs j
where not exists(select 1 from public.opportunities o where o.job_id=j.id);

-- Only an open, non-archived position is on the website.
update public.jobs j set published=false,updated_at=now()
where j.published and exists(select 1 from public.opportunities o where o.job_id=j.id and (o.status<>'open' or o.archived_at is not null));

create unique index opportunities_job_id_key on public.opportunities(job_id) where job_id is not null;
