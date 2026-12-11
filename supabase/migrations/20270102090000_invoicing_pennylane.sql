-- A client or service can be linked to several invoicing providers (Qonto, Pennylane), one link per provider.
alter table public.invoicing_client_links drop constraint invoicing_client_links_pkey;
alter table public.invoicing_client_links add primary key (client_id, provider);

alter table public.invoicing_product_links drop constraint invoicing_product_links_pkey;
alter table public.invoicing_product_links add primary key (project_id, pricing_line, provider);

-- Pennylane prices lines with a VAT code (e.g. FR_200) rather than a rate.
alter table public.invoicing_product_links add column vat_code text;
alter table public.invoice_lines add column vat_code text;
