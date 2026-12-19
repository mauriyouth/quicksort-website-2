-- Hiring needs as they stand before positions (20270111090000_positions_data):
-- every legacy status, three needs sharing one job post and two orphan posts.
insert into public.jobs(id,slug,title,location,description,linkedin_url,published) values
 ('14000000-0000-4000-8000-000000000101','shared-post','Shared post','Paris','Shared by several needs.','https://www.linkedin.com/jobs/view/101',true),
 ('14000000-0000-4000-8000-000000000102','orphan-live','Orphan live post','Lyon','Published without a need.','https://www.linkedin.com/jobs/view/102',true),
 ('14000000-0000-4000-8000-000000000103','orphan-hidden','Orphan hidden post','Nantes','Unpublished without a need.','https://www.linkedin.com/jobs/view/103',false);
insert into public.opportunities(id,title,hiring_mode,status) values
 ('14000000-0000-4000-8000-000000000001','Legacy draft','sur_mission','draft'),
 ('14000000-0000-4000-8000-000000000002','Legacy pending approval','sur_mission','pending_approval'),
 ('14000000-0000-4000-8000-000000000003','Legacy approved','sur_mission','approved'),
 ('14000000-0000-4000-8000-000000000004','Legacy published','sur_mission','published'),
 ('14000000-0000-4000-8000-000000000005','Legacy rejected','sur_mission','rejected'),
 ('14000000-0000-4000-8000-000000000006','Legacy filled','sur_mission','filled'),
 ('14000000-0000-4000-8000-000000000007','Legacy cancelled','sur_mission','cancelled');
insert into public.opportunities(id,title,hiring_mode,status,job_id,updated_at,archived_at) values
 ('14000000-0000-4000-8000-000000000011','Older need on shared post','sur_mission','published','14000000-0000-4000-8000-000000000101',now()-interval '2 days',null),
 ('14000000-0000-4000-8000-000000000012','Newer need on shared post','sur_mission','published','14000000-0000-4000-8000-000000000101',now()-interval '1 day',null),
 ('14000000-0000-4000-8000-000000000013','Archived need on shared post','sur_mission','approved','14000000-0000-4000-8000-000000000101',now(),now());
