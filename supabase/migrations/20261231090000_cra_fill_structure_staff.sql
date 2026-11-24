-- One-off fill of the CRA of structure staff (business_plan_structure) from
-- their Silae payslips, excluding Mohamed AHMEDNAH (not listed anyway).
-- None of them has a client assignment, so every working day inside the
-- employment (Mon-Fri minus French public holidays) up to October 2026 is
-- 'internal'. The payslips' only leave is Renaud Granier's (27/07, 31/07 half,
-- 10-14/08, 19/10), already in his CRA and left untouched; entry/exit
-- absences on the payslips match the employment dates. Days that got any
-- entry since are skipped.
create temp table cra_structure_fill (employee_id uuid, month date, day date, part text);
insert into cra_structure_fill values
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-04-01', '2026-04-13', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-04-01', '2026-04-14', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-04-01', '2026-04-15', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-04-01', '2026-04-16', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-04-01', '2026-04-17', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-04-01', '2026-04-20', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-04-01', '2026-04-21', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-04-01', '2026-04-22', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-04-01', '2026-04-23', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-04-01', '2026-04-24', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-04-01', '2026-04-27', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-04-01', '2026-04-28', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-04-01', '2026-04-29', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-04-01', '2026-04-30', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-05-01', '2026-05-04', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-05-01', '2026-05-05', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-05-01', '2026-05-06', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-05-01', '2026-05-07', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-05-01', '2026-05-11', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-05-01', '2026-05-12', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-05-01', '2026-05-13', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-05-01', '2026-05-15', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-05-01', '2026-05-18', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-05-01', '2026-05-19', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-05-01', '2026-05-20', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-05-01', '2026-05-21', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-05-01', '2026-05-22', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-05-01', '2026-05-26', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-05-01', '2026-05-27', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-05-01', '2026-05-28', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-05-01', '2026-05-29', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-06-01', '2026-06-01', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-06-01', '2026-06-02', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-06-01', '2026-06-03', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-06-01', '2026-06-04', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-06-01', '2026-06-05', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-06-01', '2026-06-08', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-06-01', '2026-06-09', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-06-01', '2026-06-10', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-06-01', '2026-06-11', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-06-01', '2026-06-12', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-06-01', '2026-06-15', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-06-01', '2026-06-16', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-06-01', '2026-06-17', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-06-01', '2026-06-18', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-06-01', '2026-06-19', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-06-01', '2026-06-22', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-06-01', '2026-06-23', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-06-01', '2026-06-24', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-06-01', '2026-06-25', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-06-01', '2026-06-26', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-06-01', '2026-06-29', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-06-01', '2026-06-30', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-07-01', '2026-07-01', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-07-01', '2026-07-02', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-07-01', '2026-07-03', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-07-01', '2026-07-06', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-07-01', '2026-07-07', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-07-01', '2026-07-08', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-07-01', '2026-07-09', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-07-01', '2026-07-10', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-07-01', '2026-07-13', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-07-01', '2026-07-15', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-07-01', '2026-07-16', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-07-01', '2026-07-17', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-07-01', '2026-07-20', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-07-01', '2026-07-21', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-07-01', '2026-07-22', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-07-01', '2026-07-23', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-07-01', '2026-07-24', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-07-01', '2026-07-27', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-07-01', '2026-07-28', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-07-01', '2026-07-29', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-07-01', '2026-07-30', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-07-01', '2026-07-31', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-08-01', '2026-08-03', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-08-01', '2026-08-04', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-08-01', '2026-08-05', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-08-01', '2026-08-06', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-08-01', '2026-08-07', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-08-01', '2026-08-10', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-08-01', '2026-08-11', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-08-01', '2026-08-12', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-08-01', '2026-08-13', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-08-01', '2026-08-14', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-08-01', '2026-08-17', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-08-01', '2026-08-18', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-08-01', '2026-08-19', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-08-01', '2026-08-20', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-08-01', '2026-08-21', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-08-01', '2026-08-24', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-08-01', '2026-08-25', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-08-01', '2026-08-26', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-08-01', '2026-08-27', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-08-01', '2026-08-28', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-08-01', '2026-08-31', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-09-01', '2026-09-01', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-09-01', '2026-09-02', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-09-01', '2026-09-03', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-09-01', '2026-09-04', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-09-01', '2026-09-07', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-09-01', '2026-09-08', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-09-01', '2026-09-09', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-09-01', '2026-09-10', 'full'), -- Brahim TOUAYOUCH
  ('c0cb6972-f431-4ae6-a0f5-bafe6f1b0aa1', '2026-09-01', '2026-09-11', 'full'), -- Brahim TOUAYOUCH
  ('2d6a2554-7899-4396-a529-188333ad82d5', '2026-09-01', '2026-09-01', 'full'), -- Claire TEZIER
  ('2d6a2554-7899-4396-a529-188333ad82d5', '2026-09-01', '2026-09-02', 'full'), -- Claire TEZIER
  ('2d6a2554-7899-4396-a529-188333ad82d5', '2026-09-01', '2026-09-03', 'full'), -- Claire TEZIER
  ('2d6a2554-7899-4396-a529-188333ad82d5', '2026-09-01', '2026-09-04', 'full'), -- Claire TEZIER
  ('2d6a2554-7899-4396-a529-188333ad82d5', '2026-09-01', '2026-09-07', 'full'), -- Claire TEZIER
  ('2d6a2554-7899-4396-a529-188333ad82d5', '2026-09-01', '2026-09-08', 'full'), -- Claire TEZIER
  ('2d6a2554-7899-4396-a529-188333ad82d5', '2026-09-01', '2026-09-09', 'full'), -- Claire TEZIER
  ('2d6a2554-7899-4396-a529-188333ad82d5', '2026-09-01', '2026-09-10', 'full'), -- Claire TEZIER
  ('2d6a2554-7899-4396-a529-188333ad82d5', '2026-09-01', '2026-09-11', 'full'), -- Claire TEZIER
  ('2d6a2554-7899-4396-a529-188333ad82d5', '2026-09-01', '2026-09-14', 'full'), -- Claire TEZIER
  ('2d6a2554-7899-4396-a529-188333ad82d5', '2026-09-01', '2026-09-15', 'full'), -- Claire TEZIER
  ('2d6a2554-7899-4396-a529-188333ad82d5', '2026-09-01', '2026-09-16', 'full'), -- Claire TEZIER
  ('2d6a2554-7899-4396-a529-188333ad82d5', '2026-09-01', '2026-09-17', 'full'), -- Claire TEZIER
  ('2d6a2554-7899-4396-a529-188333ad82d5', '2026-09-01', '2026-09-18', 'full'), -- Claire TEZIER
  ('2d6a2554-7899-4396-a529-188333ad82d5', '2026-09-01', '2026-09-21', 'full'), -- Claire TEZIER
  ('2d6a2554-7899-4396-a529-188333ad82d5', '2026-09-01', '2026-09-22', 'full'), -- Claire TEZIER
  ('2d6a2554-7899-4396-a529-188333ad82d5', '2026-09-01', '2026-09-23', 'full'), -- Claire TEZIER
  ('2d6a2554-7899-4396-a529-188333ad82d5', '2026-09-01', '2026-09-24', 'full'), -- Claire TEZIER
  ('2d6a2554-7899-4396-a529-188333ad82d5', '2026-09-01', '2026-09-25', 'full'), -- Claire TEZIER
  ('2d6a2554-7899-4396-a529-188333ad82d5', '2026-09-01', '2026-09-28', 'full'), -- Claire TEZIER
  ('2d6a2554-7899-4396-a529-188333ad82d5', '2026-09-01', '2026-09-29', 'full'), -- Claire TEZIER
  ('2d6a2554-7899-4396-a529-188333ad82d5', '2026-09-01', '2026-09-30', 'full'), -- Claire TEZIER
  ('2d6a2554-7899-4396-a529-188333ad82d5', '2026-10-01', '2026-10-01', 'full'), -- Claire TEZIER
  ('2d6a2554-7899-4396-a529-188333ad82d5', '2026-10-01', '2026-10-02', 'full'), -- Claire TEZIER
  ('2d6a2554-7899-4396-a529-188333ad82d5', '2026-10-01', '2026-10-05', 'full'), -- Claire TEZIER
  ('2d6a2554-7899-4396-a529-188333ad82d5', '2026-10-01', '2026-10-06', 'full'), -- Claire TEZIER
  ('2d6a2554-7899-4396-a529-188333ad82d5', '2026-10-01', '2026-10-07', 'full'), -- Claire TEZIER
  ('2d6a2554-7899-4396-a529-188333ad82d5', '2026-10-01', '2026-10-08', 'full'), -- Claire TEZIER
  ('2d6a2554-7899-4396-a529-188333ad82d5', '2026-10-01', '2026-10-09', 'full'), -- Claire TEZIER
  ('2d6a2554-7899-4396-a529-188333ad82d5', '2026-10-01', '2026-10-12', 'full'), -- Claire TEZIER
  ('2d6a2554-7899-4396-a529-188333ad82d5', '2026-10-01', '2026-10-13', 'full'), -- Claire TEZIER
  ('2d6a2554-7899-4396-a529-188333ad82d5', '2026-10-01', '2026-10-14', 'full'), -- Claire TEZIER
  ('534b1b7a-b6ef-4d2a-80f5-900bf095320c', '2026-09-01', '2026-09-07', 'full'), -- Jermiah JEROME ROYAL DOSS
  ('534b1b7a-b6ef-4d2a-80f5-900bf095320c', '2026-09-01', '2026-09-08', 'full'), -- Jermiah JEROME ROYAL DOSS
  ('534b1b7a-b6ef-4d2a-80f5-900bf095320c', '2026-09-01', '2026-09-09', 'full'), -- Jermiah JEROME ROYAL DOSS
  ('534b1b7a-b6ef-4d2a-80f5-900bf095320c', '2026-09-01', '2026-09-10', 'full'), -- Jermiah JEROME ROYAL DOSS
  ('534b1b7a-b6ef-4d2a-80f5-900bf095320c', '2026-09-01', '2026-09-11', 'full'), -- Jermiah JEROME ROYAL DOSS
  ('534b1b7a-b6ef-4d2a-80f5-900bf095320c', '2026-09-01', '2026-09-14', 'full'), -- Jermiah JEROME ROYAL DOSS
  ('534b1b7a-b6ef-4d2a-80f5-900bf095320c', '2026-09-01', '2026-09-15', 'full'), -- Jermiah JEROME ROYAL DOSS
  ('534b1b7a-b6ef-4d2a-80f5-900bf095320c', '2026-09-01', '2026-09-16', 'full'), -- Jermiah JEROME ROYAL DOSS
  ('534b1b7a-b6ef-4d2a-80f5-900bf095320c', '2026-09-01', '2026-09-17', 'full'), -- Jermiah JEROME ROYAL DOSS
  ('534b1b7a-b6ef-4d2a-80f5-900bf095320c', '2026-09-01', '2026-09-18', 'full'), -- Jermiah JEROME ROYAL DOSS
  ('534b1b7a-b6ef-4d2a-80f5-900bf095320c', '2026-09-01', '2026-09-21', 'full'), -- Jermiah JEROME ROYAL DOSS
  ('534b1b7a-b6ef-4d2a-80f5-900bf095320c', '2026-09-01', '2026-09-22', 'full'), -- Jermiah JEROME ROYAL DOSS
  ('534b1b7a-b6ef-4d2a-80f5-900bf095320c', '2026-09-01', '2026-09-23', 'full'), -- Jermiah JEROME ROYAL DOSS
  ('534b1b7a-b6ef-4d2a-80f5-900bf095320c', '2026-09-01', '2026-09-24', 'full'), -- Jermiah JEROME ROYAL DOSS
  ('534b1b7a-b6ef-4d2a-80f5-900bf095320c', '2026-09-01', '2026-09-25', 'full'), -- Jermiah JEROME ROYAL DOSS
  ('534b1b7a-b6ef-4d2a-80f5-900bf095320c', '2026-09-01', '2026-09-28', 'full'), -- Jermiah JEROME ROYAL DOSS
  ('534b1b7a-b6ef-4d2a-80f5-900bf095320c', '2026-09-01', '2026-09-29', 'full'), -- Jermiah JEROME ROYAL DOSS
  ('534b1b7a-b6ef-4d2a-80f5-900bf095320c', '2026-09-01', '2026-09-30', 'full'), -- Jermiah JEROME ROYAL DOSS
  ('534b1b7a-b6ef-4d2a-80f5-900bf095320c', '2026-10-01', '2026-10-01', 'full'), -- Jermiah JEROME ROYAL DOSS
  ('534b1b7a-b6ef-4d2a-80f5-900bf095320c', '2026-10-01', '2026-10-02', 'full'), -- Jermiah JEROME ROYAL DOSS
  ('534b1b7a-b6ef-4d2a-80f5-900bf095320c', '2026-10-01', '2026-10-05', 'full'), -- Jermiah JEROME ROYAL DOSS
  ('534b1b7a-b6ef-4d2a-80f5-900bf095320c', '2026-10-01', '2026-10-06', 'full'), -- Jermiah JEROME ROYAL DOSS
  ('534b1b7a-b6ef-4d2a-80f5-900bf095320c', '2026-10-01', '2026-10-07', 'full'), -- Jermiah JEROME ROYAL DOSS
  ('534b1b7a-b6ef-4d2a-80f5-900bf095320c', '2026-10-01', '2026-10-08', 'full'), -- Jermiah JEROME ROYAL DOSS
  ('534b1b7a-b6ef-4d2a-80f5-900bf095320c', '2026-10-01', '2026-10-09', 'full'), -- Jermiah JEROME ROYAL DOSS
  ('534b1b7a-b6ef-4d2a-80f5-900bf095320c', '2026-10-01', '2026-10-12', 'full'), -- Jermiah JEROME ROYAL DOSS
  ('534b1b7a-b6ef-4d2a-80f5-900bf095320c', '2026-10-01', '2026-10-13', 'full'), -- Jermiah JEROME ROYAL DOSS
  ('534b1b7a-b6ef-4d2a-80f5-900bf095320c', '2026-10-01', '2026-10-14', 'full'), -- Jermiah JEROME ROYAL DOSS
  ('534b1b7a-b6ef-4d2a-80f5-900bf095320c', '2026-10-01', '2026-10-15', 'full'), -- Jermiah JEROME ROYAL DOSS
  ('534b1b7a-b6ef-4d2a-80f5-900bf095320c', '2026-10-01', '2026-10-16', 'full'), -- Jermiah JEROME ROYAL DOSS
  ('534b1b7a-b6ef-4d2a-80f5-900bf095320c', '2026-10-01', '2026-10-19', 'full'), -- Jermiah JEROME ROYAL DOSS
  ('534b1b7a-b6ef-4d2a-80f5-900bf095320c', '2026-10-01', '2026-10-20', 'full'), -- Jermiah JEROME ROYAL DOSS
  ('534b1b7a-b6ef-4d2a-80f5-900bf095320c', '2026-10-01', '2026-10-21', 'full'), -- Jermiah JEROME ROYAL DOSS
  ('534b1b7a-b6ef-4d2a-80f5-900bf095320c', '2026-10-01', '2026-10-22', 'full'), -- Jermiah JEROME ROYAL DOSS
  ('534b1b7a-b6ef-4d2a-80f5-900bf095320c', '2026-10-01', '2026-10-23', 'full'), -- Jermiah JEROME ROYAL DOSS
  ('534b1b7a-b6ef-4d2a-80f5-900bf095320c', '2026-10-01', '2026-10-26', 'full'), -- Jermiah JEROME ROYAL DOSS
  ('534b1b7a-b6ef-4d2a-80f5-900bf095320c', '2026-10-01', '2026-10-27', 'full'), -- Jermiah JEROME ROYAL DOSS
  ('534b1b7a-b6ef-4d2a-80f5-900bf095320c', '2026-10-01', '2026-10-28', 'full'), -- Jermiah JEROME ROYAL DOSS
  ('534b1b7a-b6ef-4d2a-80f5-900bf095320c', '2026-10-01', '2026-10-29', 'full'), -- Jermiah JEROME ROYAL DOSS
  ('534b1b7a-b6ef-4d2a-80f5-900bf095320c', '2026-10-01', '2026-10-30', 'full'), -- Jermiah JEROME ROYAL DOSS
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-05-01', '2026-05-04', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-05-01', '2026-05-05', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-05-01', '2026-05-06', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-05-01', '2026-05-07', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-05-01', '2026-05-11', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-05-01', '2026-05-12', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-05-01', '2026-05-13', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-05-01', '2026-05-15', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-05-01', '2026-05-18', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-05-01', '2026-05-19', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-05-01', '2026-05-20', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-05-01', '2026-05-21', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-05-01', '2026-05-22', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-05-01', '2026-05-26', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-05-01', '2026-05-27', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-05-01', '2026-05-28', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-05-01', '2026-05-29', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-06-01', '2026-06-01', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-06-01', '2026-06-02', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-06-01', '2026-06-03', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-06-01', '2026-06-04', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-06-01', '2026-06-05', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-06-01', '2026-06-08', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-06-01', '2026-06-09', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-06-01', '2026-06-10', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-06-01', '2026-06-11', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-06-01', '2026-06-12', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-06-01', '2026-06-15', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-06-01', '2026-06-16', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-06-01', '2026-06-17', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-06-01', '2026-06-18', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-06-01', '2026-06-19', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-06-01', '2026-06-22', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-06-01', '2026-06-23', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-06-01', '2026-06-24', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-06-01', '2026-06-25', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-06-01', '2026-06-26', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-06-01', '2026-06-29', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-06-01', '2026-06-30', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-07-01', '2026-07-01', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-07-01', '2026-07-02', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-07-01', '2026-07-03', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-07-01', '2026-07-06', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-07-01', '2026-07-07', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-07-01', '2026-07-08', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-07-01', '2026-07-09', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-07-01', '2026-07-10', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-07-01', '2026-07-13', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-07-01', '2026-07-15', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-07-01', '2026-07-16', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-07-01', '2026-07-17', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-07-01', '2026-07-20', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-07-01', '2026-07-21', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-07-01', '2026-07-22', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-07-01', '2026-07-23', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-07-01', '2026-07-24', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-07-01', '2026-07-27', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-07-01', '2026-07-28', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-07-01', '2026-07-29', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-07-01', '2026-07-30', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-07-01', '2026-07-31', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-08-01', '2026-08-03', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-08-01', '2026-08-04', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-08-01', '2026-08-05', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-08-01', '2026-08-06', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-08-01', '2026-08-07', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-08-01', '2026-08-10', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-08-01', '2026-08-11', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-08-01', '2026-08-12', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-08-01', '2026-08-13', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-08-01', '2026-08-14', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-08-01', '2026-08-17', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-08-01', '2026-08-18', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-08-01', '2026-08-19', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-08-01', '2026-08-20', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-08-01', '2026-08-21', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-08-01', '2026-08-24', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-08-01', '2026-08-25', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-08-01', '2026-08-26', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-08-01', '2026-08-27', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-08-01', '2026-08-28', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-08-01', '2026-08-31', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-09-01', '2026-09-01', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-09-01', '2026-09-02', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-09-01', '2026-09-03', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-09-01', '2026-09-04', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-09-01', '2026-09-07', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-09-01', '2026-09-08', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-09-01', '2026-09-09', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-09-01', '2026-09-10', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-09-01', '2026-09-11', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-09-01', '2026-09-14', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-09-01', '2026-09-15', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-09-01', '2026-09-16', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-09-01', '2026-09-17', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-09-01', '2026-09-18', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-09-01', '2026-09-21', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-09-01', '2026-09-22', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-09-01', '2026-09-23', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-09-01', '2026-09-24', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-09-01', '2026-09-25', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-09-01', '2026-09-28', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-09-01', '2026-09-29', 'full'), -- Mohammad KHAMISI
  ('09a2b74a-772a-4b3f-bcc0-4174bd6a05c9', '2026-09-01', '2026-09-30', 'full'), -- Mohammad KHAMISI
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-04-01', '2026-04-15', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-04-01', '2026-04-16', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-04-01', '2026-04-17', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-04-01', '2026-04-20', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-04-01', '2026-04-21', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-04-01', '2026-04-22', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-04-01', '2026-04-23', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-04-01', '2026-04-24', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-04-01', '2026-04-27', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-04-01', '2026-04-28', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-04-01', '2026-04-29', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-04-01', '2026-04-30', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-05-01', '2026-05-04', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-05-01', '2026-05-05', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-05-01', '2026-05-06', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-05-01', '2026-05-07', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-05-01', '2026-05-11', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-05-01', '2026-05-12', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-05-01', '2026-05-13', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-05-01', '2026-05-15', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-05-01', '2026-05-18', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-05-01', '2026-05-19', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-05-01', '2026-05-20', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-05-01', '2026-05-21', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-05-01', '2026-05-22', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-05-01', '2026-05-26', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-05-01', '2026-05-27', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-05-01', '2026-05-28', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-05-01', '2026-05-29', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-06-01', '2026-06-01', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-06-01', '2026-06-02', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-06-01', '2026-06-03', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-06-01', '2026-06-04', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-06-01', '2026-06-05', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-06-01', '2026-06-08', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-06-01', '2026-06-09', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-06-01', '2026-06-10', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-06-01', '2026-06-11', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-06-01', '2026-06-12', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-06-01', '2026-06-15', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-06-01', '2026-06-16', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-06-01', '2026-06-17', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-06-01', '2026-06-18', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-06-01', '2026-06-19', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-06-01', '2026-06-22', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-06-01', '2026-06-23', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-06-01', '2026-06-24', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-06-01', '2026-06-25', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-06-01', '2026-06-26', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-06-01', '2026-06-29', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-06-01', '2026-06-30', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-07-01', '2026-07-01', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-07-01', '2026-07-02', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-07-01', '2026-07-03', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-07-01', '2026-07-06', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-07-01', '2026-07-07', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-07-01', '2026-07-08', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-07-01', '2026-07-09', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-07-01', '2026-07-10', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-07-01', '2026-07-13', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-07-01', '2026-07-15', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-07-01', '2026-07-16', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-07-01', '2026-07-17', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-07-01', '2026-07-20', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-07-01', '2026-07-21', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-07-01', '2026-07-22', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-07-01', '2026-07-23', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-07-01', '2026-07-24', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-07-01', '2026-07-27', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-07-01', '2026-07-28', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-07-01', '2026-07-29', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-07-01', '2026-07-30', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-07-01', '2026-07-31', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-08-01', '2026-08-03', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-08-01', '2026-08-04', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-08-01', '2026-08-05', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-08-01', '2026-08-06', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-08-01', '2026-08-07', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-08-01', '2026-08-10', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-08-01', '2026-08-11', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-08-01', '2026-08-12', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-08-01', '2026-08-13', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-08-01', '2026-08-14', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-08-01', '2026-08-17', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-08-01', '2026-08-18', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-08-01', '2026-08-19', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-08-01', '2026-08-20', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-08-01', '2026-08-21', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-08-01', '2026-08-24', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-08-01', '2026-08-25', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-08-01', '2026-08-26', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-08-01', '2026-08-27', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-08-01', '2026-08-28', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-08-01', '2026-08-31', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-09-01', '2026-09-01', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-09-01', '2026-09-02', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-09-01', '2026-09-03', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-09-01', '2026-09-04', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-09-01', '2026-09-07', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-09-01', '2026-09-08', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-09-01', '2026-09-09', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-09-01', '2026-09-10', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-09-01', '2026-09-11', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-09-01', '2026-09-14', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-09-01', '2026-09-15', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-09-01', '2026-09-16', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-09-01', '2026-09-17', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-09-01', '2026-09-18', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-09-01', '2026-09-21', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-09-01', '2026-09-22', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-09-01', '2026-09-23', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-09-01', '2026-09-24', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-09-01', '2026-09-25', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-09-01', '2026-09-28', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-09-01', '2026-09-29', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-09-01', '2026-09-30', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-10-01', '2026-10-01', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-10-01', '2026-10-02', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-10-01', '2026-10-05', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-10-01', '2026-10-06', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-10-01', '2026-10-07', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-10-01', '2026-10-08', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-10-01', '2026-10-09', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-10-01', '2026-10-12', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-10-01', '2026-10-13', 'full'), -- Nader Sadek (stage)
  ('4f57d06f-f4a2-4924-88ee-6c1af35d0d39', '2026-10-01', '2026-10-14', 'full'), -- Nader Sadek (stage)
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-06-01', '2026-06-15', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-06-01', '2026-06-16', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-06-01', '2026-06-17', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-06-01', '2026-06-18', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-06-01', '2026-06-19', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-06-01', '2026-06-22', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-06-01', '2026-06-23', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-06-01', '2026-06-24', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-06-01', '2026-06-25', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-06-01', '2026-06-26', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-06-01', '2026-06-29', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-06-01', '2026-06-30', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-07-01', '2026-07-01', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-07-01', '2026-07-02', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-07-01', '2026-07-03', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-07-01', '2026-07-06', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-07-01', '2026-07-07', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-07-01', '2026-07-08', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-07-01', '2026-07-09', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-07-01', '2026-07-10', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-07-01', '2026-07-13', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-07-01', '2026-07-15', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-07-01', '2026-07-16', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-07-01', '2026-07-17', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-07-01', '2026-07-20', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-07-01', '2026-07-21', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-07-01', '2026-07-22', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-07-01', '2026-07-23', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-07-01', '2026-07-24', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-07-01', '2026-07-28', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-07-01', '2026-07-29', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-07-01', '2026-07-30', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-07-01', '2026-07-31', 'pm'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-08-01', '2026-08-03', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-08-01', '2026-08-04', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-08-01', '2026-08-05', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-08-01', '2026-08-06', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-08-01', '2026-08-07', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-08-01', '2026-08-17', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-08-01', '2026-08-18', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-08-01', '2026-08-19', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-08-01', '2026-08-20', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-08-01', '2026-08-21', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-08-01', '2026-08-24', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-08-01', '2026-08-25', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-08-01', '2026-08-26', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-08-01', '2026-08-27', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-08-01', '2026-08-28', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-08-01', '2026-08-31', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-09-01', '2026-09-01', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-09-01', '2026-09-02', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-09-01', '2026-09-03', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-09-01', '2026-09-04', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-09-01', '2026-09-07', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-09-01', '2026-09-08', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-09-01', '2026-09-09', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-09-01', '2026-09-10', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-09-01', '2026-09-11', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-09-01', '2026-09-14', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-09-01', '2026-09-15', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-09-01', '2026-09-16', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-09-01', '2026-09-17', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-09-01', '2026-09-18', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-09-01', '2026-09-21', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-09-01', '2026-09-22', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-09-01', '2026-09-23', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-09-01', '2026-09-24', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-09-01', '2026-09-25', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-09-01', '2026-09-28', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-09-01', '2026-09-29', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-09-01', '2026-09-30', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-10-01', '2026-10-01', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-10-01', '2026-10-02', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-10-01', '2026-10-05', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-10-01', '2026-10-06', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-10-01', '2026-10-07', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-10-01', '2026-10-08', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-10-01', '2026-10-09', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-10-01', '2026-10-12', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-10-01', '2026-10-13', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-10-01', '2026-10-14', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-10-01', '2026-10-15', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-10-01', '2026-10-16', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-10-01', '2026-10-20', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-10-01', '2026-10-21', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-10-01', '2026-10-22', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-10-01', '2026-10-23', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-10-01', '2026-10-26', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-10-01', '2026-10-27', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-10-01', '2026-10-28', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-10-01', '2026-10-29', 'full'), -- Renaud Granier
  ('0e56b869-854d-4e67-9d24-ff04a55c650e', '2026-10-01', '2026-10-30', 'full') -- Renaud Granier
;

delete from cra_structure_fill f
where exists (select 1 from public.cra_entries e where e.employee_id = f.employee_id and e.day = f.day
  and (e.part = 'full' or f.part = 'full' or e.part = f.part));

insert into public.cra_months (employee_id, month)
select distinct employee_id, month from cra_structure_fill
on conflict do nothing;

insert into public.cra_entries (employee_id, month, day, part, status, project_id)
select employee_id, month, day, part, 'internal', null from cra_structure_fill;

update public.cra_months m
set version = m.version + 1, updated_at = now()
where exists (select 1 from cra_structure_fill f where f.employee_id = m.employee_id and f.month = m.month);

drop table cra_structure_fill;
