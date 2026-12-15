-- Contact sheet fields (sales people page). Everything a seller writes down
-- about one person: how they lean towards us, where they sit in their
-- organisation, what they care about, how to reach them, and the next step.
-- All optional: text columns default to '' like the rest of sales_contacts,
-- enumerations are checked so the app's pickers stay the source of truth.
-- manager_id points at another contact (N+1); reports (N-1) are derived from
-- it. sales_contacts keeps its existing admin-only RLS policy, so the new
-- columns need no grants of their own.

alter table public.sales_contacts
  add column posture text not null default ''
    check (posture in ('', 'champion', 'favorable', 'neutral', 'skeptical', 'opposed')),
  add column influence text not null default ''
    check (influence in ('', 'high', 'medium', 'low')),
  add column manager_id uuid references public.sales_contacts(id) on delete set null
    check (manager_id is distinct from id),
  add column in_role_since date,
  add column scope text not null default '' check (length(scope) <= 500),
  add column signing_authority text not null default '' check (length(signing_authority) <= 500),
  add column decision_criteria text not null default '' check (length(decision_criteria) <= 2000),
  add column priorities text not null default '' check (length(priorities) <= 2000),
  add column pain_points text not null default '' check (length(pain_points) <= 2000),
  add column ai_maturity text not null default ''
    check (ai_maturity in ('', 'none', 'exploring', 'experimenting', 'deploying', 'scaling')),
  add column objections text not null default '' check (length(objections) <= 2000),
  add column language text not null default '' check (length(language) <= 50),
  add column preferred_channel text not null default ''
    check (preferred_channel in ('', 'email', 'phone', 'linkedin', 'meeting', 'teams')),
  add column origin text not null default ''
    check (origin in ('', 'event', 'referral', 'inbound', 'outbound', 'network', 'existing_client', 'other')),
  add column known_by text not null default '' check (length(known_by) <= 500),
  add column next_action text not null default '' check (length(next_action) <= 500),
  add column next_action_due date,
  add column next_action_owner text not null default '' check (length(next_action_owner) <= 200);

create index sales_contacts_manager_idx on public.sales_contacts(manager_id) where manager_id is not null;

notify pgrst, 'reload schema';
