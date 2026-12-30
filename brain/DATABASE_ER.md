# RailGuard: Database Design

PostgreSQL (Supabase). Version 1.0 · 30 December 2026

## 1. ER diagram
```mermaid
erDiagram
  roles ||--o{ users : has
  users ||--o{ registered_devices : owns
  users ||--o{ tickets : creates
  tickets ||--|| ticket_signatures : has
  cryptographic_keys ||--o{ ticket_signatures : signs
  tickets ||--o| ticket_usage : tracks
  tickets |o--o{ verification_logs : receives
  registered_devices |o--o{ verification_logs : records
  tickets |o--o{ fraud_alerts : raises
  registered_devices ||--o{ sync_events : sends
  users |o--o{ audit_logs : performs
```

## 2. Migration `001_init.sql`
```sql
create type ticket_status as enum ('ACTIVE','CANCELLED');
create type key_status as enum ('ACTIVE','RETIRED','REVOKED');
create type device_status as enum ('PENDING','APPROVED','BLOCKED');
create type scan_mode as enum ('ONLINE','OFFLINE');
create type checkpoint_type as enum ('ENTRY','ONBOARD');
create type scan_result as enum ('VALID','OFFLINE_VERIFIED','RECHECK','ALREADY_USED','SUSPICIOUS',
  'CANCELLED','EXPIRED','NOT_YET_VALID','MALFORMED','INVALID_SIGNATURE','TICKET_NOT_FOUND',
  'MODIFIED_TICKET','UNKNOWN_KEY','KEY_REVOKED');
create type alert_status as enum ('OPEN','ACKNOWLEDGED','RESOLVED');
create type alert_severity as enum ('LOW','MEDIUM','HIGH','CRITICAL');

create table roles (
  id smallint primary key,
  name text not null unique
);
insert into roles values (1,'SUPER_ADMIN'),(2,'OPERATOR'),(3,'TTE'),(4,'SECURITY_ADMIN');

create table users (
  id uuid primary key references auth.users(id),
  role_id smallint not null references roles(id),
  name text not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table cryptographic_keys (
  kid text primary key,
  algorithm text not null default 'Ed25519',
  public_key text not null,
  encrypted_private_key bytea,
  iv bytea,
  auth_tag bytea,
  status key_status not null,
  created_at timestamptz not null default now(),
  retired_at timestamptz,
  revoked_at timestamptz
);
create unique index one_active_key on cryptographic_keys (status) where status = 'ACTIVE';

create table tickets (
  id uuid primary key default gen_random_uuid(),
  serial_no text not null unique,
  booking_ref text not null,
  passenger_ref text not null,
  train_no text not null,
  train_name text not null,
  source_code text not null,
  destination_code text not null,
  journey_date date not null,
  travel_class text not null,
  coach text not null,
  seat text,
  fare_paise integer not null check (fare_paise >= 0),
  status ticket_status not null default 'ACTIVE',
  valid_from timestamptz not null,
  valid_until timestamptz not null,
  issued_at timestamptz not null default now(),
  cancelled_at timestamptz,
  cancel_reason text,
  created_by uuid not null references users(id),
  idempotency_key uuid,
  request_hash text,
  unique (created_by, idempotency_key),
  check (valid_until > valid_from),
  check (source_code <> destination_code)
);
create index on tickets (journey_date, train_no);
create index on tickets (booking_ref);
create index on tickets (cancelled_at) where status = 'CANCELLED';

create table ticket_signatures (
  ticket_id uuid primary key references tickets(id),
  kid text not null references cryptographic_keys(kid),
  payload text not null,
  payload_hash text not null,
  signature text not null,
  verification_code text not null,
  created_at timestamptz not null default now()
);
create index on ticket_signatures (verification_code);

create table registered_devices (
  id uuid primary key,
  user_id uuid not null references users(id),
  label text not null,
  app_version text,
  status device_status not null default 'PENDING',
  pending_count integer not null default 0,
  last_sync_at timestamptz,
  created_at timestamptz not null default now()
);
create index on registered_devices (user_id);

create table verification_logs (
  event_id uuid primary key,
  ticket_id uuid references tickets(id),
  claimed_ticket_id uuid,
  device_id uuid references registered_devices(id),
  user_id uuid not null references users(id),
  checkpoint_code text not null,
  checkpoint_type checkpoint_type not null,
  train_no text,
  mode scan_mode not null,
  result scan_result not null,
  device_time timestamptz not null,
  server_time timestamptz not null default now()
);
create index on verification_logs (ticket_id, device_time);
create index on verification_logs (device_id, server_time);
create index on verification_logs (server_time, result);

create table ticket_usage (
  ticket_id uuid primary key references tickets(id),
  first_used_at timestamptz not null,
  last_used_at timestamptz not null,
  use_count integer not null default 1,
  last_device_id uuid references registered_devices(id),
  last_checkpoint_code text not null
);

create table fraud_alerts (
  id uuid primary key default gen_random_uuid(),
  type text not null,
  severity alert_severity not null,
  ticket_id uuid references tickets(id),
  device_id uuid references registered_devices(id),
  event_id uuid references verification_logs(event_id),
  status alert_status not null default 'OPEN',
  created_at timestamptz not null default now(),
  resolved_by uuid references users(id),
  resolved_at timestamptz
);
create index on fraud_alerts (status, created_at);

create table sync_events (
  batch_id uuid primary key,
  device_id uuid not null references registered_devices(id),
  received integer not null,
  accepted integer not null,
  duplicates integer not null,
  rejected integer not null,
  created_at timestamptz not null default now()
);

create table audit_logs (
  id bigint generated always as identity primary key,
  actor_id uuid references users(id),
  action text not null,
  target text,
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now()
);

alter table roles enable row level security;
alter table users enable row level security;
alter table cryptographic_keys enable row level security;
alter table tickets enable row level security;
alter table ticket_signatures enable row level security;
alter table registered_devices enable row level security;
alter table verification_logs enable row level security;
alter table ticket_usage enable row level security;
alter table fraud_alerts enable row level security;
alter table sync_events enable row level security;
alter table audit_logs enable row level security;
revoke update, delete on audit_logs from anon, authenticated, service_role;
```

## 3. Rules
- RLS has no client policies, so clients are denied. Only the backend (service role, which bypasses RLS) reads and writes; it must enforce roles itself.
- Verification runs in one transaction. Lock the ticket row (`select ... for update`) before reading or changing usage, so two simultaneous scans cannot both be first.
- `ticket_id` is null when the signature fails; the unverified ID goes in `claimed_ticket_id`.
- A scheduled job deletes scan logs past retention, after removing or detaching linked alerts.
