-- Signal Focus accountability app
-- Tables stay off the public Data API. Edge Functions use the service role.

create table if not exists public.commitments (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  notes text,
  schedule_kind text not null check (schedule_kind in ('weekly', 'once')),
  weekdays smallint[] not null default '{}',
  local_time time,
  end_time time,
  once_start timestamptz,
  once_end timestamptz,
  timezone text not null default 'America/Chicago',
  points integer not null default 10 check (points >= 0),
  active boolean not null default true,
  source text not null default 'manual' check (source in ('seed', 'manual', 'calendar')),
  calendar_key text,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.occurrences (
  id uuid primary key default gen_random_uuid(),
  commitment_id uuid not null references public.commitments(id) on delete cascade,
  title text not null,
  starts_at timestamptz not null,
  ends_at timestamptz,
  local_date date not null,
  points integer not null default 10,
  notified_at timestamptz,
  nudge_sent_at timestamptz,
  created_at timestamptz not null default now(),
  unique (commitment_id, starts_at)
);

create table if not exists public.checkins (
  id uuid primary key default gen_random_uuid(),
  occurrence_id uuid not null unique references public.occurrences(id) on delete cascade,
  status text not null check (status in ('yes', 'soon', 'skip', 'none')),
  checked_at timestamptz not null default now(),
  source text not null default 'app' check (source in ('app', 'notification', 'nudge', 'system')),
  points_awarded integer not null default 0
);

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

create table if not exists public.goals (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  detail text,
  target_value numeric,
  current_value numeric not null default 0,
  unit text,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.focus_settings (
  id integer primary key default 1 check (id = 1),
  access_key_hash text not null,
  cron_secret_hash text not null,
  vapid_public_key text not null,
  vapid_private_key text not null,
  timezone text not null default 'America/Chicago',
  display_name text not null default 'Cristian',
  updated_at timestamptz not null default now()
);

create index if not exists occurrences_starts_at_idx on public.occurrences (starts_at);
create index if not exists occurrences_local_date_idx on public.occurrences (local_date);
create index if not exists commitments_active_idx on public.commitments (active, schedule_kind);
create unique index if not exists commitments_calendar_key_uidx
  on public.commitments (calendar_key)
  where calendar_key is not null;

alter table public.commitments enable row level security;
alter table public.occurrences enable row level security;
alter table public.checkins enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.goals enable row level security;
alter table public.focus_settings enable row level security;

revoke all on table public.commitments from anon, authenticated, public;
revoke all on table public.occurrences from anon, authenticated, public;
revoke all on table public.checkins from anon, authenticated, public;
revoke all on table public.push_subscriptions from anon, authenticated, public;
revoke all on table public.goals from anon, authenticated, public;
revoke all on table public.focus_settings from anon, authenticated, public;

grant select, insert, update, delete on table public.commitments to service_role;
grant select, insert, update, delete on table public.occurrences to service_role;
grant select, insert, update, delete on table public.checkins to service_role;
grant select, insert, update, delete on table public.push_subscriptions to service_role;
grant select, insert, update, delete on table public.goals to service_role;
grant select, insert, update, delete on table public.focus_settings to service_role;

insert into public.commitments (title, notes, schedule_kind, weekdays, local_time, end_time, points, source, sort_order)
select * from (values
  ('Prayer and planning', 'Start the day on purpose.', 'weekly', array[1,2,3,4,5]::smallint[], time '07:00', time '07:25', 10, 'seed', 10),
  ('Gym', 'Morning session.', 'weekly', array[1,2,3,4,5]::smallint[], time '07:30', time '08:30', 15, 'seed', 20),
  ('Outreach and follow-ups', 'Send 150 outreach touches.', 'weekly', array[1,2,3,4,5]::smallint[], time '09:00', time '11:30', 20, 'seed', 30),
  ('Walk after lunch', 'Get outside and reset.', 'weekly', array[1,2,3,4,5]::smallint[], time '12:30', time '12:50', 8, 'seed', 40),
  ('Sales block: call active deals', 'Call active deals and book calls.', 'weekly', array[1,2,3,4,5]::smallint[], time '13:00', time '17:00', 25, 'seed', 50),
  ('Gym', 'Second session.', 'weekly', array[1,2,3,4,5]::smallint[], time '18:30', time '19:30', 15, 'seed', 60),
  ('Client work', 'Deliver for current clients.', 'weekly', array[1,2,3,4,5]::smallint[], time '20:00', time '21:30', 15, 'seed', 70),
  ('Mentoring Chico', 'Monday mentoring block.', 'weekly', array[1]::smallint[], time '17:00', time '18:00', 12, 'seed', 55)
) as seed(title, notes, schedule_kind, weekdays, local_time, end_time, points, source, sort_order)
where not exists (select 1 from public.commitments where source = 'seed');

insert into public.goals (title, detail, target_value, current_value, unit, sort_order)
select * from (values
  ('Close 4 retainers at $3K/mo', 'First milestone. Then 10.', 4, 0, 'retainers', 10),
  ('Close 10 retainers at $3K/mo', 'The bigger book of business.', 10, 0, 'retainers', 20),
  ('150 outreach touches a day', 'Calls, texts, emails, and DMs count.', 150, 0, 'touches', 30),
  ('Gym twice daily', 'Morning and evening sessions.', 2, 0, 'sessions', 40)
) as seed(title, detail, target_value, current_value, unit, sort_order)
where not exists (select 1 from public.goals);
