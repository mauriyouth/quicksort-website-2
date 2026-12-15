-- Hand-set card order on the recruiting board. HR drags a candidate above
-- or below another inside a stage column; the app sends the column's new
-- order and each application keeps its place as board_rank (lower first).
-- Unranked applications (null) sort after ranked ones, newest first.
-- Ordering is presentation only: it does not bump the record version, so it
-- never conflicts with an edit in progress, and it writes no hr_events.
-- hr_workspace_snapshot returns whole hr_applications rows, so the column
-- reaches the app without changes there.

alter table public.hr_applications add column board_rank integer;

create function public.hr_rank_applications(ordered uuid[]) returns void language plpgsql security definer set search_path='' as $$
begin
 if private.workspace_user_id() is null then raise exception 'Authentication is required.'; end if;
 if not private.hr_operator() then raise exception 'HR access required.'; end if;
 if ordered is null or cardinality(ordered)=0 then return; end if;
 if cardinality(ordered)>1000 then raise exception 'Too many applications to order at once.'; end if;
 if exists(select 1 from unnest(ordered) id group by id having count(*)>1) then raise exception 'Each application can appear only once in the order.'; end if;
 if exists(select 1 from unnest(ordered) o(id) where not exists(select 1 from public.hr_applications where id=o.id and status='active')) then raise exception 'Only active applications can be ordered.'; end if;
 update public.hr_applications a set board_rank=o.rank::integer
 from unnest(ordered) with ordinality o(id,rank)
 where a.id=o.id and a.board_rank is distinct from o.rank::integer;
end;
$$;
revoke all on function public.hr_rank_applications(uuid[]) from public;
grant execute on function public.hr_rank_applications(uuid[]) to authenticated;

notify pgrst, 'reload schema';
