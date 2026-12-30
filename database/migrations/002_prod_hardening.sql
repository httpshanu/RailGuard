-- RailGuard Production Hardening Migration
-- Migration: 002_prod_hardening.sql

alter table users
  add column if not exists mfa_secret text,
  add column if not exists mfa_enabled boolean not null default false,
  add column if not exists must_change_password boolean not null default false;

-- Append-only enforcement on audit_logs (for dedicated app roles)
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'railguard_app') then
    create role railguard_app nologin;
  end if;
end $$;

grant usage on schema public to railguard_app;
grant select, insert, update, delete on all tables in schema public to railguard_app;
grant usage, select on all sequences in schema public to railguard_app;
revoke update, delete on audit_logs from railguard_app;
