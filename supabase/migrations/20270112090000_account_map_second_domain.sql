-- Account map: an optional second web domain. Clay files some companies under
-- a group domain (CMS Francis Lefebvre is cms.law, its mail is cms-fl.com), so
-- a refresh searches people at either domain. Same format rule as `domain`.

alter table public.market_accounts
  add column second_domain text
    check (second_domain is null or (length(second_domain) <= 200 and second_domain ~ '^[a-z0-9-]+(\.[a-z0-9-]+)+$' and second_domain <> domain));

notify pgrst, 'reload schema';
