-- RailGuard Initial Seed Data
-- Run after creating initial Supabase Auth users or local dev users.

insert into checkpoints (code, name, type, station_code) values
  ('NDLS-G1', 'New Delhi Gate 1', 'ENTRY', 'NDLS'),
  ('NDLS-G2', 'New Delhi Gate 2', 'ENTRY', 'NDLS'),
  ('DDN-G1', 'Dehradun Gate 1', 'ENTRY', 'DDN'),
  ('ONBOARD-1', 'Onboard Coach Inspection', 'ONBOARD', null)
on conflict (code) do nothing;
