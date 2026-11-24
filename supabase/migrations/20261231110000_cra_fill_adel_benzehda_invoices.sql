-- One-off fill of Adel BENZEHDA's CRA so it matches his invoices on project
-- d8dded30 (assignment 26/01/2026 to 16/03/2026):
--   F-2026-10 January  5 days -> 26-30/01, already in the CRA
--   F-2026-28 February 8 days -> first 8 working days, 02-11/02
--   F-2026-45 March    9 days -> 02-13/03 minus 12/03 (unpaid leave, from
--                                his payslip); 16/03 (exit day) not billed
-- The days chosen inside each month are not on the invoices. Days that got
-- any entry since are skipped.
create temp table cra_adel_fill (employee_id uuid, month date, day date);
insert into cra_adel_fill values
  ('4d2cefbd-bdbe-4f20-a00e-d005bc39e6fe', '2026-02-01', '2026-02-02'),
  ('4d2cefbd-bdbe-4f20-a00e-d005bc39e6fe', '2026-02-01', '2026-02-03'),
  ('4d2cefbd-bdbe-4f20-a00e-d005bc39e6fe', '2026-02-01', '2026-02-04'),
  ('4d2cefbd-bdbe-4f20-a00e-d005bc39e6fe', '2026-02-01', '2026-02-05'),
  ('4d2cefbd-bdbe-4f20-a00e-d005bc39e6fe', '2026-02-01', '2026-02-06'),
  ('4d2cefbd-bdbe-4f20-a00e-d005bc39e6fe', '2026-02-01', '2026-02-09'),
  ('4d2cefbd-bdbe-4f20-a00e-d005bc39e6fe', '2026-02-01', '2026-02-10'),
  ('4d2cefbd-bdbe-4f20-a00e-d005bc39e6fe', '2026-02-01', '2026-02-11'),
  ('4d2cefbd-bdbe-4f20-a00e-d005bc39e6fe', '2026-03-01', '2026-03-02'),
  ('4d2cefbd-bdbe-4f20-a00e-d005bc39e6fe', '2026-03-01', '2026-03-03'),
  ('4d2cefbd-bdbe-4f20-a00e-d005bc39e6fe', '2026-03-01', '2026-03-04'),
  ('4d2cefbd-bdbe-4f20-a00e-d005bc39e6fe', '2026-03-01', '2026-03-05'),
  ('4d2cefbd-bdbe-4f20-a00e-d005bc39e6fe', '2026-03-01', '2026-03-06'),
  ('4d2cefbd-bdbe-4f20-a00e-d005bc39e6fe', '2026-03-01', '2026-03-09'),
  ('4d2cefbd-bdbe-4f20-a00e-d005bc39e6fe', '2026-03-01', '2026-03-10'),
  ('4d2cefbd-bdbe-4f20-a00e-d005bc39e6fe', '2026-03-01', '2026-03-11'),
  ('4d2cefbd-bdbe-4f20-a00e-d005bc39e6fe', '2026-03-01', '2026-03-13');

delete from cra_adel_fill f
where exists (select 1 from public.cra_entries e where e.employee_id = f.employee_id and e.day = f.day);

insert into public.cra_months (employee_id, month)
select distinct employee_id, month from cra_adel_fill
on conflict do nothing;

insert into public.cra_entries (employee_id, month, day, part, status, project_id)
select employee_id, month, day, 'full', 'client_project', 'd8dded30-fe63-4dae-a5bf-b5193e165684' from cra_adel_fill;

update public.cra_months m
set version = m.version + 1, updated_at = now()
where exists (select 1 from cra_adel_fill f where f.employee_id = m.employee_id and f.month = m.month);

drop table cra_adel_fill;
