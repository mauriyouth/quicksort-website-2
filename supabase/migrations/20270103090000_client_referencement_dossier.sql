-- Dossier de référencement: the supplier-referencing file a client (or the
-- intermediary we bill through: Teamwill, MC2I…) asks Quicksort for. Filed
-- on the client like the contrat-cadre and NDA, in <clients root>/<Client>/_Societe.
-- Buyers usually ask for it again every year, so the expiry is suggested at
-- 12 months and warned 30 days ahead, but not required.
insert into public.document_types
  (code, label, owner_kinds, folder, requires_expiry, default_validity_months, warn_days, sensitive, required_for, requirement_group, position)
values
  ('DOSSIER_REFERENCEMENT', 'Dossier de référencement', '{client}', 'societe', false, 12, '{30}', false, '{}', null, 112)
on conflict (code) do nothing;
