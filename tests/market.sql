begin;
insert into auth.users(id,email,raw_user_meta_data) values
 ('7a000000-0000-4000-8000-000000000001','market-admin@example.invalid','{}'),
 ('7a000000-0000-4000-8000-000000000002','market-member@example.invalid','{}');
update public.user_roles set role='admin' where user_id='7a000000-0000-4000-8000-000000000001';
create function pg_temp.assert_true(actual boolean, description text) returns void language plpgsql as $$
 begin if actual is distinct from true then raise exception 'FAILED: %',description; end if; end;
$$;
create function pg_temp.as_user(id text) returns void language sql as $$
 select set_config('request.jwt.claims',json_build_object('sub','user_clerk_'||id,'workspace_user_id',id,'role','authenticated')::text,true);
$$;
insert into public.sales_clients(id,name) values('7b000000-0000-4000-8000-000000000001','Market client');
select pg_temp.as_user('7a000000-0000-4000-8000-000000000001');
set local role authenticated;
insert into public.market_accounts(client_id,domain) values('7b000000-0000-4000-8000-000000000001','example.org');
select public.market_apply_sync('7b000000-0000-4000-8000-000000000001','{"rekey":[],"people":[{"clay_profile_id":1,"name":"Ada One","title":"DSI","linkedin_url":"","role_family":"it","role_group":"decider","level":"executive","status":"current","last_seen_at":"2026-12-17T04:00:00Z"}],"moves":[{"clay_profile_id":1,"kind":"arrival","title":"DSI","month":"2026-09-01"}]}');
select pg_temp.assert_true((select count(*) from public.market_people)=1 and (select count(*) from public.market_moves)=1,'Admin writes and reads a refresh');
select pg_temp.as_user('7a000000-0000-4000-8000-000000000002');
select pg_temp.assert_true((select count(*) from public.market_people)=0 and (select count(*) from public.market_accounts)=0 and (select count(*) from public.market_moves)=0,'Members see nothing');
do $$ begin
 begin insert into public.market_suppressed(clay_profile_id) values(5); raise exception 'FAILED: member suppressed a person';
 exception when insufficient_privilege then null; end;
end; $$;
select pg_temp.assert_true(not exists(select 1 from public.market_people p where public.market_remove_person(p.id)),'Members cannot remove anyone');
reset role;
select pg_temp.assert_true((select count(*) from public.market_people)=1,'The person is still there');
rollback;
