import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const OWNER = '10000000-0000-4000-8000-000000000001';
const STAFF = '10000000-0000-4000-8000-000000000002';
const ADMIN = '10000000-0000-4000-8000-000000000003';
const migration = (name) => readFile(new URL(`../supabase/migrations/${name}`, import.meta.url), 'utf8');

test('an owner signed in through Clerk assigns workspace roles', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated;
      create schema private; create schema auth;
      grant usage on schema public, private, auth to anon, authenticated;
      create function auth.uid() returns uuid language sql stable as
        $$ select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid $$;
      create table public.profiles(id uuid primary key, email text not null);
      create table public.user_roles(user_id uuid primary key references public.profiles(id), role text not null default 'candidate'
        constraint user_roles_role_check check (role in ('admin', 'candidate')));
      create table public.portal_owners(user_id uuid primary key references public.profiles(id));
      create table public.admin_access_audit(id bigint generated always as identity primary key, actor_id uuid not null, target_id uuid not null,
        action text not null constraint admin_access_audit_action_check check (action in ('approved', 'rejected', 'revoked')));
      insert into public.profiles values ('${OWNER}', 'owner@test.invalid'), ('${STAFF}', 'staff@test.invalid'), ('${ADMIN}', 'admin@test.invalid');
      insert into public.user_roles values ('${OWNER}', 'admin'), ('${STAFF}', 'candidate'), ('${ADMIN}', 'admin');
      insert into public.portal_owners values ('${OWNER}');
    `);
    const resolver = (await migration('20260923195036_workspace_user_id_claim.sql')).split('-- Functions that resolved identity')[0];
    await db.exec(resolver);
    await db.exec(await migration('20261009090000_fine_grained_user_roles.sql'));
    // Production ran an earlier version of that file, which read auth.uid().
    const { rows: [{ def }] } = await db.query("select pg_get_functiondef('public.assign_workspace_role(text,text)'::regprocedure) def");
    await db.exec(def.replace('private.workspace_user_id()', 'auth.uid()'));

    const signIn = async (userId) => {
      await db.exec('reset role');
      await db.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({ sub: 'user_test0000000000000000000', user_metadata: { user_id: userId } })]);
      await db.exec('set role authenticated');
    };
    const assign = (email, role) => db.query('select public.assign_workspace_role(target_email => $1, role => $2)', [email, role]);

    await signIn(OWNER);
    await assert.rejects(assign('staff@test.invalid', 'sales'), /invalid input syntax for type uuid: "user_test/);

    await db.exec('reset role');
    await db.exec(await migration('20270109090000_assign_workspace_role_clerk_identity.sql'));

    await signIn(OWNER);
    await assign('staff@test.invalid', 'employee');
    await assign('Staff@test.invalid', 'sales');
    await assert.rejects(assign('staff@test.invalid', 'admin'), /Unknown workspace role/);
    await assert.rejects(assign('admin@test.invalid', 'sales'), /managed through access review/);
    await assert.rejects(assign('owner@test.invalid', 'sales'), /cannot change their own role/);
    await signIn(STAFF);
    await assert.rejects(assign('staff@test.invalid', 'hr'), /Only workspace owners/);

    await db.exec('reset role');
    assert.equal((await db.query('select role from public.user_roles where user_id = $1', [STAFF])).rows[0].role, 'sales');
    assert.deepEqual((await db.query('select actor_id, target_id, action from public.admin_access_audit order by id')).rows, [
      { actor_id: OWNER, target_id: STAFF, action: 'role:employee' },
      { actor_id: OWNER, target_id: STAFF, action: 'role:sales' },
    ]);
  } finally { await db.close(); }
});
