-- Per-user Gmail access for the admin assistant ("Connect Gmail"). Each row is
-- one person's own Google consent (gmail.readonly): the refresh token is
-- stored AES-256-GCM encrypted by apps/admin/api/gmail-connect.ts (server-side
-- key, AAD bound to the user), so the database only ever holds ciphertext.
-- A user sees, saves and removes only their own row; nobody else's — not even
-- an admin's — mailbox can be reached through it.
create table public.gmail_connections (
  user_id uuid primary key default private.workspace_user_id(),
  email text not null,
  encrypted_refresh_token text not null,
  scope text not null,
  connected_at timestamptz not null default now()
);
alter table public.gmail_connections enable row level security;

create policy gmail_connections_own on public.gmail_connections for all to authenticated
  using (user_id = (select private.workspace_user_id()))
  with check (user_id = (select private.workspace_user_id()));
